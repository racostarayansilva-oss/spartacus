import { afterEach, beforeEach } from 'vitest';
import { CONTEXTO, cifrar, decifrar, estaCifrado, podeGuardarSegredos } from './segredos';

const ESC = '11111111-2222-3333-4444-555555555555';
const CHAVE = 'chave-de-teste-com-mais-de-32-caracteres-aqui';
const OUTRA = 'outra-chave-de-teste-com-mais-de-32-caracteres';

beforeEach(() => { process.env.SPARTACUS_CHAVE_SEGREDOS = CHAVE; });
afterEach(() => { delete process.env.SPARTACUS_CHAVE_SEGREDOS; delete process.env.SPARTACUS_CHAVE_SEGREDOS_ANTIGA; });

describe('Segredos cifrados (AES-256-GCM)', () => {
  it('cifra e abre no mesmo contexto; o texto puro não aparece no valor guardado', () => {
    const c = cifrar('Senha@gov.br 123', CONTEXTO.senha(ESC, 'abc'));
    expect(estaCifrado(c)).toBe(true);
    expect(c).not.toContain('Senha');
    expect(decifrar(c, CONTEXTO.senha(ESC, 'abc'))).toEqual({ texto: 'Senha@gov.br 123', precisaRegravar: false });
  });

  it('cada cifragem sai diferente (IV aleatório)', () => {
    expect(cifrar('x', 'c')).not.toBe(cifrar('x', 'c'));
  });

  it('valor copiado para outro registro ou outro escritório não abre', () => {
    const c = cifrar('segredo', CONTEXTO.senha(ESC, 'abc'));
    expect(() => decifrar(c, CONTEXTO.senha(ESC, 'outra'))).toThrow(/Não foi possível abrir/);
    expect(() => decifrar(c, CONTEXTO.senha('99999999-2222-3333-4444-555555555555', 'abc'))).toThrow(/Não foi possível abrir/);
  });

  it('valor adulterado não abre', () => {
    const [p, iv, tag, dados] = cifrar('segredo', 'c').split(':');
    const mexido = Buffer.from(dados, 'base64'); mexido[0] ^= 1;
    expect(() => decifrar([p, iv, tag, mexido.toString('base64')].join(':'), 'c')).toThrow();
  });

  it('texto puro antigo volta como está e pede regravação', () => {
    expect(decifrar('minhasenha', 'c')).toEqual({ texto: 'minhasenha', precisaRegravar: true });
  });

  it('troca de chave: abre com a antiga e pede regravação', () => {
    const c = cifrar('segredo', 'c');
    process.env.SPARTACUS_CHAVE_SEGREDOS = OUTRA;
    expect(() => decifrar(c, 'c')).toThrow();
    process.env.SPARTACUS_CHAVE_SEGREDOS_ANTIGA = CHAVE;
    expect(decifrar(c, 'c')).toEqual({ texto: 'segredo', precisaRegravar: true });
    expect(decifrar(cifrar('novo', 'c'), 'c')).toEqual({ texto: 'novo', precisaRegravar: false });
  });

  it('sem chave mestra (ou chave curta) não cifra', () => {
    delete process.env.SPARTACUS_CHAVE_SEGREDOS;
    expect(podeGuardarSegredos()).toBe(false);
    expect(() => cifrar('x', 'c')).toThrow(/SPARTACUS_CHAVE_SEGREDOS/);
    process.env.SPARTACUS_CHAVE_SEGREDOS = 'curta';
    expect(podeGuardarSegredos()).toBe(false);
  });
});
