import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { conversar, resumirFala } from './integracoes/claude';
import { atender } from './rotas';

let pedidos: { url: string; corpo: any }[] = [];
let resposta: () => Response;
const msg = (texto: string, extra: object = {}) => () => new Response(JSON.stringify({
  id: 'm', type: 'message', role: 'assistant', model: 'claude-opus-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 },
  content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: texto }], ...extra,
}), { status: 200, headers: { 'content-type': 'application/json' } });

beforeEach(() => {
  pedidos = [];
  resposta = msg('Olá');
  vi.stubEnv('ANTHROPIC_API_KEY', 'chave-de-teste');
  vi.stubGlobal('fetch', vi.fn(async (url: any, init: any) => { pedidos.push({ url: String(url), corpo: JSON.parse(init.body) }); return resposta(); }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('Claude', () => {
  it('conversa: instruções no system, histórico começa pela pessoa e só volta o texto', async () => {
    const longa = Array.from({ length: 13 }, (_, i) => ({ papel: i % 2 ? 'agente' as const : 'usuario' as const, texto: `m${i}` }));
    expect(await conversar('Você é Seshat', longa)).toEqual({ texto: 'Olá', modelo: 'claude-opus-5-5' });
    const c = pedidos[0].corpo;
    expect(c).toMatchObject({ model: 'claude-opus-5-5', system: 'Você é Seshat', fallbacks: 'default', output_config: { effort: 'medium' } });
    expect(c.messages[0]).toEqual({ role: 'user', content: 'm2' });
    expect(c.messages.at(-1)).toEqual({ role: 'user', content: 'm12' });
    expect(c.temperature).toBeUndefined();
  });
  it('resumo em JSON pelo esquema; modelo trocável pelo servidor', async () => {
    vi.stubEnv('ANTHROPIC_MODELO', 'claude-haiku-5-5');
    resposta = msg(JSON.stringify({ resumo: 'Reunião.', pontos: ['Trazer CTPS', ''] }));
    expect(await resumirFala('texto')).toMatchObject({ texto: 'Reunião.', pontos: ['Trazer CTPS'] });
    expect(pedidos[0].corpo).toMatchObject({ model: 'claude-haiku-5-5', output_config: { effort: 'low', format: { type: 'json_schema' } } });
    expect(pedidos[0].corpo.fallbacks).toBeUndefined();
    await expect(resumirFala(' ')).rejects.toMatchObject({ status: 400 });
  });
  it('recusa, chave inválida e falta de crédito viram mensagens claras', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const p = [{ papel: 'usuario' as const, texto: 'oi' }];
    const erro = (status: number, type: string, message: string) => () => new Response(JSON.stringify({ type: 'error', error: { type, message } }), { status, headers: { 'content-type': 'application/json' } });
    resposta = msg('', { stop_reason: 'refusal', content: [] });
    await expect(conversar('x', p)).rejects.toMatchObject({ status: 422 });
    resposta = erro(401, 'authentication_error', 'invalid x-api-key');
    await expect(conversar('x', p)).rejects.toMatchObject({ status: 502, message: expect.stringContaining('ANTHROPIC_API_KEY') });
    resposta = erro(400, 'invalid_request_error', 'Your credit balance is too low');
    await expect(conversar('x', p)).rejects.toMatchObject({ status: 402 });
  });
  it('a rota dos agentes usa o Claude mesmo com DeepSeek configurado', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'x');
    const r = await atender({ metodo: 'POST', caminho: 'ia/agente', query: {}, corpo: { agente: 'seshat', mensagens: [{ papel: 'usuario', texto: 'oi' }] } });
    expect(r).toMatchObject({ status: 200, body: { texto: 'Olá' } });
    expect(pedidos[0].url).toContain('api.anthropic.com');
  });
});
