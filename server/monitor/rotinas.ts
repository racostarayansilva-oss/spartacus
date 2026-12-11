// Rotinas do monitor automático (só no servidor próprio), escritório por escritório:
// Camada 1 — DJEN: intimações novas pelas OABs do escritório e cadastro dos processos que faltam.
// Camada 2 — Publicações por processo (DJEN pelo número CNJ): andamentos de todos os processos cadastrados,
//            inclusive os que não têm a OAB do escritório na publicação. Público e gratuito.
// Camada 3 — DataJud (desligado; termos do CNJ): andamentos novos em lotes de até 50 por tribunal.
import { randomUUID } from 'node:crypto';
import type { Cliente, Compromisso, Intimacao, Processo, Tarefa } from '../../src/store.js';
import { lancarIntimacaoAutomatica } from '../../src/lib/automacoes.js';
import { aliasDataJud, cnjValido, parseCnj } from '../../src/lib/cnj.js';
import { somarDias } from '../../src/lib/datas.js';
import { aplicarComunicacoes, aplicarDataJud, aplicarPublicacoesDoProcesso, Aviso, destinatarios, notificacaoDoAviso, RELEVANTE } from '../../src/lib/monitor.js';
import { comunicacoesPorProcesso, Comunicacao, todasComunicacoesPorOab } from '../integracoes/djen.js';
import { processosEmLote, type ProcessoDataJud } from '../integracoes/datajud.js';
import { env, esperar } from '../http.js';
import {
  administradores, escritorio, EscritorioMonitor, escritoriosAtivos, gravarColecao, gravarEstado, lerColecao, lerConfig, lerIds,
} from './banco.js';
import { enviarWhatsapp } from './whatsapp.js';

export type Rotina = 'djen' | 'publicacoes' | 'datajud';
export interface Resumo { [chave: string]: number | string | boolean | undefined }

const novoId = () => randomUUID().replace(/-/g, '').slice(0, 14);
/** Data de hoje em Brasília (o servidor roda em UTC). */
export const hojeBrasil = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const dataBr = (d: string) => String(d).slice(0, 10).split('-').reverse().join('/');

/** Endereço do escritório para o link do resumo: domínio próprio ou subdomínio da plataforma. */
export function enderecoDoEscritorio(e: Pick<EscritorioMonitor, 'slug' | 'dominios'>): string {
  if (e.dominios?.[0]) return `https://${e.dominios[0]}`;
  const base = env('DOMINIO_PLATAFORMA');
  return base ? `https://${e.slug}.${base}` : env('ORIGEM_APP') || '';
}

/** Sino de cada destinatário + um resumo no WhatsApp do escritório. */
async function avisar(esc: EscritorioMonitor, avisos: Aviso[], processos: Map<string, Processo>, cabecalho: string): Promise<{ notificacoes: number; whatsapp: boolean; erroWhatsapp?: string }> {
  if (!avisos.length) return { notificacoes: 0, whatsapp: false };
  const admins = await administradores(esc.id);
  const agora = new Date().toISOString();
  const notificacoes = avisos.flatMap((a) => destinatarios(processos.get(a.processoId), admins).map((id) => notificacaoDoAviso(a, id, novoId, agora)));
  await gravarColecao('notificacoes', esc.id, notificacoes);
  const ordem = [...avisos].sort((a, b) => Number(b.relevante) - Number(a.relevante));
  const linhas = ordem.slice(0, 15).map((a) => `• *${a.titulo}*\n  ${a.texto.slice(0, 160)}`);
  const resto = avisos.length > 15 ? `\n…e mais ${avisos.length - 15}.` : '';
  try {
    const enviado = await enviarWhatsapp(`*${esc.nome} — ${cabecalho}*\n\n${linhas.join('\n')}${resto}\n\n${enderecoDoEscritorio(esc)}/controladoria`, esc.whatsapp);
    return { notificacoes: notificacoes.length, whatsapp: enviado };
  } catch (e: any) {
    return { notificacoes: notificacoes.length, whatsapp: false, erroWhatsapp: String(e?.message || e).slice(0, 200) };
  }
}

export async function rodarDjen(esc: EscritorioMonitor, diasAtras = 2): Promise<Resumo> {
  const config = await lerConfig(esc.id);
  const oabs: { numero: string; uf: string }[] = config.oabs || [];
  if (!oabs.length) return { aviso: 'Nenhuma OAB cadastrada em Configurações.' };
  const fim = hojeBrasil();
  const inicio = somarDias(fim, -diasAtras);
  const comunicacoes: Comunicacao[] = [];
  // Uma OAB que falha (429, tempo esgotado) não pode descartar o que as outras já trouxeram
  const falhas: string[] = [], cortadas: string[] = [];
  let primeiroErro: unknown;
  for (const o of oabs) {
    try {
      const r = await todasComunicacoesPorOab(o.numero, o.uf, inicio, fim);
      comunicacoes.push(...r.itens);
      if (r.truncado) {
        cortadas.push(`${o.numero}/${o.uf} (${r.itens.length} de ${r.total})`);
        console.warn(`[monitor] DJEN ${esc.id} OAB ${o.numero}/${o.uf}: ${r.total} comunicações, importadas ${r.itens.length}`);
      }
    } catch (e) {
      falhas.push(`${o.numero}/${o.uf}`);
      primeiroErro ??= e;
    }
    await esperar(3500); // o DJEN aceita 20 consultas por minuto
  }
  if (falhas.length === oabs.length) throw primeiroErro;
  const [processos, clientes, intimacoesIds] = await Promise.all([
    lerColecao<Processo>('processos', esc.id), lerColecao<Cliente>('clientes', esc.id), lerIds('intimacoes', esc.id),
  ]);
  const r = aplicarComunicacoes({ processos, clientes, intimacoesIds }, comunicacoes, novoId);
  await gravarColecao('clientes', esc.id, r.clientesNovos);
  await gravarColecao('processos', esc.id, [...r.processosNovos, ...r.processosAlterados]);
  // A2: prazo claro (certeza alta) em processo com responsável já vai para a agenda e vira tarefa
  const auto = await lancarAutomaticos(esc.id, config, [...processos, ...r.processosNovos], [...clientes, ...r.clientesNovos], r.intimacoes as Intimacao[]);
  await gravarColecao('intimacoes', esc.id, auto.intimacoes);
  const mapa = new Map([...processos, ...r.processosNovos].map((p) => [p.id, p]));
  const aviso = await avisar(esc, r.avisos, mapa, `${r.intimacoes.length} intimação(ões) nova(s) no DJEN`);
  return {
    periodo: `${dataBr(inicio)} a ${dataBr(fim)}`, comunicacoes: comunicacoes.length, intimacoesNovas: r.intimacoes.length,
    processosNovos: r.processosNovos.length, clientesNovos: r.clientesNovos.length, prazosAutomaticos: auto.prazos, ...aviso,
    ...(falhas.length ? { oabsComFalha: falhas.join(', ') } : {}),
    ...(cortadas.length ? { oabsIncompletas: cortadas.join(', ') } : {}),
  };
}

/** Aplica o prazo automático (A2) às intimações novas e grava prazos, tarefas e audiências. */
async function lancarAutomaticos(eid: string, config: any, processos: Processo[], clientes: Cliente[], intimacoes: Intimacao[]) {
  if (!intimacoes.length) return { intimacoes, prazos: 0 };
  const [compromissos, tarefas] = await Promise.all([lerColecao<Compromisso>('compromissos', eid), lerColecao<Tarefa>('tarefas', eid)]);
  const base = { config, processos, clientes, compromissos: [...compromissos], tarefas: [...tarefas] };
  const hoje = hojeBrasil(), agora = new Date().toISOString();
  const novosComp: Compromisso[] = [], novasTarefas: Tarefa[] = [];
  const saida = intimacoes.map((i) => {
    const l = lancarIntimacaoAutomatica(base, i, hoje, agora);
    if (!l) return i;
    for (const c of [l.prazo, l.evento]) if (c) { novosComp.push(c); base.compromissos.push(c); }
    if (l.tarefa) { novasTarefas.push(l.tarefa); base.tarefas.push(l.tarefa); }
    return l.intimacao;
  });
  await gravarColecao('compromissos', eid, novosComp);
  await gravarColecao('tarefas', eid, novasTarefas);
  return { intimacoes: saida, prazos: novosComp.filter((c) => c.origem === 'judicial').length };
}

/** Quantos processos por escritório a cada noite (20 consultas/min no DJEN: 300 ≈ 17 min). Os mais antigos primeiro. */
export const LIMITE_PUBLICACOES = 300;

export async function rodarPublicacoes(esc: EscritorioMonitor): Promise<Resumo> {
  const [processos, clientes] = await Promise.all([lerColecao<Processo>('processos', esc.id), lerColecao<Cliente>('clientes', esc.id)]);
  const nomes = new Map(clientes.map((c) => [c.id, c.nome]));
  const fila = processos.filter((p) => cnjValido(p.numero))
    .sort((a, b) => String(a.atualizadoDjen || '').localeCompare(String(b.atualizadoDjen || '')))
    .slice(0, LIMITE_PUBLICACOES);
  const avisos: Aviso[] = [];
  let consultados = 0, falhas = 0, atualizados = 0, comNovidade = 0;
  // Grava em lotes, sobre a versão mais recente do processo (alguém pode ter editado durante a rotina)
  let lote = new Map<string, Comunicacao[]>();
  const gravarLote = async () => {
    if (!lote.size) return;
    const atuais = new Map((await lerColecao<Processo>('processos', esc.id)).map((p) => [p.id, p]));
    const agora = new Date().toISOString();
    const saida: Processo[] = [];
    for (const [id, coms] of lote) {
      const p = atuais.get(id);
      if (!p) continue;
      const r = aplicarPublicacoesDoProcesso(p, coms, agora);
      saida.push(r.processo);
      if (!r.novos.length) continue;
      comNovidade++;
      const ultimos = r.novos.slice(0, 3).map((m) => `${dataBr(m.data)} ${m.nome}${m.complemento ? `: ${m.complemento.slice(0, 120)}` : ''}`);
      avisos.push({
        processoId: id, relevante: r.novos.some((m) => RELEVANTE.test(`${m.nome} ${m.complemento || ''}`)),
        titulo: `Publicação nova: ${nomes.get(p.clienteId) || p.numero}`,
        texto: ultimos.join('; ') + (r.novos.length > 3 ? ` e mais ${r.novos.length - 3}` : ''),
      });
    }
    await gravarColecao('processos', esc.id, saida);
    atualizados += saida.length;
    lote = new Map();
  };
  for (const p of fila) {
    consultados++;
    try { lote.set(p.id, await comunicacoesPorProcesso(p.numero)); } catch { falhas++; }
    if (lote.size >= 25) await gravarLote();
    await esperar(3200); // o DJEN aceita 20 consultas por minuto
  }
  await gravarLote();
  const aviso = await avisar(esc, avisos, new Map(processos.map((p) => [p.id, p])), `${avisos.length} processo(s) com publicação nova`);
  return { consultados, falhas, atualizados, comPublicacaoNova: comNovidade, restantes: Math.max(0, processos.filter((p) => cnjValido(p.numero)).length - fila.length), ...aviso };
}

export async function rodarDataJud(esc: EscritorioMonitor): Promise<Resumo> {
  const [processos, clientes] = await Promise.all([lerColecao<Processo>('processos', esc.id), lerColecao<Cliente>('clientes', esc.id)]);
  const nomes = new Map(clientes.map((c) => [c.id, c.nome]));
  const porTribunal = new Map<string, Processo[]>();
  for (const p of processos) {
    if (!cnjValido(p.numero)) continue;
    const alias = aliasDataJud(p.numero);
    if (alias) porTribunal.set(alias, [...(porTribunal.get(alias) || []), p]);
  }
  const avisos: Aviso[] = [];
  let consultados = 0, encontrados = 0, falhas = 0, atualizados = 0;
  // A rotina leva de minutos a horas (lotes e esperas). Gravar a cópia lida no início apagaria o que a equipe
  // editou nesse meio-tempo (responsável, observações, fase). Por isso guarda só a resposta do DataJud e,
  // de 200 em 200, aplica sobre a versão mais recente do processo, como a rotina de publicações.
  let pendentes = new Map<string, ProcessoDataJud>();
  const gravar = async () => {
    if (!pendentes.size) return;
    const atuais = new Map((await lerColecao<Processo>('processos', esc.id)).map((p) => [p.id, p]));
    const agora = new Date().toISOString();
    const alterados: Processo[] = [];
    for (const [id, r] of pendentes) {
      const p = atuais.get(id);
      if (!p) continue; // apagado durante a rotina
      const res = aplicarDataJud(p, r, agora);
      if (res.mudou) alterados.push(res.processo);
      if (!res.novos.length) continue;
      const ultimos = res.novos.slice(0, 3).map((m) => `${dataBr(m.data)} ${m.nome}${m.complemento ? ` (${m.complemento})` : ''}`);
      avisos.push({
        processoId: p.id, relevante: res.novos.some((m) => RELEVANTE.test(m.nome)),
        titulo: `Andamento: ${nomes.get(p.clienteId) || p.numero}`,
        texto: ultimos.join('; ') + (res.novos.length > 3 ? ` e mais ${res.novos.length - 3}` : ''),
      });
    }
    await gravarColecao('processos', esc.id, alterados);
    atualizados += alterados.length;
    pendentes = new Map();
  };
  for (const [alias, lista] of porTribunal) {
    for (let i = 0; i < lista.length; i += 50) {
      const lote = lista.slice(i, i + 50);
      consultados += lote.length;
      let mapa;
      try { mapa = await processosEmLote(alias, lote.map((p) => p.numero)); } catch { falhas += lote.length; continue; }
      for (const p of lote) {
        const r = mapa.get(parseCnj(p.numero)!.digitos);
        if (!r) continue;
        encontrados++;
        pendentes.set(p.id, r);
      }
      if (pendentes.size >= 200) await gravar();
      await esperar(2000);
    }
  }
  await gravar();
  const aviso = await avisar(esc, avisos, new Map(processos.map((p) => [p.id, p])), `${avisos.length} processo(s) com andamento novo`);
  return { consultados, encontrados, naoIndexados: consultados - encontrados - falhas, falhas, atualizados, comAndamentoNovo: avisos.length, ...aviso };
}

const rodando = new Set<string>();
const chaveExec = (rotina: Rotina, eid: string) => `${rotina}:${eid}`;

/** Executa a rotina para um escritório e grava o resultado para a tela da Controladoria dele. */
async function executarNoEscritorio(rotina: Rotina, esc: EscritorioMonitor, origem: 'agenda' | 'manual'): Promise<void> {
  const k = chaveExec(rotina, esc.id);
  if (rodando.has(k)) return;
  rodando.add(k);
  const inicio = new Date().toISOString();
  try {
    await gravarEstado(esc.id, rotina, { situacao: 'rodando', inicio, origem });
    const resumo = rotina === 'djen' ? await rodarDjen(esc) : rotina === 'publicacoes' ? await rodarPublicacoes(esc) : await rodarDataJud(esc);
    await gravarEstado(esc.id, rotina, { situacao: 'ok', inicio, fim: new Date().toISOString(), origem, resumo });
    console.log(`[monitor] ${rotina} ${esc.slug} ok`, JSON.stringify(resumo));
  } catch (e: any) {
    const erro = String(e?.message || e).slice(0, 300);
    console.error(`[monitor] ${rotina} ${esc.slug} falhou:`, erro);
    await gravarEstado(esc.id, rotina, { situacao: 'erro', inicio, fim: new Date().toISOString(), origem, erro }).catch(() => {});
  } finally {
    rodando.delete(k);
  }
}

const filaGeral = new Set<Rotina>();

/**
 * Agenda: roda a rotina em todos os escritórios, um de cada vez (o DJEN e o DataJud limitam consultas por minuto).
 * Manual: só no escritório de quem pediu.
 */
export async function executar(rotina: Rotina, origem: 'agenda' | 'manual', eid?: string): Promise<void> {
  if (eid) {
    // Sem try/catch aqui, uma falha do Supabase viraria rejeição não tratada e derrubaria o servidor
    try {
      const esc = await escritorio(eid);
      if (esc) await executarNoEscritorio(rotina, esc, origem);
    } catch (e: any) {
      console.error(`[monitor] ${rotina} (${eid}):`, String(e?.message || e).slice(0, 200));
    }
    return;
  }
  if (filaGeral.has(rotina)) return;
  filaGeral.add(rotina);
  try {
    for (const esc of await escritoriosAtivos()) await executarNoEscritorio(rotina, esc, origem);
  } catch (e: any) {
    console.error(`[monitor] ${rotina}: não foi possível listar os escritórios:`, String(e?.message || e).slice(0, 200));
  } finally {
    filaGeral.delete(rotina);
  }
}

export const estaRodando = (r: Rotina, eid: string) => rodando.has(chaveExec(r, eid));
