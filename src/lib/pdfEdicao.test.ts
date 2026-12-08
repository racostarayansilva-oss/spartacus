import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { carimbarImagem, cortar, girar, lerPaginas, marcaDagua, numerar, organizar, selecionarPaginas, textoDesenhavel } from './pdfEdicao';

/** PDF de teste: n páginas A4, cada uma com "Página X" escrito. */
async function pdfDe(n: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const f = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= n; i++) doc.addPage([595, 842]).drawText(`Pagina ${i}`, { x: 50, y: 800, size: 12, font: f });
  return doc.save();
}
const abrir = (b: Uint8Array) => PDFDocument.load(b);
// PNG 1×1 transparente
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (c) => c.charCodeAt(0));

describe('Edição de PDF no navegador', () => {
  it('organiza: nova ordem, tira páginas e gira', async () => {
    const r = await abrir(await organizar(await pdfDe(4), [{ indice: 3 }, { indice: 0, giro: 90 }]));
    expect(r.getPageCount()).toBe(2);
    expect(r.getPage(1).getRotation().angle).toBe(90);
    await expect(organizar(await pdfDe(2), [])).rejects.toThrow(/pelo menos uma/);
    await expect(organizar(await pdfDe(2), [{ indice: 5 }])).rejects.toThrow(/inexistente/);
  });

  it('gira todas ou só algumas (soma ao giro que já existe)', async () => {
    const r = await abrir(await girar(await girar(await pdfDe(3), 90, [1]), 270));
    expect(r.getPages().map((p) => p.getRotation().angle)).toEqual([270, 0, 270]);
  });

  it('extrai e remove páginas', async () => {
    const pdf = await pdfDe(5);
    expect((await abrir(await selecionarPaginas(pdf, [1, 3], 'manter'))).getPageCount()).toBe(2);
    expect((await abrir(await selecionarPaginas(pdf, [0], 'remover'))).getPageCount()).toBe(4);
    await expect(selecionarPaginas(pdf, [0, 1, 2, 3, 4], 'remover')).rejects.toThrow(/todas/);
  });

  it('lê listas de páginas', () => {
    expect(lerPaginas('1-3, 5', 6)).toEqual([0, 1, 2, 4]);
    expect(lerPaginas('4-', 6)).toEqual([3, 4, 5]);
    expect(() => lerPaginas('7', 6)).toThrow(/6 páginas/);
    expect(() => lerPaginas('a', 6)).toThrow(/Não entendi/);
  });

  it('numera, põe marca-d\'água e corta sem quebrar o arquivo', async () => {
    const pdf = await pdfDe(3);
    const num = await numerar(pdf, { posicao: 'base-direita', formato: 'n-de-t', inicio: 1, tamanho: 10, pularPrimeira: true });
    expect((await abrir(num)).getPageCount()).toBe(3);
    expect(num.length).toBeGreaterThan(pdf.length);
    const marca = await marcaDagua(pdf, { texto: 'CÓPIA 😀', tamanho: 60, opacidade: 0.2, cor: 'cinza', diagonal: true });
    expect((await abrir(marca)).getPageCount()).toBe(3);
    await expect(marcaDagua(pdf, { texto: '😀', tamanho: 60, opacidade: 0.2, cor: 'cinza', diagonal: true })).rejects.toThrow(/texto/);
    const cortado = await abrir(await cortar(pdf, { topo: 10, base: 10, esquerda: 20, direita: 20 }));
    expect(Math.round(cortado.getPage(0).getMediaBox().width)).toBe(Math.round(595 - 40 * (72 / 25.4)));
    await expect(cortar(pdf, { topo: 0, base: 0, esquerda: 150, direita: 150 })).rejects.toThrow(/inteira/);
  });

  it('carimba a assinatura (PNG) na área escolhida', async () => {
    const r = await carimbarImagem(await pdfDe(2), PNG, [{ pagina: 1, x: 0.6, y: 0.8, largura: 0.3, altura: 0.1 }]);
    expect((await abrir(r)).getPageCount()).toBe(2);
    await expect(carimbarImagem(await pdfDe(1), PNG, [{ pagina: 3, x: 0, y: 0, largura: 0.1, altura: 0.1 }])).rejects.toThrow(/inexistente/);
  });

  it('tira do texto o que a fonte não consegue escrever', () => {
    expect(textoDesenhavel('Cópia — “fiel” 😀')).toBe('Cópia — “fiel” ');
  });

  it('corta e numera dentro da área visível (CropBox fora da origem) e respeita o giro', async () => {
    const d = await PDFDocument.create();
    const pg = d.addPage([600, 800]);
    pg.setCropBox(50, 100, 500, 600);
    const g = d.addPage([600, 800]);
    g.setRotation({ type: 'degrees', angle: 90 } as any);
    const bytes = await d.save();
    const cortado = await PDFDocument.load(await cortar(bytes, { topo: 10, base: 0, esquerda: 0, direita: 0 }));
    const c0 = cortado.getPage(0).getCropBox();
    expect(c0.x).toBeCloseTo(50); expect(c0.y).toBeCloseTo(100);
    expect(c0.height).toBeCloseTo(600 - 10 * 72 / 25.4);
    // Página girada 90°: o "topo" de quem lê é o lado direito da página no PDF
    const c1 = cortado.getPage(1).getCropBox();
    expect(c1.width).toBeCloseTo(600 - 10 * 72 / 25.4); expect(c1.height).toBeCloseTo(800);
    await expect(numerar(bytes, { posicao: 'base-centro', formato: 'n', inicio: 1, tamanho: 11, pularPrimeira: false })).resolves.toBeInstanceOf(Uint8Array);
  });
});
