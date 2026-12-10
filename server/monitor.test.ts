import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calcularDv } from '../src/lib/cnj.js';

// Sem esperas de verdade (as rotinas pausam entre consultas por causa dos limites do DJEN e do CNJ)
vi.mock('./http.js', async (original) => ({ ...(await original<typeof import('./http.js')>()), esperar: async () => {} }));
const { rodarDataJud } = await import('./monitor/rotinas.js');
const { todasComunicacoesPorOab } = await import('./integracoes/djen.js');

const EID = '00000000-0000-0000-0000-00000000000a';
const esc = { id: EID, slug: 'silva', nome: 'Silva Adv', dominios: [], plano: 'imperador', whatsapp: {} } as any;
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status });
const NUMERO = `1001234-${calcularDv('1001234', '2025', '4', '01', '3900')}.2025.4.01.3900`;

beforeEach(() => Object.assign(process.env, { SUPABASE_URL: 'https://banco.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_x', DATAJUD_ATIVO: '1' }));
afterEach(() => { vi.unstubAllGlobals(); delete process.env.DATAJUD_ATIVO; });

describe('monitor', () => {
  it('DataJud não apaga o que a equipe editou enquanto a rotina rodava', async () => {
    const original = { id: 'p1', numero: NUMERO, clienteId: 'c1', responsavelId: 'u1', etapas: [], obs: '' };
    const editado = { ...original, responsavelId: 'u2', obs: 'mudou durante a rotina' };
    let leituras = 0;
    const gravados: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: any = {}) => {
      if (url.includes('datajud')) {
        const digitos = NUMERO.replace(/\D/g, '');
        return json({ hits: { hits: [{ _source: { numeroProcesso: digitos, tribunal: 'TRF1', movimentos: [{ dataHora: '2026-12-01T10:00:00', nome: 'Juntada' }] } }] } });
      }
      if ((init.method || 'GET') !== 'GET') { if (url.includes('/processos')) gravados.push(...JSON.parse(init.body)); return new Response(null, { status: 201 }); }
      if (url.includes('/processos?')) return json([{ dados: leituras++ === 0 ? original : editado }]);
      return json([]);
    }));
    const r = await rodarDataJud(esc);
    expect(r).toMatchObject({ encontrados: 1, atualizados: 1 });
    expect(gravados).toHaveLength(1);
    expect(gravados[0].dados).toMatchObject({ responsavelId: 'u2', obs: 'mudou durante a rotina' });
    expect(gravados[0].dados.movimentosOficiais[0].nome).toBe('Juntada');
  });

  it('DJEN: importa além de 500 comunicações e tenta de novo quando o limite estoura', async () => {
    const paginas: number[] = [];
    let estourou = false;
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const n = Number(new URL(url).searchParams.get('pagina'));
      if (n === 3 && !estourou) { estourou = true; return json({ message: 'limite' }, 429); }
      paginas.push(n);
      const itens = Array.from({ length: n < 8 ? 100 : 50 }, (_, i) => ({ id: n * 1000 + i, texto: 'x' }));
      return json({ count: 750, items: itens });
    }));
    const r = await todasComunicacoesPorOab('12345', 'PA', '2026-12-01', '2026-12-03', { pausaMs: 0, esperaLimiteMs: 0 });
    expect(r.itens).toHaveLength(750);
    expect(r.truncado).toBe(false);
    expect(paginas).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const cortado = await todasComunicacoesPorOab('12345', 'PA', '2026-12-01', '2026-12-03', { pausaMs: 0, esperaLimiteMs: 0, maxPaginas: 2 });
    expect(cortado).toMatchObject({ truncado: true, total: 750 });
    expect(cortado.itens).toHaveLength(200);
  });
});
