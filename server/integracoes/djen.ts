// Comunicações processuais (intimações) do Diário de Justiça Eletrônico Nacional — DJEN / Comunica PJe (CNJ).
// API pública e gratuita, consulta por OAB. Limite: 20 consultas por minuto.
// É a base da Caixa de intimações e da importação de processos pela OAB.

import { ErroApi, buscarJson, esperar } from '../http.js';

export interface Comunicacao {
  id: string;
  disponibilizacao: string;
  tribunal: string;
  processo: string;
  orgao?: string;
  tipo?: string;
  classe?: string;
  texto: string;
  link?: string;
  /** Partes intimadas, com o polo (A = ativo, P = passivo) */
  partes: { nome: string; polo: string }[];
  advogados: { nome: string; oab: string }[];
  /** Mantido por compatibilidade com a Controladoria */
  destinatarios?: string[];
}

function validar(oab: string, uf: string) {
  // Mantém a letra da inscrição suplementar (ex.: 30733A)
  const numero = (oab || '').toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (!/^\d+[A-Z]?$/.test(numero)) throw new ErroApi(400, 'Informe o número da OAB.');
  if (!/^[A-Z]{2}$/i.test(uf || '')) throw new ErroApi(400, 'Informe a UF da OAB (ex.: MA).');
  return numero;
}

function converter(i: any): Comunicacao {
  const partes = (i.destinatarios || []).map((d: any) => ({ nome: String(d.nome || '').trim(), polo: String(d.polo || '') })).filter((d: any) => d.nome);
  return {
    id: String(i.id ?? i.hash ?? `${i.numero_processo}-${i.data_disponibilizacao}`),
    disponibilizacao: String(i.data_disponibilizacao || i.datadisponibilizacao || '').slice(0, 10),
    tribunal: i.siglaTribunal || i.sigla_tribunal || '',
    processo: i.numeroprocessocommascara || i.numero_processo || '',
    orgao: i.nomeOrgao || i.nome_orgao,
    tipo: i.tipoComunicacao || i.tipo_comunicacao,
    classe: i.nomeClasse,
    texto: String(i.texto || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(),
    link: i.link,
    partes,
    advogados: (i.destinatarioadvogados || [])
      .map((a: any) => ({ nome: a.advogado?.nome || '', oab: `${a.advogado?.uf_oab || ''} ${a.advogado?.numero_oab || ''}`.trim() }))
      .filter((a: any) => a.nome),
    destinatarios: partes.map((p: any) => p.nome),
  };
}

/** Uma página (até 100 comunicações) e o total do período. */
export async function paginaComunicacoes(oab: string, uf: string, inicio: string, fim: string, pagina = 1): Promise<{ total: number; itens: Comunicacao[] }> {
  const numero = validar(oab, uf);
  const q = new URLSearchParams({
    numeroOab: numero,
    ufOab: uf.toUpperCase(),
    dataDisponibilizacaoInicio: inicio,
    dataDisponibilizacaoFim: fim,
    itensPorPagina: '100',
    pagina: String(Math.max(1, Math.floor(Number(pagina) || 1))),
  });
  const dados = await buscarJson(`https://comunicaapi.pje.jus.br/api/v1/comunicacao?${q}`, { timeoutMs: 30_000 });
  const itens: any[] = dados?.items || dados?.itens || [];
  return { total: Number(dados?.count ?? itens.length), itens: itens.map(converter) };
}

/** Todas as publicações de um processo (pelo número CNJ), de qualquer data e de qualquer parte. Até 3 páginas. */
export async function comunicacoesPorProcesso(numero: string): Promise<Comunicacao[]> {
  const digitos = String(numero || '').replace(/\D/g, '');
  if (digitos.length !== 20) throw new ErroApi(400, 'Número de processo inválido.');
  const pagina = async (n: number) => {
    const q = new URLSearchParams({ numeroProcesso: digitos, itensPorPagina: '100', pagina: String(n) });
    const dados = await buscarJson(`https://comunicaapi.pje.jus.br/api/v1/comunicacao?${q}`, { timeoutMs: 30_000 });
    const itens: any[] = dados?.items || dados?.itens || [];
    return { total: Number(dados?.count ?? itens.length), itens: itens.map(converter) };
  };
  const primeira = await pagina(1);
  const todas = [...primeira.itens];
  for (let n = 2; n <= Math.min(3, Math.ceil(primeira.total / 100)); n++) todas.push(...(await pagina(n)).itens);
  return todas;
}

/**
 * Monitor: todas as comunicações do período, página por página, respeitando o limite do DJEN (20 consultas por minuto).
 * Antes parava em 5 páginas (500 itens) sem avisar e o resto nunca era importado. Agora vai até `maxPaginas`
 * (3.000 itens por padrão), espera e tenta de novo uma vez quando o DJEN responde 429, e avisa se ainda assim cortou.
 */
export async function todasComunicacoesPorOab(
  oab: string, uf: string, inicio: string, fim: string,
  { maxPaginas = 30, pausaMs = 3200, esperaLimiteMs = 61_000 } = {},
): Promise<{ itens: Comunicacao[]; total: number; truncado: boolean }> {
  const pagina = async (n: number) => {
    try {
      return await paginaComunicacoes(oab, uf, inicio, fim, n);
    } catch (e: any) {
      if (e?.status !== 429) throw e;
      await esperar(esperaLimiteMs);
      return paginaComunicacoes(oab, uf, inicio, fim, n);
    }
  };
  const primeira = await pagina(1);
  const itens = [...primeira.itens];
  const paginas = Math.ceil(primeira.total / 100);
  for (let n = 2; n <= Math.min(maxPaginas, paginas); n++) {
    await esperar(pausaMs);
    const p = await pagina(n);
    itens.push(...p.itens);
    if (p.itens.length < 100) break;
  }
  return { itens, total: primeira.total, truncado: paginas > maxPaginas };
}

/** Todas as comunicações de um período curto (usado pela Controladoria; até 5 páginas). */
export async function comunicacoesPorOab(oab: string, uf: string, inicio: string, fim: string): Promise<Comunicacao[]> {
  const primeira = await paginaComunicacoes(oab, uf, inicio, fim, 1);
  const todas = [...primeira.itens];
  const paginas = Math.min(5, Math.ceil(primeira.total / 100));
  for (let p = 2; p <= paginas; p++) todas.push(...(await paginaComunicacoes(oab, uf, inicio, fim, p)).itens);
  return todas;
}
