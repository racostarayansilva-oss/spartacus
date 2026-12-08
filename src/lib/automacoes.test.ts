import { describe, expect, it } from 'vitest';
import type { Compromisso, Intimacao, Processo } from '../store';
import {
  alertasDePrazo, automacaoLigada, BaseAutomatica, compromissoDoEmailInss, eventosDaPessoa, gerarIcs, lancarIntimacaoAutomatica,
  lerEmailInss, notificacoesDosAlertas, oportunidades, relatorioSemanal, tarefasDoRoteiro,
} from './automacoes';
import { prazoJudicial } from './prazos';

const proc = (o: Partial<Processo> = {}): Processo => ({
  id: 'p1', numero: '1001234-56.2025.4.01.3900', tipo: 'JEF' as any, clienteId: 'c1', assunto: '', responsavelId: 'u1', valor: 0, regiao: '',
  etapas: [], grupoFamiliar: [], ...o,
});
const base = (o: Partial<BaseAutomatica> = {}): BaseAutomatica => ({
  config: { oabs: [{ numero: '1', uf: 'PA' }], feriadosExtras: [] }, processos: [proc()], clientes: [{ id: 'c1', nome: 'Maria' }],
  compromissos: [], tarefas: [], ...o,
});
const intim = (texto: string, o: Partial<Intimacao> = {}): Intimacao => ({
  id: 'djen-1', disponibilizacao: '2026-12-01', tribunal: 'TRF1', processoNumero: '1001234-56.2025.4.01.3900', texto, dias: 15, status: 'nova', origem: 'djen', ...o,
});

describe('A2 prazo automático', () => {
  it('certeza alta + processo cadastrado: prazo, tarefa e intimação tratada', () => {
    const r = lancarIntimacaoAutomatica(base(), intim('Intime-se a parte autora para se manifestar sobre a contestação no prazo de 15 dias.'), '2026-12-01', 'agora')!;
    // mesma conta da calculadora: 15 dias úteis, com o recesso forense de 20/12 a 20/01
    expect(r.prazo?.data).toBe(prazoJudicial('2026-12-01', 15, { ufs: ['PA'], extras: [] }).fatal);
    expect(r.prazo?.data).toBe('2027-01-26');
    expect(r.prazo?.responsavelId).toBe('u1');
    expect(r.tarefa?.prazo).toBe(r.prazo?.data);
    expect(r.tarefa?.origem).toBe('automacao');
    expect(r.intimacao.status).toBe('tratada');
    expect(r.intimacao.automatica).toBe(true);
  });
  it('não lança quando a leitura é duvidosa', () => {
    expect(lancarIntimacaoAutomatica(base(), intim('Vistos. Defiro a tutela de urgência.'), '2026-12-01', 'agora')).toBeNull();
  });
  it('não lança sem processo cadastrado (não há responsável)', () => {
    expect(lancarIntimacaoAutomatica(base({ processos: [] }), intim('Intime-se a parte autora no prazo de 15 dias.'), '2026-12-01', 'agora')).toBeNull();
  });
  it('respeita a automação desligada', () => {
    const b = base({ config: { oabs: [], feriadosExtras: [], automacoes: { prazoAutomatico: false } } });
    expect(lancarIntimacaoAutomatica(b, intim('Intime-se a parte autora no prazo de 15 dias.'), '2026-12-01', 'agora')).toBeNull();
    expect(automacaoLigada(undefined, 'prazoAutomatico')).toBe(true);
    expect(automacaoLigada(undefined, 'roteiroAoCriarProcesso')).toBe(false);
  });
  it('agenda audiência futura escrita no texto, sem duplicar', () => {
    const t = 'Designo audiência de instrução para o dia 10/02/2027, às 14h30.';
    const r = lancarIntimacaoAutomatica(base(), intim(t), '2026-12-01', 'agora')!;
    expect(r.evento).toMatchObject({ data: '2027-02-10', origem: 'audiencia' });
    expect(r.evento?.titulo).toContain('14:30');
    const b2 = base({ compromissos: [r.evento!] });
    expect(lancarIntimacaoAutomatica(b2, intim(t), '2026-12-01', 'agora')).toBeNull();
  });
});

describe('A2 alertas', () => {
  const c = (data: string, o: Partial<Compromisso> = {}): Compromisso => ({ id: data, titulo: 'Prazo', data, origem: 'judicial', responsavelId: 'u1', status: 'pendente', ...o });
  it('avisa em D-5, D-2 e D-0; no D-0 também os administradores', () => {
    const a = alertasDePrazo([c('2026-12-06'), c('2026-12-03'), c('2026-12-01'), c('2026-12-04'), c('2026-12-01', { id: 'x', status: 'concluido' })], '2026-12-01', ['adm']);
    expect(a.map((x) => x.marco).sort()).toEqual([0, 2, 5]);
    expect(a.find((x) => x.marco === 0)?.paraIds).toEqual(['u1', 'adm']);
    const n = notificacoesDosAlertas(a, 'agora');
    expect(n).toHaveLength(4);
    expect(new Set(n.map((x) => x.id)).size).toBe(4);
  });
});

describe('A5 e-mail do INSS', () => {
  it('exigência: 30 dias corridos', () => {
    const l = lerEmailInss({ de: 'Meu INSS <naoresponda@inss.gov.br>', assunto: 'Seu requerimento possui exigência', texto: 'Protocolo 123456789. Cumpra a exigência pelo Meu INSS.' });
    expect(l).toMatchObject({ inss: true, tipo: 'exigencia', protocolo: '123456789', prazoDias: 30 });
    const c = compromissoDoEmailInss({ id: 'e1', recebidoEm: '2026-12-01T10:00:00Z', clienteId: 'c1' }, l, { nomeCliente: 'Maria', responsavelId: 'u1', hoje: '2026-12-01' })!;
    expect(c).toMatchObject({ id: 'inss-e1', origem: 'inss', data: '2026-12-31' });
    expect(c.titulo).toContain('exigência');
  });
  it('indeferimento vira recurso ao CRPS', () => {
    const l = lerEmailInss({ de: 'inss.gov.br', assunto: 'Resultado do requerimento', texto: 'Seu benefício foi indeferido.' });
    expect(l.tipo).toBe('indeferimento');
    expect(compromissoDoEmailInss({ id: 'e2', recebidoEm: '2026-12-01', clienteId: null }, l, { responsavelId: 'u1', hoje: '2026-12-01' })?.titulo).toContain('CRPS');
  });
  it('perícia com data vira compromisso; e-mail que não é do INSS não gera nada', () => {
    const l = lerEmailInss({ de: 'Meu INSS', assunto: 'Agendamento de perícia médica', texto: 'Sua perícia foi agendada para 15/01/2027 às 9h30 na APS Belém.' });
    expect(l).toMatchObject({ tipo: 'pericia', data: '2027-01-15', hora: '09:30' });
    const outro = lerEmailInss({ de: 'loja@exemplo.com', assunto: 'Promoção', texto: 'exigência' });
    expect(outro.inss).toBe(false);
    expect(compromissoDoEmailInss({ id: 'e3', recebidoEm: '2026-12-01', clienteId: null }, outro, { responsavelId: 'u1', hoje: '2026-12-01' })).toBeNull();
  });
});

describe('A6 roteiros', () => {
  it('cria os passos do tipo de caso e não repete os que já existem', () => {
    const o = { hoje: '2026-12-01', agora: 'agora', usuarioId: 'u1', nomeCliente: 'Maria' };
    const t = tarefasDoRoteiro(proc(), 'bpc_idoso', [], o);
    expect(t.length).toBeGreaterThan(3);
    expect(t[0]).toMatchObject({ processoId: 'p1', responsavelId: 'u1', origem: 'roteiro' });
    expect(tarefasDoRoteiro(proc(), 'bpc_idoso', t, o)).toHaveLength(0);
  });

  it('um segundo fluxo diferente no mesmo processo cria todos os passos, com ids próprios', () => {
    const o = { hoje: '2026-12-01', agora: 'agora', usuarioId: 'u1' };
    const bpc = tarefasDoRoteiro(proc(), 'bpc_idoso', [], o);
    const outro = tarefasDoRoteiro(proc(), 'outro', bpc, o);
    expect(outro).toHaveLength(2);
    expect(outro.map((t) => t.id)).toEqual(['rot-p1-outro-0', 'rot-p1-outro-1']);
    expect(new Set([...bpc, ...outro].map((t) => t.id)).size).toBe(bpc.length + 2);
    expect(tarefasDoRoteiro(proc(), 'outro', [...bpc, ...outro], o)).toHaveLength(0);
    expect(tarefasDoRoteiro(proc(), 'bpc_idoso', [...bpc, ...outro], o)).toHaveLength(0);
  });
});

describe('A15 agenda iCalendar', () => {
  it('gera eventos de dia inteiro e com hora, com escape', () => {
    const ics = gerarIcs('Agenda', [
      { uid: 'c-1', titulo: 'Prazo; recurso, réplica', data: '2026-12-10' },
      { uid: 'a-1', titulo: 'Audiência', data: '2026-12-11', hora: '14:30', local: 'Vara 1' },
    ], new Date('2026-12-01T12:00:00Z'));
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('DTSTART;VALUE=DATE:20261210');
    expect(ics).toContain('DTEND;VALUE=DATE:20261211');
    expect(ics).toContain('DTSTART;TZID=America/Sao_Paulo:20261211T143000');
    expect(ics).toContain('SUMMARY:Prazo\\; recurso\\, réplica');
    expect(ics.split('\r\n').every((l) => l.length <= 75)).toBe(true);
  });
  it('só os eventos da pessoa', () => {
    const ev = eventosDaPessoa({
      compromissos: [{ id: '1', titulo: 'A', data: '2026-12-05', origem: 'judicial', responsavelId: 'u1', status: 'pendente' }, { id: '2', titulo: 'B', data: '2026-12-05', origem: 'judicial', responsavelId: 'u2', status: 'pendente' }],
      tarefas: [], audiencias: [], processos: [], clientes: [],
    }, 'u1', '2026-12-01');
    expect(ev.map((e) => e.uid)).toEqual(['c-1']);
  });
});

describe('A16 relatório da semana', () => {
  it('prazos, atrasadas, parados e financeiro', () => {
    const r = relatorioSemanal({
      compromissos: [{ id: '1', titulo: 'Prazo X', data: '2026-12-03', origem: 'judicial', responsavelId: 'u1', status: 'pendente' }],
      tarefas: [{ id: 't', titulo: 'T', responsavelId: 'u1', pontos: 1, coluna: 'afazer', prazo: '2026-11-20' }],
      processos: [proc({ etapas: [{ etapa: 'Entrada', data: '2026-08-01' } as any] })],
      clientes: [{ id: 'c1', nome: 'Maria' }], usuarios: [{ id: 'u1', nome: 'Ana' }], registros: [],
      lancamentos: [
        { id: 'l1', tipo: 'receita', descricao: '', valor: 100, vencimento: '2026-11-28', pago: true, pagoEm: '2026-11-28' },
        { id: 'l2', tipo: 'receita', descricao: '', valor: 50, vencimento: '2026-11-10', pago: false },
      ],
    }, '2026-12-01');
    expect(r.prazos).toHaveLength(1);
    expect(r.atrasadas).toEqual([{ pessoa: 'Ana', quantidade: 1 }]);
    expect(r.parados[0]).toMatchObject({ cliente: 'Maria', dias: 122 });
    expect(r.financeiro).toMatchObject({ recebidoSemanaPassada: 100, vencido: 50, qtdVencidos: 1 });
  });
});

describe('A18 oportunidades', () => {
  it('quem completa 65 anos nos próximos meses (BPC) e idade rural', () => {
    const op = oportunidades([
      { id: 'a', nome: 'Ana', nascimento: '1962-03-01', sexo: 'F' },
      { id: 'b', nome: 'Bento', nascimento: '1967-02-10', sexo: 'M', beneficio: 'aposentadoria_rural' },
      { id: 'c', nome: 'Caio', nascimento: '1990-01-01', sexo: 'M' },
    ], new Set(), '2026-12-01', 6);
    expect(op.map((o) => o.nome)).toEqual(['Bento', 'Ana']);
    expect(op[1].motivo).toContain('BPC');
  });
});
