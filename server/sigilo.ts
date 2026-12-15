// Sigilo antes da IA: antes de o texto sair para um provedor de IA na nuvem (DeepSeek, Gemini), os dados pessoais
// viram marcadores ([CPF_1], [EMAIL_2]...) e a resposta volta com os dados no lugar. O provedor não vê CPF, CNPJ, RG,
// OAB, e-mail, telefone, CEP, cartão, conta bancária nem chave Pix. O mesmo dado vira sempre o mesmo marcador numa
// chamada, para a IA continuar entendendo que é a mesma pessoa.
//
// Fica de fora de propósito: o número CNJ do processo (público), datas e valores (são o conteúdo que a IA precisa).
// Nomes de pessoas não são detectados sozinhos (não há modelo de linguagem aqui): quem chama pode passar `nomes`.
//
// Só por padrão de texto, com dígito verificador onde existe (CPF, CNPJ, cartão): número solto que não confere não é
// tratado como documento. É uma camada de proteção, não uma garantia.
//
// Adaptado do Rito (api/src/sigilo.js), licença MIT:
// Copyright (c) 2026 Matheus Bueno Mongarde e contribuidores do Rito.

const so = (s: string) => String(s).replace(/\D/g, '');

function cpfValido(v: string): boolean {
  const d = so(v);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (n: number) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dv(9) === Number(d[9]) && dv(10) === Number(d[10]);
}

function cnpjValido(v: string): boolean {
  const d = so(v);
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false;
  const dv = (n: number) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r = pesos.reduce((a, p, i) => a + p * Number(d[i]), 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dv(12) === Number(d[12]) && dv(13) === Number(d[13]);
}

const luhn = (d: string) => {
  let s = 0;
  for (let i = 0; i < d.length; i++) { let n = Number(d[d.length - 1 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } s += n; }
  return s % 10 === 0;
};

// número que não encosta em outro dígito (não pega pedaço do número do processo nem de um valor maior)
const N = (corpo: string) => new RegExp(`(?<![\\d.\\-/])${corpo}(?![\\d]|[.\\-/]\\d)`, 'g');

type Tipo = 'EMAIL' | 'PIX' | 'CARTAO' | 'CNPJ' | 'CPF' | 'OAB' | 'RG' | 'CONTA' | 'CEP' | 'TELEFONE' | 'NOME';

// ordem importa: o mais específico primeiro (cartão antes de telefone, CNPJ antes de CPF)
const REGRAS: { tipo: Tipo; re: RegExp; aceitar?: (m: string) => boolean }[] = [
  { tipo: 'EMAIL', re: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g },
  { tipo: 'PIX', re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi },
  { tipo: 'CARTAO', re: N('\\d{4}(?:[ -]?\\d{4}){2}[ -]?\\d{1,7}'), aceitar: (m) => { const d = so(m); return d.length >= 13 && d.length <= 19 && luhn(d); } },
  { tipo: 'CNPJ', re: N('\\d{2}\\.?\\d{3}\\.?\\d{3}/?\\d{4}-?\\d{2}'), aceitar: cnpjValido },
  // CPF formatado (com pontos e traço) vale sempre; só dígitos, só se o dígito verificador conferir
  { tipo: 'CPF', re: N('\\d{3}\\.?\\d{3}\\.?\\d{3}-?\\d{2}'), aceitar: (m) => /\d{3}\.\d{3}\.\d{3}-\d{2}/.test(m) || cpfValido(m) },
  { tipo: 'OAB', re: /\bOAB\s*(?:\/\s*)?[A-Z]{2}\s*(?:n[º°o.]?\s*)?\d{1,3}(?:\.?\d{3})*(?:-?[A-Z])?\b|\bOAB\s*(?:n[º°o.]?\s*)?\d{1,3}(?:\.?\d{3})*\s*\/\s*[A-Z]{2}\b/gi },
  { tipo: 'RG', re: /\b(?:RG|R\.G\.|registro geral|identidade)\s*(?:n[º°o.]?\s*|sob o n[º°o.]?\s*)?[:]?\s*[\dXx][\dXx.\-/]{4,14}[\dXx](?:\s*[-/]?\s*[A-Z]{2,3}(?:\/[A-Z]{2})?)?/gi },
  { tipo: 'CONTA', re: /\b(?:ag[êe]ncia|ag\.|conta(?:\s+corrente|\s+poupan[çc]a)?|c\/c|cc)\s*(?:n[º°o.]?\s*)?[:]?\s*\d[\d.\-]{2,14}\d(?:-[\dXx])?/gi },
  { tipo: 'CEP', re: N('\\d{5}-\\d{3}') },
  // telefone: com DDD entre parênteses, com +55, ou 10/11 dígitos com traço/espaço; celular começa com 9
  { tipo: 'TELEFONE', re: /(?<![\d.\-/])(?:\+?55\s?)?(?:\(\d{2}\)\s?|\d{2}[\s-])9?\d{4}[\s-]?\d{4}(?![\d]|[.\-/]\d)|(?<![\d.\-/])\+?55\d{10,11}(?!\d)/g },
];

export interface MapaSigilo { porDado: Map<string, string>; porMarcador: Map<string, string>; contagem: Partial<Record<Tipo, number>> }

/** Novo mapa de uma chamada (marcador ↔ dado). */
export const novoMapa = (): MapaSigilo => ({ porDado: new Map(), porMarcador: new Map(), contagem: {} });

function marcar(mapa: MapaSigilo, tipo: Tipo, dado: string): string {
  const chave = `${tipo}:${tipo === 'NOME' ? dado.toLocaleLowerCase('pt-BR') : so(dado) || dado.toLowerCase()}`;
  const ja = mapa.porDado.get(chave);
  if (ja) return ja;
  mapa.contagem[tipo] = (mapa.contagem[tipo] || 0) + 1;
  const m = `[${tipo}_${mapa.contagem[tipo]}]`;
  mapa.porDado.set(chave, m);
  mapa.porMarcador.set(m, dado);
  return m;
}

/** Troca os dados pessoais por marcadores. `nomes`: nomes de pessoas a ocultar também (ex.: o do cliente). */
export function ocultar(texto: string, mapa: MapaSigilo = novoMapa(), { nomes = [] as string[] } = {}): string {
  let s = String(texto ?? '');
  for (const { tipo, re, aceitar } of REGRAS) {
    s = s.replace(re, (m) => (m.startsWith('[') || (aceitar && !aceitar(m)) ? m : marcar(mapa, tipo, m)));
  }
  // nomes conhecidos (mais longos primeiro: "Maria da Silva" antes de "Maria"), sem diferenciar maiúsculas
  const lista = [...new Set(nomes.map((n) => String(n || '').trim()).filter((n) => n.length >= 3))].sort((a, b) => b.length - a.length);
  for (const nome of lista) {
    const re = new RegExp(`(?<![\\p{L}])${nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?![\\p{L}])`, 'giu');
    s = s.replace(re, (m) => marcar(mapa, 'NOME', m));
  }
  return s;
}

/** Devolve os dados no lugar dos marcadores (aceita o marcador sem colchetes, que a IA às vezes devolve assim). */
export function revelar(texto: string, mapa: MapaSigilo): string {
  if (!texto || !mapa.porMarcador.size) return texto;
  return String(texto).replace(/\[?\b(EMAIL|PIX|CARTAO|CNPJ|CPF|OAB|RG|CONTA|CEP|TELEFONE|NOME)_(\d{1,4})\b\]?/g,
    (todo, tipo, n) => mapa.porMarcador.get(`[${tipo}_${n}]`) ?? todo);
}

/** Instrução para a IA: manter os marcadores e não tentar adivinhar o que há atrás deles. */
export const AVISO_MARCADORES = 'Alguns dados pessoais foram trocados por marcadores como [CPF_1], [NOME_1] ou [TELEFONE_1]. '
  + 'Mantenha os marcadores exatamente como estão quando precisar se referir a esses dados e não tente adivinhar o conteúdo.';

/**
 * Prepara uma chamada à IA: oculta os dados de todos os textos com o mesmo mapa e acrescenta o aviso às instruções
 * quando algo foi ocultado. `revelar` devolve os dados na resposta.
 */
export function protegerChamada(instrucoes: string, textos: string[], opcoes: { nomes?: string[] } = {}) {
  const mapa = novoMapa();
  const instrucoesOcultas = ocultar(instrucoes, mapa, opcoes);
  const textosOcultos = textos.map((t) => ocultar(t, mapa, opcoes));
  return {
    instrucoes: mapa.porMarcador.size ? `${instrucoesOcultas}\n\n${AVISO_MARCADORES}` : instrucoesOcultas,
    textos: textosOcultos,
    revelar: (resposta: string) => revelar(resposta, mapa),
    ocultados: mapa.porMarcador.size,
  };
}
