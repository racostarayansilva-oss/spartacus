// Portal do cliente (A10) e pedido de documentos (A11): o que o cliente vê e quando lembrar dele.
// Só regras, sem rede nem banco: usado pela tela da equipe, pela página do cliente e pelo servidor.
// O cliente NÃO vê anotações, resultado de decisão, prazos internos nem nomes da equipe.
import type { Audiencia, Cliente, Compromisso, Processo, Tarefa } from '../store.js';
import { DataISO, diasEntre, formatarComSemana } from './datas.js';
import { ehOpcional } from './opcional.js';
import { faseAtual, ROTULO_TIPO } from './etapas.js';

export interface AcessoPortal { token: string; cliente_id: string; criado_em: string; ultimo_acesso: string | null; pedido_em: string | null; pedidos: number;
  /** Presenças confirmadas pelo cliente: chave do compromisso → quando confirmou */
  confirmacoes?: Record<string, string>;
}
export interface EnvioPortal {
  id: string; cliente_id: string; documento_id: string | null; documento_nome: string; nome: string; tipo: string; tamanho: number; arquivo: string;
  situacao: 'conferir' | 'aceito' | 'recusado'; motivo: string | null; enviado_em: string;
}

export type TipoCompromisso = 'Audiência' | 'Perícia' | 'Avaliação social';
export interface CompromissoCliente {
  /** Muda se a data ou a hora mudar: confirmação antiga não vale para a data nova */
  chave: string; tipo: TipoCompromisso; data: DataISO; hora?: string; local?: string; processoId: string;
}

export type SituacaoDocumento = 'falta' | 'se_tiver' | 'conferindo' | 'reenviar' | 'recebido';
export interface DadosPortal {
  nome: string;
  processos: { numero: string; assunto: string; tipo: string; fase: string; explicacao: string; desde?: DataISO; avisos: { em: string; texto: string }[] }[];
  compromissos: { chave: string; tipo: TipoCompromisso; data: DataISO; hora?: string; local?: string; processo?: string; confirmado: boolean }[];
  documentos: { id: string; nome: string; situacao: SituacaoDocumento; motivo?: string }[];
  avulsos: { nome: string; em: string; situacao: 'conferindo' | 'reenviar' | 'recebido'; motivo?: string }[];
}

/** Cada fase em linguagem simples. Sem dizer o resultado: isso quem conta ao cliente é o advogado. */
const FASES: Record<string, string> = {
  Entrada: 'Seu caso foi aberto no escritório e está sendo analisado.',
  Documentação: 'Estamos juntando os documentos necessários. Veja nesta página se falta algum.',
  DER: 'Seu pedido foi feito ao INSS. Agora aguardamos a análise.',
  'DER no INSS': 'Seu pedido foi feito ao INSS. Agora aguardamos a análise.',
  Exigência: 'O INSS pediu mais informações ou documentos. O escritório está cuidando da resposta.',
  'Decisão INSS': 'O INSS já deu uma decisão. O escritório fala com você sobre o resultado e o próximo passo.',
  Ajuizamento: 'Seu processo foi aberto na Justiça. Agora aguardamos os próximos passos do juiz.',
  'Citação/contestação': 'A outra parte foi chamada para responder ao processo.',
  Réplica: 'A outra parte respondeu, e é a vez de o escritório se manifestar.',
  'Audiência/perícia': 'O processo está na fase de audiência ou perícia. Se já houver data marcada, ela aparece nesta página.',
  Sentença: 'O juiz já deu a decisão. O escritório fala com você sobre o resultado e o próximo passo.',
  Recurso: 'A decisão está sendo analisada de novo, por outros juízes ou pela junta de recursos.',
  Cumprimento: 'O processo está na fase de fazer cumprir o que foi decidido.',
  Execução: 'O processo está na fase de fazer cumprir o que foi decidido.',
  'RPV/pagamento': 'O processo está na fase de pagamento. O escritório avisa quando houver novidade.',
};
export const explicarFase = (fase: string) => FASES[fase] || 'Seu caso está em andamento. O escritório avisa quando houver novidade.';

type Envio = Pick<EnvioPortal, 'documento_id' | 'situacao' | 'motivo' | 'enviado_em' | 'documento_nome' | 'nome'>;

/** Situação de cada documento do dossiê, com o envio mais recente do cliente. */
export function documentosDoPortal(c: Pick<Cliente, 'documentos'>, envios: Envio[]): DadosPortal['documentos'] {
  const recentes = [...envios].sort((a, b) => b.enviado_em.localeCompare(a.enviado_em));
  return (c.documentos ?? []).map((d) => {
    const doDoc = recentes.filter((e) => e.documento_id === d.id);
    if (d.entregue) return { id: d.id, nome: d.nome, situacao: 'recebido' };
    if (doDoc.some((e) => e.situacao === 'conferir')) return { id: d.id, nome: d.nome, situacao: 'conferindo' };
    if (doDoc[0]?.situacao === 'recusado') return { id: d.id, nome: d.nome, situacao: 'reenviar', motivo: doDoc[0].motivo || undefined };
    return { id: d.id, nome: d.nome, situacao: ehOpcional(d) ? 'se_tiver' : 'falta' };
  });
}

/** O que ainda depende do cliente: obrigatórios que faltam e os que precisam ser enviados de novo. */
export const faltamDoCliente = (c: Pick<Cliente, 'documentos'>, envios: Envio[]) =>
  documentosDoPortal(c, envios).filter((d) => d.situacao === 'falta' || d.situacao === 'reenviar').map((d) => d.nome);

/**
 * Audiências, perícias e avaliações sociais a que o cliente precisa ir: cadastro de audiências, atividades e as que a
 * leitura das publicações e dos e-mails do INSS pôs na agenda. A mesma data pode estar em mais de um lugar.
 */
export function compromissosDoCliente(
  b: { processos: Pick<Processo, 'id'>[]; audiencias: Audiencia[]; tarefas: Tarefa[]; compromissos: Compromisso[] }, hoje: DataISO,
): CompromissoCliente[] {
  const ids = new Set(b.processos.map((p) => p.id));
  const lista: Omit<CompromissoCliente, 'chave'>[] = [
    ...b.audiencias.filter((a) => ids.has(a.processoId)).map((a) => ({ tipo: 'Audiência' as const, data: a.data, hora: a.hora || undefined, local: a.local || undefined, processoId: a.processoId })),
    ...b.tarefas.filter((t) => (t.tipo === 'pericia' || t.tipo === 'audiencia') && t.coluna !== 'concluido' && t.prazo && t.processoId && ids.has(t.processoId))
      .map((t) => ({ tipo: t.tipo === 'pericia' ? 'Perícia' as const : 'Audiência' as const, data: t.prazo!, hora: t.hora || undefined, local: t.local || undefined, processoId: t.processoId! })),
    ...b.compromissos.filter((k) => k.status === 'pendente' && (k.origem === 'audiencia' || k.origem === 'inss') && k.processoId && ids.has(k.processoId)).flatMap((k) => {
      const m = k.titulo.match(/^(audiência|perícia|avaliação social)/i);
      if (!m) return []; // prazo do INSS (exigência, recurso): é trabalho do escritório, não do cliente
      const tipo: TipoCompromisso = /^a[uú]/i.test(m[1]) ? 'Audiência' : /^p/i.test(m[1]) ? 'Perícia' : 'Avaliação social';
      return [{ tipo, data: k.data, hora: k.titulo.match(/às (\d{2}:\d{2})/)?.[1], local: undefined, processoId: k.processoId! }];
    }),
  ];
  const unicos = new Map<string, Omit<CompromissoCliente, 'chave'>>();
  for (const k of lista) {
    if (k.data < hoje) continue;
    const id = `${k.processoId}|${k.tipo}|${k.data}`;
    const x = unicos.get(id);
    unicos.set(id, x ? { ...x, hora: x.hora || k.hora, local: x.local || k.local } : k);
  }
  return [...unicos].map(([id, k]) => ({ ...k, chave: `${id}|${k.hora || ''}` })).sort((x, y) => `${x.data}${x.hora || ''}`.localeCompare(`${y.data}${y.hora || ''}`));
}

/** Novidades que o cliente vê por processo */
const MAXIMO_AVISOS = 5;

export function montarPortal(
  c: Cliente,
  b: { processos: Processo[]; audiencias: Audiencia[]; tarefas: Tarefa[]; compromissos: Compromisso[]; envios: Envio[]; confirmacoes?: Record<string, string> },
  hoje: DataISO,
): DadosPortal {
  const processos = b.processos.filter((p) => p.clienteId === c.id);
  const porId = new Map(processos.map((p) => [p.id, p]));
  return {
    nome: c.nome.trim().split(/\s+/)[0],
    processos: processos.map((p) => {
      const fase = faseAtual(p.etapas);
      const desde = p.etapas.filter((e) => e.etapa === fase).map((e) => e.data).sort().at(-1);
      return { numero: p.numero, assunto: p.assunto, tipo: ROTULO_TIPO[p.tipo], fase, explicacao: explicarFase(fase), desde,
        avisos: [...(p.avisosCliente || [])].sort((x, y) => y.em.localeCompare(x.em)).slice(0, MAXIMO_AVISOS).map((a) => ({ em: a.em, texto: a.texto })) };
    }),
    compromissos: compromissosDoCliente({ ...b, processos }, hoje)
      .map((k) => ({ chave: k.chave, tipo: k.tipo, data: k.data, hora: k.hora, local: k.local, processo: porId.get(k.processoId)!.numero, confirmado: !!b.confirmacoes?.[k.chave] })),
    documentos: documentosDoPortal(c, b.envios),
    avulsos: b.envios.filter((e) => !e.documento_id).sort((x, y) => y.enviado_em.localeCompare(x.enviado_em))
      .map((e) => ({ nome: e.nome, em: e.enviado_em, situacao: e.situacao === 'aceito' ? 'recebido' : e.situacao === 'recusado' ? 'reenviar' : 'conferindo', motivo: e.motivo || undefined })),
  };
}

// ---------- A11: pedido e lembretes ----------

export const DIAS_ENTRE_PEDIDOS = 5;
/** O pedido da equipe + 3 lembretes */
export const MAXIMO_PEDIDOS = 4;

/** Hora de lembrar? Só depois de a equipe ter feito o primeiro pedido. */
export const horaDeLembrar = (a: Pick<AcessoPortal, 'pedido_em' | 'pedidos'>, hoje: DataISO) =>
  !!a.pedido_em && a.pedidos < MAXIMO_PEDIDOS && diasEntre(a.pedido_em.slice(0, 10), hoje) >= DIAS_ENTRE_PEDIDOS;

export function textoDoPedido(d: { nome: string; escritorio: string; faltam: string[]; link: string; lembrete?: boolean }): string {
  const ola = `Olá, ${d.nome.trim().split(/\s+/)[0]}! Aqui é do escritório ${d.escritorio}.`;
  const entrada = 'Para entrar, informe seu CPF e sua data de nascimento. O link é só seu: não repasse a ninguém.';
  if (!d.faltam.length) return `${ola}\n\nPor este link você acompanha seu caso e envia documentos:\n${d.link}\n\n${entrada}`;
  return [
    ola, '', d.lembrete ? 'Passando para lembrar: para o seu caso andar, ainda faltam estes documentos:' : 'Para o seu caso andar, faltam estes documentos:',
    ...d.faltam.map((f) => `• ${f}`), '', 'Você pode enviar foto ou PDF por este link:', d.link, '', entrada,
  ].join('\n');
}

// ---------- A3: andamento explicado ao cliente ----------

export function textoDaNovidade(d: { nome: string; escritorio: string; texto: string; link?: string }): string {
  return [`Olá, ${d.nome.trim().split(/\s+/)[0]}! Aqui é do escritório ${d.escritorio}. Temos uma novidade do seu caso:`, '', d.texto.trim(),
    ...(d.link ? ['', 'Acompanhe seu caso por este link:', d.link] : [])].join('\n');
}

const semAcento = (s: string) => [...s].map((c) => { const x = c.normalize('NFD')[0]; return x.length === c.length ? x : c; }).join('').toLowerCase();

/** Tira do texto o que identifica pessoas antes de ir para a IA: nomes conhecidos, partes do cabeçalho, CPF, e-mail, telefone e OAB. */
export function semDadosPessoais(texto: string, nomes: string[]): string {
  let t = texto;
  for (const nome of nomes.map((n) => n.trim()).filter((n) => n.length > 4).sort((a, b) => b.length - a.length)) {
    const alvo = semAcento(nome);
    for (let i = semAcento(t).indexOf(alvo); i >= 0; i = semAcento(t).indexOf(alvo)) t = `${t.slice(0, i)}[nome]${t.slice(i + nome.length)}`;
  }
  return t
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]')
    .replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF]')
    .replace(/\(?\b\d{2}\)?\s?9?\d{4}-\d{4}\b/g, '[telefone]')
    .replace(/\b(OAB)[\s/:-]*[A-Z]{2}[\s/-]*[\d.]+(-?[A-Z])?/g, '$1 [número]')
    .replace(/\b(AUTORA?|R[ÉE]U?|REQUERENTE|REQUERID[OA]|EXEQUENTE|EXECUTAD[OA]|RECORRENTE|RECORRID[OA]|APELANTE|APELAD[OA]|AGRAVANTE|AGRAVAD[OA]|RECLAMANTE|RECLAMAD[OA]|IMPETRANTE|IMPETRAD[OA]|ADVOGAD[OA]S?|PERIT[OA]|JUIZ|JU[ÍI]ZA)(\s*\([A-Za-z]+\))?(\s+do\(a\)\s+[A-ZÀ-Ú]+)?\s*:\s*[A-ZÀ-Ú][A-ZÀ-Ú'.]*(\s+[A-ZÀ-Ú][A-ZÀ-Ú'.]*)*/g, '$1: [nome]');
}

// ---------- A17: lembrete de audiência e perícia ----------

const LEVAR: Record<TipoCompromisso, string> = {
  Audiência: 'Leve documento com foto e CPF.',
  Perícia: 'Leve documento com foto, CPF e, se for perícia médica, os laudos, exames e receitas que você tiver.',
  'Avaliação social': 'Leve documento com foto, CPF e comprovante de residência.',
};
export const oQueLevar = (tipo: TipoCompromisso) => LEVAR[tipo];

/** 2 dias antes (ou na véspera, se foi marcada em cima da hora) e no dia. */
export function marcoDoLembrete(data: DataISO, hoje: DataISO): 'antes' | 'dia' | null {
  const falta = diasEntre(hoje, data);
  return falta === 0 ? 'dia' : falta === 1 || falta === 2 ? 'antes' : null;
}

export function textoDoLembrete(d: { nome: string; escritorio: string; compromisso: Omit<CompromissoCliente, 'chave' | 'processoId'>; hoje: DataISO; link?: string; confirmado?: boolean }): string {
  const k = d.compromisso;
  const falta = diasEntre(d.hoje, k.data);
  const quando = falta === 0 ? 'é hoje' : falta === 1 ? 'é amanhã' : 'está marcada';
  return [
    `Olá, ${d.nome.trim().split(/\s+/)[0]}! Aqui é do escritório ${d.escritorio}.`, '',
    `Lembrete: sua ${k.tipo.toLowerCase()} ${quando}.`,
    `Data: ${formatarComSemana(k.data)}${k.hora ? `, às ${k.hora}` : ''}`,
    ...(k.local ? [`Local: ${k.local}`] : []),
    '', `${LEVAR[k.tipo]} Chegue com antecedência.`,
    ...(d.confirmado ? [] : ['', ...(d.link ? ['Confirme que você vai por este link:', d.link] : ['Por favor, confirme com o escritório que você vai.'])]),
  ].join('\n');
}

/** Link do WhatsApp com a mensagem pronta; a pessoa da equipe confere e envia. */
export function linkWhatsapp(telefone: string, texto: string): string | null {
  const n = String(telefone || '').replace(/\D/g, '');
  if (n.length < 10) return null;
  return `https://wa.me/${n.length <= 11 ? `55${n}` : n}?text=${encodeURIComponent(texto)}`;
}
