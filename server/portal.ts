// Portal do cliente: o cliente entra pelo link secreto que o escritório mandou e confirma CPF e data de nascimento.
// Aqui tudo usa a chave secreta do banco, então cada leitura filtra pelo escritório E pelo cliente do link.
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import type { Audiencia, Cliente, Compromisso, Processo, Tarefa } from '../src/store.js';
import { somenteDigitos } from '../src/lib/cpf.js';
import { type EnvioPortal, montarPortal } from '../src/lib/portal.js';
import { notificarNovas } from './automacoes/rotinas.js';
import { env, ErroApi } from './http.js';
import { Limitador } from './limite.js';
import { apagarArquivo, bancoMonitorConfigurado, equipe, guardarArquivo, rest } from './monitor/banco.js';
import { hojeBrasil } from './monitor/rotinas.js';

const SESSAO_MS = 4 * 3600_000;
const LIMITE_ARQUIVO = 10 * 1024 * 1024;
/** Arquivos esperando conferência por cliente: segura abuso sem atrapalhar quem manda várias fotos */
const MAXIMO_A_CONFERIR = 40;
const LINK_INVALIDO = 'Este link não vale mais. Peça um novo ao escritório.';

// Tentativas por link (além do limite por IP): quem tem o link não consegue adivinhar CPF e nascimento
const tentativas = new Limitador();
const REGRA_TENTATIVAS = { nome: 'portal', maximo: 8, janelaMs: 15 * 60_000 };
setInterval(() => tentativas.limpar(REGRA_TENTATIVAS.janelaMs), 5 * 60_000).unref();

const assinar = (texto: string) =>
  createHmac('sha256', createHash('sha256').update(`portal:${env('SUPABASE_SECRET_KEY')}`).digest()).update(texto).digest('base64url');

/** Sessão sem tabela: validade assinada e presa ao link. Desativar o link derruba a sessão. */
export function criarSessao(token: string, agora = Date.now()): string {
  const ate = String(agora + SESSAO_MS);
  return `${ate}.${assinar(`${token}.${ate}`)}`;
}
export function sessaoValida(token: string, sessao: unknown, agora = Date.now()): boolean {
  const [ate, marca] = String(sessao || '').split('.');
  if (!/^\d{13}$/.test(ate || '') || !marca || Number(ate) < agora) return false;
  const a = Buffer.from(marca), b = Buffer.from(assinar(`${token}.${ate}`));
  return a.length === b.length && timingSafeEqual(a, b);
}

interface Contexto { token: string; eid: string; escritorio: { nome: string; logo?: string }; cliente: Cliente; confirmacoes: Record<string, string> }
const enc = encodeURIComponent;

async function abrir(token: unknown): Promise<Contexto> {
  const t = String(token || '');
  if (!/^[0-9a-f]{64}$/.test(t)) throw new ErroApi(404, LINK_INVALIDO);
  const [acesso] = (await rest(`portal_acessos?select=escritorio_id,cliente_id,confirmacoes&token=eq.${t}`)) || [];
  if (!acesso) throw new ErroApi(404, LINK_INVALIDO);
  const eid: string = acesso.escritorio_id;
  const [esc] = (await rest(`escritorios?select=nome,marca&id=eq.${eid}&situacao=in.(implantacao,ativo)`)) || [];
  const [linha] = (await rest(`clientes?select=dados&escritorio_id=eq.${eid}&id=eq.${enc(acesso.cliente_id)}`)) || [];
  if (!esc || !linha) throw new ErroApi(404, LINK_INVALIDO);
  return { token: t, eid, escritorio: { nome: esc.marca?.nome || esc.nome, logo: esc.marca?.logo }, cliente: linha.dados, confirmacoes: acesso.confirmacoes || {} };
}

const lerEnvios = async (x: Contexto): Promise<EnvioPortal[]> =>
  (await rest(`portal_envios?select=*&escritorio_id=eq.${x.eid}&cliente_id=eq.${enc(x.cliente.id)}&order=enviado_em.desc&limit=300`)) || [];

async function dados(x: Contexto) {
  const dela = async <T>(tabela: string, filtro: string): Promise<T[]> =>
    ((await rest(`${tabela}?select=dados&escritorio_id=eq.${x.eid}&${filtro}&limit=1000`)) || []).map((l: { dados: T }) => l.dados);
  const processos = await dela<Processo>('processos', `dados->>clienteId=eq.${enc(x.cliente.id)}`);
  const ids = processos.map((p) => `"${String(p.id).replace(/["\\]/g, '')}"`).join(',');
  const [audiencias, tarefas, compromissos, envios] = await Promise.all([
    ids ? dela<Audiencia>('audiencias', `dados->>processoId=in.(${enc(ids)})`) : [],
    ids ? dela<Tarefa>('tarefas', `dados->>processoId=in.(${enc(ids)})&dados->>tipo=in.(pericia,audiencia)`) : [],
    ids ? dela<Compromisso>('compromissos', `dados->>processoId=in.(${enc(ids)})&dados->>origem=in.(audiencia,inss)`) : [],
    lerEnvios(x),
  ]);
  return { escritorio: x.escritorio, portal: montarPortal(x.cliente, { processos, audiencias, tarefas, compromissos, envios, confirmacoes: x.confirmacoes }, hojeBrasil()) };
}

/** Tipo pelo conteúdo do arquivo, não pelo nome nem pelo que o navegador diz. */
export function tipoDoArquivo(b: Buffer): { tipo: string; ext: string } | null {
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return { tipo: 'application/pdf', ext: 'pdf' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { tipo: 'image/jpeg', ext: 'jpg' };
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { tipo: 'image/png', ext: 'png' };
  return null;
}

/** Nome do arquivo sem caracteres de caminho, com a extensão certa. */
function nomeLimpo(nome: unknown, ext: string): string {
  const semControle = [...String(nome || '')].filter((c) => c.charCodeAt(0) > 31 && !'<>:"/\\|?*'.includes(c)).join('');
  return `${semControle.replace(/\.[a-z0-9]{1,5}$/i, '').trim().slice(0, 80) || 'documento'}.${ext}`;
}

async function receber(x: Contexto, corpo: any) {
  const conteudo = Buffer.from(String(corpo?.conteudo || ''), 'base64');
  if (!conteudo.length) throw new ErroApi(400, 'O arquivo chegou vazio. Tente de novo.');
  if (conteudo.length > LIMITE_ARQUIVO) throw new ErroApi(413, 'O arquivo passa de 10 MB.');
  const t = tipoDoArquivo(conteudo);
  if (!t) throw new ErroApi(400, 'Envie uma foto (JPG ou PNG) ou um PDF.');
  const doc = corpo?.documentoId ? (x.cliente.documentos || []).find((d) => d.id === corpo.documentoId) : undefined;
  if (corpo?.documentoId && !doc) throw new ErroApi(400, 'Este documento saiu da lista. Atualize a página.');
  if ((await lerEnvios(x)).filter((e) => e.situacao === 'conferir').length >= MAXIMO_A_CONFERIR) {
    throw new ErroApi(429, 'Já recebemos muitos arquivos seus. Aguarde o escritório conferir antes de enviar mais.');
  }
  const id = randomUUID();
  const nome = nomeLimpo(corpo?.nome, t.ext);
  const arquivo = `${x.eid}/${x.cliente.id}/${id}.${t.ext}`;
  await guardarArquivo('documentos', arquivo, conteudo, t.tipo);
  try {
    await rest('portal_envios', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        id, escritorio_id: x.eid, cliente_id: x.cliente.id, documento_id: doc?.id || null, documento_nome: doc?.nome || '',
        nome, tipo: t.tipo, tamanho: conteudo.length, arquivo,
      }),
    });
  } catch (e) {
    await apagarArquivo('documentos', arquivo).catch(() => {}); // sem registro, o arquivo ficaria perdido no armazenamento
    throw e;
  }
  await avisarEquipe(x, doc?.id || 'avulso', doc?.nome || nome).catch((e) => console.error('[portal] aviso', String(e?.message || e).slice(0, 200)));
}

/** Um aviso por documento e por dia: várias fotos do mesmo documento não enchem o sino. */
async function avisarEquipe(x: Contexto, chave: string, oQue: string) {
  const pessoas = await equipe(x.eid);
  const resp = pessoas.filter((p) => p.auth_id === x.cliente.responsavelId);
  await notificarNovas(x.eid, (resp.length ? resp : pessoas.filter((p) => p.papel === 'advogado')).map((p) => ({
    id: `portal-${x.cliente.id}-${chave}-${hojeBrasil()}-${p.auth_id}`, paraId: p.auth_id, deId: 'sistema', tipo: 'aviso' as const, tarefaId: '',
    tarefaTitulo: `Documento recebido: ${x.cliente.nome}`.slice(0, 160), trecho: `${oQue}. Chegou pelo portal do cliente; confira no dossiê.`.slice(0, 300),
    link: `/clientes?cliente=${enc(x.cliente.id)}`, em: new Date().toISOString(), lida: false,
  })));
}

/** O cliente toca em "Confirmo que vou". Só vale para data que está mesmo na lista dele. */
async function confirmar(x: Contexto, chave: string) {
  const atual = (await dados(x)).portal.compromissos;
  const k = atual.find((y) => y.chave === chave);
  if (!k) throw new ErroApi(409, 'Esta data mudou. Atualize a página para ver a data certa.');
  if (k.confirmado) return;
  // Guarda só as datas que ainda valem
  x.confirmacoes = { ...Object.fromEntries(atual.filter((y) => y.confirmado).map((y) => [y.chave, x.confirmacoes[y.chave]])), [chave]: new Date().toISOString() };
  await rest(`portal_acessos?token=eq.${x.token}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ confirmacoes: x.confirmacoes }) });
  const processoId = chave.split('|')[0];
  const [pessoas, [linha]] = await Promise.all([equipe(x.eid), rest(`processos?select=dados&escritorio_id=eq.${x.eid}&id=eq.${enc(processoId)}`)]);
  const resp = pessoas.filter((p) => p.auth_id === linha?.dados?.responsavelId);
  await notificarNovas(x.eid, (resp.length ? resp : pessoas.filter((p) => p.papel === 'advogado')).map((p) => ({
    id: `confirmou-${chave}-${p.auth_id}`, paraId: p.auth_id, deId: 'sistema', tipo: 'aviso' as const, tarefaId: '',
    tarefaTitulo: `Presença confirmada: ${x.cliente.nome}`.slice(0, 160),
    trecho: `${k.tipo} em ${k.data.split('-').reverse().join('/')}${k.hora ? ` às ${k.hora}` : ''}. O cliente confirmou pelo portal.`,
    link: `/processos/${processoId}`, em: new Date().toISOString(), lida: false,
  }))).catch((e) => console.error('[portal] aviso', String(e?.message || e).slice(0, 200)));
}

/** POST /api/portal/<acao> */
export async function atenderPortal(acao: string, corpo: any): Promise<unknown> {
  if (!bancoMonitorConfigurado()) throw new ErroApi(503, 'O portal está desligado neste servidor.');
  const x = await abrir(corpo?.token);
  if (acao === 'inicio') return { escritorio: x.escritorio };
  if (acao === 'entrar') {
    const esperar = tentativas.bater(x.token, REGRA_TENTATIVAS);
    if (esperar) throw new ErroApi(429, `Muitas tentativas. Tente de novo em ${Math.ceil(esperar / 60)} minuto(s).`);
    const cpf = somenteDigitos(x.cliente.cpf), nascimento = x.cliente.nascimento || '';
    if (cpf.length !== 11 || !nascimento) throw new ErroApi(409, 'Seu cadastro está incompleto. Fale com o escritório.');
    if (somenteDigitos(String(corpo?.cpf || '')) !== cpf || String(corpo?.nascimento || '') !== nascimento) {
      throw new ErroApi(401, 'CPF ou data de nascimento não conferem. Verifique e tente de novo.');
    }
    await rest(`portal_acessos?token=eq.${x.token}`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ ultimo_acesso: new Date().toISOString() }),
    });
    return { sessao: criarSessao(x.token), ...(await dados(x)) };
  }
  if (!sessaoValida(x.token, corpo?.sessao)) throw new ErroApi(401, 'Sua entrada expirou. Informe CPF e data de nascimento de novo.');
  if (acao === 'dados') return dados(x);
  if (acao === 'confirmar') { await confirmar(x, String(corpo?.chave || '')); return dados(x); }
  if (acao === 'enviar') { await receber(x, corpo); return dados(x); }
  throw new ErroApi(404, 'Não encontrado.');
}
