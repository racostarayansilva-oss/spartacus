// Histórico das conversas com os agentes de IA: tema, agrupamento por data e tipos.
import type { IdAgente, MensagemAgente } from './agentes';

export interface Conversa {
  id: string; agente: IdAgente;
  /** O tema: vem da primeira pergunta */
  titulo: string;
  processoId: string;
  atualizadaEm: string;
  /** undefined = ainda não carregada (a lista traz só o tema) */
  mensagens?: MensagemAgente[];
}

/** Tema da conversa a partir da primeira pergunta, sem cortar palavra no meio. */
export function tituloDaConversa(pergunta: string, max = 60): string {
  const t = pergunta.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const corte = t.slice(0, max);
  const espaco = corte.lastIndexOf(' ');
  return `${corte.slice(0, espaco > max / 2 ? espaco : max).replace(/[\s,.;:–-]+$/, '')}…`;
}

export const GRUPOS = ['Hoje', 'Ontem', 'Últimos 7 dias', 'Mais antigas'] as const;

/** Separa por data, da mais recente para a mais antiga; grupo vazio não aparece. */
export function agruparConversas(lista: Conversa[], agora = new Date()): { grupo: string; itens: Conversa[] }[] {
  const dia = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000;
  const grupos = GRUPOS.map((grupo) => ({ grupo: grupo as string, itens: [] as Conversa[] }));
  for (const c of [...lista].sort((a, b) => b.atualizadaEm.localeCompare(a.atualizadaEm))) {
    const dias = dia(agora) - dia(new Date(c.atualizadaEm));
    grupos[dias <= 0 ? 0 : dias === 1 ? 1 : dias <= 7 ? 2 : 3].itens.push(c);
  }
  return grupos.filter((g) => g.itens.length);
}
