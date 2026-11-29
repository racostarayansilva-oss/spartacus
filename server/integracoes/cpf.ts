// Consulta por CPF (HydraCPF): nome completo, data de nascimento e sexo do CLIENTE do escritório,
// para conferir e completar o cadastro. Só o CPF de cliente cadastrado (a rota confere antes) e toda
// consulta fica registrada (logs_cpf). A busca por nome da HydraCPF NÃO é usada: permitiria consultar
// quem não é cliente (LGPD, art. 6º, III: só o necessário).
// https://hydracpf.com/docs — GET /v1/cpf/{cpf}, chave no cabeçalho x-api-key.

import { cpfValido, mascararCpf, somenteDigitos } from '../../src/lib/cpf.js';
import { ErroApi, env } from '../http.js';

export interface DadosCpf {
  provedor: 'hydracpf';
  cpf: string;
  nome?: string;
  /** AAAA-MM-DD */
  nascimento?: string;
  sexo?: 'M' | 'F';
  /** Consultas que ainda restam no mês, quando a HydraCPF informa */
  restantesNoMes?: number;
}

export const consultaCpfConfigurada = () => !!env('HYDRA_CPF_CHAVE');

const MENSAGENS: Record<string, [number, string]> = {
  INVALID_API_KEY: [503, 'A chave da HydraCPF é inválida ou expirou. Atualize HYDRA_CPF_CHAVE no servidor.'],
  UNAUTHORIZED: [503, 'A conta da HydraCPF não tem permissão para esta consulta.'],
  RATE_LIMIT_EXCEEDED: [429, 'Limite de consultas da HydraCPF atingido. Tente de novo em 1 minuto (ou aguarde a renovação do plano).'],
  INVALID_CPF: [400, 'A HydraCPF considerou o CPF inválido.'],
  CPF_NOT_FOUND: [404, 'CPF não encontrado na base da HydraCPF.'],
};

function data(v: unknown): string | undefined {
  const s = String(v || '');
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  return br ? `${br[3]}-${br[2]}-${br[1]}` : undefined;
}

export async function dadosPorCpf(cpfBruto: string): Promise<DadosCpf> {
  const cpf = somenteDigitos(cpfBruto);
  if (!cpfValido(cpf)) throw new ErroApi(400, 'CPF inválido (dígitos verificadores não conferem).');
  const chave = env('HYDRA_CPF_CHAVE');
  if (!chave) throw new ErroApi(503, 'Consulta por CPF desligada: cadastre HYDRA_CPF_CHAVE no servidor.');
  const base = (env('HYDRA_CPF_URL') || 'https://api.hydracpf.com').replace(/\/+$/, '');

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  let r: Response;
  try {
    r = await fetch(`${base}/v1/cpf/${cpf}`, { headers: { 'x-api-key': chave, Accept: 'application/json' }, signal: ctrl.signal });
  } catch (e: any) {
    throw new ErroApi(502, e?.name === 'AbortError' ? 'A HydraCPF demorou demais para responder.' : 'Não foi possível falar com a HydraCPF.');
  } finally {
    clearTimeout(timer);
  }
  let corpo: any = null;
  try { corpo = await r.json(); } catch { /* resposta sem JSON */ }

  if (!r.ok || corpo?.success === false) {
    // A documentação mostra { error: { code } }, mas a API responde { detail: { code, message } }
    const codigo = String(corpo?.detail?.code || corpo?.error?.code || corpo?.code || (typeof corpo?.error === 'string' ? corpo.error : '')).toUpperCase();
    const [status, msg] = MENSAGENS[codigo] || (r.status === 429 ? MENSAGENS.RATE_LIMIT_EXCEEDED : r.status === 404 ? MENSAGENS.CPF_NOT_FOUND
      : r.status === 401 || r.status === 403 ? MENSAGENS.INVALID_API_KEY : [502, `A HydraCPF respondeu ${r.status}.`]);
    throw new ErroApi(status, msg);
  }

  const d = corpo?.data || {};
  const sexo = String(d.sexo || '').toUpperCase();
  const restantes = Number(r.headers.get('x-ratelimit-remaining-month'));
  return {
    provedor: 'hydracpf',
    cpf: mascararCpf(cpf),
    nome: String(d.nome_completo || d.nome || '').trim() || undefined,
    nascimento: data(d.data_nascimento),
    sexo: sexo === 'M' || sexo === 'F' ? sexo : undefined,
    restantesNoMes: Number.isFinite(restantes) ? restantes : undefined,
  };
}
