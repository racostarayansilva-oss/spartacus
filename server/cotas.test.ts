import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Sessao } from './auth';
import { comCota, usoDoMes } from './cotas';
import { ErroApi } from './http';
import { oabDoEscritorio } from './oab';
import { atender } from './rotas';

const ESC = '11111111-1111-1111-1111-111111111111';
const sessao = (plano: string): Sessao => ({ id: 'u1', nome: 'Ana', papel: 'advogado', escritorioId: ESC, escritorio: { plano, situacao: 'ativo' }, token: 't' });

/** Banco de mentira: conta o uso como a função reservar_uso. */
let usado = 0;
let chamadas: { metodo: string; url: string; corpo: any }[] = [];
let banco: (url: string, metodo: string, corpo: any) => unknown;

beforeEach(() => {
  usado = 0; chamadas = [];
  banco = (url, metodo, corpo) => {
    if (url.includes('rpc/reservar_uso')) return usado >= corpo.p_limite ? { id: null, usado } : { id: 'uso-1', usado: ++usado };
    if (url.includes('rpc/uso_do_mes')) return { ia: usado };
    if (url.includes('uso_api') && metodo === 'DELETE') { usado--; return null; }
    if (url.includes('/auth/v1/user')) return { id: 'u1', email: 'ana@x.com' };
    if (url.includes('/perfis')) return [{ nome: 'Ana', papel: 'advogado', escritorio_id: ESC }];
    if (url.includes('/escritorios')) return [{ plano: 'gladiador', situacao: 'ativo', modulos_desligados: [] }];
    if (url.includes('/config')) return [{ dados: { oabs: [{ numero: '12.345', uf: 'MA' }, { numero: '30733A', uf: 'PA' }, { numero: '', uf: '' }] } }];
    if (url.includes('comunicaapi')) return { count: 0, items: [] };
    throw new Error('não esperado: ' + url);
  };
  vi.stubEnv('VITE_SUPABASE_URL', 'https://exemplo.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_teste');
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
    const corpo = init.body ? JSON.parse(init.body) : undefined;
    chamadas.push({ metodo: init.method || 'GET', url: String(url), corpo });
    const r = banco(String(url), init.method || 'GET', corpo);
    return new Response(r === null ? '' : JSON.stringify(r), { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('cotas mensais', () => {
  it('reserva com a cota do plano e devolve o resultado', async () => {
    expect(await comCota(sessao('general'), 'ia', 'resumo', async () => 'ok')).toBe('ok');
    expect(chamadas[0].corpo).toMatchObject({ p_escritorio: ESC, p_recurso: 'ia', p_limite: 300 });
    expect(usado).toBe(1);
  });
  it('cota atingida: 429 com o número, sem chamar a IA', async () => {
    usado = 100;
    const ia = vi.fn();
    await expect(comCota(sessao('gladiador'), 'ia', 'resumo', ia)).rejects.toMatchObject({ status: 429, message: expect.stringContaining('100 de 100') });
    expect(ia).not.toHaveBeenCalled();
  });
  it('falha devolve a unidade; CPF não encontrado conta', async () => {
    await expect(comCota(sessao('general'), 'cpf', 'cpf', async () => { throw new ErroApi(502, 'fora'); }, (e) => e.status === 404)).rejects.toThrow('fora');
    expect(usado).toBe(0);
    await expect(comCota(sessao('general'), 'cpf', 'cpf', async () => { throw new ErroApi(404, 'não achou'); }, (e) => e.status === 404)).rejects.toThrow('não achou');
    expect(usado).toBe(1);
  });
  it('sem conseguir conferir a cota, não gasta', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    banco = () => { throw new Error('banco fora'); };
    const ia = vi.fn();
    await expect(comCota(sessao('general'), 'ia', 'resumo', ia)).rejects.toMatchObject({ status: 503 });
    vi.stubEnv('SUPABASE_SECRET_KEY', '');
    await expect(comCota(sessao('general'), 'ia', 'resumo', ia)).rejects.toMatchObject({ status: 503 });
    expect(ia).not.toHaveBeenCalled();
  });
  it('modo local (sem login) não tem cota', async () => {
    expect(await comCota(null, 'ia', 'resumo', async () => 1)).toBe(1);
    expect(await usoDoMes(null)).toBeNull();
    expect(chamadas).toHaveLength(0);
  });
  it('uso do mês traz usado e limite', async () => {
    usado = 7;
    expect(await usoDoMes(sessao('imperador'))).toEqual({ ia: { usado: 7, limite: 1000 }, cpf: { usado: 0, limite: 200 } });
  });
});

describe('trava de OAB no DJEN', () => {
  it('aceita a do escritório em qualquer formato e usa a do cadastro', async () => {
    expect(await oabDoEscritorio(sessao('recruta'), '012345', 'ma')).toEqual({ numero: '12.345', uf: 'MA' });
    expect(await oabDoEscritorio(sessao('recruta'), '30733a', 'PA')).toMatchObject({ numero: '30733A' });
  });
  it('recusa OAB de fora, outra UF e pedido vazio', async () => {
    const s = sessao('recruta');
    await expect(oabDoEscritorio(s, '99999', 'MA')).rejects.toMatchObject({ status: 403, message: expect.not.stringContaining('limite') });
    await expect(oabDoEscritorio(s, '12345', 'SP')).rejects.toMatchObject({ status: 403 });
    await expect(oabDoEscritorio(s, '', '')).rejects.toMatchObject({ status: 400 });
    await expect(oabDoEscritorio(s, 'MA 12345', '')).rejects.toMatchObject({ status: 400 });
  });
  it('as duas rotas conferem antes de ir ao DJEN', async () => {
    const pedir = (caminho: string, oab: string) => atender({ metodo: 'GET', caminho, corpo: null, autorizacao: 'Bearer tok', query: { oab, uf: 'MA', inicio: '2026-12-01', fim: '2026-12-02' } });
    for (const c of ['publicacoes', 'publicacoes/pagina']) expect((await pedir(c, '99999')).status).toBe(403);
    expect(chamadas.some((x) => x.url.includes('comunicaapi'))).toBe(false);
    for (const c of ['publicacoes', 'publicacoes/pagina']) expect((await pedir(c, '12345')).status).toBe(200);
    expect(chamadas.filter((x) => x.url.includes('numeroOab=12345')).length).toBe(2);
  });
});
