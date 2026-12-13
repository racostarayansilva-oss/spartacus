import { describe, expect, it } from 'vitest';
import { juntarFala, mensagemErroVoz } from './voz';

const fala = (...t: string[]) => t.map((transcript) => ({ isFinal: true, 0: { transcript } }));

describe('voz', () => {
  it('começa com maiúscula quando o campo está vazio', () => {
    expect(juntarFala('', fala('qual o prazo', ' da apelação'))).toBe('Qual o prazo da apelação');
  });
  it('continua o que já estava escrito, com um espaço só', () => {
    expect(juntarFala('Sobre o BPC, ', fala('qual a renda'))).toBe('Sobre o BPC, qual a renda');
  });
  it('sem fala, não mexe no texto', () => {
    expect(juntarFala('Oi ', fala('', ' '))).toBe('Oi ');
    expect(juntarFala('Oi', [])).toBe('Oi');
  });
  it('explica o erro em português', () => {
    expect(mensagemErroVoz('not-allowed')).toContain('bloqueado');
    expect(mensagemErroVoz('outro')).toContain('Tente de novo');
  });
});
