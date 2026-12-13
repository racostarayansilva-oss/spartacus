import { describe, expect, it } from 'vitest';
import { blocos, trechos } from './marcacao';

const junto = (t: { t: string }[]) => t.map((x) => x.t).join('');

describe('marcação da resposta da IA', () => {
  it('título, parágrafo, lista e tabela, sem sobrar símbolo na tela', () => {
    const b = blocos('# Provas\n\nTexto com **negrito** e *itálico*.\n\n- **Regra:** vale\n  - sub\n\n1. um\n2) dois\n\n---\n\n| Prova | Força |\n|---|:--:|\n| Autodeclaração | **alta** |\n\n> nota');
    expect(b.map((x) => x.tipo)).toEqual(['titulo', 'paragrafo', 'lista', 'divisor', 'tabela', 'citacao']);
    expect(JSON.stringify(b)).not.toMatch(/\*\*|#|\|/);
    const lista = b[2] as Extract<(typeof b)[0], { tipo: 'lista' }>;
    expect(lista.itens.map((i) => [i.marca, i.nivel, junto(i.trechos)])).toEqual([['•', 0, 'Regra: vale'], ['•', 1, 'sub'], ['1.', 0, 'um'], ['2.', 0, 'dois']]);
  });
  it('asterisco, sublinhado e barra comuns ficam como estão', () => {
    for (const t of ['2 * 3 * 4', 'arquivo_do_cliente_final', 'CPF 000.***.***-00', 'ação/recurso | outro']) expect(junto(trechos(t))).toBe(t);
    expect(blocos('a | b')[0].tipo).toBe('paragrafo');
  });
  it('HTML vindo da IA é só texto; vazio não quebra', () => {
    expect(blocos('<b onclick="x">oi</b>')).toEqual([{ tipo: 'paragrafo', trechos: [{ t: '<b onclick="x">oi</b>' }] }]);
    expect(blocos('')).toEqual([]);
  });
});
