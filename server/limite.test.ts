import { describe, expect, it } from 'vitest';
import { GERAL, ipDoCliente, Limitador, regrasDoCaminho } from './limite.js';

describe('Limite de requisições', () => {
  it('libera até o máximo, bloqueia depois e volta a liberar quando a janela passa', () => {
    let t = 0;
    const l = new Limitador(() => t);
    const regra = { nome: 'teste', maximo: 3, janelaMs: 60_000 };
    expect([l.bater('1.1.1.1', regra), l.bater('1.1.1.1', regra), l.bater('1.1.1.1', regra)]).toEqual([0, 0, 0]);
    expect(l.bater('1.1.1.1', regra)).toBe(60);
    expect(l.bater('2.2.2.2', regra)).toBe(0); // outro IP não é afetado
    t = 30_000;
    expect(l.bater('1.1.1.1', regra)).toBe(30);
    t = 60_001;
    expect(l.bater('1.1.1.1', regra)).toBe(0);
  });

  it('limpa da memória o que já expirou', () => {
    let t = 0;
    const l = new Limitador(() => t);
    l.bater('1.1.1.1', GERAL);
    t = 11 * 60_000;
    l.limpar();
    expect(l.tamanho).toBe(0);
  });

  it('regras por rota: sensíveis somam com a geral; entrada de e-mail e webhook só a própria', () => {
    expect(regrasDoCaminho('cpf').map((r) => r.nome)).toEqual(['cpf', 'geral']);
    expect(regrasDoCaminho('contratar').map((r) => r.nome)).toEqual(['contratar', 'geral']);
    expect(regrasDoCaminho('asaas/webhook').map((r) => r.nome)).toEqual(['entrada']);
    expect(regrasDoCaminho('status').map((r) => r.nome)).toEqual(['geral']);
  });

  it('IP real: atrás do Caddy usa X-Forwarded-For; de fora, ignora o cabeçalho (não dá para forjar)', () => {
    const req = (remoto: string, xff?: string) => ({ socket: { remoteAddress: remoto }, headers: xff ? { 'x-forwarded-for': xff } : {} }) as any;
    expect(ipDoCliente(req('::ffff:172.18.0.3', '200.1.2.3'))).toBe('200.1.2.3');
    expect(ipDoCliente(req('200.9.9.9', '1.2.3.4'))).toBe('200.9.9.9');
    expect(ipDoCliente(req('127.0.0.1'))).toBe('127.0.0.1');
  });
});
