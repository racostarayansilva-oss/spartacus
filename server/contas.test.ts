import { afterEach, beforeEach, vi } from 'vitest';
import { criarConta } from './contas';
import type { Sessao } from './auth';

const admin: Sessao = { id: 'a', nome: 'Ana', papel: 'advogado', escritorioId: 'esc-1', token: 'token-da-ana', escritorio: { plano: 'recruta', situacao: 'ativo' } };
const resposta = (status: number, corpo: unknown = {}) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

describe('contas da equipe', () => {
  let chamadas: { url: string; init: RequestInit }[];
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://exemplo.supabase.co';
    process.env.SUPABASE_ANON_KEY = 'publica';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_teste';
    chamadas = [];
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.SUPABASE_URL; delete process.env.SUPABASE_ANON_KEY; delete process.env.SUPABASE_SECRET_KEY;
  });
  const simular = (...respostas: Response[]) => vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => { chamadas.push({ url, init }); return respostas.shift()!; }));

  it('libera no escritório do administrador, com o token dele, e cria o login com a chave secreta', async () => {
    simular(resposta(201), resposta(200, { id: 'novo' }));
    const r = await criarConta(admin, { email: ' Bia@Exemplo.com ', nome: 'Bia', papel: 'equipe', senha: 'provisoria1' });
    expect(r).toEqual({ liberado: true, loginCriado: true, jaTinhaLogin: false });
    expect(chamadas[0].url).toContain('/rest/v1/acessos_autorizados');
    expect((chamadas[0].init.headers as any).Authorization).toBe('Bearer token-da-ana');
    expect(JSON.parse(String(chamadas[0].init.body))).toEqual({ escritorio_id: 'esc-1', email: 'bia@exemplo.com', nome: 'Bia', papel: 'equipe' });
    expect(chamadas[1].url).toBe('https://exemplo.supabase.co/auth/v1/admin/users');
    expect((chamadas[1].init.headers as any).apikey).toBe('sb_secret_teste');
    expect(JSON.parse(String(chamadas[1].init.body))).toMatchObject({ email: 'bia@exemplo.com', email_confirm: true, user_metadata: { trocar_senha: true } });
  });

  it('sem senha, só libera o e-mail (primeiro acesso)', async () => {
    simular(resposta(201));
    expect(await criarConta(admin, { email: 'c@x.com', nome: 'C', papel: 'cliente' })).toEqual({ liberado: true, loginCriado: false, jaTinhaLogin: false });
    expect(chamadas).toHaveLength(1);
  });

  it('mostra a mensagem do banco quando o plano não tem vaga', async () => {
    simular(resposta(400, { message: 'O plano Recruta permite até 3 usuários. Fale com a equipe Spartacus para mudar de plano.' }));
    await expect(criarConta(admin, { email: 'd@x.com', nome: 'D', papel: 'equipe', senha: 'provisoria1' })).rejects.toThrow(/permite até 3 usuários/);
    expect(chamadas).toHaveLength(1); // não tenta criar o login
  });

  it('e-mail que já tem login só é ligado ao escritório', async () => {
    simular(resposta(201), resposta(422, { msg: 'A user with this email address has already been registered' }));
    expect(await criarConta(admin, { email: 'e@x.com', nome: 'E', papel: 'equipe', senha: 'provisoria1' })).toEqual({ liberado: true, loginCriado: false, jaTinhaLogin: true });
  });

  it('confere os dados antes de chamar o banco', async () => {
    simular();
    await expect(criarConta(admin, { email: 'sem-arroba', nome: 'X' })).rejects.toThrow(/E-mail inválido/);
    await expect(criarConta(admin, { email: 'a@b.com', nome: 'X', papel: 'dono' })).rejects.toThrow(/Papel inválido/);
    await expect(criarConta(admin, { email: 'a@b.com', nome: 'X', senha: '123' })).rejects.toThrow(/8 caracteres/);
    delete process.env.SUPABASE_SECRET_KEY;
    await expect(criarConta(admin, { email: 'a@b.com', nome: 'X', senha: 'provisoria1' })).rejects.toThrow(/SUPABASE_SECRET_KEY/);
    expect(chamadas).toHaveLength(0);
  });
});
