import { describe, expect, it } from 'vitest';
import type { Cliente, Processo, Tarefa, Usuario } from '../store';
import {
  atribuirDoRepositorio, chaveOab, conferenciaCnis, linkWhatsapp, loteDoRepositorio, maternidadeComOutroAdvogado,
  mensagensCorretores, panoramaEquipe, planoDeDistribuicao, relatorioGestao, relatorioGestaoEmTexto, situacaoCnis,
} from './gestao';

let n = 0;
const id = () => `x${++n}`;
const U: Usuario[] = [
  { id: 'adm', nome: 'Dr. Rômulo Costa', papel: 'advogado', oab: 'MA 12.345' },
  { id: 'a', nome: 'Ana', papel: 'equipe' },
  { id: 'b', nome: 'Bruno', papel: 'equipe' },
];
const t = (x: Partial<Tarefa>): Tarefa => ({ id: id(), titulo: 'T', responsavelId: 'a', pontos: 2, coluna: 'afazer', ...x });
const cli = (x: Partial<Cliente>): Cliente => ({ id: id(), nome: 'Maria Souza', cpf: '', telefone: '', origem: 'corretor', criadoEm: '2026-01-01', ...x });
const proc = (x: Partial<Processo>): Processo => ({ id: id(), numero: '1', tipo: 'judicial' as Processo['tipo'], clienteId: '', assunto: '', responsavelId: 'adm', valor: 0, regiao: '', etapas: [], grupoFamiliar: [], ...x });

describe('repositório de atividades', () => {
  it('cria o lote numerado, sem responsável', () => {
    const lote = loteDoRepositorio({ titulo: 'Triar processo', pontos: 1 }, 3, 'adm', 'agora', id);
    expect(lote.map((x) => x.titulo)).toEqual(['Triar processo (1/3)', 'Triar processo (2/3)', 'Triar processo (3/3)']);
    expect(lote.every((x) => x.repositorio && x.responsavelId === '')).toBe(true);
  });
  it('distribui em rodízio começando por quem tem menos e deixa o resto no repositório', () => {
    const lote = loteDoRepositorio({ titulo: 'X', pontos: 1 }, 5, 'adm', 'agora', id);
    const plano = planoDeDistribuicao(lote, ['a', 'b'], 2, { a: 4, b: 0 });
    expect(plano).toHaveLength(4);
    expect(plano[0][1]).toBe('b');
    expect(plano.filter((p) => p[1] === 'a')).toHaveLength(2);
  });
  it('pegar tira do repositório e grava no histórico', () => {
    const [x] = loteDoRepositorio({ titulo: 'X', pontos: 1 }, 1, 'adm', 'agora', id);
    atribuirDoRepositorio(x, 'a', 'a', 'depois', '2026-12-08', 3);
    expect(x).toMatchObject({ repositorio: false, responsavelId: 'a', prazo: '2026-12-11' });
    expect(x.historico!.at(-1)!.texto).toBe('Pegou a atividade do repositório');
  });
});

describe('CNIS antes da audiência', () => {
  it('vale a consulta feita nos 3 dias antes', () => {
    expect(situacaoCnis('2026-12-10', { cnisConsultadoEm: '2026-12-07' }, '2026-12-08').situacao).toBe('ok');
    expect(situacaoCnis('2026-12-10', { cnisConsultadoEm: '2026-12-01' }, '2026-12-08').situacao).toBe('pendente');
    expect(situacaoCnis('2026-12-20', {}, '2026-12-08')).toEqual({ situacao: 'aguardando', abreEm: '2026-12-17' });
    expect(situacaoCnis('2026-12-20', undefined, '2026-12-08').situacao).toBe('sem_cliente');
  });
  it('junta o cadastro de audiências e as atividades do tipo audiência sem repetir', () => {
    const c = cli({});
    const p = proc({ clienteId: c.id });
    const linhas = conferenciaCnis({
      clientes: [c], processos: [p],
      audiencias: [{ id: 'au', processoId: p.id, data: '2026-12-10', hora: '09:00', local: 'Fórum', testemunhas: [], clienteContatado: false, testemunhasConfirmadas: false }],
      tarefas: [t({ tipo: 'audiencia', prazo: '2026-12-10', processoId: p.id }), t({ tipo: 'audiencia', prazo: '2026-12-15', processoId: p.id })],
    }, '2026-12-08');
    expect(linhas.map((l) => [l.data, l.situacao])).toEqual([['2026-12-10', 'pendente'], ['2026-12-15', 'aguardando']]);
  });
});

describe('relatório de gestão', () => {
  const hoje = '2026-12-08';
  const base = {
    usuarios: U, clientes: [], processos: [], audiencias: [], intimacoes: [],
    compromissos: [{ id: 'c', titulo: 'Réplica', data: '2026-12-05', origem: 'judicial' as const, responsavelId: 'b', status: 'pendente' as const }],
    tarefas: [
      t({ responsavelId: 'a', pontos: 8, coluna: 'concluido', concluidaEm: '2026-12-03', prazo: '2026-12-04' }),
      t({ responsavelId: 'a', pontos: 5, coluna: 'concluido', concluidaEm: '2026-12-06', prazo: '2026-12-05', tipo: 'prazo' }),
      t({ responsavelId: 'b', pontos: 1, coluna: 'concluido', concluidaEm: '2026-12-02' }),
      t({ responsavelId: 'b', prazo: '2026-12-01' }),
      t({ responsavelId: 'adm', pontos: 5, coluna: 'concluido', concluidaEm: '2026-12-02' }),
      t({ responsavelId: '', repositorio: true }),
    ],
  };
  const r = relatorioGestao(base, '2026-12-01', hoje, hoje);
  it('ranking, acertos e baixa produtividade', () => {
    expect(r.equipe.map((l) => l.id)).toEqual(['a', 'adm', 'b']);
    expect(r.equipe[0]).toMatchObject({ pontos: 13, acertos: 1, foraDoPrazo: 1 });
    expect(r.equipe.find((l) => l.id === 'b')!.baixa).toBe(true);
  });
  it('gargalos e erros jurídicos', () => {
    expect(r.gargalos.map((g) => g.titulo)).toEqual(['Atividades atrasadas', 'Atividades esperando no repositório']);
    expect(r.erros.map((e) => e.titulo)).toEqual(['Prazo vencido sem cumprimento: Réplica', 'Prazo cumprido com atraso: T']);
    const txt = relatorioGestaoEmTexto(r, 'RA Costa', 'https://x/gestao');
    expect(txt).toContain('1º Ana: 13 pts');
    expect(txt).toContain('*Baixa produtividade:* Bruno');
  });
});

describe('corretores, panorama e triagem', () => {
  it('mensagem no tom do escritório, com comparecimento e documentos', () => {
    const c = cli({ corretorId: 'k', documentos: [{ id: 'd', nome: 'CNIS atualizado', entregue: false }] });
    const p = proc({ clienteId: c.id });
    const [m] = mensagensCorretores({
      corretores: [{ id: 'k', nome: 'José Corretor', telefone: '(98) 99999-0000', regioes: [] }],
      clientes: [c], processos: [p], audiencias: [], tarefas: [t({ tipo: 'pericia', prazo: '2026-12-10', hora: '08:00', processoId: p.id })],
      config: { nomeEscritorio: 'RA Costa Advocacia', corretores: { remetente: 'Dr. Rômulo' } },
    }, '2026-12-08', 9);
    expect(m.texto.startsWith('Bom dia, José! Aqui é o Dr. Rômulo, do RA Costa Advocacia.')).toBe(true);
    expect(m.texto).toContain('Maria Souza: perícia em 10/12/2026 às 08:00');
    expect(m.texto).toContain('Maria Souza: CNIS atualizado');
    expect(linkWhatsapp('(98) 99999-0000', 'oi')).toBe('https://wa.me/5598999990000?text=oi');
  });
  it('panorama por pessoa ignora o repositório', () => {
    const p = panoramaEquipe({ usuarios: U, intimacoes: [], tarefas: [t({ responsavelId: 'b', prazo: '2026-12-01' }), t({ responsavelId: '', repositorio: true })] }, '2026-12-08');
    expect(p[0]).toMatchObject({ id: 'b', atrasadas: 1, abertas: 1 });
  });
  it('salário-maternidade com advogado de fora', () => {
    expect(chaveOab('MA 12.345')).toBe('MA12345');
    expect(chaveOab('12345', 'ma')).toBe('MA12345');
    const c = cli({ beneficio: 'maternidade' });
    const p = proc({ clienteId: c.id, advogadosDjen: [{ nome: 'Rômulo', oab: 'MA 12345' }, { nome: 'Outro', oab: 'PA 999' }] });
    const p2 = proc({ clienteId: c.id, advogadosDjen: [{ nome: 'Rômulo', oab: 'MA 12345' }] });
    const r = maternidadeComOutroAdvogado({ processos: [p, p2], clientes: [c], usuarios: U, config: { oabs: [] } as any });
    expect(r).toHaveLength(1);
    expect(r[0].advogados).toEqual([{ nome: 'Outro', oab: 'PA 999' }]);
  });
});
