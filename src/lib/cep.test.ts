import { describe, expect, it, vi } from 'vitest';
import { aplicarCep, buscarCep, formatarCep } from './cep';

const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

describe('CEP (ViaCEP)', () => {
  it('formata enquanto digita', () => {
    expect(formatarCep('65900')).toBe('65900');
    expect(formatarCep('659000001')).toBe('65900-000');
    expect(formatarCep('65.900-000')).toBe('65900-000');
  });

  it('busca e devolve o endereço', async () => {
    const f = vi.fn(async () => resposta({ cep: '65900-000', logradouro: 'Rua Coronel Manoel Bandeira', complemento: '', bairro: 'Centro', localidade: 'Imperatriz', uf: 'MA' }));
    const e = await buscarCep('65900-000', f as any);
    expect(f).toHaveBeenCalledWith('https://viacep.com.br/ws/65900000/json/', expect.anything());
    expect(e).toEqual({ cep: '65900-000', endereco: 'Rua Coronel Manoel Bandeira', bairro: 'Centro', cidade: 'Imperatriz', uf: 'MA' });
  });

  it('CEP inexistente, incompleto ou sem rede: mensagem clara', async () => {
    await expect(buscarCep('99999999', (async () => resposta({ erro: true })) as any)).rejects.toThrow(/não encontrado/);
    await expect(buscarCep('6590', vi.fn() as any)).rejects.toThrow(/8 números/);
    await expect(buscarCep('65900000', (async () => { throw new TypeError('rede'); }) as any)).rejects.toThrow(/à mão/);
  });

  it('CEP geral da cidade (sem rua) não apaga o que já foi digitado', () => {
    const antes = { endereco: 'Povoado São José', bairro: 'Zona Rural', cidade: 'Outra', uf: 'PA', numero: '10' };
    const depois = aplicarCep(antes, { cep: '65930-000', endereco: '', bairro: '', cidade: 'Açailândia', uf: 'MA' });
    expect(depois).toEqual({ endereco: 'Povoado São José', bairro: 'Zona Rural', cidade: 'Açailândia', uf: 'MA', numero: '10', cep: '65930-000' });
  });
});
