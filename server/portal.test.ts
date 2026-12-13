import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { rodarCompromissos, rodarDocumentos } from './automacoes/rotinas.js';
import { atenderPortal, criarSessao, sessaoValida, tipoDoArquivo } from './portal.js';

const EID = '00000000-0000-0000-0000-00000000000a';
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });
let n = 0;
/** Link novo a cada teste: as tentativas são contadas por link */
const novoToken = () => (++n).toString(16).padStart(64, '0');

const cliente = {
  id: 'c1', nome: 'Maria das Graças', cpf: '529.982.247-25', nascimento: '1960-03-05', telefone: '91999110001', responsavelId: 'u1', obs: 'SEGREDO INTERNO',
  documentos: [{ id: 'd1', nome: 'RG e CPF', entregue: false }, { id: 'd2', nome: 'Laudos (se tiver)', entregue: false }], anotacoes: [{ id: 'a', data: '2026-12-01', usuarioId: 'u1', texto: 'SEGREDO INTERNO' }],
};
const processo = { id: 'p1', clienteId: 'c1', numero: '1001', tipo: 'JEF', assunto: 'BPC', responsavelId: 'u1', etapas: [{ etapa: 'Sentença', data: '2026-12-01', resultado: 'improcedente', obs: 'SEGREDO INTERNO' }] };

let gravados: { url: string; metodo: string; corpo: any }[] = [];
let lidos: string[] = [];
function banco(token: string, t: { envios?: unknown[]; acesso?: object; config?: object; acessos?: unknown[]; falharRegistro?: boolean; compromissos?: unknown[]; confirmacoes?: object } = {}) {
  gravados = []; lidos = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
    const metodo = init.method || 'GET';
    if (metodo !== 'GET') {
      gravados.push({ url, metodo, corpo: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
      if (t.falharRegistro && url.includes('/portal_envios')) return new Response('erro', { status: 500 });
      return new Response(url.includes('/storage/') ? '{}' : null, { status: url.includes('/storage/') ? 200 : 201 });
    }
    lidos.push(url);
    const tabela = url.split('/rest/v1/')[1].split('?')[0];
    if (tabela === 'portal_acessos') return json(t.acessos || (url.includes(`token=eq.${token}`) ? [{ escritorio_id: EID, cliente_id: 'c1', confirmacoes: t.confirmacoes || {} }] : []));
    if (tabela === 'compromissos') return json((t.compromissos || []).map((dados) => ({ dados })));
    if (tabela === 'escritorios') return json([{ nome: 'Silva Adv', marca: {} }]);
    if (tabela === 'portal_envios') return json(t.envios || []);
    if (tabela === 'perfis') return json([{ auth_id: 'adm', email: 'a@x', nome: 'Adm', papel: 'advogado' }, { auth_id: 'u1', email: 'u@x', nome: 'Ana', papel: 'equipe' }]);
    if (tabela === 'config') return json([{ dados: t.config || {} }]);
    if (tabela === 'clientes') return json([{ dados: cliente }]);
    if (tabela === 'processos') return json([{ dados: processo }]);
    return json([]);
  }));
}

beforeEach(() => Object.assign(process.env, { SUPABASE_URL: 'https://banco.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_x', SMTP_HOST: '' }));
afterEach(() => vi.unstubAllGlobals());

describe('portal do cliente', () => {
  it('link errado ou desativado não abre nem diz nada do cliente', async () => {
    banco(novoToken());
    await expect(atenderPortal('inicio', { token: 'f'.repeat(64) })).rejects.toMatchObject({ status: 404 });
    await expect(atenderPortal('inicio', { token: "x' or 1=1" })).rejects.toMatchObject({ status: 404 });
  });

  it('antes de confirmar quem é, só aparece o nome do escritório', async () => {
    const token = novoToken(); banco(token);
    expect(await atenderPortal('inicio', { token })).toEqual({ escritorio: { nome: 'Silva Adv', logo: undefined } });
    await expect(atenderPortal('dados', { token })).rejects.toMatchObject({ status: 401 });
    await expect(atenderPortal('enviar', { token, sessao: 'x.y', conteudo: JPG })).rejects.toMatchObject({ status: 401 });
  });

  it('CPF e nascimento certos: entra, sem anotação interna nem resultado da sentença', async () => {
    const token = novoToken(); banco(token);
    await expect(atenderPortal('entrar', { token, cpf: '52998224725', nascimento: '1960-03-06' })).rejects.toMatchObject({ status: 401 });
    const r: any = await atenderPortal('entrar', { token, cpf: '52998224725', nascimento: '1960-03-05' });
    expect(r.portal).toMatchObject({ nome: 'Maria', processos: [{ numero: '1001', fase: 'Sentença' }], documentos: [{ id: 'd1', situacao: 'falta' }, { id: 'd2', situacao: 'se_tiver' }] });
    expect(JSON.stringify(r)).not.toMatch(/SEGREDO|improcedente|529/);
    expect(sessaoValida(token, r.sessao)).toBe(true);
    // Toda leitura de dados passa pelo escritório do link
    expect(lidos.filter((u) => /\/(clientes|processos|audiencias|tarefas|portal_envios)\?/.test(u)).every((u) => u.includes(`escritorio_id=eq.${EID}`))).toBe(true);
  });

  it('bloqueia depois de 8 tentativas no mesmo link', async () => {
    const token = novoToken(); banco(token);
    for (let i = 0; i < 8; i++) await expect(atenderPortal('entrar', { token, cpf: '1', nascimento: '2000-01-01' })).rejects.toMatchObject({ status: 401 });
    await expect(atenderPortal('entrar', { token, cpf: '52998224725', nascimento: '1960-03-05' })).rejects.toMatchObject({ status: 429 });
  });

  it('a sessão vale só para o próprio link e por tempo limitado', () => {
    const s = criarSessao('a', 1_800_000_000_000);
    expect(sessaoValida('a', s, 1_800_000_000_000)).toBe(true);
    expect(sessaoValida('b', s, 1_800_000_000_000)).toBe(false);
    expect(sessaoValida('a', s, 1_800_000_000_000 + 5 * 3600_000)).toBe(false);
    expect(sessaoValida('a', s.replace(/^\d{13}/, '1900000000000'), 1_800_000_000_000)).toBe(false);
  });

  it('arquivo recebido: guarda na pasta do cliente, registra para conferência e avisa o responsável', async () => {
    const token = novoToken(); banco(token);
    await atenderPortal('enviar', { token, sessao: criarSessao(token), documentoId: 'd1', nome: '../../minha<foto>.exe', conteudo: JPG });
    const guardado = gravados.find((g) => g.url.includes('/storage/'))!;
    expect(guardado.url).toMatch(new RegExp(`/object/documentos/${EID}/c1/[0-9a-f-]{36}\\.jpg$`));
    const reg = gravados.find((g) => g.url.includes('/portal_envios'))!.corpo;
    expect(reg).toMatchObject({ escritorio_id: EID, cliente_id: 'c1', documento_id: 'd1', documento_nome: 'RG e CPF', tipo: 'image/jpeg' });
    expect(reg.nome).not.toMatch(/[/\\<>]/);
    const aviso = gravados.find((g) => g.url.includes('/notificacoes'))!.corpo;
    expect(aviso.map((x: any) => x.dados.paraId)).toEqual(['u1']);
    // Não dá baixa sozinho no cadastro do cliente
    expect(gravados.some((g) => g.url.includes('/clientes'))).toBe(false);
  });

  it('recusa arquivo que não é foto nem PDF e documento de fora da lista', async () => {
    const token = novoToken(); banco(token);
    const sessao = criarSessao(token);
    await expect(atenderPortal('enviar', { token, sessao, nome: 'a.jpg', conteudo: Buffer.from('<script>').toString('base64') })).rejects.toMatchObject({ status: 400 });
    await expect(atenderPortal('enviar', { token, sessao, documentoId: 'outro', conteudo: JPG })).rejects.toMatchObject({ status: 400 });
    expect(gravados).toEqual([]);
    expect(tipoDoArquivo(Buffer.from('%PDF-1.7'))?.ext).toBe('pdf');
  });

  it('se o registro falhar, o arquivo não fica perdido no armazenamento', async () => {
    const token = novoToken(); banco(token, { falharRegistro: true });
    await expect(atenderPortal('enviar', { token, sessao: criarSessao(token), conteudo: JPG })).rejects.toThrow();
    expect(gravados.filter((g) => g.url.includes('/storage/')).map((g) => g.metodo)).toEqual(['POST', 'DELETE']);
  });
});

describe('lembrete de documentos', () => {
  const esc = { id: EID, slug: 'silva', nome: 'Silva Adv', dominios: [], plano: 'recruta', whatsapp: {} };
  const acesso = (pedido_em: string, pedidos: number) => [{ token: 'a'.repeat(64), cliente_id: 'c1', pedido_em, pedidos, criado_em: pedido_em, ultimo_acesso: null }];

  it('5 dias depois do pedido, avisa o responsável e conta o lembrete', async () => {
    banco('', { acessos: acesso('2026-12-01T10:00:00Z', 1) });
    expect(await rodarDocumentos(esc, '2026-12-07')).toMatchObject({ lembretes: 1, aEquipe: 1, aoCliente: 0 });
    expect(gravados.find((g) => g.metodo === 'PATCH')!.corpo.pedidos).toBe(2);
    expect(gravados.find((g) => g.url.includes('/notificacoes'))!.corpo[0].dados.trecho).toContain('RG e CPF');
  });

  it('não lembra antes da hora, depois do 3º lembrete, nem do que já chegou', async () => {
    banco('', { acessos: acesso('2026-12-04T10:00:00Z', 1) });
    expect(await rodarDocumentos(esc, '2026-12-07')).toMatchObject({ lembretes: 0 });
    banco('', { acessos: acesso('2026-11-01T10:00:00Z', 4) });
    expect(await rodarDocumentos(esc, '2026-12-07')).toMatchObject({ lembretes: 0 });
    banco('', { acessos: acesso('2026-11-01T10:00:00Z', 1), envios: [{ documento_id: 'd1', situacao: 'conferir', enviado_em: '2026-12-01', nome: 'x' }] });
    expect(await rodarDocumentos(esc, '2026-12-07')).toMatchObject({ lembretes: 0 });
    expect(gravados).toEqual([]);
  });
});

const pericia = { id: 'k', titulo: 'Perícia às 09:30 — Maria', data: '2099-12-20', origem: 'audiencia', responsavelId: 'u1', status: 'pendente', processoId: 'p1' };

describe('presença e lembrete de perícia', () => {
  it('o cliente confirma uma data dele; a equipe é avisada; repetir não faz nada', async () => {
    const chave = 'p1|Perícia|2099-12-20|09:30';
    const token = novoToken(); banco(token, { compromissos: [pericia] });
    const sessao = criarSessao(token);
    const r: any = await atenderPortal('confirmar', { token, sessao, chave });
    expect(r.portal.compromissos[0].confirmado).toBe(true);
    expect(Object.keys(gravados.find((g) => g.metodo === 'PATCH')!.corpo.confirmacoes)).toEqual([chave]);
    expect(gravados.find((g) => g.url.includes('/notificacoes'))!.corpo[0].dados).toMatchObject({ paraId: 'u1', link: '/processos/p1' });
    await expect(atenderPortal('confirmar', { token, sessao, chave: 'p2|Perícia|2099-12-20|09:30' })).rejects.toMatchObject({ status: 409 });
    await expect(atenderPortal('confirmar', { token, sessao: 'x', chave })).rejects.toMatchObject({ status: 401 });
    banco(token, { compromissos: [pericia], confirmacoes: { [chave]: 'x' } });
    await atenderPortal('confirmar', { token, sessao, chave });
    expect(gravados).toEqual([]);
  });

  const esc = { id: EID, slug: 'silva', nome: 'Silva Adv', dominios: [], plano: 'recruta', whatsapp: {} };
  it('2 dias antes avisa o responsável; fora da hora não avisa', async () => {
    banco('', { compromissos: [pericia], acessos: [] });
    expect(await rodarCompromissos(esc, '2099-12-18')).toMatchObject({ lembretes: 1, avisos: 1, aoCliente: 0 });
    expect(gravados[0].corpo[0].dados.tarefaTitulo).toBe('Lembrar o cliente: Maria das Graças');
    banco('', { compromissos: [pericia], acessos: [] });
    expect(await rodarCompromissos(esc, '2099-12-15')).toEqual({ lembretes: 0 });
  });

  it('direto ao cliente: manda uma vez pelo WhatsApp e, se falhar, pede para a equipe avisar', async () => {
    process.env.EVOLUTION_API_KEY = 'k';
    const comZap = { ...esc, whatsapp: { instancia: 'silva' } };
    const config = { automacoes: { compromissoDireto: true } };
    banco('', { compromissos: [pericia], acessos: [], config });
    expect(await rodarCompromissos(comZap, '2099-12-18')).toMatchObject({ aoCliente: 1, falhas: 0 });
    const zap = gravados.filter((g) => g.url.includes('/message/sendText/silva'));
    expect(zap).toHaveLength(1);
    expect(zap[0].corpo).toMatchObject({ number: '5591999110001' });
    // Avisado antes de enviar: servidor reiniciado não repete
    expect(gravados.findIndex((g) => g.url.includes('/notificacoes'))).toBeLessThan(gravados.indexOf(zap[0]));
    banco('', { compromissos: [pericia], acessos: [], config });
    const normal = globalThis.fetch;
    vi.stubGlobal('fetch', (u: string, i: any) => (u.includes('sendText') ? Promise.resolve(new Response('x', { status: 500 })) : normal(u, i)));
    expect(await rodarCompromissos(comZap, '2099-12-18')).toMatchObject({ aoCliente: 0, falhas: 1 });
    expect(gravados.at(-1)!.corpo[0].dados.tarefaTitulo).toContain('NÃO chegou');
    delete process.env.EVOLUTION_API_KEY;
  });
});
