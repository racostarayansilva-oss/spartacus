import { afterEach, describe, expect, it, vi } from 'vitest';
import { lerEmail, receberEmail } from './integracoes/email';
import { codigoWorker, dominioDosEmails, gerarEmailCliente, limparDominio, parteLocal, slugDoEmail } from '../src/lib/emailCliente';

const CHAVE_PLATAFORMA = 'chave-da-plataforma-com-mais-de-24-caracteres';
const raw = () => Buffer.from(BRUTO_SIMPLES).toString('base64');
const BRUTO_SIMPLES = 'From: gov.br <a@gov.br>\r\nSubject: Codigo\r\n\r\nSeu codigo: 1\r\n';

describe('entrada pelo domínio da plataforma', () => {
  const chamadas: { url: string; init: RequestInit }[] = [];
  const configurar = () => {
    Object.assign(process.env, {
      SUPABASE_URL: 'https://banco.supabase.co', SUPABASE_ANON_KEY: 'publica', SUPABASE_SECRET_KEY: 'sb_secret_teste',
      DOMINIO_EMAILS: 'clientes.spartacus.adv.br', EMAIL_ENTRADA_CHAVE: CHAVE_PLATAFORMA,
    });
    chamadas.length = 0;
  };
  const simular = (status: number, corpo: unknown) => vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    chamadas.push({ url, init });
    return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });
  }));
  afterEach(() => {
    vi.unstubAllGlobals();
    for (const k of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SECRET_KEY', 'DOMINIO_EMAILS', 'EMAIL_ENTRADA_CHAVE']) delete process.env[k];
  });

  it('com a chave da plataforma, grava pela função da plataforma usando a chave secreta', async () => {
    configurar();
    simular(200, 'id-novo');
    const r = await receberEmail({ chave: CHAVE_PLATAFORMA, para: 'Maria.Souza.K3F9.Silva@clientes.spartacus.adv.br', raw: raw() });
    expect(r).toEqual({ id: 'id-novo' });
    expect(chamadas[0].url).toBe('https://banco.supabase.co/rest/v1/rpc/receber_email_plataforma');
    expect((chamadas[0].init.headers as Record<string, string>).apikey).toBe('sb_secret_teste');
    expect(JSON.parse(String(chamadas[0].init.body))).toMatchObject({ p_para: 'maria.souza.k3f9.silva@clientes.spartacus.adv.br', p_assunto: 'Codigo' });
  });

  it('endereço fora do domínio da plataforma ou de escritório inexistente responde 404 (o Worker devolve ao remetente)', async () => {
    configurar();
    simular(200, 'x');
    await expect(receberEmail({ chave: CHAVE_PLATAFORMA, para: 'alguem@outro.com', raw: raw() })).rejects.toMatchObject({ status: 404 });
    expect(chamadas).toHaveLength(0);
    simular(400, { message: 'Destinatário desconhecido' });
    await expect(receberEmail({ chave: CHAVE_PLATAFORMA, para: 'a.b.naoexiste@clientes.spartacus.adv.br', raw: raw() })).rejects.toMatchObject({ status: 404 });
  });

  it('outra chave segue o caminho do domínio próprio do escritório (chave conferida no banco)', async () => {
    configurar();
    simular(200, 'id-proprio');
    await receberEmail({ chave: 'chave-do-escritorio', para: 'maria.k3f9@clientes.silva.com.br', raw: raw() });
    expect(chamadas[0].url).toBe('https://banco.supabase.co/rest/v1/rpc/receber_email');
    expect((chamadas[0].init.headers as Record<string, string>).apikey).toBe('publica');
  });
});

const BRUTO = [
  'From: =?UTF-8?Q?gov=2Ebr?= <naoresponda@acesso.gov.br>',
  'To: maria.souza.k3f9@clientes.exemplo.adv.br',
  'Subject: =?UTF-8?Q?C=C3=B3digo_de_verifica=C3=A7=C3=A3o?=',
  'Date: Thu, 12 Nov 2026 09:12:00 -0300',
  'MIME-Version: 1.0',
  'Content-Type: multipart/mixed; boundary="xx"',
  '',
  '--xx',
  'Content-Type: text/plain; charset=utf-8',
  'Content-Transfer-Encoding: quoted-printable',
  '',
  'Seu c=C3=B3digo =C3=A9: 482913',
  '--xx',
  'Content-Type: application/pdf; name="aviso.pdf"',
  'Content-Disposition: attachment; filename="aviso.pdf"',
  'Content-Transfer-Encoding: base64',
  '',
  'JVBERi0xLjQK',
  '--xx--',
  '',
].join('\r\n');

describe('e-mails dos clientes', () => {
  it('lê remetente, assunto, texto, data e anexos do e-mail bruto', async () => {
    const e = await lerEmail(new TextEncoder().encode(BRUTO));
    expect(e.de).toBe('gov.br <naoresponda@acesso.gov.br>');
    expect(e.assunto).toBe('Código de verificação');
    expect(e.texto).toContain('Seu código é: 482913');
    expect(e.recebidoEm).toBe('2026-11-12T12:12:00.000Z');
    expect(e.anexos).toEqual([{ nome: 'aviso.pdf', tipo: 'application/pdf', tamanho: 9 }]);
  });

  it('gera endereço com primeiro e último nome, sem acento, e evita os já usados', () => {
    expect(parteLocal('Maria das Graças Souza', 'k3f9')).toBe('maria.souza.k3f9');
    expect(parteLocal('João', 'ab12')).toBe('joao.ab12');
    expect(parteLocal('123', 'ab12')).toBe('cliente.ab12');
    const sorteios = ['aaaa', 'bbbb'];
    const e = gerarEmailCliente('Ana Lima', 'x.adv.br', new Set(['ana.lima.aaaa@x.adv.br']), () => sorteios.shift()!);
    expect(e).toBe('ana.lima.bbbb@x.adv.br');
  });

  it('limpa o domínio digitado', () => {
    expect(limparDominio(' https://Clientes.Escritorio.adv.br/ ')).toBe('clientes.escritorio.adv.br');
    expect(limparDominio('@x.com.br')).toBe('x.com.br');
    expect(limparDominio('sem ponto')).toBe('');
  });

  it('domínio da plataforma: o endereço termina com o escritório e é lido de volta', () => {
    const e = gerarEmailCliente('Maria das Graças Souza', 'clientes.spartacus.adv.br', new Set(), () => 'k3f9', 'silva-adv');
    expect(e).toBe('maria.souza.k3f9.silva-adv@clientes.spartacus.adv.br');
    expect(slugDoEmail(e.toUpperCase(), 'clientes.spartacus.adv.br')).toBe('silva-adv');
    expect(slugDoEmail('maria@outro.com.br', 'clientes.spartacus.adv.br')).toBeNull();
    expect(slugDoEmail('semponto@clientes.spartacus.adv.br', 'clientes.spartacus.adv.br')).toBeNull();
  });

  it('domínio próprio vale mais que o da plataforma; sem nenhum, não há onde gerar', () => {
    expect(dominioDosEmails('clientes.silva.com.br', 'clientes.spartacus.adv.br', 'silva')).toEqual({ dominio: 'clientes.silva.com.br', daPlataforma: false });
    expect(dominioDosEmails(undefined, 'clientes.spartacus.adv.br', 'silva')).toEqual({ dominio: 'clientes.spartacus.adv.br', slug: 'silva', daPlataforma: true });
    expect(dominioDosEmails(undefined, '', 'silva')).toBeNull();
    expect(dominioDosEmails(undefined, 'clientes.spartacus.adv.br', undefined)).toBeNull();
  });

  it('o código do Worker é JavaScript válido e leva a URL e a chave', () => {
    const c = codigoWorker('https://app.exemplo.com/api/email/entrada', 'abc"123');
    expect(c).toContain('"https://app.exemplo.com/api/email/entrada"');
    expect(c).toContain('"abc\\"123"');
    expect(() => new Function(c.replace('export default', 'return'))).not.toThrow();
  });
});
