import { afterEach, beforeEach, vi } from 'vitest';
import { configCrmPublica, salvarConfigCrm, sessaoCrm } from './integracoes/crm';
import type { Sessao } from './auth';
import { CONTEXTO, cifrar, decifrar, estaCifrado } from './segredos';

const ESC = '11111111-2222-3333-4444-555555555555';
const sessao: Sessao = { id: 'u1', nome: 'Ana', email: 'Fulano@Escritorio.com', papel: 'advogado', escritorioId: ESC, token: 't', escritorio: { plano: 'general', situacao: 'ativo' } };
const resposta = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
const CHAVE = 'chave-de-teste-com-mais-de-32-caracteres-aqui';
// O token fica cifrado no banco, amarrado ao escritório
let linhaCrm: { url: string; api_url: string; caminho_sso: string; token: string };

let chamadas: { url: string; init: RequestInit }[];
const simular = (...respostas: Response[]) => vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => { chamadas.push({ url, init }); return respostas.shift()!; }));

beforeEach(() => {
  process.env.SUPABASE_URL = 'https://banco.supabase.co';
  process.env.SUPABASE_SECRET_KEY = 'sb_secret_teste';
  process.env.SPARTACUS_CHAVE_SEGREDOS = CHAVE;
  linhaCrm = { url: 'https://crm.escritorio.com.br', api_url: 'https://api-crm.escritorio.com.br', caminho_sso: '/api/v1/sso/spartacus', token: cifrar('segredo', CONTEXTO.crm(ESC)) };
  chamadas = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.SUPABASE_URL; delete process.env.SUPABASE_SECRET_KEY; delete process.env.SPARTACUS_CHAVE_SEGREDOS;
});

describe('CRM por escritório', () => {
  it('sem CRM cadastrado avisa que o administrador configura em Integrações', async () => {
    simular(resposta(200, []));
    await expect(sessaoCrm(sessao)).rejects.toThrow(/Integrações/);
    expect(chamadas[0].url).toContain(`integracoes_crm?select=url,api_url,caminho_sso,token&escritorio_id=eq.${ESC}`);
  });

  it('usa a instância e o token do próprio escritório', async () => {
    simular(resposta(200, [linhaCrm]), resposta(200, { access_token: 'tok', expires_in: 3600 }));
    const r = await sessaoCrm(sessao);
    expect(r.url).toBe('https://crm.escritorio.com.br');
    expect(r.token).toBe('tok');
    expect(chamadas[1].url).toBe('https://api-crm.escritorio.com.br/api/v1/sso/spartacus');
    expect((chamadas[1].init.headers as Record<string, string>)['X-Spartacus-Token']).toBe('segredo');
    expect(JSON.parse(String(chamadas[1].init.body))).toEqual({ email: 'fulano@escritorio.com' });
  });

  it('explica quando o usuário não existe no CRM', async () => {
    simular(resposta(200, [linhaCrm]), resposta(404, { erro: 'usuario_nao_cadastrado_no_crm' }));
    await expect(sessaoCrm(sessao)).rejects.toThrow(/não está cadastrado no CRM/);
  });

  it('a tela vê a configuração, mas nunca o token', async () => {
    simular(resposta(200, [linhaCrm]));
    const c = await configCrmPublica(sessao);
    expect(c).toEqual({ url: linhaCrm.url, apiUrl: linhaCrm.api_url, caminhoSso: linhaCrm.caminho_sso, temToken: true });
    expect(JSON.stringify(c)).not.toContain('segredo');
    expect(JSON.stringify(c)).not.toContain('spc1');
  });

  it('salvar com token em branco mantém o token atual e grava só no escritório da sessão', async () => {
    simular(resposta(200, [linhaCrm]), resposta(201, null));
    await salvarConfigCrm(sessao, { url: 'https://novo-crm.com.br/', apiUrl: 'https://api.novo-crm.com.br', token: '' });
    const gravado = JSON.parse(String(chamadas[1].init.body))[0];
    expect(gravado).toMatchObject({ escritorio_id: ESC, url: 'https://novo-crm.com.br' });
    expect(estaCifrado(gravado.token)).toBe(true);
    expect(decifrar(gravado.token, CONTEXTO.crm(ESC)).texto).toBe('segredo');
  });

  it('token novo vai cifrado para o banco e não abre em outro escritório', async () => {
    simular(resposta(201, null));
    await salvarConfigCrm(sessao, { url: 'https://crm.com.br', apiUrl: 'https://api.crm.com.br', token: 'novo-token' });
    const gravado = JSON.parse(String(chamadas[0].init.body))[0];
    expect(gravado.token).not.toContain('novo-token');
    expect(decifrar(gravado.token, CONTEXTO.crm(ESC)).texto).toBe('novo-token');
    expect(() => decifrar(gravado.token, CONTEXTO.crm('99999999-2222-3333-4444-555555555555'))).toThrow(/Não foi possível abrir/);
  });

  it('token antigo em texto puro continua funcionando e é regravado cifrado', async () => {
    simular(resposta(200, [{ ...linhaCrm, token: 'segredo' }]), resposta(200, null), resposta(200, { access_token: 'tok' }));
    const r = await sessaoCrm(sessao);
    expect(r.token).toBe('tok');
    expect(chamadas[1].init.method).toBe('PATCH');
    expect(decifrar(JSON.parse(String(chamadas[1].init.body)).token, CONTEXTO.crm(ESC)).texto).toBe('segredo');
    expect((chamadas[2].init.headers as Record<string, string>)['X-Spartacus-Token']).toBe('segredo');
  });

  it('sem a chave mestra, não grava token', async () => {
    delete process.env.SPARTACUS_CHAVE_SEGREDOS;
    simular(resposta(201, null));
    await expect(salvarConfigCrm(sessao, { url: 'https://crm.com.br', apiUrl: 'https://api.crm.com.br', token: 'x' })).rejects.toThrow(/SPARTACUS_CHAVE_SEGREDOS/);
    expect(chamadas).toHaveLength(0);
  });

  it('recusa endereço sem https e falta da chave secreta', async () => {
    simular(resposta(200, []));
    await expect(salvarConfigCrm(sessao, { url: 'http://crm.com', apiUrl: 'https://api.com', token: 'x' })).rejects.toThrow(/https/);
    delete process.env.SUPABASE_SECRET_KEY;
    await expect(sessaoCrm(sessao)).rejects.toThrow(/SUPABASE_SECRET_KEY/);
  });
});
