// CRM (Evo CRM) por escritório: cada escritório tem a própria instância, configurada pelo administrador em
// Integrações. O token de SSO fica na tabela integracoes_crm, que só o servidor lê (chave SECRETA); nem a equipe
// do escritório consegue ler o token pelo app. A ponte troca a sessão do Spartacus por um token do CRM.
// O token fica cifrado (server/segredos.ts), amarrado ao escritório; token antigo em texto puro é regravado cifrado
// na primeira leitura depois que SPARTACUS_CHAVE_SEGREDOS for definida.
import { ErroApi, env } from '../http.js';
import { CONTEXTO, cifrar, decifrar, podeGuardarSegredos } from '../segredos.js';
import type { Sessao } from '../auth.js';
import { bancoMonitorConfigurado, rest } from '../monitor/banco.js';

export const CAMINHO_SSO_PADRAO = '/api/v1/sso/spartacus';

export interface ConfigCrm { url: string; apiUrl: string; caminhoSso: string; token: string }
/** O que a tela pode ver: tudo menos o token. */
export interface ConfigCrmPublica { url: string; apiUrl: string; caminhoSso: string; temToken: boolean }

const uuid = /^[0-9a-f-]{36}$/i;
function escritorioDa(sessao: Sessao | null): string {
  if (!sessao?.escritorioId || !uuid.test(sessao.escritorioId)) throw new ErroApi(400, 'Login sem escritório.');
  if (!bancoMonitorConfigurado()) throw new ErroApi(503, 'Para usar o CRM por escritório, cadastre SUPABASE_SECRET_KEY nas variáveis do servidor (sem o prefixo VITE_).');
  return sessao.escritorioId;
}

function urlHttps(v: unknown, rotulo: string): string {
  const s = String(v || '').trim().replace(/\/+$/, '');
  let u: URL;
  try { u = new URL(s); } catch { throw new ErroApi(400, `${rotulo}: endereço inválido.`); }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))) throw new ErroApi(400, `${rotulo}: use https://`);
  return s;
}

export async function lerConfigCrm(eid: string): Promise<ConfigCrm | null> {
  const l = await rest(`integracoes_crm?select=url,api_url,caminho_sso,token&escritorio_id=eq.${eid}`);
  const c = l?.[0];
  if (!c) return null;
  let token = '';
  if (c.token) {
    const aberto = decifrar(c.token, CONTEXTO.crm(eid));
    token = aberto.texto;
    if (aberto.precisaRegravar && podeGuardarSegredos()) {
      try {
        await rest(`integracoes_crm?escritorio_id=eq.${eid}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ token: cifrar(token, CONTEXTO.crm(eid)) }),
        });
      } catch (e) {
        console.error('[crm] não foi possível regravar o token cifrado', (e as Error)?.message);
      }
    }
  }
  return { url: c.url, apiUrl: c.api_url, caminhoSso: c.caminho_sso || CAMINHO_SSO_PADRAO, token };
}

export async function configCrmPublica(sessao: Sessao | null): Promise<ConfigCrmPublica | null> {
  // Não abre o token: a tela só precisa saber se há um (e um token ilegível não impede trocar por outro)
  const c = (await rest(`integracoes_crm?select=url,api_url,caminho_sso,token&escritorio_id=eq.${escritorioDa(sessao)}`))?.[0];
  return c ? { url: c.url, apiUrl: c.api_url, caminhoSso: c.caminho_sso || CAMINHO_SSO_PADRAO, temToken: !!c.token } : null;
}

/** Administrador grava a instância do escritório. Token em branco mantém o atual. */
export async function salvarConfigCrm(sessao: Sessao | null, corpo: any): Promise<ConfigCrmPublica> {
  const eid = escritorioDa(sessao);
  const url = urlHttps(corpo?.url, 'Endereço do CRM');
  const apiUrl = urlHttps(corpo?.apiUrl, 'Endereço da API do CRM');
  const caminhoSso = String(corpo?.caminhoSso || CAMINHO_SSO_PADRAO).trim();
  if (!/^\/[\w\-/.]*$/.test(caminhoSso)) throw new ErroApi(400, 'Caminho do SSO inválido (ex.: /api/v1/sso/spartacus).');
  const novoToken = String(corpo?.token || '').trim();
  const token = novoToken || (await lerConfigCrm(eid))?.token || '';
  if (!token) throw new ErroApi(400, 'Informe o token de SSO do CRM.');
  await rest('integracoes_crm?on_conflict=escritorio_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify([{ escritorio_id: eid, url, api_url: apiUrl, caminho_sso: caminhoSso, token: cifrar(token, CONTEXTO.crm(eid)), atualizado_em: new Date().toISOString(), atualizado_por: sessao!.id }]),
  });
  return { url, apiUrl, caminhoSso, temToken: true };
}

export async function removerConfigCrm(sessao: Sessao | null): Promise<{ removido: true }> {
  const eid = escritorioDa(sessao);
  await rest(`integracoes_crm?escritorio_id=eq.${eid}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  return { removido: true };
}

/** Token do CRM para a pessoa logada, na instância do escritório dela. */
export async function sessaoCrm(sessao: Sessao | null): Promise<{ url: string; token: string; expiraEm: number }> {
  if (!sessao) throw new ErroApi(503, 'O CRM exige login do Spartacus (Supabase).');
  const cfg = await lerConfigCrm(escritorioDa(sessao));
  if (!cfg?.token) throw new ErroApi(503, 'O CRM do escritório ainda não foi configurado. O administrador configura em Integrações.');
  if (!sessao.email) throw new ErroApi(400, 'Sua conta não tem e-mail para entrar no CRM.');

  let r: Response;
  try {
    r = await fetch(`${cfg.apiUrl}${cfg.caminhoSso}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Spartacus-Token': cfg.token },
      body: JSON.stringify({ email: sessao.email.toLowerCase() }),
      signal: AbortSignal.timeout(15_000),
      // Não segue redirecionamento: um CRM malicioso poderia apontar para endereços internos do servidor (SSRF)
      redirect: 'manual',
    });
  } catch {
    throw new ErroApi(504, 'O servidor do CRM não respondeu. Ele pode estar reiniciando; tente de novo em instantes.');
  }
  const corpo: any = await r.json().catch(() => null);
  if (r.status === 404) throw new ErroApi(403, `O e-mail ${sessao.email} não está cadastrado no CRM do escritório. Peça ao administrador para criar seu usuário lá.`);
  if (r.status === 401) throw new ErroApi(502, 'O token de SSO cadastrado em Integrações não confere com o do servidor do CRM.');
  if (!r.ok || !corpo?.access_token) throw new ErroApi(502, `CRM respondeu ${r.status}.`);

  return { url: cfg.url, token: corpo.access_token, expiraEm: Date.now() + (Number(corpo.expires_in) || 28_800) * 1000 };
}

/** Usado no status de Integrações. */
export async function crmConfiguradoNoEscritorio(sessao: Sessao | null): Promise<boolean> {
  if (!sessao?.escritorioId || !bancoMonitorConfigurado() || !env('SUPABASE_SECRET_KEY')) return false;
  try { return !!(await lerConfigCrm(sessao.escritorioId))?.token; } catch { return false; }
}
