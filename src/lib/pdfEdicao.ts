// Edições de PDF feitas no próprio computador (pdf-lib): organizar, girar, numerar, marca-d'água, cortar e
// carimbar uma imagem (assinatura). Recebem e devolvem bytes, então rodam também nos testes (Node).
import { degrees, PDFDocument, PDFPage, rgb, StandardFonts } from 'pdf-lib';

export async function abrirPdf(bytes: Uint8Array | ArrayBuffer, nome = 'arquivo'): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(bytes);
  } catch (e) {
    if (String(e).includes('encrypted')) throw new Error(`"${nome}" está protegido por senha. Use "Desbloquear PDF" antes.`);
    throw new Error(`Não foi possível ler "${nome}". Confira se é um PDF válido (ou use "Reparar PDF").`);
  }
}

const MM = 72 / 25.4;
export type Giro = 0 | 90 | 180 | 270;
const normalizarGiro = (g: number): Giro => ((((Math.round(g / 90) * 90) % 360) + 360) % 360) as Giro;

/** Nova ordem das páginas (índices a partir de 0), cada uma com giro extra. Páginas fora da lista saem. */
export async function organizar(bytes: Uint8Array, paginas: { indice: number; giro?: number }[]): Promise<Uint8Array> {
  const origem = await abrirPdf(bytes);
  const total = origem.getPageCount();
  if (!paginas.length) throw new Error('O PDF final precisa ter pelo menos uma página.');
  if (paginas.some((p) => p.indice < 0 || p.indice >= total)) throw new Error('Página inexistente na lista.');
  const doc = await PDFDocument.create();
  const copias = await doc.copyPages(origem, paginas.map((p) => p.indice));
  copias.forEach((pg, i) => {
    const extra = paginas[i].giro || 0;
    if (extra) pg.setRotation(degrees(normalizarGiro(pg.getRotation().angle + extra)));
    doc.addPage(pg);
  });
  return doc.save();
}

/** Gira as páginas indicadas (todas, se a lista vier vazia). */
export async function girar(bytes: Uint8Array, graus: number, alvo: number[] = []): Promise<Uint8Array> {
  const doc = await abrirPdf(bytes);
  const quais = new Set(alvo.length ? alvo : doc.getPageIndices());
  doc.getPages().forEach((pg, i) => { if (quais.has(i)) pg.setRotation(degrees(normalizarGiro(pg.getRotation().angle + graus))); });
  return doc.save();
}

/** Só as páginas escolhidas, na ordem do documento (extrair) — ou todas menos elas (remover). */
export async function selecionarPaginas(bytes: Uint8Array, paginas: number[], modo: 'manter' | 'remover'): Promise<Uint8Array> {
  const total = (await abrirPdf(bytes)).getPageCount();
  const escolhidas = new Set(paginas);
  const ficam = Array.from({ length: total }, (_, i) => i).filter((i) => (modo === 'manter' ? escolhidas.has(i) : !escolhidas.has(i)));
  if (!ficam.length) throw new Error(modo === 'remover' ? 'Não dá para remover todas as páginas.' : 'Escolha pelo menos uma página.');
  return organizar(bytes, ficam.map((indice) => ({ indice })));
}

// Helvetica só escreve o alfabeto Latin-1 (WinAnsi): tira o que ela não sabe desenhar (emoji etc.)
const WINANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export const textoDesenhavel = (s: string) => Array.from(String(s || '')).filter((c) => c.charCodeAt(0) <= 0xff || WINANSI_EXTRA.includes(c)).join('');

/** Ponto da página onde o texto entra, respeitando o giro (o texto sai sempre "em pé" para quem lê). */
function posicionar(pg: PDFPage, ondeX: 'esquerda' | 'centro' | 'direita', ondeY: 'topo' | 'base', larguraTexto: number, margem: number) {
  // Caixa visível (CropBox), que pode não começar em 0,0 nem ter o tamanho da MediaBox (comum em escaneados)
  const { x: ox, y: oy, width, height } = pg.getCropBox();
  const p = posicionarNaCaixa(pg, ondeX, ondeY, larguraTexto, margem, width, height);
  return { ...p, x: p.x + ox, y: p.y + oy };
}

function posicionarNaCaixa(pg: PDFPage, ondeX: 'esquerda' | 'centro' | 'direita', ondeY: 'topo' | 'base', larguraTexto: number, margem: number, width: number, height: number) {
  const giro = normalizarGiro(pg.getRotation().angle);
  const [W, H] = giro === 90 || giro === 270 ? [height, width] : [width, height];
  const x = ondeX === 'esquerda' ? margem : ondeX === 'direita' ? W - margem - larguraTexto : (W - larguraTexto) / 2;
  const y = ondeY === 'base' ? margem : H - margem;
  // Converte do espaço "como se vê" para o espaço da página
  if (giro === 90) return { x: width - y, y: x, rotate: degrees(90) };
  if (giro === 180) return { x: width - x, y: height - y, rotate: degrees(180) };
  if (giro === 270) return { x: y, y: height - x, rotate: degrees(270) };
  return { x, y, rotate: degrees(0) };
}

export type PosicaoNumero = 'base-centro' | 'base-direita' | 'base-esquerda' | 'topo-direita' | 'topo-centro';
export interface OpcoesNumeros { posicao: PosicaoNumero; formato: 'n' | 'n-de-t' | 'pagina-n'; inicio: number; tamanho: number; pularPrimeira: boolean }

export async function numerar(bytes: Uint8Array, o: OpcoesNumeros): Promise<Uint8Array> {
  const doc = await abrirPdf(bytes);
  const fonte = await doc.embedFont(StandardFonts.Helvetica);
  const paginas = doc.getPages();
  const total = paginas.length - (o.pularPrimeira ? 1 : 0) + (o.inicio - 1);
  const [vert, horiz] = o.posicao.split('-') as ['topo' | 'base', 'esquerda' | 'centro' | 'direita'];
  paginas.forEach((pg, i) => {
    if (o.pularPrimeira && i === 0) return;
    const n = i + o.inicio - (o.pularPrimeira ? 1 : 0);
    const texto = o.formato === 'n' ? `${n}` : o.formato === 'n-de-t' ? `${n} de ${total}` : `Página ${n}`;
    const larg = fonte.widthOfTextAtSize(texto, o.tamanho);
    const p = posicionar(pg, horiz, vert, larg, 28);
    pg.drawText(texto, { x: p.x, y: vert === 'topo' && p.rotate.angle === 0 ? p.y - o.tamanho : p.y, rotate: p.rotate, size: o.tamanho, font: fonte, color: rgb(0.15, 0.15, 0.15) });
  });
  return doc.save();
}

export const CORES_MARCA = { cinza: rgb(0.45, 0.45, 0.45), vermelho: rgb(0.8, 0.1, 0.1), azul: rgb(0.1, 0.25, 0.7) };
export interface OpcoesMarca { texto: string; tamanho: number; opacidade: number; cor: keyof typeof CORES_MARCA; diagonal: boolean }

/** Texto atravessado no meio de cada página ("CÓPIA", "CONFIDENCIAL", "USO EXCLUSIVO DO INSS"...). */
export async function marcaDagua(bytes: Uint8Array, o: OpcoesMarca): Promise<Uint8Array> {
  const texto = textoDesenhavel(o.texto).trim();
  if (!texto) throw new Error('Escreva o texto da marca-d\'água.');
  const doc = await abrirPdf(bytes);
  const fonte = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const pg of doc.getPages()) {
    const { x: ox, y: oy, width, height } = pg.getCropBox();
    // Diminui a letra se o texto não couber na diagonal da página
    const diag = o.diagonal ? Math.hypot(width, height) * 0.8 : width * 0.85;
    const tam = Math.min(o.tamanho, diag / Math.max(1, fonte.widthOfTextAtSize(texto, 1)));
    const larg = fonte.widthOfTextAtSize(texto, tam);
    const ang = o.diagonal ? Math.atan2(height, width) : 0;
    // Centro da página, recuando metade do texto ao longo do ângulo
    const x = ox + width / 2 - (Math.cos(ang) * larg) / 2 + (Math.sin(ang) * tam) / 3;
    const y = oy + height / 2 - (Math.sin(ang) * larg) / 2 - (Math.cos(ang) * tam) / 3;
    pg.drawText(texto, { x, y, size: tam, font: fonte, color: CORES_MARCA[o.cor], opacity: Math.min(1, Math.max(0.05, o.opacidade)), rotate: degrees((ang * 180) / Math.PI) });
  }
  return doc.save();
}

export interface Margens { topo: number; base: number; esquerda: number; direita: number }

/** Corta as bordas (em milímetros) de todas as páginas, a partir do que já aparece (CropBox) e como a página é vista (giro). */
export async function cortar(bytes: Uint8Array, m: Margens): Promise<Uint8Array> {
  const doc = await abrirPdf(bytes);
  for (const pg of doc.getPages()) {
    const { x, y, width, height } = pg.getCropBox();
    // Topo/base/esquerda/direita de quem lê → lados da página no PDF, conforme o giro
    const v = { topo: m.topo * MM, base: m.base * MM, esquerda: m.esquerda * MM, direita: m.direita * MM };
    const giro = normalizarGiro(pg.getRotation().angle);
    const [t, d, b, e] = giro === 90 ? [v.direita, v.base, v.esquerda, v.topo] : giro === 180 ? [v.base, v.esquerda, v.topo, v.direita]
      : giro === 270 ? [v.esquerda, v.topo, v.direita, v.base] : [v.topo, v.direita, v.base, v.esquerda];
    if (e + d >= width - 36 || t + b >= height - 36) throw new Error('As margens cortam a página inteira. Use valores menores.');
    pg.setMediaBox(x + e, y + b, width - e - d, height - t - b);
    pg.setCropBox(x + e, y + b, width - e - d, height - t - b);
  }
  return doc.save();
}

/** Retângulo em frações da página vista na tela (0 a 1, origem no canto de cima à esquerda). */
export interface Area { pagina: number; x: number; y: number; largura: number; altura: number }

/** Coloca uma imagem PNG (assinatura, carimbo) na área escolhida. */
export async function carimbarImagem(bytes: Uint8Array, png: Uint8Array, areas: Area[]): Promise<Uint8Array> {
  const doc = await abrirPdf(bytes);
  const img = await doc.embedPng(png);
  const paginas = doc.getPages();
  for (const a of areas) {
    const pg = paginas[a.pagina];
    if (!pg) throw new Error('Página inexistente.');
    if (normalizarGiro(pg.getRotation().angle) !== 0) throw new Error('Esta página está girada. Use "Girar PDF" para deixá-la em pé e tente de novo.');
    const { x, y, width, height } = pg.getCropBox();
    const w = a.largura * width, h = a.altura * height;
    // Mantém a proporção da imagem dentro da área
    const escala = Math.min(w / img.width, h / img.height);
    const iw = img.width * escala, ih = img.height * escala;
    pg.drawImage(img, { x: x + a.x * width + (w - iw) / 2, y: y + height - a.y * height - h + (h - ih) / 2, width: iw, height: ih });
  }
  return doc.save();
}

/** "1-3, 5" → índices [0,1,2,4] sem repetir, dentro do total. */
export function lerPaginas(texto: string, total: number): number[] {
  const out = new Set<number>();
  for (const parte of String(texto || '').split(/[,;\s]+/).filter(Boolean)) {
    const m = parte.match(/^(\d+)(?:-(\d*))?$/);
    if (!m) throw new Error(`Não entendi "${parte}". Use números e traços, como 1-3, 5.`);
    const ini = Number(m[1]);
    const fim = m[2] === undefined ? ini : m[2] === '' ? total : Number(m[2]);
    if (ini < 1 || fim > total || ini > fim) throw new Error(`"${parte}" não existe: o documento tem ${total} página${total > 1 ? 's' : ''}.`);
    for (let i = ini; i <= fim; i++) out.add(i - 1);
  }
  if (!out.size) throw new Error('Informe as páginas. Ex.: 1-3, 5');
  return [...out].sort((a, b) => a - b);
}
