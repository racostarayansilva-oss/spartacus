// Claude (Anthropic) para o Resumo Inteligente, o resumo do ditado e os agentes por área.
// Chave em ANTHROPIC_API_KEY, só no servidor (nunca no código). Quando existe, tem preferência sobre DeepSeek e Gemini.
// Modelo: claude-opus-5-5; para trocar, ANTHROPIC_MODELO (ex.: claude-haiku-5-5, bem mais barato).

import Anthropic from '@anthropic-ai/sdk';
import { ErroApi, env } from '../http.js';
import { conferirDadosProcesso, conferirFala, INSTRUCOES, INSTRUCOES_FALA } from './deepseek.js';

export const claudeConfigurado = () => !!env('ANTHROPIC_API_KEY');
const modeloAtual = () => env('ANTHROPIC_MODELO') || 'claude-opus-5-5';

/** Modelos que aceitam, na mesma chamada, passar a outro modelo se o filtro de segurança recusar o pedido. */
const aceitaReserva = (m: string) => /^claude-(opus-5|sonnet-5-5|fable-5)/.test(m);

type Esforco = 'low' | 'medium';

async function completar(instrucoes: string, mensagens: Anthropic.Beta.BetaMessageParam[], esforco: Esforco, esquema?: Record<string, unknown>): Promise<{ texto: string; modelo: string }> {
  const chave = env('ANTHROPIC_API_KEY');
  if (!chave) throw new ErroApi(503, 'IA desligada: cadastre ANTHROPIC_API_KEY no servidor.');
  const modelo = modeloAtual();
  const cliente = new Anthropic({ apiKey: chave, timeout: 90_000, maxRetries: 1 });

  let r: Anthropic.Beta.BetaMessage;
  try {
    r = await cliente.beta.messages.create({
      model: modelo,
      max_tokens: 16_000,
      system: instrucoes,
      messages: mensagens,
      output_config: { effort: esforco, ...(esquema ? { format: { type: 'json_schema' as const, schema: esquema } } : {}) },
      ...(aceitaReserva(modelo) ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
    });
  } catch (e) {
    throw erroClaude(e);
  }
  if (r.stop_reason === 'refusal') throw new ErroApi(422, 'A IA não pôde responder a este pedido. Escreva de outra forma e tente de novo.');
  if (r.stop_reason === 'max_tokens') throw new ErroApi(502, 'A resposta da IA ficou grande demais. Peça algo mais específico.');
  const texto = r.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim();
  if (!texto) throw new ErroApi(502, 'A IA não devolveu resposta. Tente de novo.');
  return { texto, modelo: r.model };
}

function erroClaude(e: unknown): ErroApi {
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new ErroApi(504, 'A IA demorou demais para responder. Tente de novo.');
  if (e instanceof Anthropic.APIConnectionError) return new ErroApi(504, 'Não consegui falar com a IA agora. Tente de novo.');
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new ErroApi(502, 'A Anthropic recusou a chave da IA (ANTHROPIC_API_KEY). Gere uma nova e atualize no servidor.');
  if (e instanceof Anthropic.RateLimitError) return new ErroApi(429, 'A IA está com muitos pedidos. Aguarde um minuto e tente de novo.');
  if (e instanceof Anthropic.APIError) {
    console.error('Claude', e.status, e.message);
    if (e.status === 402 || /credit balance/i.test(e.message)) return new ErroApi(402, 'A conta da IA está sem créditos. Avise a equipe Spartacus.');
    return new ErroApi(502, `A IA respondeu com erro ${e.status ?? ''}. Tente de novo em instantes.`.replace('  ', ' '));
  }
  console.error('Claude', e);
  return new ErroApi(502, 'Falha ao falar com a IA. Tente de novo.');
}

/** Conversa em texto livre (agentes por área): instruções do agente + as últimas mensagens. */
export async function conversar(instrucoes: string, mensagens: { papel: 'usuario' | 'agente'; texto: string }[]) {
  const ultimas = mensagens.slice(-12);
  while (ultimas[0]?.papel === 'agente') ultimas.shift(); // a primeira precisa ser da pessoa
  return completar(instrucoes, ultimas.map((m) => ({ role: m.papel === 'agente' ? 'assistant' as const : 'user' as const, content: m.texto.slice(0, 12_000) })), 'medium');
}

const ESQUEMA_RESUMO = {
  type: 'object',
  properties: { resumo: { type: 'string' }, pontos: { type: 'array', items: { type: 'string' } } },
  required: ['resumo', 'pontos'],
  additionalProperties: false,
};

async function resumir(instrucoes: string, conteudo: string) {
  const { texto, modelo } = await completar(instrucoes, [{ role: 'user', content: conteudo }], 'low', ESQUEMA_RESUMO);
  let r: { resumo?: unknown; pontos?: unknown };
  try { r = JSON.parse(texto); } catch { throw new ErroApi(502, 'A IA não devolveu um resumo válido. Tente de novo.'); }
  return {
    texto: String(r.resumo || '').trim(),
    pontos: (Array.isArray(r.pontos) ? r.pontos : []).map((p) => String(p).trim()).filter(Boolean).slice(0, 8),
    modelo,
  };
}

export const resumirProcesso = async (dados: unknown) => resumir(INSTRUCOES, conferirDadosProcesso(dados));
export const resumirFala = async (texto: string) => resumir(INSTRUCOES_FALA, conferirFala(texto));
