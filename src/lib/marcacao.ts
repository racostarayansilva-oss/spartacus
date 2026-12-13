// Lê a marcação simples (Markdown) que a IA usa na resposta e devolve blocos para a tela desenhar.
// Nada vira HTML: a tela monta os elementos, então texto vindo da IA nunca é executado.

export interface Trecho { t: string; estilo?: 'negrito' | 'italico' | 'codigo' }
export interface ItemLista { trechos: Trecho[]; nivel: number; marca: string }
export type Bloco =
  | { tipo: 'titulo' | 'paragrafo' | 'citacao'; trechos: Trecho[] }
  | { tipo: 'lista'; itens: ItemLista[] }
  | { tipo: 'tabela'; cabecalho: Trecho[][]; linhas: Trecho[][][] }
  | { tipo: 'divisor' };

/** "**negrito**", "*itálico*" e "`código`" em pedaços. Asterisco solto continua sendo asterisco. */
export function trechos(texto: string): Trecho[] {
  return texto.split(/((?<!\*)\*\*(?=[^\s*]).+?\*\*(?!\*)|`[^`]+`|(?<![\w*])\*(?=[^\s*])[^*]*[^\s*]\*(?![\w*])|(?<![\w_])_(?=[^\s_])[^_]*[^\s_]_(?![\w_]))/g).filter(Boolean).map((t) => {
    if (t.length > 4 && t.startsWith('**') && t.endsWith('**')) return { t: t.slice(2, -2).replace(/\*/g, ''), estilo: 'negrito' };
    if (t.length > 2 && t.startsWith('`') && t.endsWith('`')) return { t: t.slice(1, -1), estilo: 'codigo' };
    if (t.length > 2 && ((t.startsWith('*') && t.endsWith('*')) || (t.startsWith('_') && t.endsWith('_'))) && !t.startsWith('**')) return { t: t.slice(1, -1), estilo: 'italico' };
    return { t };
  });
}

const ITEM = /^(\s*)([-*•]|\d{1,3}[.)])\s+(.*)$/;
const celulas = (l: string) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => trechos(c.trim()));
const separadorTabela = (l?: string) => !!l && l.includes('-') && l.includes('|') && /^[\s|:-]+$/.test(l);

export function blocos(texto: string): Bloco[] {
  const linhas = String(texto || '').replace(/\r/g, '').split('\n');
  const saida: Bloco[] = [];
  let paragrafo: string[] = [];
  const fechar = () => { if (paragrafo.length) saida.push({ tipo: 'paragrafo', trechos: trechos(paragrafo.join('\n')) }); paragrafo = []; };

  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    if (!l.trim()) { fechar(); continue; }
    const titulo = l.match(/^\s*#{1,6}\s+(.*?)\s*#*$/);
    if (titulo) { fechar(); saida.push({ tipo: 'titulo', trechos: trechos(titulo[1].replace(/\*\*/g, '')) }); continue; }
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) { fechar(); saida.push({ tipo: 'divisor' }); continue; }
    if (l.includes('|') && separadorTabela(linhas[i + 1])) {
      fechar();
      const cabecalho = celulas(l);
      const corpo: Trecho[][][] = [];
      for (i += 2; i < linhas.length && linhas[i].includes('|'); i++) corpo.push(celulas(linhas[i]));
      i--;
      saida.push({ tipo: 'tabela', cabecalho, linhas: corpo });
      continue;
    }
    const citacao = l.match(/^\s*>\s?(.*)$/);
    if (citacao) { fechar(); saida.push({ tipo: 'citacao', trechos: trechos(citacao[1]) }); continue; }
    const item = l.match(ITEM);
    if (item) {
      fechar();
      const novo: ItemLista = { trechos: trechos(item[3]), nivel: Math.min(3, Math.floor(item[1].replace(/\t/g, '  ').length / 2)), marca: /\d/.test(item[2]) ? item[2].replace(')', '.') : '•' };
      // Linha em branco entre itens não quebra a lista
      const ultimo = saida[saida.length - 1];
      if (ultimo?.tipo === 'lista') ultimo.itens.push(novo); else saida.push({ tipo: 'lista', itens: [novo] });
      continue;
    }
    // Continuação recuada de um item da lista
    const ultimo = saida[saida.length - 1];
    if (!paragrafo.length && /^\s{2,}\S/.test(l) && ultimo?.tipo === 'lista') { ultimo.itens[ultimo.itens.length - 1].trechos.push({ t: '\n' }, ...trechos(l.trim())); continue; }
    paragrafo.push(l.trim());
  }
  fechar();
  return saida;
}
