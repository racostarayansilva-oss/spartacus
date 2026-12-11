// Contas da equipe criadas pelo administrador do escritório, pela tela Configurações → Equipe e acessos.
// 1) Libera o e-mail no escritório (acessos_autorizados), com o token do próprio administrador: as regras do
//    banco garantem que ele só libera no escritório dele e conferem o limite de usuários do plano.
// 2) Se veio senha provisória, cria o login no Supabase Auth com a chave SECRETA (SUPABASE_SECRET_KEY, só no
//    servidor). O gatilho do banco liga o login ao escritório; no primeiro acesso a pessoa troca a senha.
import { ErroApi, env } from './http.js';
import { Sessao, supabaseConfigurado } from './auth.js';

const PAPEIS = ['advogado', 'equipe', 'cliente'] as const;
type PapelConta = (typeof PAPEIS)[number];

export const criacaoDeContaConfigurada = () => !!(supabaseConfigurado() && env('SUPABASE_SECRET_KEY'));

function cabecalhosSecretos(): Record<string, string> {
  const k = env('SUPABASE_SECRET_KEY');
  // Chave nova (sb_secret_…) vai só em apikey; a antiga (JWT service_role) também no Authorization.
  return { apikey: k, ...(k.split('.').length === 3 ? { Authorization: `Bearer ${k}` } : {}), 'Content-Type': 'application/json' };
}

/** Mensagem de erro do PostgREST/Auth em português legível (ex.: limite de usuários do plano). */
async function mensagemDe(r: Response): Promise<string> {
  const corpo: any = await r.json().catch(() => null);
  return String(corpo?.message || corpo?.msg || corpo?.error_description || corpo?.error || `Erro ${r.status}`);
}

export interface PedidoConta { email?: string; nome?: string; papel?: string; senha?: string }

export async function criarConta(sessao: Sessao | null, p: PedidoConta): Promise<{ liberado: true; loginCriado: boolean; jaTinhaLogin: boolean }> {
  if (!sessao) throw new ErroApi(503, 'Criação de contas exige o login do Spartacus (Supabase).');
  const cfg = supabaseConfigurado()!;
  const email = String(p.email || '').trim().toLowerCase();
  const nome = String(p.nome || '').trim();
  const papel = String(p.papel || 'equipe') as PapelConta;
  const senha = String(p.senha || '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new ErroApi(400, 'E-mail inválido.');
  if (!nome) throw new ErroApi(400, 'Informe o nome.');
  if (!PAPEIS.includes(papel)) throw new ErroApi(400, 'Papel inválido.');
  if (senha && senha.length < 8) throw new ErroApi(400, 'A senha provisória precisa de pelo menos 8 caracteres.');
  if (senha && !criacaoDeContaConfigurada()) {
    throw new ErroApi(503, 'Para criar a conta com senha pela tela, cadastre SUPABASE_SECRET_KEY nas variáveis do servidor (sem o prefixo VITE_). Sem senha, o e-mail fica liberado para o primeiro acesso.');
  }

  // 1) Liberação no escritório do administrador (regras do banco + limite do plano)
  const r1 = await fetch(`${cfg.url}/rest/v1/acessos_autorizados?on_conflict=escritorio_id,email`, {
    method: 'POST',
    headers: { apikey: cfg.chave, Authorization: `Bearer ${sessao.token}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ escritorio_id: sessao.escritorioId, email, nome, papel }),
  });
  if (!r1.ok) throw new ErroApi(r1.status === 401 || r1.status === 403 ? 403 : 400, await mensagemDe(r1));

  if (!senha) return { liberado: true, loginCriado: false, jaTinhaLogin: false };

  // 2) Login com senha provisória, já confirmado (sem depender do e-mail de confirmação)
  const r2 = await fetch(`${cfg.url}/auth/v1/admin/users`, {
    method: 'POST',
    headers: cabecalhosSecretos(),
    // app_metadata.escritorio_id: o banco (novo_perfil) liga o login só à autorização deste escritório
    body: JSON.stringify({ email, password: senha, email_confirm: true, user_metadata: { nome, trocar_senha: true }, app_metadata: { escritorio_id: sessao.escritorioId } }),
  });
  if (r2.ok) return { liberado: true, loginCriado: true, jaTinhaLogin: false };
  const msg = await mensagemDe(r2);
  if (r2.status === 422 || /already|registered|exists/i.test(msg)) return { liberado: true, loginCriado: false, jaTinhaLogin: true };
  throw new ErroApi(502, `O e-mail foi liberado, mas o login não foi criado: ${msg}`);
}
