import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { agendaIcs, processarEmailInss, rodarAlertas, rodarCobranca } from './automacoes/rotinas.js';

const EID = '00000000-0000-0000-0000-00000000000a';
const esc = { id: EID, slug: 'silva', nome: 'Silva Adv', dominios: [], plano: 'recruta', whatsapp: {} };
const json = (d: unknown) => new Response(JSON.stringify(d), { status: 200 });

let gravados: { url: string; metodo: string; corpo: any }[] = [];
function banco(tabelas: Record<string, unknown[]>, extra: (url: string) => Response | null = () => null) {
  gravados = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
    const metodo = init.method || 'GET';
    if (metodo !== 'GET') { gravados.push({ url, metodo, corpo: init.body ? JSON.parse(init.body) : undefined }); return new Response(null, { status: 201 }); }
    const e = extra(url);
    if (e) return e;
    const tabela = url.split('/rest/v1/')[1].split('?')[0];
    if (tabela === 'config') return json([{ dados: { oabs: [{ numero: '1', uf: 'PA' }], feriadosExtras: [] } }]);
    if (tabela === 'perfis') return json([{ auth_id: 'adm', email: 'adm@x.com', nome: 'Adm', papel: 'advogado' }, { auth_id: 'u1', email: 'u1@x.com', nome: 'Ana', papel: 'equipe' }]);
    const linhas = tabelas[tabela] || [];
    return json(url.includes('select=id&') ? linhas.map((d: any) => ({ id: d.id })) : linhas.map((d) => ({ dados: d })));
  }));
}

beforeEach(() => Object.assign(process.env, { SUPABASE_URL: 'https://banco.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_x', SMTP_HOST: '' }));
afterEach(() => vi.unstubAllGlobals());

describe('automações no servidor', () => {
  it('alertas: avisa D-2 o responsável e D-0 também o administrador, sem repetir', async () => {
    banco({ compromissos: [
      { id: 'c1', titulo: 'Réplica', data: '2026-12-03', origem: 'judicial', responsavelId: 'u1', status: 'pendente' },
      { id: 'c2', titulo: 'Recurso', data: '2026-12-01', origem: 'judicial', responsavelId: 'u1', status: 'pendente' },
    ], notificacoes: [{ id: 'alerta-c1-d2-u1' }] });
    const r = await rodarAlertas(esc, '2026-12-01');
    expect(r).toMatchObject({ alertas: 2, notificacoes: 2, emails: 0 });
    const ids = gravados.filter((g) => g.url.includes('/notificacoes')).flatMap((g) => g.corpo.map((x: any) => x.id));
    expect(ids.sort()).toEqual(['alerta-c2-d0-adm', 'alerta-c2-d0-u1']);
  });

  it('e-mail do INSS com exigência: prazo de 30 dias para o responsável do processo do cliente', async () => {
    const email = { id: 'abcdef0123456789abcdef0123456789', clienteId: 'cl1', para: 'x@clientes', de: 'Meu INSS <nao-responda@inss.gov.br>', assunto: 'Exigência no seu requerimento', texto: 'Protocolo 987654321. Cumpra a exigência.', recebidoEm: '2026-12-01T12:00:00Z', lido: false };
    banco({ clientes: [{ id: 'cl1', nome: 'Maria' }], processos: [{ id: 'p1', clienteId: 'cl1', responsavelId: 'u1', numero: '1', etapas: [] }] },
      (url) => (url.includes('emails_recebidos?select=escritorio_id') ? json([{ escritorio_id: EID, dados: email }]) : null));
    const c = await processarEmailInss(email.id, '2026-12-01');
    expect(c).toMatchObject({ id: `inss-${email.id}`, data: '2026-12-31', responsavelId: 'u1', processoId: 'p1', origem: 'inss' });
    expect(gravados.some((g) => g.url.includes('/compromissos') && g.corpo[0].dados.id === c!.id)).toBe(true);
    const lido = gravados.find((g) => g.url.includes('/emails_recebidos'))!.corpo[0].dados;
    expect(lido.inss).toMatchObject({ tipo: 'exigencia', compromissoId: c!.id, protocolo: '987654321' });
  });

  it('cobrança: aviso no dia 5 e só leitura no 11º dia', async () => {
    banco({}, (url) => (url.includes('escritorios?select=id,slug,nome,dominios,cobranca')
      ? json([
        { id: EID, slug: 'silva', nome: 'Silva', dominios: [], somente_leitura: false, cobranca: { atrasoDesde: '2026-11-26', avisos: [1] } },
        { id: '00000000-0000-0000-0000-00000000000b', slug: 'souza', nome: 'Souza', dominios: [], somente_leitura: false, cobranca: { atrasoDesde: '2026-11-20', avisos: [1, 5, 9] } },
      ])
      : null));
    const r = await rodarCobranca('2026-12-01');
    expect(r).toMatchObject({ emAtraso: 2, avisos: 2, bloqueados: 1 });
    const patches = gravados.filter((g) => g.metodo === 'PATCH');
    expect(patches[0].corpo).toEqual({ cobranca: { atrasoDesde: '2026-11-26', avisos: [1, 5] } });
    expect(patches[1].corpo).toMatchObject({ somente_leitura: true, cobranca: { avisos: [1, 5, 9, 11] } });
  });

  it('agenda: token inválido não consulta o banco', async () => {
    banco({});
    expect(await agendaIcs('../../etc')).toBeNull();
    expect(await agendaIcs('a'.repeat(64))).toBeNull(); // token sem link
  });
});
