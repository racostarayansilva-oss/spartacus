// Guarda o histórico das conversas com os agentes: na nuvem (tabela conversas_ia, cada pessoa só alcança as próprias)
// ou, no modo local de testes, no navegador.
import { supabase } from './nuvem';
import type { MensagemAgente } from './lib/agentes';
import type { Conversa } from './lib/conversas';

const CHAVE = 'spartacus:conversas-ia';
const MAXIMO = 500;

const lerLocal = (): Conversa[] => { try { return JSON.parse(localStorage.getItem(CHAVE) || '[]'); } catch { return []; } };
const gravarLocal = (l: Conversa[]) => localStorage.setItem(CHAVE, JSON.stringify(l));

/** A tabela ainda não foi criada no Supabase (rodar supabase/schema.sql de novo). */
export class SemHistorico extends Error {}
function falhou(error: { code?: string; message: string } | null) {
  if (!error) return;
  if (error.code === '42P01' || error.code === 'PGRST205') throw new SemHistorico('O histórico ainda não foi instalado no banco de dados.');
  throw new Error(error.message);
}

/** Temas das conversas da pessoa, sem o texto (carregado ao abrir). */
export async function listarConversas(): Promise<Conversa[]> {
  if (!supabase) return lerLocal();
  const { data, error } = await supabase.from('conversas_ia')
    .select('id,agente,titulo,processo_id,atualizada_em').order('atualizada_em', { ascending: false }).limit(MAXIMO);
  falhou(error);
  return (data || []).map((l: any) => ({ id: l.id, agente: l.agente, titulo: l.titulo, processoId: l.processo_id || '', atualizadaEm: l.atualizada_em }));
}

export async function abrirConversa(id: string): Promise<MensagemAgente[]> {
  if (!supabase) return lerLocal().find((c) => c.id === id)?.mensagens || [];
  const { data, error } = await supabase.from('conversas_ia').select('mensagens').eq('id', id).single();
  falhou(error);
  return (data?.mensagens as MensagemAgente[]) || [];
}

export async function gravarConversa(c: Conversa): Promise<void> {
  if (!supabase) { gravarLocal([c, ...lerLocal().filter((x) => x.id !== c.id)].slice(0, MAXIMO)); return; }
  const { error } = await supabase.from('conversas_ia').upsert({
    id: c.id, agente: c.agente, titulo: c.titulo, processo_id: c.processoId || null, mensagens: c.mensagens || [], atualizada_em: c.atualizadaEm,
  });
  falhou(error);
}

export async function apagarConversa(id: string): Promise<void> {
  if (!supabase) { gravarLocal(lerLocal().filter((x) => x.id !== id)); return; }
  const { error } = await supabase.from('conversas_ia').delete().eq('id', id);
  falhou(error);
}
