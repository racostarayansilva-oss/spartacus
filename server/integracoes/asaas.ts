// Contratação dos planos pelo site, com cobrança no Asaas (Pix, boleto ou cartão, assinatura mensal).
// 1. POST /api/contratar: valida o formulário, grava a contratação, cria cliente e assinatura no Asaas e
//    devolve o link da fatura. 2. O Asaas chama POST /api/asaas/webhook quando o pagamento entra:
//    o banco (contratacao_ativar) cria o escritório e libera o e-mail do responsável como administrador.
// Variáveis: ASAAS_API_KEY, ASAAS_AMBIENTE (sandbox | producao), ASAAS_WEBHOOK_TOKEN e os preços
// PRECO_RECRUTA, PRECO_GLADIADOR, PRECO_GENERAL, PRECO_IMPERADOR (em reais; vazio = "fale conosco").
import { timingSafeEqual } from 'node:crypto';
import { ErroApi, env } from '../http.js';
import { bancoMonitorConfigurado, rest } from '../monitor/banco.js';
import { cnpjValido, cpfValido, somenteDigitos } from '../../src/lib/cpf.js';
import { PLANOS, type PlanoId } from '../../src/lib/planos.js';
import { EMPRESA } from '../../src/lib/empresa.js';

const PLANO_IDS = PLANOS.map((p) => p.id);
const RESERVADOS = new Set(['www', 'app', 'api', 'admin', 'painel', 'plataforma', 'suporte', 'mail', 'status']);

/** "199,90" ou "199.90" → 199.9; vazio ou inválido → null */
export function lerPreco(v: string | undefined): number | null {
  const t = String(v || '').trim();
  // Com vírgula, o ponto é separador de milhar ("1.299,90"); sem vírgula, é o decimal ("199.90")
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
}

export function precos(): Record<PlanoId, number | null> {
  return Object.fromEntries(PLANO_IDS.map((id) => [id, lerPreco(env(`PRECO_${id.toUpperCase()}`))])) as Record<PlanoId, number | null>;
}

export const contratacaoConfigurada = () => !!env('ASAAS_API_KEY') && bancoMonitorConfigurado();

/** "Silva & Souza Advocacia" → "silva-souza-advocacia" (3 a 40 caracteres, sem os reservados) */
export function slugDoNome(nome: string): string {
  let s = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\b(advocacia|advogados|associados|sociedade|de|da|do|das|dos|e)\b/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s.length < 3) s = nome.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  s = s.slice(0, 40).replace(/-+$/, '');
  return s.length >= 3 && !RESERVADOS.has(s) ? s : `${s || 'escritorio'}-adv`.slice(0, 40);
}

export const slugValido = (s: string) => /^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$/.test(s) && !RESERVADOS.has(s);

const baseAsaas = () => (env('ASAAS_AMBIENTE') === 'producao' ? 'https://api.asaas.com/v3' : 'https://api-sandbox.asaas.com/v3');

async function asaas(caminho: string, init: RequestInit = {}): Promise<any> {
  const r = await fetch(`${baseAsaas()}${caminho}`, {
    ...init,
    headers: { access_token: env('ASAAS_API_KEY'), 'Content-Type': 'application/json', 'User-Agent': 'Spartacus', ...(init.headers || {}) },
    signal: AbortSignal.timeout(30_000),
  }).catch(() => { throw new ErroApi(502, 'Não foi possível falar com o Asaas. Tente de novo em instantes.'); });
  const corpo: any = await r.json().catch(() => null);
  if (!r.ok) {
    const msg = corpo?.errors?.map((e: any) => e.description).filter(Boolean).join(' ') || `Asaas respondeu ${r.status}.`;
    throw new ErroApi(r.status === 401 ? 503 : 400, r.status === 401 ? 'Chave do Asaas inválida no servidor (ASAAS_API_KEY).' : msg);
  }
  return corpo;
}

const hojeBrasil = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export interface PedidoContratacao {
  plano: string; escritorio: string; slug?: string; responsavel: string; email: string; cpfCnpj: string; telefone?: string; aceite: boolean;
}

/** Confere o formulário; devolve os dados limpos ou um erro claro. */
export function conferirPedido(p: Partial<PedidoContratacao>, tabela = precos()) {
  const plano = String(p.plano || '') as PlanoId;
  if (!PLANO_IDS.includes(plano)) throw new ErroApi(400, 'Escolha um plano.');
  const valor = tabela[plano];
  if (!valor) throw new ErroApi(400, 'Este plano é contratado com a nossa equipe. Fale conosco.');
  const escritorio = String(p.escritorio || '').trim().replace(/\s+/g, ' ');
  if (escritorio.length < 3 || escritorio.length > 120) throw new ErroApi(400, 'Informe o nome do escritório.');
  const responsavel = String(p.responsavel || '').trim().replace(/\s+/g, ' ');
  if (responsavel.split(' ').length < 2 || responsavel.length > 120) throw new ErroApi(400, 'Informe o nome completo do responsável.');
  const email = String(p.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) throw new ErroApi(400, 'Informe um e-mail válido.');
  const doc = somenteDigitos(String(p.cpfCnpj || ''));
  if (!(doc.length === 11 ? cpfValido(doc) : cnpjValido(doc))) throw new ErroApi(400, 'CPF ou CNPJ inválido.');
  const telefone = somenteDigitos(String(p.telefone || ''));
  if (telefone && (telefone.length < 10 || telefone.length > 11)) throw new ErroApi(400, 'Telefone com DDD, só números.');
  const slug = String(p.slug || '').trim().toLowerCase() || slugDoNome(escritorio);
  if (!slugValido(slug)) throw new ErroApi(400, 'Endereço do escritório: de 3 a 40 letras, números ou hífen.');
  if (p.aceite !== true) throw new ErroApi(400, 'É preciso aceitar os Termos de Uso e a Política de Privacidade.');
  return { plano, valor, escritorio, responsavel, email, doc, telefone, slug };
}

export async function contratar(corpo: Partial<PedidoContratacao>, ip: string): Promise<{ fatura: string; endereco: string; slug: string }> {
  if (!contratacaoConfigurada()) throw new ErroApi(503, 'Contratação pelo site ainda não está disponível. Fale conosco.');
  const d = conferirPedido(corpo);
  // Endereço já usado: sugere o próximo livre (o banco confere de novo na ativação)
  let slug = d.slug;
  for (let n = 2; ((await rest(`escritorios?select=id&slug=eq.${slug}`)) || []).length; n++) slug = `${d.slug.slice(0, 36)}-${n}`;

  const [linha] = await rest('contratacoes', {
    method: 'POST', headers: { Prefer: 'return=representation' },
    body: JSON.stringify({
      plano: d.plano, valor: d.valor, escritorio_nome: d.escritorio, slug, responsavel_nome: d.responsavel, email: d.email,
      cpf_cnpj: d.doc, telefone: d.telefone || null, aceite_termos_em: new Date().toISOString(), aceite_versao: EMPRESA.versao, ip,
    }),
  });
  const id = linha.id as string;
  const nomePlano = PLANOS.find((p) => p.id === d.plano)!.nome;

  const cliente = await asaas('/customers', {
    method: 'POST',
    body: JSON.stringify({
      name: d.doc.length === 14 ? d.escritorio : d.responsavel, cpfCnpj: d.doc, email: d.email,
      mobilePhone: d.telefone || undefined, externalReference: id, notificationDisabled: false,
    }),
  });
  const assinatura = await asaas('/subscriptions', {
    method: 'POST',
    body: JSON.stringify({
      customer: cliente.id, billingType: 'UNDEFINED', value: d.valor, nextDueDate: hojeBrasil(), cycle: 'MONTHLY',
      description: `${EMPRESA.produto} — plano ${nomePlano} (${d.escritorio})`, externalReference: id,
    }),
  });
  // A primeira cobrança da assinatura sai na hora; às vezes leva um instante para aparecer
  let fatura = '';
  for (let i = 0; i < 4 && !fatura; i++) {
    if (i) await esperar(1000);
    const cobrancas = await asaas(`/subscriptions/${assinatura.id}/payments?limit=1`);
    fatura = cobrancas?.data?.[0]?.invoiceUrl || '';
  }
  await rest(`contratacoes?id=eq.${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ asaas_cliente: cliente.id, asaas_assinatura: assinatura.id, fatura_url: fatura || null, atualizado_em: new Date().toISOString() }),
  });
  if (!fatura) throw new ErroApi(502, 'Assinatura criada, mas o Asaas não devolveu o link da fatura. Ela chega no seu e-mail.');
  const base = env('DOMINIO_PLATAFORMA');
  return { fatura, slug, endereco: base ? `https://${slug}.${base}` : '' };
}

function tokenConfere(recebido: string): boolean {
  const certo = env('ASAAS_WEBHOOK_TOKEN');
  if (!certo || certo.length < 16) return false;
  const a = Buffer.from(String(recebido || '')), b = Buffer.from(certo);
  return a.length === b.length && timingSafeEqual(a, b);
}

const PAGO = new Set(['PAYMENT_CONFIRMED', 'PAYMENT_RECEIVED']);
const ATRASO = new Set(['PAYMENT_OVERDUE']);
const CANCELA = new Set(['PAYMENT_REFUNDED', 'PAYMENT_DELETED', 'SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED']);
const FIM_ASSINATURA = new Set(['SUBSCRIPTION_DELETED', 'SUBSCRIPTION_INACTIVATED']);

/** Avisos do Asaas. Sempre responde rápido: erro aqui faz o Asaas pausar a fila de avisos. */
export async function webhookAsaas(token: string, corpo: any): Promise<{ recebido: true; acao?: string }> {
  if (!tokenConfere(token)) throw new ErroApi(401, 'Token do webhook inválido.');
  const evento = String(corpo?.event || '');
  const assinatura = String(corpo?.payment?.subscription || corpo?.subscription?.id || '');
  if (!assinatura || !/^[A-Za-z0-9_-]+$/.test(assinatura)) return { recebido: true };
  const [c] = (await rest(`contratacoes?select=id,situacao,eventos,escritorio_id&asaas_assinatura=eq.${assinatura}`)) || [];
  if (!c) return { recebido: true };

  const registro = { evento, em: new Date().toISOString(), cobranca: corpo?.payment?.id, status: corpo?.payment?.status, valor: corpo?.payment?.value };
  const eventos = [...(Array.isArray(c.eventos) ? c.eventos : []), registro].slice(-50);
  let acao = 'registrado';
  if (PAGO.has(evento)) {
    await rest('rpc/contratacao_ativar', { method: 'POST', body: JSON.stringify({ p_id: c.id }) });
    acao = 'ativado';
  }
  // A20: marca o início do atraso no escritório (a régua de avisos e o modo só leitura saem da rotina diária).
  // O pagamento limpa tudo em contratacao_ativar.
  if (ATRASO.has(evento) && c.escritorio_id) {
    const [e] = (await rest(`escritorios?select=cobranca&id=eq.${c.escritorio_id}`)) || [];
    if (e && !e.cobranca?.atrasoDesde) {
      const vencimento = /^\d{4}-\d{2}-\d{2}$/.test(String(corpo?.payment?.dueDate || '')) ? corpo.payment.dueDate : hojeBrasil();
      await rest(`escritorios?id=eq.${c.escritorio_id}`, {
        method: 'PATCH', body: JSON.stringify({ cobranca: { atrasoDesde: vencimento, fatura: corpo?.payment?.invoiceUrl || null, avisos: [] } }),
      });
    }
  }
  // Cancelamento e estorno também tiram o acesso (antes só a contratação mudava e o escritório seguia ativo).
  // Assinatura encerrada: só leitura na hora (os dados continuam disponíveis para consulta e exportação).
  // Estorno: começa a régua de atraso (avisos e só leitura no 11º dia), porque pode ser devolução de cobrança duplicada.
  // Cobrança apagada (PAYMENT_DELETED) só é registrada: costuma ser reemissão. Pagar de novo libera tudo em contratacao_ativar.
  if (c.escritorio_id && (FIM_ASSINATURA.has(evento) || evento === 'PAYMENT_REFUNDED')) {
    const [e] = (await rest(`escritorios?select=cobranca&id=eq.${c.escritorio_id}`)) || [];
    if (e) {
      const cobranca = { avisos: [], ...(e.cobranca || {}), atrasoDesde: e.cobranca?.atrasoDesde || hojeBrasil() };
      await rest(`escritorios?id=eq.${c.escritorio_id}`, {
        method: 'PATCH',
        body: JSON.stringify(FIM_ASSINATURA.has(evento) ? { cobranca: { ...cobranca, canceladaEm: hojeBrasil() }, somente_leitura: true } : { cobranca }),
      });
    }
  }
  const situacao = PAGO.has(evento) ? 'ativa' : ATRASO.has(evento) ? 'atrasada' : CANCELA.has(evento) ? 'cancelada' : undefined;
  if (situacao && situacao !== 'ativa') acao = situacao;
  await rest(`contratacoes?id=eq.${c.id}`, {
    method: 'PATCH', body: JSON.stringify({ eventos, ...(situacao ? { situacao } : {}), atualizado_em: new Date().toISOString() }),
  });
  return { recebido: true, acao };
}
