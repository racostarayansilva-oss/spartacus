// Automações do escritório que não dependem de serviço contratado:
//   A2  prazo automático a partir da intimação (só quando a leitura tem certeza alta) e alertas D-5, D-2 e D-0;
//   A5  e-mail do Meu INSS vira prazo (exigência e recurso ao CRPS: 30 dias corridos) ou compromisso (perícia);
//   A6  roteiro de tarefas por tipo de caso;
//   A15 agenda em formato iCalendar (Google Agenda, Outlook, celular);
//   A16 relatório da semana;
//   A18 oportunidades na própria base (idade para aposentadoria e BPC).
// Só regras, sem rede nem banco: o navegador e o servidor (server/automacoes) aplicam e gravam.
// Tudo que é criado aqui leva ids fixos (derivados da origem), então rodar de novo não duplica nada.
import type { Beneficio, Cliente, Compromisso, Config, EmailRecebido, Intimacao, Lancamento, Notificacao, Processo, Registro, Tarefa, Usuario } from '../store.js';
import { DataISO, diasEntre, idade, somarAnos, somarDias } from './datas.js';
import { analisarPublicacao } from './intimacoes.js';
import { Calendario, OpcoesCalendario, prazoCorrido, prazoJudicial } from './prazos.js';
import { tarefaDaIntimacao } from './tarefas.js';

// ---------- Liga/desliga por escritório ----------

export interface ConfigAutomacoes {
  /** A2: intimação com prazo claro vira prazo na agenda e tarefa do responsável, sem conferência manual */
  prazoAutomatico?: boolean;
  /** A2: avisos de prazo fatal em D-5, D-2 e D-0 (no D-0 também para os administradores) */
  alertasPrazo?: boolean;
  /** A5: e-mail do Meu INSS vira prazo ou compromisso */
  emailInss?: boolean;
  /** A16: relatório da semana para os administradores, toda segunda */
  relatorioSemanal?: boolean;
  /** A6: processo novo já nasce com as tarefas do roteiro do tipo de caso */
  roteiroAoCriarProcesso?: boolean;
  /** Relatório de gestão diário para os administradores (sino e WhatsApp do escritório) */
  relatorioGestao?: boolean;
  /** Mensagens aos corretores pelo WhatsApp do escritório (segunda e quinta) */
  mensagensCorretores?: boolean;
  /** Aviso de CNIS a consultar antes da audiência */
  alertaCnis?: boolean;
  /** A11: lembra, a cada 5 dias, dos documentos já pedidos ao cliente que ainda não chegaram */
  lembreteDocumentos?: boolean;
  /** A11: o lembrete vai direto ao cliente (WhatsApp do escritório ou e-mail), sem passar pela equipe */
  lembreteDireto?: boolean;
  /** A17: lembra da audiência, perícia ou avaliação social 2 dias antes e no dia */
  lembreteCompromisso?: boolean;
  /** A17: o lembrete vai direto ao cliente, sem passar pela equipe */
  compromissoDireto?: boolean;
}

export const AUTOMACOES_PADRAO: Required<ConfigAutomacoes> = {
  prazoAutomatico: true, alertasPrazo: true, emailInss: true, relatorioSemanal: true, roteiroAoCriarProcesso: false,
  relatorioGestao: true, mensagensCorretores: false, alertaCnis: true,
  lembreteDocumentos: true, lembreteDireto: false,
  lembreteCompromisso: true, compromissoDireto: false,
};

export const DESCRICAO_AUTOMACOES: Record<keyof ConfigAutomacoes, { titulo: string; texto: string }> = {
  prazoAutomatico: {
    titulo: 'Prazo automático a partir da intimação',
    texto: 'Quando a leitura da publicação tem certeza alta (prazo escrito para a parte do escritório) e o processo está cadastrado, o prazo vai para a agenda e a tarefa vai para o responsável. Os casos duvidosos continuam em Publicações para conferência.',
  },
  alertasPrazo: {
    titulo: 'Alertas de prazo fatal',
    texto: 'Aviso no sino do responsável 5 dias e 2 dias antes e no dia do prazo. No dia, os administradores também são avisados se o prazo ainda estiver aberto. Com e-mail configurado no servidor, o aviso também vai por e-mail.',
  },
  emailInss: {
    titulo: 'E-mails do Meu INSS viram prazo',
    texto: 'Exigência: 30 dias corridos. Indeferimento: 30 dias corridos para recurso à Junta de Recursos (CRPS). Perícia e avaliação social com data: compromisso na agenda. Vale para os e-mails que chegam no endereço gerado de cada cliente.',
  },
  relatorioSemanal: {
    titulo: 'Relatório da semana',
    texto: 'Toda segunda às 8h: prazos da semana, atividades atrasadas por pessoa, processos parados há mais de 60 dias e o financeiro. Fica em Automações e vai por e-mail aos administradores quando houver e-mail configurado no servidor.',
  },
  roteiroAoCriarProcesso: {
    titulo: 'Roteiro de tarefas no processo novo',
    texto: 'Processo cadastrado já recebe as tarefas do roteiro do tipo de caso do cliente (BPC, aposentadoria, salário-maternidade, incapacidade, pensão). Sem esta opção, o roteiro é aplicado pelo botão na ficha do processo.',
  },
  relatorioGestao: {
    titulo: 'Relatório de gestão para o gestor',
    texto: 'Todo dia útil às 18h: ranking da equipe, baixa produtividade, acertos, gargalos e erros jurídicos (prazos perdidos ou cumpridos com atraso). Vai para o sino dos administradores e para o WhatsApp do escritório, quando configurado.',
  },
  mensagensCorretores: {
    titulo: 'Mensagens automáticas aos corretores',
    texto: 'Segunda e quinta às 8h30, cada corretor recebe pelo WhatsApp do escritório, em nome de quem assina (Gestão → Corretores), os clientes dele com audiência ou perícia na semana, os documentos que faltam e o número de clientes novos do mês. Só vai para quem tem algo a tratar.',
  },
  alertaCnis: {
    titulo: 'CNIS antes da audiência',
    texto: 'Quando faltam 3 dias para a audiência e o CNIS do cliente ainda não foi conferido nessa janela, o responsável pelo processo recebe um aviso no sino.',
  },
  lembreteDocumentos: {
    titulo: 'Lembrete de documentos pendentes',
    texto: 'Depois que a equipe pede os documentos pelo portal do cliente (no dossiê), o responsável é avisado a cada 5 dias, até 3 vezes, enquanto faltar algum. Os arquivos que já chegaram e esperam conferência não contam como falta.',
  },
  lembreteDireto: {
    titulo: 'Lembrete de documentos direto ao cliente',
    texto: 'O lembrete acima vai sozinho para o cliente, pelo WhatsApp do escritório ou por e-mail, sem alguém conferir antes. Sem nenhum dos dois configurado, continua indo para o responsável.',
  },
  lembreteCompromisso: {
    titulo: 'Lembrete de audiência e perícia',
    texto: 'Dois dias antes e no dia da audiência, perícia ou avaliação social, às 8h, o responsável é avisado para lembrar o cliente. A mensagem pronta para o WhatsApp fica na ficha do processo, e o cliente confirma a presença pelo portal.',
  },
  compromissoDireto: {
    titulo: 'Lembrete de audiência e perícia direto ao cliente',
    texto: 'O lembrete acima vai sozinho para o cliente, pelo WhatsApp do escritório ou por e-mail, e o responsável recebe a confirmação de que foi enviado. Sem nenhum dos dois configurado, continua indo só para o responsável.',
  },
};

export function automacaoLigada(config: Pick<Config, 'automacoes'> | undefined, chave: keyof ConfigAutomacoes): boolean {
  return config?.automacoes?.[chave] ?? AUTOMACOES_PADRAO[chave];
}

/** Calendário do escritório: estados das OABs + feriados cadastrados. */
export function opcoesCalendarioDaConfig(config: Pick<Config, 'oabs' | 'feriadosExtras'>): OpcoesCalendario {
  const ufs = [...new Set((config.oabs || []).map((o) => String(o.uf || '').toUpperCase()).filter(Boolean))];
  return { ufs, extras: config.feriadosExtras || [] };
}

const digitos = (s: string) => String(s || '').replace(/\D/g, '');
const dataBr = (d: string) => String(d).slice(0, 10).split('-').reverse().join('/');

// ---------- A2: prazo automático a partir da intimação ----------

export interface BaseAutomatica {
  config: Pick<Config, 'oabs' | 'feriadosExtras' | 'automacoes' | 'etiquetasTarefa'>;
  processos: Processo[];
  clientes: Pick<Cliente, 'id' | 'nome'>[];
  compromissos: Pick<Compromisso, 'id' | 'base' | 'data' | 'origem'>[];
  tarefas: Pick<Tarefa, 'id' | 'intimacaoId'>[];
}

export interface LancamentoAutomatico {
  /** A intimação como fica depois (tratada, quando o prazo foi lançado) */
  intimacao: Intimacao;
  prazo?: Compromisso;
  tarefa?: Tarefa;
  /** Audiência ou perícia com data escrita no texto */
  evento?: Compromisso;
}

/**
 * Lança o que a leitura da publicação permite lançar sem conferência:
 * - prazo + tarefa, só com certeza alta e com o processo cadastrado (é dele que vem o responsável);
 * - audiência/perícia com data futura escrita no texto.
 * Devolve null quando não há nada a fazer (a intimação fica em Publicações para a equipe).
 */
export function lancarIntimacaoAutomatica(base: BaseAutomatica, i: Intimacao, hoje: DataISO, agora: string): LancamentoAutomatico | null {
  if (i.status !== 'nova' || !automacaoLigada(base.config, 'prazoAutomatico')) return null;
  const proc = base.processos.find((p) => digitos(p.numero) === digitos(i.processoNumero) && digitos(p.numero).length >= 15);
  if (!proc?.responsavelId) return null;
  const a = analisarPublicacao(i.texto, { polo: i.polo });
  const r: LancamentoAutomatico = { intimacao: i };
  const nomeCliente = base.clientes.find((c) => c.id === proc.clienteId)?.nome;
  const quem = nomeCliente || i.processoNumero;

  if (a.evento && a.evento.data >= hoje) {
    const marca = `Intimação ${i.id}`;
    if (!base.compromissos.some((c) => c.origem === 'audiencia' && c.base === marca && c.data === a.evento!.data)) {
      r.evento = {
        id: `auto-ev-${i.id}`, titulo: `${a.evento.tipo === 'audiencia' ? 'Audiência' : 'Perícia'}${a.evento.hora ? ` às ${a.evento.hora}` : ''} — ${quem}`,
        data: a.evento.data, origem: 'audiencia', responsavelId: proc.responsavelId, status: 'pendente', processoId: proc.id, base: marca,
      };
    }
  }

  if (a.certeza === 'alta' && !a.semPrazo) {
    const opcoes = opcoesCalendarioDaConfig(base.config);
    const cal = new Calendario(opcoes);
    const contagem = i.contagem || a.contagem;
    const fatal = contagem === 'uteis'
      ? prazoJudicial(i.disponibilizacao, a.dias, opcoes).fatal
      : prazoCorrido(cal.proximoUtil(i.disponibilizacao), a.dias, opcoes).fatal;
    const prazoId = `auto-pz-${i.id}`;
    r.prazo = {
      id: prazoId, titulo: `Prazo ${a.dias}d${contagem === 'corridos' ? ' corridos' : ''} — ${i.processoNumero}`, data: fatal, origem: 'judicial',
      responsavelId: proc.responsavelId, status: 'pendente', processoId: proc.id, base: `Disponib. ${dataBr(i.disponibilizacao)} · lançado automaticamente`,
    };
    if (!base.tarefas.some((t) => t.intimacaoId === i.id)) {
      const etiquetaPrazo = (base.config.etiquetasTarefa || []).find((e) => e.id === 'ett-prazo')?.id;
      const t = tarefaDaIntimacao(i, {
        id: `auto-tf-${i.id}`, dias: a.dias, fatal, responsavelId: proc.responsavelId, processoId: proc.id,
        nomeCliente, etiquetaPrazo, usuarioId: 'sistema', agora,
      });
      t.origem = 'automacao';
      r.tarefa = t;
    }
    r.intimacao = { ...i, status: 'tratada', dias: a.dias, contagem, responsavelId: proc.responsavelId, prazoId, semPrazo: false, automatica: true };
  }
  return r.prazo || r.evento ? r : null;
}

// ---------- A2: alertas de prazo fatal ----------

export interface AlertaPrazo { compromissoId: string; marco: 5 | 2 | 0; paraIds: string[]; titulo: string; texto: string; link: string }

const MARCOS: (5 | 2 | 0)[] = [5, 2, 0];

/** Prazos pendentes que estão a 5, 2 ou 0 dias do fim. No dia, avisa também os administradores. */
export function alertasDePrazo(compromissos: Compromisso[], hoje: DataISO, administradores: string[]): AlertaPrazo[] {
  const r: AlertaPrazo[] = [];
  for (const c of compromissos) {
    if (c.status !== 'pendente' || (c.origem !== 'judicial' && c.origem !== 'inss')) continue;
    const falta = diasEntre(hoje, c.data);
    const marco = MARCOS.find((m) => m === falta);
    if (marco === undefined) continue;
    const paraIds = [...new Set([c.responsavelId, ...(marco === 0 ? administradores : [])].filter(Boolean))];
    if (!paraIds.length) continue;
    r.push({
      compromissoId: c.id, marco, paraIds,
      titulo: marco === 0 ? `Prazo vence HOJE: ${c.titulo}` : `Prazo vence em ${marco} dias: ${c.titulo}`,
      texto: `Prazo fatal em ${dataBr(c.data)}.${c.base ? ` ${c.base}.` : ''} Conclua o prazo na agenda quando cumprir.`,
      link: c.processoId ? `/processos/${c.processoId}` : '/agenda',
    });
  }
  return r;
}

/** Uma notificação por pessoa e marco. O id fixo impede aviso repetido no mesmo dia. */
export function notificacoesDosAlertas(alertas: AlertaPrazo[], agora: string): Notificacao[] {
  return alertas.flatMap((a) => a.paraIds.map((paraId) => ({
    id: `alerta-${a.compromissoId}-d${a.marco}-${paraId}`.slice(0, 120), paraId, deId: 'sistema', tipo: 'aviso' as const, tarefaId: '',
    tarefaTitulo: a.titulo.slice(0, 160), trecho: a.texto.slice(0, 300), link: a.link, em: agora, lida: false,
  })));
}

// ---------- A5: e-mails do Meu INSS ----------

export type TipoEmailInss = 'exigencia' | 'indeferimento' | 'concessao' | 'pericia' | 'avaliacao_social' | 'outro';

export interface LeituraEmailInss {
  /** Parece mesmo vir do INSS / Meu INSS */
  inss: boolean;
  tipo: TipoEmailInss;
  rotulo: string;
  protocolo?: string;
  beneficio?: string;
  /** Data e hora marcadas (perícia, avaliação social) */
  data?: DataISO;
  hora?: string;
  /** Prazo em dias corridos a partir do recebimento (exigência e recurso) */
  prazoDias?: number;
}

export const ROTULO_INSS: Record<TipoEmailInss, string> = {
  exigencia: 'Exigência', indeferimento: 'Indeferimento', concessao: 'Concessão', pericia: 'Perícia médica',
  avaliacao_social: 'Avaliação social', outro: 'Aviso do INSS',
};

const semAcento = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export function lerEmailInss(e: Pick<EmailRecebido, 'de' | 'assunto' | 'texto'>): LeituraEmailInss {
  const cab = semAcento(`${e.de} ${e.assunto}`);
  const t = semAcento(`${e.assunto}\n${e.texto || ''}`);
  const inss = /\binss\b|meu inss|previdencia social|gov\.br|dataprev/.test(cab) || /\bmeu inss\b|instituto nacional do seguro social/.test(t);
  let tipo: TipoEmailInss = 'outro';
  if (/avaliacao social/.test(t)) tipo = 'avaliacao_social';
  else if (/pericia/.test(t) && /agend|marcad|comparec|realizad/.test(t) && !/exigencia/.test(cab)) tipo = 'pericia';
  else if (/exigencia/.test(t)) tipo = 'exigencia';
  else if (/indeferid|indeferimento|nao reconhecimento|nao foi reconhecido|negado/.test(t)) tipo = 'indeferimento';
  else if (/concedid|concessao|deferid|beneficio (?:foi )?aprovado/.test(t)) tipo = 'concessao';
  const protocolo = t.match(/protocolo[^\d]{0,25}(\d{6,14})/)?.[1];
  const beneficio = t.match(/\bnb\b[^\d]{0,8}([\d.\-/]{9,16})/)?.[1]?.replace(/[^\d]/g, '') || undefined;
  let data: DataISO | undefined, hora: string | undefined;
  if (tipo === 'pericia' || tipo === 'avaliacao_social') {
    const m = t.match(/(\d{2})\/(\d{2})\/(\d{4})(?:[^\d]{1,25}(\d{1,2})\s*(?:h|:)\s*(\d{2})?)?/);
    if (m) {
      data = `${m[3]}-${m[2]}-${m[1]}`;
      if (m[4]) hora = `${m[4].padStart(2, '0')}:${(m[5] || '00').padStart(2, '0')}`;
    }
  }
  const prazoDias = tipo === 'exigencia' || tipo === 'indeferimento' ? 30 : undefined;
  return { inss, tipo, rotulo: ROTULO_INSS[tipo], protocolo, beneficio, data, hora, prazoDias };
}

/** Prazo (exigência, recurso) ou compromisso (perícia, avaliação) que o e-mail do INSS gera. Id fixo pelo e-mail. */
export function compromissoDoEmailInss(
  e: Pick<EmailRecebido, 'id' | 'recebidoEm' | 'clienteId'>,
  leitura: LeituraEmailInss,
  o: { nomeCliente?: string; responsavelId: string; opcoes?: OpcoesCalendario; hoje: DataISO; processoId?: string | null },
): Compromisso | null {
  if (!leitura.inss || !o.responsavelId) return null;
  const quem = o.nomeCliente || 'cliente';
  // recebidoEm é um instante em UTC: depois das 21h de Brasília o slice daria o dia seguinte
  const recebido = diaEmBrasilia(e.recebidoEm);
  const proto = leitura.protocolo ? ` (protocolo ${leitura.protocolo})` : '';
  if (leitura.prazoDias) {
    const fatal = prazoCorrido(recebido, leitura.prazoDias, o.opcoes).fatal;
    const titulo = leitura.tipo === 'exigencia'
      ? `Cumprir exigência do INSS — ${quem}${proto}`
      : `Recurso à Junta de Recursos (CRPS) — ${quem}${proto}`;
    return {
      id: `inss-${e.id}`, titulo, data: fatal, origem: 'inss', responsavelId: o.responsavelId, status: 'pendente',
      processoId: o.processoId ?? null, base: `E-mail do INSS de ${dataBr(recebido)} · ${leitura.prazoDias} dias corridos`,
    };
  }
  if (leitura.data && leitura.data >= o.hoje) {
    return {
      id: `inss-${e.id}`, titulo: `${leitura.rotulo}${leitura.hora ? ` às ${leitura.hora}` : ''} — ${quem}`, data: leitura.data, origem: 'inss',
      responsavelId: o.responsavelId, status: 'pendente', processoId: o.processoId ?? null, base: `E-mail do INSS de ${dataBr(recebido)}`,
    };
  }
  return null;
}

// ---------- A6: roteiros por tipo de caso ----------

export interface PassoRoteiro { titulo: string; dias: number; pontos: Tarefa['pontos']; descricao?: string }

const INICIO: PassoRoteiro[] = [
  { titulo: 'Conferir documentos do dossiê e pedir o que falta', dias: 2, pontos: 2 },
  { titulo: 'Baixar e analisar o CNIS', dias: 3, pontos: 3 },
];
const PROTOCOLO: PassoRoteiro[] = [
  { titulo: 'Protocolar o requerimento no Meu INSS', dias: 10, pontos: 3 },
  { titulo: 'Acompanhar o requerimento no Meu INSS', dias: 40, pontos: 1, descricao: 'Conferir exigências, agendamentos e decisão.' },
];

export const ROTEIROS: Record<Beneficio, { nome: string; passos: PassoRoteiro[] }> = {
  aposentadoria_rural: { nome: 'Aposentadoria por idade rural', passos: [
    ...INICIO,
    { titulo: 'Colher a autodeclaração do segurado especial', dias: 4, pontos: 2 },
    { titulo: 'Reunir início de prova material da atividade rural (por período)', dias: 7, pontos: 3 },
    { titulo: 'Listar e confirmar testemunhas', dias: 7, pontos: 2 },
    ...PROTOCOLO,
  ] },
  aposentadoria_urbana: { nome: 'Aposentadoria urbana', passos: [
    ...INICIO,
    { titulo: 'Contar o tempo de contribuição e conferir as regras de transição (EC 103/2019)', dias: 5, pontos: 5 },
    { titulo: 'Pedir acerto de vínculos e remunerações faltantes no CNIS', dias: 8, pontos: 3 },
    ...PROTOCOLO,
  ] },
  aposentadoria_hibrida: { nome: 'Aposentadoria híbrida', passos: [
    ...INICIO,
    { titulo: 'Separar os períodos rurais e urbanos e conferir a carência', dias: 5, pontos: 5 },
    { titulo: 'Reunir início de prova material dos períodos rurais', dias: 7, pontos: 3 },
    ...PROTOCOLO,
  ] },
  bpc_idoso: { nome: 'BPC/LOAS idoso', passos: [
    ...INICIO.slice(0, 1),
    { titulo: 'Montar o grupo familiar e calcular a renda por pessoa', dias: 3, pontos: 3 },
    { titulo: 'Conferir o CadÚnico atualizado (até 2 anos)', dias: 3, pontos: 2 },
    ...PROTOCOLO,
  ] },
  bpc_deficiente: { nome: 'BPC/LOAS pessoa com deficiência', passos: [
    ...INICIO.slice(0, 1),
    { titulo: 'Montar o grupo familiar e calcular a renda por pessoa', dias: 3, pontos: 3 },
    { titulo: 'Conferir o CadÚnico atualizado (até 2 anos)', dias: 3, pontos: 2 },
    { titulo: 'Reunir laudos e relatórios médicos recentes', dias: 7, pontos: 2 },
    ...PROTOCOLO,
    { titulo: 'Preparar o cliente para a avaliação social e a perícia médica', dias: 30, pontos: 2 },
  ] },
  maternidade: { nome: 'Salário-maternidade', passos: [
    ...INICIO.slice(0, 1),
    { titulo: 'Conferir certidão de nascimento e qualidade de segurada', dias: 2, pontos: 2 },
    { titulo: 'Reunir prova da atividade rural nos 10 meses antes do parto (seguradas especiais)', dias: 5, pontos: 3 },
    ...PROTOCOLO,
  ] },
  incapacidade: { nome: 'Benefício por incapacidade', passos: [
    ...INICIO,
    { titulo: 'Reunir laudos, exames e receitas atualizados', dias: 4, pontos: 2 },
    ...PROTOCOLO.slice(0, 1),
    { titulo: 'Preparar o cliente para a perícia médica', dias: 20, pontos: 2 },
    PROTOCOLO[1],
  ] },
  pensao: { nome: 'Pensão por morte', passos: [
    ...INICIO.slice(0, 1),
    { titulo: 'Conferir certidão de óbito e qualidade de segurado do instituidor', dias: 3, pontos: 3 },
    { titulo: 'Reunir prova da dependência (união estável, dependência econômica)', dias: 7, pontos: 3 },
    ...PROTOCOLO,
  ] },
  outro: { nome: 'Caso geral', passos: [
    { titulo: 'Conferir documentos e pedir o que falta', dias: 2, pontos: 2 },
    { titulo: 'Definir a estratégia do caso', dias: 5, pontos: 3 },
  ] },
};

/** Tarefas do roteiro que ainda não existem no processo. Cada passo é identificado por "roteiro:n" (campo roteiro)
 *  e pelo id fixo; com dois roteiros no mesmo processo, o segundo ganha ids próprios em vez de ser pulado. */
export function tarefasDoRoteiro(
  processo: Pick<Processo, 'id' | 'responsavelId'>,
  beneficio: Beneficio | undefined,
  existentes: Pick<Tarefa, 'id' | 'processoId' | 'roteiro'>[],
  o: { hoje: DataISO; agora: string; usuarioId: string; nomeCliente?: string },
): Tarefa[] {
  const roteiro = ROTEIROS[beneficio || 'outro'] || ROTEIROS.outro;
  const ids = new Set(existentes.map((t) => t.id));
  const chave = beneficio && ROTEIROS[beneficio] ? beneficio : 'outro';
  const feitos = new Set(existentes.filter((t) => t.processoId === processo.id && t.roteiro).map((t) => t.roteiro));
  return roteiro.passos.map((p, n) => {
    const simples = `rot-${processo.id}-${n}`;
    const id = ids.has(simples) && !feitos.has(`${chave}:${n}`) ? `rot-${processo.id}-${chave}-${n}` : simples;
    return {
      id, titulo: `${p.titulo}${o.nomeCliente ? ` — ${o.nomeCliente}` : ''}`, responsavelId: processo.responsavelId, pontos: p.pontos,
      coluna: 'afazer' as const, processoId: processo.id, prazo: somarDias(o.hoje, p.dias),
      descricao: `${roteiro.nome}: passo ${n + 1} de ${roteiro.passos.length}.${p.descricao ? `\n\n${p.descricao}` : ''}`,
      etiquetas: [], origem: 'roteiro' as const, roteiro: `${chave}:${n}`, criadaEm: o.agora, criadaPor: o.usuarioId,
      historico: [{ em: o.agora, usuarioId: o.usuarioId, texto: `Criada pelo roteiro "${roteiro.nome}"` }],
    };
  }).filter((t) => !ids.has(t.id) && !feitos.has(t.roteiro));
}

// ---------- A15: agenda em iCalendar ----------

export interface EventoAgenda { uid: string; titulo: string; data: DataISO; hora?: string; descricao?: string; local?: string }

const escapar = (s: string) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Linhas de no máximo 75 caracteres (RFC 5545, seção 3.1). */
function dobrar(linha: string): string {
  const partes: string[] = [];
  let resto = linha;
  while (resto.length > 74) { partes.push(resto.slice(0, 74)); resto = ' ' + resto.slice(74); }
  partes.push(resto);
  return partes.join('\r\n');
}

const compacta = (d: DataISO) => d.replace(/-/g, '');

export function gerarIcs(nome: string, eventos: EventoAgenda[], agora: Date = new Date()): string {
  const carimbo = agora.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const linhas = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Spartacus//Agenda do escritório//PT-BR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapar(nome)}`, 'X-WR-TIMEZONE:America/Sao_Paulo', 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
  ];
  for (const e of eventos) {
    linhas.push('BEGIN:VEVENT', `UID:${e.uid}@spartacus`, `DTSTAMP:${carimbo}`);
    if (e.hora && /^\d{2}:\d{2}$/.test(e.hora)) {
      const [h, m] = e.hora.split(':').map(Number);
      const fimMin = h * 60 + m + 60;
      const fim = `${String(Math.min(23, Math.floor(fimMin / 60))).padStart(2, '0')}${String(fimMin >= 24 * 60 ? 59 : fimMin % 60).padStart(2, '0')}00`;
      linhas.push(`DTSTART;TZID=America/Sao_Paulo:${compacta(e.data)}T${e.hora.replace(':', '')}00`, `DTEND;TZID=America/Sao_Paulo:${compacta(e.data)}T${fim}`);
    } else {
      linhas.push(`DTSTART;VALUE=DATE:${compacta(e.data)}`, `DTEND;VALUE=DATE:${compacta(somarDias(e.data, 1))}`);
    }
    linhas.push(`SUMMARY:${escapar(e.titulo)}`);
    if (e.descricao) linhas.push(`DESCRIPTION:${escapar(e.descricao)}`);
    if (e.local) linhas.push(`LOCATION:${escapar(e.local)}`);
    linhas.push('END:VEVENT');
  }
  linhas.push('END:VCALENDAR');
  return linhas.map(dobrar).join('\r\n') + '\r\n';
}

/** Prazos, audiências e tarefas com prazo da pessoa (pendentes, dos últimos 30 dias em diante). */
export function eventosDaPessoa(
  d: { compromissos: Compromisso[]; tarefas: Tarefa[]; audiencias: { id: string; processoId: string; data: DataISO; hora: string; local: string }[]; processos: Pick<Processo, 'id' | 'numero' | 'clienteId' | 'responsavelId'>[]; clientes: Pick<Cliente, 'id' | 'nome'>[] },
  usuarioId: string,
  hoje: DataISO,
): EventoAgenda[] {
  const desde = somarDias(hoje, -30);
  const nome = (pid?: string | null) => {
    const p = d.processos.find((x) => x.id === pid);
    return p ? d.clientes.find((c) => c.id === p.clienteId)?.nome || p.numero : '';
  };
  const ev: EventoAgenda[] = [];
  for (const c of d.compromissos) {
    if (c.responsavelId !== usuarioId || c.status !== 'pendente' || c.data < desde) continue;
    ev.push({ uid: `c-${c.id}`, titulo: c.titulo, data: c.data, descricao: [c.base, nome(c.processoId)].filter(Boolean).join(' · ') });
  }
  for (const a of d.audiencias) {
    const p = d.processos.find((x) => x.id === a.processoId);
    if (!p || p.responsavelId !== usuarioId || a.data < desde) continue;
    ev.push({ uid: `a-${a.id}`, titulo: `Audiência — ${nome(a.processoId)}`, data: a.data, hora: a.hora, local: a.local, descricao: p.numero });
  }
  for (const t of d.tarefas) {
    if (!t.prazo || t.coluna === 'concluido' || t.prazo < desde) continue;
    if (t.responsavelId !== usuarioId && !t.participantes?.includes(usuarioId)) continue;
    ev.push({ uid: `t-${t.id}`, titulo: `Atividade: ${t.titulo}`, data: t.prazo, hora: t.hora || undefined, descricao: nome(t.processoId) });
  }
  return ev.sort((a, b) => a.data.localeCompare(b.data));
}

// ---------- A16: relatório da semana ----------

export interface RelatorioSemana {
  de: DataISO; ate: DataISO;
  prazos: { titulo: string; data: DataISO; responsavel: string }[];
  atrasadas: { pessoa: string; quantidade: number }[];
  parados: { processo: string; cliente: string; dias: number; responsavel: string }[];
  financeiro: { recebidoSemanaPassada: number; aReceberSemana: number; vencido: number; qtdVencidos: number };
}

export function relatorioSemanal(
  d: { compromissos: Compromisso[]; tarefas: Tarefa[]; processos: Processo[]; clientes: Pick<Cliente, 'id' | 'nome'>[]; usuarios: Pick<Usuario, 'id' | 'nome'>[]; registros: Pick<Registro, 'data' | 'processoId'>[]; lancamentos: Lancamento[] },
  hoje: DataISO,
): RelatorioSemana {
  const ate = somarDias(hoje, 6);
  const nomeDe = (id?: string) => d.usuarios.find((u) => u.id === id)?.nome || '—';
  const prazos = d.compromissos
    .filter((c) => c.status === 'pendente' && c.data >= hoje && c.data <= ate)
    .sort((a, b) => a.data.localeCompare(b.data))
    .map((c) => ({ titulo: c.titulo, data: c.data, responsavel: nomeDe(c.responsavelId) }));
  const porPessoa = new Map<string, number>();
  for (const t of d.tarefas) if (t.coluna !== 'concluido' && t.prazo && t.prazo < hoje) porPessoa.set(t.responsavelId, (porPessoa.get(t.responsavelId) || 0) + 1);
  const atrasadas = [...porPessoa].map(([id, n]) => ({ pessoa: nomeDe(id), quantidade: n })).sort((a, b) => b.quantidade - a.quantidade);
  const ultimo = new Map<string, DataISO>();
  const marcar = (pid: string | null | undefined, data?: string | null) => {
    if (!pid || !data) return;
    const dd = String(data).slice(0, 10);
    if (dd > (ultimo.get(pid) || '')) ultimo.set(pid, dd);
  };
  for (const p of d.processos) {
    for (const e of p.etapas || []) marcar(p.id, e.data);
    for (const m of p.movimentosOficiais || []) marcar(p.id, m.data);
  }
  for (const r of d.registros) marcar(r.processoId, r.data);
  for (const t of d.tarefas) { marcar(t.processoId, t.criadaEm); marcar(t.processoId, t.concluidaEm); }
  for (const c of d.compromissos) if (c.status === 'pendente' && c.data >= hoje) marcar(c.processoId, hoje);
  const arquivado = (p: Processo) => (p.etapas || []).some((e) => /arquiv|encerrad|baixa/i.test(e.etapa));
  const parados = d.processos
    .filter((p) => !arquivado(p))
    .map((p) => ({ p, dias: ultimo.has(p.id) ? diasEntre(ultimo.get(p.id)!, hoje) : 9999 }))
    .filter((x) => x.dias > 60 && x.dias < 9999)
    .sort((a, b) => b.dias - a.dias)
    .map(({ p, dias }) => ({ processo: p.numero, cliente: d.clientes.find((c) => c.id === p.clienteId)?.nome || '—', dias, responsavel: nomeDe(p.responsavelId) }));
  const semanaPassada = somarDias(hoje, -7);
  const receitas = d.lancamentos.filter((l) => l.tipo === 'receita');
  const soma = (l: Lancamento[]) => Math.round(l.reduce((s, x) => s + (Number(x.valor) || 0), 0) * 100) / 100;
  const vencidos = receitas.filter((l) => !l.pago && l.vencimento < hoje);
  return {
    de: hoje, ate, prazos, atrasadas, parados,
    financeiro: {
      recebidoSemanaPassada: soma(receitas.filter((l) => l.pago && (l.pagoEm || l.vencimento) >= semanaPassada && (l.pagoEm || l.vencimento) < hoje)),
      aReceberSemana: soma(receitas.filter((l) => !l.pago && l.vencimento >= hoje && l.vencimento <= ate)),
      vencido: soma(vencidos), qtdVencidos: vencidos.length,
    },
  };
}

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const h = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Versões em texto e HTML (e-mail) do relatório. */
export function relatorioEmTexto(r: RelatorioSemana, escritorio: string, link: string): { assunto: string; texto: string; html: string } {
  const assunto = `${escritorio}: relatório da semana (${dataBr(r.de)} a ${dataBr(r.ate)})`;
  const sec: [string, string[]][] = [
    [`Prazos da semana (${r.prazos.length})`, r.prazos.slice(0, 40).map((p) => `${dataBr(p.data)} — ${p.titulo} (${p.responsavel})`)],
    [`Atividades atrasadas (${r.atrasadas.reduce((s, a) => s + a.quantidade, 0)})`, r.atrasadas.map((a) => `${a.pessoa}: ${a.quantidade}`)],
    [`Processos parados há mais de 60 dias (${r.parados.length})`, r.parados.slice(0, 30).map((p) => `${p.processo} — ${p.cliente}: ${p.dias} dias (${p.responsavel})`)],
    ['Financeiro', [
      `Recebido na semana passada: ${reais(r.financeiro.recebidoSemanaPassada)}`,
      `A receber nesta semana: ${reais(r.financeiro.aReceberSemana)}`,
      `Vencido e não recebido: ${reais(r.financeiro.vencido)} (${r.financeiro.qtdVencidos} lançamento(s))`,
    ]],
  ];
  const texto = [assunto, '', ...sec.flatMap(([t, l]) => [t, ...(l.length ? l.map((x) => `• ${x}`) : ['• nada']), '']), link].join('\n');
  const html = `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#1d1d1f;max-width:640px">
<h2 style="font-weight:600">${h(assunto)}</h2>
${sec.map(([t, l]) => `<h3 style="font-weight:600;margin:20px 0 6px">${h(t)}</h3><ul style="margin:0;padding-left:18px">${(l.length ? l : ['nada']).map((x) => `<li>${h(x)}</li>`).join('')}</ul>`).join('\n')}
<p style="margin-top:24px"><a href="${h(link)}" style="color:#0131cd">Abrir o sistema</a></p></div>`;
  return { assunto, texto, html };
}

/** Dia (AAAA-MM-DD) de um instante no fuso de Brasília. */
function diaEmBrasilia(instante: string | number | Date): DataISO {
  if (typeof instante === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(instante)) return instante; // já é um dia
  const d = new Date(instante);
  if (Number.isNaN(d.getTime())) return String(instante).slice(0, 10);
  return d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
}

// ---------- A18: oportunidades na própria base ----------

export interface Oportunidade { clienteId: string; nome: string; motivo: string; data: DataISO; jaPode: boolean }

/**
 * Clientes que completam a idade de um benefício nos próximos meses (ou que já completaram e ainda
 * não têm processo). A idade é só um dos requisitos: a tela avisa para conferir carência e renda.
 */
export function oportunidades(
  clientes: Pick<Cliente, 'id' | 'nome' | 'nascimento' | 'sexo' | 'beneficio'>[],
  comProcesso: Set<string>,
  hoje: DataISO,
  meses = 6,
): Oportunidade[] {
  const limite = somarDias(hoje, Math.round(meses * 30.44));
  const r: Oportunidade[] = [];
  for (const c of clientes) {
    if (!c.nascimento || !/^\d{4}-\d{2}-\d{2}$/.test(c.nascimento)) continue;
    const mulher = c.sexo === 'F';
    const regras: [string, number, boolean][] = [
      ['65 anos: BPC/LOAS idoso (confira a renda por pessoa da família)', 65, !c.beneficio || c.beneficio === 'bpc_idoso' || c.beneficio === 'outro'],
      [`${mulher ? 55 : 60} anos: aposentadoria por idade rural (confira os 15 anos de atividade rural)`, mulher ? 55 : 60, c.beneficio === 'aposentadoria_rural'], // híbrida segue a idade urbana (Lei 8.213 art. 48 §3)
      [`${mulher ? 62 : 65} anos: aposentadoria por idade urbana (confira a carência)`, mulher ? 62 : 65, c.beneficio === 'aposentadoria_urbana' || c.beneficio === 'aposentadoria_hibrida'],
    ];
    if (!c.sexo) regras.splice(1, 2);
    for (const [motivo, anos, aplica] of regras) {
      if (!aplica) continue;
      const data = somarAnos(c.nascimento, anos, 'depois');
      const jaPode = idade(c.nascimento, hoje) >= anos;
      if (data > limite) continue;
      if (jaPode && comProcesso.has(c.id)) continue;
      if (jaPode && diasEntre(data, hoje) > 365 * 2) continue; // muito antigo: provavelmente já tratado
      r.push({ clienteId: c.id, nome: c.nome, motivo, data, jaPode });
    }
  }
  return r.sort((a, b) => a.data.localeCompare(b.data));
}
