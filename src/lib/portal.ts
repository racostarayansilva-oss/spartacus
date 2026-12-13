// Portal do cliente (A10) e pedido de documentos (A11): o que o cliente vê e quando lembrar dele.
// Só regras, sem rede nem banco: usado pela tela da equipe, pela página do cliente e pelo servidor.
// O cliente NÃO vê anotações, resultado de decisão, prazos internos nem nomes da equipe.
import type { Audiencia, Cliente, Processo, Tarefa } from '../store.js';
import { DataISO, diasEntre } from './datas.js';
import { ehOpcional } from './opcional.js';
import { faseAtual, ROTULO_TIPO } from './etapas.js';

export interface AcessoPortal { token: string; cliente_id: string; criado_em: string; ultimo_acesso: string | null; pedido_em: string | null; pedidos: number }
export interface EnvioPortal {
  id: string; cliente_id: string; documento_id: string | null; documento_nome: string; nome: string; tipo: string; tamanho: number; arquivo: string;
  situacao: 'conferir' | 'aceito' | 'recusado'; motivo: string | null; enviado_em: string;
}

export type SituacaoDocumento = 'falta' | 'se_tiver' | 'conferindo' | 'reenviar' | 'recebido';
export interface DadosPortal {
  nome: string;
  processos: { numero: string; assunto: string; tipo: string; fase: string; explicacao: string; desde?: DataISO }[];
  compromissos: { tipo: 'Audiência' | 'Perícia'; data: DataISO; hora?: string; local?: string; processo?: string }[];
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

export function montarPortal(
  c: Cliente, b: { processos: Processo[]; audiencias: Audiencia[]; tarefas: Tarefa[]; envios: Envio[] }, hoje: DataISO,
): DadosPortal {
  const processos = b.processos.filter((p) => p.clienteId === c.id);
  const porId = new Map(processos.map((p) => [p.id, p]));
  const compromissos: DadosPortal['compromissos'] = [
    ...b.audiencias.filter((a) => porId.has(a.processoId) && a.data >= hoje)
      .map((a) => ({ tipo: 'Audiência' as const, data: a.data, hora: a.hora || undefined, local: a.local || undefined, processo: porId.get(a.processoId)!.numero })),
    ...b.tarefas.filter((t) => (t.tipo === 'pericia' || t.tipo === 'audiencia') && t.coluna !== 'concluido' && t.processoId && porId.has(t.processoId) && t.prazo && t.prazo >= hoje)
      .map((t) => ({ tipo: t.tipo === 'pericia' ? 'Perícia' as const : 'Audiência' as const, data: t.prazo!, hora: t.hora || undefined, local: t.local || undefined, processo: porId.get(t.processoId!)!.numero })),
  ];
  // A mesma audiência pode estar na agenda e nas atividades
  const vistos = new Set<string>();
  return {
    nome: c.nome.trim().split(/\s+/)[0],
    processos: processos.map((p) => {
      const fase = faseAtual(p.etapas);
      const desde = p.etapas.filter((e) => e.etapa === fase).map((e) => e.data).sort().at(-1);
      return { numero: p.numero, assunto: p.assunto, tipo: ROTULO_TIPO[p.tipo], fase, explicacao: explicarFase(fase), desde };
    }),
    compromissos: compromissos.sort((x, y) => `${x.data}${x.hora || ''}`.localeCompare(`${y.data}${y.hora || ''}`))
      .filter((k) => { const chave = `${k.tipo}${k.data}${k.processo}`; if (vistos.has(chave)) return false; vistos.add(chave); return true; }),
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

/** Link do WhatsApp com a mensagem pronta; a pessoa da equipe confere e envia. */
export function linkWhatsapp(telefone: string, texto: string): string | null {
  const n = String(telefone || '').replace(/\D/g, '');
  if (n.length < 10) return null;
  return `https://wa.me/${n.length <= 11 ? `55${n}` : n}?text=${encodeURIComponent(texto)}`;
}
