import { describe, expect, it } from 'vitest';
import { diasDeAtraso, passoCobranca, textoAvisoAtraso } from './cobranca';

describe('A20 mensalidade em atraso', () => {
  it('sem atraso: nada', () => {
    expect(passoCobranca(null, '2026-12-01')).toEqual({ dias: 0, aviso: undefined, somenteLeitura: false });
    expect(diasDeAtraso({ atrasoDesde: null }, '2026-12-01')).toBe(0);
  });
  it('avisos nos dias 1, 5 e 9, uma vez cada', () => {
    expect(passoCobranca({ atrasoDesde: '2026-12-01' }, '2026-12-02').aviso).toBe(1);
    expect(passoCobranca({ atrasoDesde: '2026-12-01', avisos: [1] }, '2026-12-03').aviso).toBeUndefined();
    expect(passoCobranca({ atrasoDesde: '2026-12-01', avisos: [1] }, '2026-12-06').aviso).toBe(5);
    // a rotina não rodou no dia 5: avisa no 6 assim mesmo
    expect(passoCobranca({ atrasoDesde: '2026-12-01', avisos: [1] }, '2026-12-07').aviso).toBe(5);
    expect(passoCobranca({ atrasoDesde: '2026-12-01', avisos: [1, 5] }, '2026-12-10').aviso).toBe(9);
  });
  it('só leitura a partir do 11º dia de atraso', () => {
    expect(passoCobranca({ atrasoDesde: '2026-12-01', avisos: [1, 5, 9] }, '2026-12-11').somenteLeitura).toBe(false);
    const p = passoCobranca({ atrasoDesde: '2026-12-01', avisos: [1, 5, 9] }, '2026-12-12');
    expect(p).toMatchObject({ dias: 11, somenteLeitura: true, aviso: undefined });
    expect(textoAvisoAtraso(11).titulo).toContain('só leitura');
    expect(textoAvisoAtraso(5, 'https://fatura').texto).toContain('6 dias');
  });
});
