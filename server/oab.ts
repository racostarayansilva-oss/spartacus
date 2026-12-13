// Trava de OAB: a busca no DJEN só aceita as OABs cadastradas em Configurações do próprio escritório.
import { chaveOab } from '../src/lib/gestao.js';
import { type Sessao, supabaseRest } from './auth.js';
import { ErroApi } from './http.js';

/**
 * Devolve a OAB como está no cadastro do escritório (é ela que vai para o DJEN, não o texto recebido).
 * Sem login (modo local de testes), aceita qualquer uma.
 */
export async function oabDoEscritorio(sessao: Sessao | null, numero: string, uf: string): Promise<{ numero: string; uf: string }> {
  if (!sessao) return { numero, uf };
  if (!String(numero || '').trim() || !/^[A-Z]{2}$/i.test(String(uf || ''))) throw new ErroApi(400, 'Informe o número e a UF da OAB (ex.: 12345 e MA).');
  const linhas = await supabaseRest(sessao, `config?select=dados&id=eq.escritorio&escritorio_id=eq.${sessao.escritorioId}`);
  const oabs: { numero: string; uf: string }[] = linhas?.[0]?.dados?.oabs || [];
  const pedida = chaveOab(numero, uf);
  const achada = oabs.find((o) => o?.numero && o?.uf && chaveOab(o.numero, o.uf) === pedida);
  // Sem a palavra "limite": a importação por OAB espera 1 minuto e repete quando a vê
  if (!achada) throw new ErroApi(403, `A OAB ${String(uf).toUpperCase()} ${String(numero).slice(0, 20)} não está cadastrada neste escritório. Cadastre em Configurações para buscar as publicações dela.`);
  return achada;
}
