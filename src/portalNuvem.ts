// Portal do cliente, lado da equipe: criar e desativar o link, registrar o pedido de documentos e conferir o que chegou.
// No modo de testes (sem nuvem) guarda no navegador, para a tela poder ser vista; o link só abre no servidor próprio.
import { escritorioAtualId, supabase } from './nuvem';
import type { AcessoPortal, EnvioPortal } from './lib/portal';

const CHAVE = 'spartacus:portal';
type Local = { acessos: AcessoPortal[]; envios: EnvioPortal[] };
const ler = (): Local => { try { return { acessos: [], envios: [], ...JSON.parse(localStorage.getItem(CHAVE) || '{}') }; } catch { return { acessos: [], envios: [] }; } };
const gravar = (l: Local) => localStorage.setItem(CHAVE, JSON.stringify(l));

function conferir(error: { code?: string; message: string } | null) {
  if (!error) return;
  if (error.code === '42P01' || error.code === 'PGRST205') throw new Error('O portal do cliente ainda não foi instalado no banco de dados.');
  throw new Error(error.message);
}

export async function lerPortal(clienteId: string): Promise<{ acesso: AcessoPortal | null; envios: EnvioPortal[] }> {
  if (!supabase) {
    const l = ler();
    return { acesso: l.acessos.find((a) => a.cliente_id === clienteId) || null, envios: l.envios.filter((e) => e.cliente_id === clienteId) };
  }
  const [a, e] = await Promise.all([
    supabase.from('portal_acessos').select('*').eq('cliente_id', clienteId).maybeSingle(),
    supabase.from('portal_envios').select('*').eq('cliente_id', clienteId).order('enviado_em', { ascending: false }).limit(300),
  ]);
  conferir(a.error); conferir(e.error);
  return { acesso: a.data as AcessoPortal | null, envios: (e.data || []) as EnvioPortal[] };
}

export async function criarLink(clienteId: string): Promise<AcessoPortal> {
  if (!supabase) {
    const l = ler();
    const a: AcessoPortal = { token: (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, ''), cliente_id: clienteId, criado_em: new Date().toISOString(), ultimo_acesso: null, pedido_em: null, pedidos: 0 };
    gravar({ ...l, acessos: [...l.acessos, a] });
    return a;
  }
  const { data, error } = await supabase.from('portal_acessos').insert({ cliente_id: clienteId }).select('*').single();
  // Um colega criou ao mesmo tempo: vale o link dele
  if (error?.code === '23505') { const { acesso } = await lerPortal(clienteId); if (acesso) return acesso; }
  conferir(error);
  return data as AcessoPortal;
}

/** Quem tem o link deixa de entrar na hora. */
export async function desativarLink(clienteId: string): Promise<void> {
  if (!supabase) { const l = ler(); gravar({ ...l, acessos: l.acessos.filter((a) => a.cliente_id !== clienteId) }); return; }
  const { error } = await supabase.from('portal_acessos').delete().eq('cliente_id', clienteId);
  conferir(error);
}

/** Registra que a equipe pediu os documentos: a contagem dos lembretes recomeça daqui. */
export async function registrarPedido(clienteId: string): Promise<AcessoPortal> {
  const mudanca = { pedido_em: new Date().toISOString(), pedidos: 1 };
  if (!supabase) {
    const l = ler();
    const acessos = l.acessos.map((a) => (a.cliente_id === clienteId ? { ...a, ...mudanca } : a));
    gravar({ ...l, acessos });
    return acessos.find((a) => a.cliente_id === clienteId)!;
  }
  const { data, error } = await supabase.from('portal_acessos').update(mudanca).eq('cliente_id', clienteId).select('*').single();
  conferir(error);
  return data as AcessoPortal;
}

/** Aceita ou recusa. Só vale para quem ainda está "a conferir": dois colegas não conferem o mesmo arquivo duas vezes. */
export async function conferirEnvio(id: string, situacao: 'aceito' | 'recusado', motivo?: string): Promise<void> {
  const mudanca = { situacao, motivo: motivo || null };
  if (!supabase) { const l = ler(); gravar({ ...l, envios: l.envios.map((e) => (e.id === id ? { ...e, ...mudanca } : e)) }); return; }
  const { data: u } = await supabase.auth.getUser();
  const { data, error } = await supabase.from('portal_envios')
    .update({ ...mudanca, conferido_em: new Date().toISOString(), conferido_por: u.user?.id || null })
    .eq('id', id).eq('situacao', 'conferir').select('id');
  conferir(error);
  if (!data?.length) throw new Error('Este arquivo já foi conferido por outra pessoa, ou o escritório está em modo só leitura. Atualize a página.');
}

export const linkDoPortal = (a: Pick<AcessoPortal, 'token'>) => `${window.location.origin}/portal#${a.token}`;
export const portalNaNuvem = () => !!supabase && !!escritorioAtualId();
