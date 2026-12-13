// Cotas mensais do que custa por chamada (IA e consulta por CPF), por escritório.
// A cota de cada plano fica em src/lib/planos.ts; o uso, na tabela uso_api. Só o servidor grava (chave secreta):
// pelo navegador ninguém registra, altera nem apaga uso.
import { COTAS, cotaDoPlano, NOMES_COTA, type RecursoCota, type UsoDoMes } from '../src/lib/planos.js';
import type { Sessao } from './auth.js';
import { ErroApi } from './http.js';
import { bancoMonitorConfigurado, rest } from './monitor/banco.js';

const INDISPONIVEL = 'Não foi possível conferir a cota do mês agora. Tente de novo em instantes.';

/**
 * Reserva uma unidade da cota, executa e devolve o resultado. Se a chamada falhar, a unidade volta.
 * A reserva vem antes da chamada para dois pedidos ao mesmo tempo não passarem juntos do limite.
 * Sem login (modo local de testes), não há cota.
 */
export async function comCota<T>(
  sessao: Sessao | null, recurso: RecursoCota, origem: string, executar: () => Promise<T>,
  /** Falhas que contam mesmo assim (ex.: CPF consultado e não encontrado) */
  contaMesmoAssim: (e: any) => boolean = () => false,
): Promise<T> {
  if (!sessao) return executar();
  const limite = cotaDoPlano(sessao.escritorio?.plano, recurso);
  if (!bancoMonitorConfigurado()) throw new ErroApi(503, 'Controle de cotas desligado: cadastre SUPABASE_SECRET_KEY no servidor.');

  let r: { id: string | null; usado: number };
  try {
    r = await rest('rpc/reservar_uso', {
      method: 'POST',
      body: JSON.stringify({ p_escritorio: sessao.escritorioId, p_recurso: recurso, p_auth: sessao.id, p_origem: origem, p_limite: limite }),
    });
  } catch (e) {
    console.error('Falha ao reservar cota', e);
    throw new ErroApi(503, INDISPONIVEL);
  }
  if (!r?.id) {
    throw new ErroApi(429, `Cota de ${NOMES_COTA[recurso]} do mês atingida (${r?.usado ?? limite} de ${limite}). Ela renova no dia 1º do próximo mês.`);
  }

  try {
    return await executar();
  } catch (e) {
    if (!contaMesmoAssim(e)) {
      await rest(`uso_api?id=eq.${r.id}&escritorio_id=eq.${sessao.escritorioId}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } })
        .catch((x) => console.error('Falha ao devolver cota', x));
    }
    throw e;
  }
}

/** Quanto o escritório já usou no mês. null = sem controle de cota (modo local). */
export async function usoDoMes(sessao: Sessao | null): Promise<UsoDoMes | null> {
  if (!sessao || !bancoMonitorConfigurado()) return null;
  let usado: Partial<Record<RecursoCota, number>>;
  try {
    usado = (await rest('rpc/uso_do_mes', { method: 'POST', body: JSON.stringify({ p_escritorio: sessao.escritorioId }) })) || {};
  } catch (e) {
    console.error('Falha ao ler uso do mês', e);
    throw new ErroApi(503, INDISPONIVEL);
  }
  return Object.fromEntries((Object.keys(COTAS) as RecursoCota[])
    .map((k) => [k, { usado: usado[k] || 0, limite: cotaDoPlano(sessao.escritorio?.plano, k) }])) as UsoDoMes;
}
