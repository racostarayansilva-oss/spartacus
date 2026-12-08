// Gestão do escritório: repositório de atividades de reserva, conferência do CNIS antes das audiências,
// relatório de gestão (produtividade, acertos, gargalos e erros), mensagens aos corretores, panorama da
// equipe e triagem de casos com outro advogado. Sem rede nem banco: o servidor e as telas usam as mesmas regras.
import type { Audiencia, Banco, Cliente, Compromisso, Config, Corretor, Intimacao, Processo, Tarefa, Usuario } from '../store.js';
import { DataISO, diasEntre, formatar, somarDias } from './datas.js';
import { anotar, atrasada, tipoDaTarefa } from './tarefas.js';
import { somenteDigitos } from './cpf.js';

const primeiro = (nome: string) => nome.split(/\s+/).find((p) => !/^(dr|dra|sr|sra)\.?$/i.test(p)) ?? nome;

// ---------- 1. Repositório jurídico (atividades de reserva) ----------

export interface ModeloReserva { titulo: string; tipo?: Tarefa['tipo']; pontos: Tarefa['pontos']; descricao?: string; prazoDias?: number | null }

/** Cria um lote de atividades de reserva, numeradas quando há mais de uma ("Triagem de processo (3/100)"). */
export function loteDoRepositorio(m: ModeloReserva, quantidade: number, autorId: string, agora: string, novoId: () => string): Tarefa[] {
  const n = Math.max(1, Math.min(500, Math.floor(quantidade) || 1));
  return Array.from({ length: n }, (_, i) => ({
    id: novoId(), titulo: n > 1 ? `${m.titulo} (${i + 1}/${n})` : m.titulo, responsavelId: '', pontos: m.pontos,
    coluna: 'afazer' as const, tipo: m.tipo || 'atividade', descricao: m.descricao || '', repositorio: true,
    criadaEm: agora, criadaPor: autorId, origem: 'manual' as const,
    historico: [{ em: agora, usuarioId: autorId, texto: 'Colocou a atividade no repositório' }],
  }));
}

export const noRepositorio = (t: Tarefa) => !!t.repositorio && t.coluna !== 'concluido';

/** Passa uma atividade do repositório para alguém (ela mesma pegou ou o controle distribuiu). */
export function atribuirDoRepositorio(t: Tarefa, paraId: string, autorId: string, agora: string, hoje: DataISO, prazoDias?: number | null) {
  t.repositorio = false;
  t.responsavelId = paraId;
  if (prazoDias != null && !t.prazo) t.prazo = somarDias(hoje, prazoDias);
  anotar(t, autorId, paraId === autorId ? 'Pegou a atividade do repositório' : 'Distribuiu a atividade do repositório', agora);
}

/**
 * Distribuição em rodízio: cada pessoa recebe até `porPessoa`, começando por quem tem menos atividades abertas.
 * Devolve [id da tarefa, id da pessoa]; o que sobrar continua no repositório.
 */
export function planoDeDistribuicao(reserva: Tarefa[], pessoas: string[], porPessoa: number, abertasPorPessoa: Record<string, number> = {}): [string, string][] {
  const fila = [...pessoas].sort((a, b) => (abertasPorPessoa[a] || 0) - (abertasPorPessoa[b] || 0));
  const recebidas = new Map(fila.map((p) => [p, 0]));
  const plano: [string, string][] = [];
  let i = 0;
  for (const t of reserva) {
    const livres = fila.filter((p) => recebidas.get(p)! < porPessoa);
    if (!livres.length) break;
    const p = livres[i++ % livres.length];
    recebidas.set(p, recebidas.get(p)! + 1);
    plano.push([t.id, p]);
  }
  return plano;
}

// ---------- 3. Conferência do CNIS antes da audiência ----------

/** Dias antes da audiência em que a consulta do CNIS vale (a vida contributiva precisa estar atual). */
export const JANELA_CNIS = 3;

export interface CompromissoPresencial {
  id: string; tipo: 'audiencia' | 'pericia'; data: DataISO; hora?: string; local?: string;
  processoId?: string | null; clienteId?: string; origem: 'audiencia' | 'tarefa';
}

/** Audiências e perícias marcadas (cadastro de audiências + atividades do tipo), sem repetir a mesma data do mesmo processo. */
export function compromissosPresenciais(b: Pick<Banco, 'audiencias' | 'tarefas' | 'processos'>, desde: DataISO, ate: DataISO): CompromissoPresencial[] {
  const proc = new Map(b.processos.map((p) => [p.id, p]));
  const lista: CompromissoPresencial[] = [];
  const visto = new Set<string>();
  for (const a of b.audiencias as Audiencia[]) {
    if (a.data < desde || a.data > ate) continue;
    visto.add(`${a.processoId}|${a.data}`);
    lista.push({ id: a.id, tipo: 'audiencia', data: a.data, hora: a.hora, local: a.local, processoId: a.processoId, clienteId: proc.get(a.processoId)?.clienteId, origem: 'audiencia' });
  }
  for (const t of b.tarefas) {
    const tipo = tipoDaTarefa(t);
    if ((tipo !== 'audiencia' && tipo !== 'pericia') || !t.prazo || t.prazo < desde || t.prazo > ate || t.coluna === 'concluido') continue;
    if (tipo === 'audiencia' && visto.has(`${t.processoId}|${t.prazo}`)) continue;
    lista.push({ id: t.id, tipo, data: t.prazo, hora: t.hora || undefined, local: t.local, processoId: t.processoId, clienteId: t.processoId ? proc.get(t.processoId)?.clienteId : undefined, origem: 'tarefa' });
  }
  return lista.sort((a, b) => (a.data + (a.hora || '')).localeCompare(b.data + (b.hora || '')));
}

export type SituacaoCnis = 'ok' | 'pendente' | 'aguardando' | 'sem_cliente';
export const ROTULO_CNIS: Record<SituacaoCnis, string> = {
  ok: 'CNIS conferido', pendente: 'Consultar o CNIS agora', aguardando: 'Consultar na janela', sem_cliente: 'Sem cliente no processo',
};

/**
 * Situação do CNIS para uma audiência: vale a consulta feita nos 3 dias antes (até o dia).
 * Antes da janela abrir, a situação é "aguardando" (consultar a partir de `abreEm`).
 */
export function situacaoCnis(dataAudiencia: DataISO, cliente: Pick<Cliente, 'cnisConsultadoEm'> | undefined, hoje: DataISO): { situacao: SituacaoCnis; abreEm: DataISO } {
  const abreEm = somarDias(dataAudiencia, -JANELA_CNIS);
  if (!cliente) return { situacao: 'sem_cliente', abreEm };
  const c = cliente.cnisConsultadoEm;
  if (c && c >= abreEm && c <= dataAudiencia) return { situacao: 'ok', abreEm };
  return { situacao: hoje >= abreEm ? 'pendente' : 'aguardando', abreEm };
}

export interface LinhaCnis extends CompromissoPresencial { cliente?: Cliente; processo?: Processo; situacao: SituacaoCnis; abreEm: DataISO }

export function conferenciaCnis(b: Pick<Banco, 'audiencias' | 'tarefas' | 'processos' | 'clientes'>, hoje: DataISO, dias = 30): LinhaCnis[] {
  const proc = new Map(b.processos.map((p) => [p.id, p]));
  const cli = new Map(b.clientes.map((c) => [c.id, c]));
  return compromissosPresenciais(b, hoje, somarDias(hoje, dias))
    .filter((c) => c.tipo === 'audiencia')
    .map((c) => {
      const cliente = c.clienteId ? cli.get(c.clienteId) : undefined;
      return { ...c, cliente, processo: c.processoId ? proc.get(c.processoId) : undefined, ...situacaoCnis(c.data, cliente, hoje) };
    });
}

// ---------- 6. Relatório de gestão ----------

export interface LinhaGestao {
  id: string; nome: string;
  concluidas: number; pontos: number;
  /** Concluídas dentro do prazo (ou sem prazo) */
  acertos: number;
  /** Concluídas depois do prazo */
  foraDoPrazo: number;
  abertas: number; atrasadas: number; emRevisao: number;
  /** Abaixo de metade da mediana de pontos da equipe no período */
  baixa: boolean;
}

export interface RelatorioGestao {
  inicio: DataISO; fim: DataISO;
  equipe: LinhaGestao[];
  medianaPontos: number;
  gargalos: { titulo: string; quantidade: number; detalhe: string; link: string }[];
  /** Prazos judiciais vencidos sem cumprimento e prazos cumpridos com atraso */
  erros: { titulo: string; data: DataISO; responsavel: string; processoId?: string | null }[];
}

export type BaseGestao = Pick<Banco, 'tarefas' | 'usuarios' | 'compromissos' | 'intimacoes' | 'audiencias' | 'processos' | 'clientes'>;

const mediana = (ns: number[]) => {
  if (!ns.length) return 0;
  const s = [...ns].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function relatorioGestao(b: BaseGestao, inicio: DataISO, fim: DataISO, hoje: DataISO): RelatorioGestao {
  const pessoas = b.usuarios.filter((u) => u.papel !== 'cliente');
  const tarefas = b.tarefas.filter((t) => !t.repositorio);
  const equipe: LinhaGestao[] = pessoas.map((u) => {
    const minhas = tarefas.filter((t) => t.responsavelId === u.id);
    const feitas = minhas.filter((t) => t.coluna === 'concluido' && (t.concluidaEm || '') >= inicio && (t.concluidaEm || '') <= fim);
    const abertas = minhas.filter((t) => t.coluna !== 'concluido');
    const fora = feitas.filter((t) => t.prazo && (t.concluidaEm || '') > t.prazo).length;
    return {
      id: u.id, nome: u.nome, concluidas: feitas.length, pontos: feitas.reduce((s, t) => s + t.pontos, 0),
      acertos: feitas.length - fora, foraDoPrazo: fora, abertas: abertas.length,
      atrasadas: abertas.filter((t) => atrasada(t, hoje)).length, emRevisao: abertas.filter((t) => t.coluna === 'revisao').length, baixa: false,
    };
  });
  // Baixa produtividade: só compara quem tem trabalho (aberto ou feito) e só com equipe de 2 pessoas ou mais
  const ativos = equipe.filter((l) => l.concluidas + l.abertas > 0);
  const med = mediana(ativos.map((l) => l.pontos));
  if (ativos.length >= 2 && med > 0) for (const l of ativos) l.baixa = l.pontos < med / 2;
  equipe.sort((a, b) => b.pontos - a.pontos || b.acertos - a.acertos || a.nome.localeCompare(b.nome));

  const nome = (id?: string) => pessoas.find((u) => u.id === id)?.nome || '—';
  const gargalos: RelatorioGestao['gargalos'] = [];
  const revisao = tarefas.filter((t) => t.coluna === 'revisao');
  if (revisao.length) gargalos.push({ titulo: 'Atividades paradas em revisão', quantidade: revisao.length, detalhe: 'Esperando conferência de alguém para seguir.', link: '/tarefas' });
  const atrasadas = tarefas.filter((t) => atrasada(t, hoje));
  if (atrasadas.length) {
    const pior = [...equipe].sort((a, b) => b.atrasadas - a.atrasadas)[0];
    gargalos.push({ titulo: 'Atividades atrasadas', quantidade: atrasadas.length, detalhe: pior?.atrasadas ? `Mais acúmulo: ${pior.nome} (${pior.atrasadas}).` : '', link: '/tarefas' });
  }
  const intimacoes = (b.intimacoes as Intimacao[]).filter((i) => i.status === 'nova' && diasEntre(i.disponibilizacao, hoje) >= 2);
  if (intimacoes.length) gargalos.push({ titulo: 'Intimações sem tratar há 2 dias ou mais', quantidade: intimacoes.length, detalhe: 'O prazo corre mesmo sem a tarefa criada.', link: '/controladoria' });
  const semContato = (b.audiencias as Audiencia[]).filter((a) => a.data >= hoje && a.data <= somarDias(hoje, 7) && !a.clienteContatado);
  if (semContato.length) gargalos.push({ titulo: 'Audiências da semana sem contato com o cliente', quantidade: semContato.length, detalhe: 'Risco de ausência e extinção do processo.', link: '/audiencias' });
  const cnis = conferenciaCnis(b, hoje, JANELA_CNIS).filter((l) => l.situacao === 'pendente');
  if (cnis.length) gargalos.push({ titulo: 'Audiências sem conferência do CNIS', quantidade: cnis.length, detalhe: `Consultar o CNIS nos ${JANELA_CNIS} dias antes da audiência.`, link: '/conferencia-cnis' });
  const reserva = b.tarefas.filter(noRepositorio);
  if (reserva.length) gargalos.push({ titulo: 'Atividades esperando no repositório', quantidade: reserva.length, detalhe: 'Ainda sem responsável.', link: '/repositorio' });

  const erros: RelatorioGestao['erros'] = [];
  for (const c of b.compromissos as Compromisso[]) {
    if (c.origem === 'judicial' && c.status === 'pendente' && c.data < hoje && c.data >= inicio) erros.push({ titulo: `Prazo vencido sem cumprimento: ${c.titulo}`, data: c.data, responsavel: nome(c.responsavelId), processoId: c.processoId });
  }
  for (const t of tarefas) {
    if (tipoDaTarefa(t) === 'prazo' && t.coluna === 'concluido' && t.prazo && (t.concluidaEm || '') > t.prazo && (t.concluidaEm || '') >= inicio && (t.concluidaEm || '') <= fim) {
      erros.push({ titulo: `Prazo cumprido com atraso: ${t.titulo}`, data: t.prazo, responsavel: nome(t.responsavelId), processoId: t.processoId });
    }
  }
  erros.sort((a, b) => b.data.localeCompare(a.data));
  return { inicio, fim, equipe, medianaPontos: med, gargalos, erros };
}

/** Texto curto para o WhatsApp do gestor (negrito com *, como o WhatsApp entende). */
export function relatorioGestaoEmTexto(r: RelatorioGestao, escritorio: string, link: string): string {
  const linhas: string[] = [`*${escritorio} — relatório de gestão* (${formatar(r.inicio)} a ${formatar(r.fim)})`, ''];
  const podio = r.equipe.filter((l) => l.pontos > 0).slice(0, 3);
  if (podio.length) {
    linhas.push('*Destaques*');
    podio.forEach((l, i) => linhas.push(`${i + 1}º ${l.nome}: ${l.pontos} pts, ${l.acertos} no prazo`));
    linhas.push('');
  }
  const baixa = r.equipe.filter((l) => l.baixa);
  if (baixa.length) linhas.push(`*Baixa produtividade:* ${baixa.map((l) => `${l.nome} (${l.pontos} pts)`).join(', ')}`, '');
  if (r.gargalos.length) {
    linhas.push('*Gargalos*');
    r.gargalos.forEach((g) => linhas.push(`• ${g.titulo}: ${g.quantidade}`));
    linhas.push('');
  }
  if (r.erros.length) {
    linhas.push(`*Erros jurídicos (${r.erros.length})*`);
    r.erros.slice(0, 5).forEach((e) => linhas.push(`• ${e.titulo} — ${e.responsavel}`));
    linhas.push('');
  }
  if (!podio.length && !baixa.length && !r.gargalos.length && !r.erros.length) linhas.push('Nada a destacar no período.', '');
  linhas.push(link);
  return linhas.join('\n');
}

// ---------- 7. Mensagens aos corretores ----------

export interface ConfigCorretores {
  /** Quem assina: "Dr. Rômulo" (o envio automático liga em Automações → mensagensCorretores) */
  remetente?: string;
}

export interface MensagemCorretor { corretor: Corretor; texto: string; itens: number }

const saudacao = (hora: number) => (hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite');

/**
 * Mensagem de cada corretor, no tom do escritório: clientes com audiência ou perícia na semana
 * (pedir comparecimento), documentos que faltam e os clientes novos do mês (rotatividade).
 * Corretor sem nada a tratar fica de fora.
 */
export function mensagensCorretores(
  b: Pick<Banco, 'corretores' | 'clientes' | 'processos' | 'audiencias' | 'tarefas'> & { config: Pick<Config, 'nomeEscritorio'> & { corretores?: ConfigCorretores } },
  hoje: DataISO, hora = 9,
): MensagemCorretor[] {
  const remetente = b.config.corretores?.remetente?.trim() || '';
  const escritorio = b.config.nomeEscritorio || 'escritório';
  const proximos = compromissosPresenciais(b, hoje, somarDias(hoje, 7));
  const mes = hoje.slice(0, 7);
  const mesPassado = somarDias(`${mes}-01`, -1).slice(0, 7);
  const out: MensagemCorretor[] = [];
  for (const k of b.corretores) {
    const clientes = b.clientes.filter((c) => c.corretorId === k.id);
    const ids = new Set(clientes.map((c) => c.id));
    const nomeCli = (id?: string) => clientes.find((c) => c.id === id)?.nome || '';
    const agenda = proximos.filter((c) => c.clienteId && ids.has(c.clienteId));
    const docs = clientes
      .map((c) => ({ c, faltam: (c.documentos || []).filter((d) => !d.entregue).map((d) => d.nome) }))
      .filter((x) => x.faltam.length);
    const novos = clientes.filter((c) => (c.criadoEm || '').slice(0, 7) === mes).length;
    const antes = clientes.filter((c) => (c.criadoEm || '').slice(0, 7) === mesPassado).length;
    if (!agenda.length && !docs.length && novos >= antes && novos > 0) continue;
    const artigo = /^dra\.?\s/i.test(remetente) ? 'a ' : /^dr\.?\s/i.test(remetente) ? 'o ' : '';
    const l: string[] = [`${saudacao(hora)}, ${primeiro(k.nome)}! ${remetente ? `Aqui é ${artigo}${remetente}, do ${escritorio}` : `Aqui é do ${escritorio}`}. Passando para alinharmos nossos clientes.`];
    if (agenda.length) {
      l.push('', 'Compromissos nos próximos dias (por favor, confirme com o cliente o comparecimento, com documento com foto):');
      agenda.slice(0, 8).forEach((c) => l.push(`• ${nomeCli(c.clienteId)}: ${c.tipo === 'pericia' ? 'perícia' : 'audiência'} em ${formatar(c.data)}${c.hora ? ` às ${c.hora}` : ''}${c.local ? ` — ${c.local}` : ''}`));
    }
    if (docs.length) {
      l.push('', 'Documentos que ainda faltam:');
      docs.slice(0, 8).forEach((x) => l.push(`• ${x.c.nome}: ${x.faltam.slice(0, 4).join(', ')}${x.faltam.length > 4 ? '…' : ''}`));
    }
    if (novos < antes || novos === 0) {
      l.push('', novos === 0
        ? `Este mês ainda não entrou nenhum cliente novo seu${antes ? ` (no mês passado foram ${antes})` : ''}. Tem alguém para nos indicar? Estamos com agenda para atendimento.`
        : `Este mês entraram ${novos} cliente(s) seu(s); no mês passado foram ${antes}. Vamos manter o ritmo? Qualquer indicação, é só mandar.`);
    }
    l.push('', 'Qualquer dúvida, é só responder por aqui. Obrigado!');
    out.push({ corretor: k, texto: l.join('\n'), itens: agenda.length + docs.length });
  }
  return out;
}

/** Link do WhatsApp para abrir a conversa já com o texto (número só com dígitos; sem DDI, assume 55). */
export function linkWhatsapp(telefone: string, texto: string): string {
  let n = somenteDigitos(telefone);
  if (n.length <= 11) n = '55' + n;
  return `https://wa.me/${n}?text=${encodeURIComponent(texto)}`;
}

// ---------- 8. Panorama da equipe e triagem ----------

export interface PanoramaPessoa {
  id: string; nome: string; abertas: number; atrasadas: number; hoje: number; semana: number; revisao: number;
  intimacoes: number; prioridades: string[];
}

export function panoramaEquipe(b: Pick<Banco, 'tarefas' | 'usuarios' | 'intimacoes'>, hoje: DataISO): PanoramaPessoa[] {
  const fim = somarDias(hoje, 7);
  return b.usuarios.filter((u: Usuario) => u.papel !== 'cliente').map((u) => {
    const abertas = b.tarefas.filter((t) => !t.repositorio && t.responsavelId === u.id && t.coluna !== 'concluido');
    const atr = abertas.filter((t) => atrasada(t, hoje));
    const prioridades = [...atr, ...abertas.filter((t) => t.prazo === hoje)]
      .sort((a, b) => (a.prazo || '').localeCompare(b.prazo || '') || b.pontos - a.pontos)
      .slice(0, 3).map((t) => `${t.titulo}${t.prazo ? ` (${formatar(t.prazo)})` : ''}`);
    return {
      id: u.id, nome: u.nome, abertas: abertas.length, atrasadas: atr.length,
      hoje: abertas.filter((t) => t.prazo === hoje).length,
      semana: abertas.filter((t) => t.prazo && t.prazo > hoje && t.prazo <= fim).length,
      revisao: abertas.filter((t) => t.coluna === 'revisao').length,
      intimacoes: (b.intimacoes as Intimacao[]).filter((i) => i.status === 'nova' && i.responsavelId === u.id).length,
      prioridades,
    };
  }).sort((a, b) => b.atrasadas - a.atrasadas || b.abertas - a.abertas);
}

export interface PanoramaCorretor { id: string; nome: string; clientes: number; novosNoMes: number; docsPendentes: number; compromissos: number }

export function panoramaCorretores(b: Pick<Banco, 'corretores' | 'clientes' | 'processos' | 'audiencias' | 'tarefas'>, hoje: DataISO): PanoramaCorretor[] {
  const proximos = compromissosPresenciais(b, hoje, somarDias(hoje, 7));
  return b.corretores.map((k) => {
    const clientes = b.clientes.filter((c) => c.corretorId === k.id);
    const ids = new Set(clientes.map((c) => c.id));
    return {
      id: k.id, nome: k.nome, clientes: clientes.length,
      novosNoMes: clientes.filter((c) => (c.criadoEm || '').slice(0, 7) === hoje.slice(0, 7)).length,
      docsPendentes: clientes.filter((c) => (c.documentos || []).some((d) => !d.entregue)).length,
      compromissos: proximos.filter((c) => c.clienteId && ids.has(c.clienteId)).length,
    };
  }).sort((a, b) => b.clientes - a.clientes);
}

/** "SP 123.456", "123456/SP", "MA 30733A" → "SP123456" (UF + número). */
export function chaveOab(oab: string, uf = ''): string {
  const s = String(oab || '').toUpperCase();
  const u = uf.toUpperCase() || (s.match(/\b([A-Z]{2})\b/)?.[1] ?? '');
  const n = s.replace(/\b[A-Z]{2}\b/g, '').replace(/[^0-9A-Z]/g, '').replace(/^0+/, '');
  return `${u}${n}`;
}

/** OABs do escritório: as cadastradas em Configurações e as dos advogados da equipe. */
export function oabsDoEscritorio(config: Pick<Config, 'oabs'>, usuarios: Usuario[]): Set<string> {
  return new Set([
    ...(config.oabs || []).map((o) => chaveOab(o.numero, o.uf)),
    ...usuarios.filter((u) => u.oab).map((u) => chaveOab(u.oab!)),
  ].filter((k) => k.length > 2));
}

/** Advogados de fora do escritório nas publicações do processo. */
export function outrosAdvogados(p: Pick<Processo, 'advogadosDjen'>, oabs: Set<string>): { nome: string; oab: string }[] {
  if (!oabs.size) return [];
  return (p.advogadosDjen || []).filter((a) => a.oab && !oabs.has(chaveOab(a.oab)));
}

/** Triagem: salário-maternidade com outro advogado nas publicações (possível duplicidade ou cliente que trocou de escritório). */
export function maternidadeComOutroAdvogado(b: Pick<Banco, 'processos' | 'clientes' | 'usuarios' | 'config'>): { processo: Processo; cliente?: Cliente; advogados: { nome: string; oab: string }[] }[] {
  const oabs = oabsDoEscritorio(b.config, b.usuarios);
  const cli = new Map(b.clientes.map((c) => [c.id, c]));
  const maternidade = /matern/i;
  return b.processos
    .filter((p) => cli.get(p.clienteId)?.beneficio === 'maternidade' || maternidade.test(p.assunto || ''))
    .map((p) => ({ processo: p, cliente: cli.get(p.clienteId), advogados: outrosAdvogados(p, oabs) }))
    .filter((x) => x.advogados.length);
}
