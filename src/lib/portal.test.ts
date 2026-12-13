import { describe, expect, it } from 'vitest';
import { compromissosDoCliente, marcoDoLembrete, montarPortal, semDadosPessoais, textoDoLembrete } from './portal';

const base = { processos: [{ id: 'p1' }], audiencias: [] as any[], tarefas: [] as any[], compromissos: [] as any[] };
const comp = (x: object) => ({ id: 'k', titulo: 'Perícia às 09:30 — Maria', data: '2026-12-20', origem: 'audiencia', responsavelId: 'u', status: 'pendente', processoId: 'p1', ...x });

describe('datas do cliente', () => {
  it('lê a agenda automática e junta a mesma data de lugares diferentes', () => {
    const r = compromissosDoCliente({ ...base, tarefas: [{ id: 't', tipo: 'pericia', coluna: 'afazer', prazo: '2026-12-20', processoId: 'p1', local: 'Fórum' }], compromissos: [comp({})] }, '2026-12-13');
    expect(r).toEqual([{ tipo: 'Perícia', data: '2026-12-20', hora: '09:30', local: 'Fórum', processoId: 'p1', chave: 'p1|Perícia|2026-12-20|09:30' }]);
  });
  it('não mostra prazo do escritório, data passada, concluído nem processo de outro cliente', () => {
    const compromissos = [comp({ origem: 'inss', titulo: 'Cumprir exigência do INSS — Maria' }), comp({ data: '2026-12-01' }), comp({ status: 'concluido' }), comp({ processoId: 'outro' }), comp({ origem: 'judicial', titulo: 'Prazo 5d' })];
    expect(compromissosDoCliente({ ...base, compromissos }, '2026-12-13')).toEqual([]);
  });
  it('confirmação vale só para a data e a hora confirmadas', () => {
    const c: any = { id: 'c', nome: 'Maria Silva' }, p: any = { id: 'p1', clienteId: 'c', numero: '1', tipo: 'JEF', assunto: '', etapas: [], avisosCliente: [{ id: 'a', em: '2026-12-10', texto: 'Oi', por: 'Dra. Ana' }] };
    const ver = (titulo: string) => montarPortal(c, { ...base, processos: [p], compromissos: [comp({ titulo })], envios: [], confirmacoes: { 'p1|Perícia|2026-12-20|09:30': 'x' } }, '2026-12-13');
    expect(ver('Perícia às 09:30 — M').compromissos[0].confirmado).toBe(true);
    expect(ver('Perícia às 14:00 — M').compromissos[0].confirmado).toBe(false);
    // Quem da equipe escreveu não vai para o cliente
    expect(ver('Perícia').processos[0].avisos).toEqual([{ em: '2026-12-10', texto: 'Oi' }]);
  });
});

it('lembrete: 2 dias antes, na véspera e no dia', () => {
  expect(['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-12'].map((d) => marcoDoLembrete(d, '2026-12-13'))).toEqual(['dia', 'antes', 'antes', null, null]);
  const t = textoDoLembrete({ nome: 'Maria Silva', escritorio: 'X', compromisso: { tipo: 'Perícia', data: '2026-12-14', hora: '09:30' }, hoje: '2026-12-13', link: 'L' });
  expect(t).toMatch(/Maria![\s\S]*perícia é amanhã[\s\S]*14\/12\/2026[\s\S]*09:30[\s\S]*laudos[\s\S]*L$/);
});

it('tira dados pessoais antes da IA e mantém o conteúdo', () => {
  const t = semDadosPessoais('AUTOR: JOSÉ DE SOUSA LIMA ADVOGADO do(a) AUTOR: ANA COSTA - OAB/PA 12345. RÉU: INSS. Intime-se MARIA DAS GRACAS para perícia em 20/12/2026 às 09:30. CPF 529.982.247-25, (91) 99111-0001, a@b.com.br', ['Maria das Graças']);
  expect(t).not.toMatch(/JOS|SOUSA|ANA|COSTA|GRACAS|12345|529|99111|@/);
  expect(t).toContain('para perícia em 20/12/2026 às 09:30');
});
