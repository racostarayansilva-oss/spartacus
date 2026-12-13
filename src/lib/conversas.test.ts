import { describe, expect, it } from 'vitest';
import { agruparConversas, tituloDaConversa, type Conversa } from './conversas';

const c = (id: string, d: Date): Conversa => ({ id, agente: 'atena', titulo: id, processoId: '', atualizadaEm: d.toISOString() });

describe('histórico das conversas', () => {
  it('o tema é a primeira pergunta', () => {
    expect(tituloDaConversa('  Qual o prazo\n da apelação? ')).toBe('Qual o prazo da apelação?');
  });
  it('tema longo é cortado entre palavras', () => {
    const t = tituloDaConversa('Quais provas reforçam a qualidade de segurada especial num salário-maternidade rural?');
    expect(t).toBe('Quais provas reforçam a qualidade de segurada especial num…');
    expect(tituloDaConversa('a'.repeat(90))).toHaveLength(61);
  });
  it('agrupa por dia e põe a mais recente primeiro', () => {
    const agora = new Date(2026, 11, 13, 10);
    const r = agruparConversas([
      c('velha', new Date(2026, 9, 1)), c('cedo', new Date(2026, 11, 13, 0, 5)), c('ontem', new Date(2026, 11, 12, 23, 59)),
      c('agora', new Date(2026, 11, 13, 9)), c('semana', new Date(2026, 11, 6, 12)),
    ], agora);
    expect(r.map((g) => [g.grupo, g.itens.map((x) => x.id)])).toEqual([
      ['Hoje', ['agora', 'cedo']], ['Ontem', ['ontem']], ['Últimos 7 dias', ['semana']], ['Mais antigas', ['velha']],
    ]);
  });
});
