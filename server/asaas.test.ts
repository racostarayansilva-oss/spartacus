import { afterEach, describe, expect, it, vi } from 'vitest';
import { conferirPedido, contratar, lerPreco, precos, slugDoNome, webhookAsaas } from './integracoes/asaas.js';
import { cnpjValido } from '../src/lib/cpf.js';

const TABELA = { recruta: 99.9, gladiador: 199.9, general: 349.9, imperador: null };
const PEDIDO = { plano: 'gladiador', escritorio: 'Costa & Silva Advocacia', responsavel: 'Ana Costa', email: 'Ana@Costa.adv.br', cpfCnpj: '529.982.247-25', telefone: '(91) 99999-0000', aceite: true };
const ENV = ['ASAAS_API_KEY', 'ASAAS_WEBHOOK_TOKEN', 'SUPABASE_URL', 'SUPABASE_SECRET_KEY', 'DOMINIO_PLATAFORMA', 'PRECO_GLADIADOR', 'PRECO_IMPERADOR'];

afterEach(() => { vi.unstubAllGlobals(); for (const k of ENV) delete process.env[k]; });

describe('Contratação pelo site (Asaas)', () => {
  it('preços em reais, com vírgula ou ponto; vazio = fale conosco', () => {
    expect(lerPreco('199,90')).toBe(199.9);
    expect(lerPreco('1.299,90')).toBe(1299.9);
    expect(lerPreco('349.90')).toBe(349.9);
    expect(lerPreco('')).toBeNull();
    expect(lerPreco('abc')).toBeNull();
    process.env.PRECO_GLADIADOR = '199,90';
    expect(precos()).toMatchObject({ gladiador: 199.9, imperador: null });
  });

  it('endereço do escritório a partir do nome', () => {
    expect(slugDoNome('Costa & Silva Advocacia')).toBe('costa-silva');
    expect(slugDoNome('Escritório São José dos Advogados')).toBe('escritorio-sao-jose');
    expect(slugDoNome('App')).toBe('app-adv');
  });

  it('CNPJ com dígitos verificadores', () => {
    expect(cnpjValido('11.222.333/0001-81')).toBe(true);
    expect(cnpjValido('11.222.333/0001-82')).toBe(false);
    expect(cnpjValido('00000000000000')).toBe(false);
  });

  it('confere o formulário e recusa o que falta', () => {
    expect(conferirPedido(PEDIDO, TABELA)).toMatchObject({ plano: 'gladiador', valor: 199.9, email: 'ana@costa.adv.br', doc: '52998224725', slug: 'costa-silva' });
    expect(() => conferirPedido({ ...PEDIDO, aceite: false }, TABELA)).toThrow(/Termos/);
    expect(() => conferirPedido({ ...PEDIDO, plano: 'imperador' }, TABELA)).toThrow(/Fale conosco/);
    expect(() => conferirPedido({ ...PEDIDO, cpfCnpj: '123' }, TABELA)).toThrow(/CPF ou CNPJ/);
    expect(() => conferirPedido({ ...PEDIDO, responsavel: 'Ana' }, TABELA)).toThrow(/nome completo/);
    expect(() => conferirPedido({ ...PEDIDO, slug: 'app' }, TABELA)).toThrow(/Endereço/);
  });

  it('contrata: grava, cria cliente e assinatura mensal no Asaas e devolve a fatura', async () => {
    Object.assign(process.env, { ASAAS_API_KEY: 'chave', SUPABASE_URL: 'https://banco.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_x', DOMINIO_PLATAFORMA: 'spartacusadv.com.br', PRECO_GLADIADOR: '199,90' });
    const chamadas: { url: string; metodo: string; corpo: any; cab: any }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
      chamadas.push({ url, metodo: init.method || 'GET', corpo: init.body ? JSON.parse(init.body) : undefined, cab: init.headers });
      const json = (c: unknown) => new Response(JSON.stringify(c), { status: 200, headers: { 'Content-Type': 'application/json' } });
      if (url.includes('/rest/v1/escritorios')) return json(url.includes('slug=eq.costa-silva&') || url.endsWith('slug=eq.costa-silva') ? [{ id: 'x' }] : []);
      if (url.includes('/rest/v1/contratacoes') && init.method === 'POST') return json([{ id: 'c1' }]);
      if (url.includes('/rest/v1/contratacoes')) return new Response(null, { status: 204 });
      if (url.endsWith('/customers')) return json({ id: 'cus_1' });
      if (url.endsWith('/subscriptions')) return json({ id: 'sub_1' });
      if (url.includes('/subscriptions/sub_1/payments')) return json({ data: [{ invoiceUrl: 'https://sandbox.asaas.com/i/abc' }] });
      return new Response('{}', { status: 404 });
    }));
    const r = await contratar(PEDIDO, '200.1.2.3');
    expect(r).toEqual({ fatura: 'https://sandbox.asaas.com/i/abc', slug: 'costa-silva-2', endereco: 'https://costa-silva-2.spartacusadv.com.br' });
    const linha = chamadas.find((c) => c.url.endsWith('/rest/v1/contratacoes') && c.metodo === 'POST')!.corpo;
    expect(linha).toMatchObject({ plano: 'gladiador', valor: 199.9, slug: 'costa-silva-2', email: 'ana@costa.adv.br', ip: '200.1.2.3' });
    const ass = chamadas.find((c) => c.url.endsWith('/subscriptions'))!;
    expect(ass.url.startsWith('https://api-sandbox.asaas.com/v3')).toBe(true); // sem ASAAS_AMBIENTE=producao, sandbox
    expect(ass.cab.access_token).toBe('chave');
    expect(ass.corpo).toMatchObject({ customer: 'cus_1', billingType: 'UNDEFINED', value: 199.9, cycle: 'MONTHLY', externalReference: 'c1' });
  });

  it('webhook: recusa token errado; pagamento ativa; atraso marca atrasada', async () => {
    Object.assign(process.env, { ASAAS_WEBHOOK_TOKEN: 'token-do-webhook-123456', SUPABASE_URL: 'https://banco.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_x' });
    await expect(webhookAsaas('errado', {})).rejects.toMatchObject({ status: 401 });
    const chamadas: { url: string; corpo: any }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
      chamadas.push({ url, corpo: init.body ? JSON.parse(init.body) : undefined });
      if (url.includes('contratacoes?select')) return new Response(JSON.stringify([{ id: 'c1', situacao: 'aguardando', eventos: [] }]), { status: 200 });
      return new Response(null, { status: 204 });
    }));
    const pago = await webhookAsaas('token-do-webhook-123456', { event: 'PAYMENT_RECEIVED', payment: { id: 'pay_1', subscription: 'sub_1', status: 'RECEIVED', value: 199.9 } });
    expect(pago.acao).toBe('ativado');
    expect(chamadas.some((c) => c.url.endsWith('/rpc/contratacao_ativar') && c.corpo.p_id === 'c1')).toBe(true);
    expect(chamadas.at(-1)!.corpo).toMatchObject({ situacao: 'ativa' });
    chamadas.length = 0;
    const atraso = await webhookAsaas('token-do-webhook-123456', { event: 'PAYMENT_OVERDUE', payment: { id: 'pay_2', subscription: 'sub_1' } });
    expect(atraso.acao).toBe('atrasada');
    expect(chamadas.some((c) => c.url.includes('contratacao_ativar'))).toBe(false);
    // Escritório já criado: o atraso marca o vencimento em escritorios.cobranca (A20), uma vez só
    chamadas.length = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
      chamadas.push({ url, corpo: init.body ? JSON.parse(init.body) : undefined });
      if (url.includes('contratacoes?select')) return new Response(JSON.stringify([{ id: 'c1', situacao: 'ativa', eventos: [], escritorio_id: 'e1' }]), { status: 200 });
      if (url.includes('escritorios?select=cobranca')) return new Response(JSON.stringify([{ cobranca: {} }]), { status: 200 });
      return new Response(null, { status: 204 });
    }));
    await webhookAsaas('token-do-webhook-123456', { event: 'PAYMENT_OVERDUE', payment: { id: 'pay_3', subscription: 'sub_1', dueDate: '2026-12-01', invoiceUrl: 'https://fatura' } });
    expect(chamadas.find((c) => c.url.endsWith('escritorios?id=eq.e1'))!.corpo).toEqual({ cobranca: { atrasoDesde: '2026-12-01', fatura: 'https://fatura', avisos: [] } });
    // Assinatura que não é nossa: só confirma o recebimento
    vi.stubGlobal('fetch', vi.fn(async () => new Response('[]', { status: 200 })));
    expect(await webhookAsaas('token-do-webhook-123456', { event: 'PAYMENT_RECEIVED', payment: { subscription: 'sub_x' } })).toEqual({ recebido: true });
  });

  it('webhook: assinatura cancelada põe o escritório em só leitura; estorno começa a régua de atraso', async () => {
    Object.assign(process.env, { ASAAS_WEBHOOK_TOKEN: 'token-do-webhook-123456', SUPABASE_URL: 'https://banco.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_x' });
    const chamadas: { url: string; corpo: any }[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
      chamadas.push({ url, corpo: init.body ? JSON.parse(init.body) : undefined });
      if (url.includes('contratacoes?select')) return new Response(JSON.stringify([{ id: 'c1', situacao: 'ativa', eventos: [], escritorio_id: 'e1' }]), { status: 200 });
      if (url.includes('escritorios?select=cobranca')) return new Response(JSON.stringify([{ cobranca: {} }]), { status: 200 });
      return new Response(null, { status: 204 });
    }));
    const escritorio = () => chamadas.find((c) => c.url.endsWith('escritorios?id=eq.e1'))?.corpo;
    expect((await webhookAsaas('token-do-webhook-123456', { event: 'SUBSCRIPTION_DELETED', subscription: { id: 'sub_1' } })).acao).toBe('cancelada');
    expect(escritorio()).toMatchObject({ somente_leitura: true, cobranca: { atrasoDesde: expect.any(String), canceladaEm: expect.any(String) } });
    chamadas.length = 0;
    await webhookAsaas('token-do-webhook-123456', { event: 'PAYMENT_REFUNDED', payment: { id: 'pay_9', subscription: 'sub_1' } });
    expect(escritorio()).toMatchObject({ cobranca: { atrasoDesde: expect.any(String) } });
    expect(escritorio().somente_leitura).toBeUndefined();
    // Cobrança apagada (reemissão) não mexe no escritório
    chamadas.length = 0;
    await webhookAsaas('token-do-webhook-123456', { event: 'PAYMENT_DELETED', payment: { id: 'pay_8', subscription: 'sub_1' } });
    expect(escritorio()).toBeUndefined();
  });
});
