import { afterEach, describe, expect, it, vi } from 'vitest';
import { dadosPorCpf } from './integracoes/cpf.js';

const CPF = '52998224725';
let chamadas: { url: string; headers: any }[] = [];

function responder(status: number, corpo: unknown, headers: Record<string, string> = {}) {
  chamadas = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any) => {
    chamadas.push({ url, headers: init?.headers });
    return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  }));
}

afterEach(() => { vi.unstubAllGlobals(); delete process.env.HYDRA_CPF_CHAVE; });

describe('Consulta por CPF (HydraCPF)', () => {
  it('sem chave no servidor, fica desligada e não chama ninguém', async () => {
    responder(200, {});
    await expect(dadosPorCpf(CPF)).rejects.toMatchObject({ status: 503 });
    expect(chamadas).toHaveLength(0);
  });

  it('CPF inválido não sai do servidor', async () => {
    process.env.HYDRA_CPF_CHAVE = 'chave-de-teste';
    responder(200, {});
    await expect(dadosPorCpf('11111111112')).rejects.toMatchObject({ status: 400 });
    expect(chamadas).toHaveLength(0);
  });

  it('consulta com a chave no cabeçalho e devolve nome, nascimento e sexo com o CPF mascarado', async () => {
    process.env.HYDRA_CPF_CHAVE = 'chave-de-teste';
    responder(200, { success: true, data: { cpf: CPF, nome_completo: 'João Silva Santos', data_nascimento: '1990-05-15', sexo: 'm' }, meta: { cached: false } },
      { 'X-RateLimit-Remaining-Month': '987' });
    const r = await dadosPorCpf('529.982.247-25');
    expect(chamadas[0].url).toBe(`https://api.hydracpf.com/v1/cpf/${CPF}`);
    expect(chamadas[0].headers['x-api-key']).toBe('chave-de-teste');
    expect(r).toEqual({ provedor: 'hydracpf', cpf: '529.***.***-25', nome: 'João Silva Santos', nascimento: '1990-05-15', sexo: 'M', restantesNoMes: 987 });
  });

  it('erros da HydraCPF viram mensagens claras', async () => {
    process.env.HYDRA_CPF_CHAVE = 'chave-de-teste';
    // Formato que a API devolve de verdade
    responder(400, { detail: { code: 'INVALID_CPF', message: 'CPF inválido' } });
    await expect(dadosPorCpf(CPF)).rejects.toMatchObject({ status: 400, message: expect.stringContaining('inválido') });
    responder(404, { success: false, error: { code: 'CPF_NOT_FOUND' } });
    await expect(dadosPorCpf(CPF)).rejects.toMatchObject({ status: 404, message: expect.stringContaining('não encontrado') });
    responder(429, { success: false, error: { code: 'RATE_LIMIT_EXCEEDED' } });
    await expect(dadosPorCpf(CPF)).rejects.toMatchObject({ status: 429 });
    responder(401, { success: false, error: { code: 'INVALID_API_KEY' } });
    await expect(dadosPorCpf(CPF)).rejects.toMatchObject({ status: 503, message: expect.stringContaining('HYDRA_CPF_CHAVE') });
  });
});
