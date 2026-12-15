import { afterEach, beforeEach, vi } from 'vitest';
import { cifrarSenha, revelarSenha } from './senhas';
import { CONTEXTO, cifrar, decifrar } from './segredos';
import type { Sessao } from './auth';

const ESC = '11111111-2222-3333-4444-555555555555';
const sessao: Sessao = { id: 'u1', nome: 'Ana', papel: 'advogado', escritorioId: ESC, token: 'tok-ana', escritorio: { plano: 'general', situacao: 'ativo' } };
const resposta = (corpo: unknown) => new Response(JSON.stringify(corpo), { status: 200 });
let chamadas: { url: string; init: RequestInit }[];
const simular = (...r: Response[]) => vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => { chamadas.push({ url, init }); return r.shift()!; }));

beforeEach(() => {
  process.env.SUPABASE_URL = 'https://banco.supabase.co';
  process.env.SUPABASE_ANON_KEY = 'anon';
  process.env.SPARTACUS_CHAVE_SEGREDOS = 'chave-de-teste-com-mais-de-32-caracteres-aqui';
  chamadas = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SPARTACUS_CHAVE_SEGREDOS', 'SPARTACUS_CHAVE_SEGREDOS_ANTIGA']) delete process.env[k];
});

describe('Diretório de senhas cifrado', () => {
  it('cifra amarrado ao escritório da sessão e ao registro', () => {
    const { senha } = cifrarSenha(sessao, { id: 'abc123', senha: 'Gov@2026' });
    expect(senha).not.toContain('Gov@2026');
    expect(decifrar(senha, CONTEXTO.senha(ESC, 'abc123')).texto).toBe('Gov@2026');
  });

  it('recusa sem login na nuvem, id estranho, senha vazia ou já cifrada', () => {
    expect(() => cifrarSenha(null, { id: 'a', senha: 'x' })).toThrow(/nuvem/);
    expect(() => cifrarSenha(sessao, { id: '../x', senha: 'x' })).toThrow(/inválido/);
    expect(() => cifrarSenha(sessao, { id: 'a', senha: '' })).toThrow(/vazia/);
    expect(() => cifrarSenha(sessao, { id: 'a', senha: cifrar('x', 'c') })).toThrow(/já está cifrada/);
  });

  it('revelar lê o registro com o login da pessoa (as regras do banco decidem) e abre', async () => {
    simular(resposta([{ dados: { senha: cifrar('Gov@2026', CONTEXTO.senha(ESC, 'abc123')) } }]));
    expect(await revelarSenha(sessao, { id: 'abc123' })).toEqual({ senha: 'Gov@2026' });
    expect(chamadas[0].url).toBe('https://banco.supabase.co/rest/v1/senhas?select=dados&id=eq.abc123');
    expect((chamadas[0].init.headers as Record<string, string>).Authorization).toBe('Bearer tok-ana');
  });

  it('registro que o banco não devolve (outro escritório ou sem permissão) dá 404', async () => {
    simular(resposta([]));
    await expect(revelarSenha(sessao, { id: 'abc123' })).rejects.toThrow(/não encontrada/);
  });

  it('senha antiga em texto puro é devolvida com o valor cifrado para regravar', async () => {
    simular(resposta([{ dados: { senha: 'antiga123' } }]));
    const r = await revelarSenha(sessao, { id: 'abc123' });
    expect(r.senha).toBe('antiga123');
    expect(decifrar(r.regravar!, CONTEXTO.senha(ESC, 'abc123')).texto).toBe('antiga123');
  });
});
