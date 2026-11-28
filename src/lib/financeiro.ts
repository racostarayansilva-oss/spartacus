// Regras do Financeiro: parcelas dos contratos de honorários, repasses ao cliente, saldo das contas,
// fluxo de caixa mês a mês e DRE (regime de caixa). Funções puras, testadas em financeiro.test.ts.
import type { ContaFinanceira, ContratoHonorarios, Lancamento, Repasse } from '../store';
import type { DataISO } from './datas';

/** Categoria das transferências entre contas: movimentam saldo, mas não são receita nem despesa no DRE. */
export const TRANSFERENCIA = 'Transferência entre contas';

export const CATEGORIAS_RECEITA = ['Honorários contratuais', 'Honorários de êxito', 'Honorários RPV', 'Honorários sucumbenciais', 'Consultoria', 'Reembolso de despesas', 'Outras receitas'];
export const CATEGORIAS_DESPESA = ['Pessoal', 'Estrutura', 'Marketing', 'Custas e diligências', 'Sistemas e assinaturas', 'Impostos', 'Repasse a parceiros', 'Outras despesas'];

const centavos = (v: number) => Math.round((Number(v) || 0) * 100);
const reais = (c: number) => c / 100;

/** Soma dias a uma data AAAA-MM-DD mantendo o dia do mês (31/01 + 1 mês = 28 ou 29/02). */
export function somarMeses(data: DataISO, meses: number): DataISO {
  const [a, m, d] = data.split('-').map(Number);
  const alvo = new Date(Date.UTC(a, m - 1 + meses, 1));
  const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
  alvo.setUTCDate(Math.min(d, ultimo));
  return alvo.toISOString().slice(0, 10);
}

export const mesDe = (data?: string | null) => String(data || '').slice(0, 7);

/**
 * Parcelas a receber de um contrato: entrada (se houver) e o restante dividido em parcelas mensais.
 * A diferença de centavos vai para a última parcela, para a soma bater com o valor do contrato.
 */
export function gerarParcelas(c: ContratoHonorarios, nomeCliente: string, novoId: () => string): Lancamento[] {
  const total = centavos(c.valorFixo);
  const entrada = Math.min(centavos(c.entrada || 0), total);
  const n = Math.max(0, Math.floor(c.parcelas || 0));
  const resto = total - entrada;
  if (total <= 0) return [];
  const base = {
    tipo: 'receita' as const, pago: false, processoId: c.processoId || null, clienteId: c.clienteId,
    contratoId: c.id, categoria: 'Honorários contratuais', contaId: c.contaId || null,
  };
  const lista: Lancamento[] = [];
  if (entrada > 0) lista.push({ ...base, id: novoId(), descricao: `Entrada — ${nomeCliente}`, valor: reais(entrada), vencimento: c.dataEntrada || c.primeiroVencimento, parcela: 'entrada' });
  if (resto > 0) {
    const qtd = n || 1;
    const parcela = Math.floor(resto / qtd);
    for (let i = 0; i < qtd; i++) {
      const valor = i === qtd - 1 ? resto - parcela * (qtd - 1) : parcela;
      lista.push({ ...base, id: novoId(), descricao: `Parcela ${i + 1}/${qtd} — ${nomeCliente}`, valor: reais(valor), vencimento: somarMeses(c.primeiroVencimento, i), parcela: `${i + 1}/${qtd}` });
    }
  }
  return lista;
}

/** Honorários de êxito de um contrato sobre o valor obtido pelo cliente. */
export const honorariosDeExito = (c: Pick<ContratoHonorarios, 'percentualExito'>, valorObtido: number) =>
  reais(Math.round(centavos(valorObtido) * (Number(c.percentualExito) || 0) / 100));

/** Situação de um contrato: quanto já foi recebido e quanto falta das parcelas geradas. */
export function resumoContrato(c: ContratoHonorarios, lancamentos: Lancamento[]) {
  const dele = lancamentos.filter((l) => l.contratoId === c.id && l.tipo === 'receita');
  const recebido = dele.filter((l) => l.pago).reduce((s, l) => s + centavos(l.valor), 0);
  const aReceber = dele.filter((l) => !l.pago).reduce((s, l) => s + centavos(l.valor), 0);
  return { recebido: reais(recebido), aReceber: reais(aReceber), parcelas: dele.length, pagas: dele.filter((l) => l.pago).length };
}

/** Repasse ao cliente: valor recebido − honorários − despesas reembolsadas. */
export function calcularRepasse(valorBruto: number, percentualHonorarios: number, despesas = 0): { honorarios: number; despesas: number; liquidoCliente: number } {
  if (valorBruto < 0) throw new Error('O valor recebido não pode ser negativo.');
  if (percentualHonorarios < 0 || percentualHonorarios > 100) throw new Error('Percentual de honorários entre 0 e 100.');
  const bruto = centavos(valorBruto);
  const hon = Math.round(bruto * percentualHonorarios / 100);
  const desp = Math.min(centavos(despesas), bruto - hon);
  if (desp < 0) throw new Error('As despesas não podem ser negativas.');
  return { honorarios: reais(hon), despesas: reais(desp), liquidoCliente: reais(bruto - hon - desp) };
}

/** Saldo da conta: saldo inicial + o que entrou − o que saiu (só lançamentos pagos, a partir da data do saldo inicial). */
export function saldoDaConta(conta: ContaFinanceira, lancamentos: Lancamento[], ate?: DataISO): number {
  let s = centavos(conta.saldoInicial);
  for (const l of lancamentos) {
    if (l.contaId !== conta.id || !l.pago || !l.pagoEm) continue;
    if (l.pagoEm < conta.saldoInicialEm || (ate && l.pagoEm > ate)) continue;
    s += l.tipo === 'receita' ? centavos(l.valor) : -centavos(l.valor);
  }
  return reais(s);
}

/** Par de lançamentos de uma transferência (sai de uma conta e entra na outra no mesmo dia). */
export function transferencia(de: ContaFinanceira, para: ContaFinanceira, valor: number, data: DataISO, novoId: () => string): [Lancamento, Lancamento] {
  if (de.id === para.id) throw new Error('Escolha duas contas diferentes.');
  if (!(valor > 0)) throw new Error('Informe o valor da transferência.');
  const tid = novoId();
  const comum = { valor, vencimento: data, pago: true, pagoEm: data, categoria: TRANSFERENCIA, transferenciaId: tid, conciliado: false };
  return [
    { ...comum, id: novoId(), tipo: 'despesa', descricao: `Transferência para ${para.nome}`, contaId: de.id },
    { ...comum, id: novoId(), tipo: 'receita', descricao: `Transferência de ${de.nome}`, contaId: para.id },
  ];
}

export interface MesFluxo { mes: string; receitasPrevistas: number; despesasPrevistas: number; receitasRealizadas: number; despesasRealizadas: number; saldoRealizado: number; acumulado: number }

/**
 * Fluxo de caixa do ano: previsto pelo vencimento (tudo, pago ou não) e realizado pela data do pagamento.
 * Transferências entre contas ficam de fora (não mudam o caixa do escritório como um todo).
 */
export function fluxoDeCaixa(lancamentos: Lancamento[], ano: number): MesFluxo[] {
  const meses = Array.from({ length: 12 }, (_, i) => `${ano}-${String(i + 1).padStart(2, '0')}`);
  const m = new Map(meses.map((x) => [x, { rp: 0, dp: 0, rr: 0, dr: 0 }]));
  for (const l of lancamentos) {
    if (l.categoria === TRANSFERENCIA) continue;
    const v = centavos(l.valor);
    const prev = m.get(mesDe(l.vencimento));
    if (prev) { if (l.tipo === 'receita') prev.rp += v; else prev.dp += v; }
    const real = l.pago ? m.get(mesDe(l.pagoEm)) : undefined;
    if (real) { if (l.tipo === 'receita') real.rr += v; else real.dr += v; }
  }
  let acumulado = 0;
  return meses.map((mes) => {
    const x = m.get(mes)!;
    acumulado += x.rr - x.dr;
    return {
      mes, receitasPrevistas: reais(x.rp), despesasPrevistas: reais(x.dp), receitasRealizadas: reais(x.rr), despesasRealizadas: reais(x.dr),
      saldoRealizado: reais(x.rr - x.dr), acumulado: reais(acumulado),
    };
  });
}

export interface LinhaDre { categoria: string; valor: number }
export interface Dre { receitas: LinhaDre[]; despesas: LinhaDre[]; totalReceitas: number; totalDespesas: number; resultado: number; margem: number | null }

/** DRE em regime de caixa (pelo que foi pago no período), por categoria. */
export function dre(lancamentos: Lancamento[], inicio: DataISO, fim: DataISO): Dre {
  const r = new Map<string, number>(), d = new Map<string, number>();
  for (const l of lancamentos) {
    if (!l.pago || !l.pagoEm || l.pagoEm < inicio || l.pagoEm > fim || l.categoria === TRANSFERENCIA) continue;
    const alvo = l.tipo === 'receita' ? r : d;
    const cat = l.categoria?.trim() || (l.tipo === 'receita' ? 'Outras receitas' : 'Outras despesas');
    alvo.set(cat, (alvo.get(cat) || 0) + centavos(l.valor));
  }
  const linhas = (mapa: Map<string, number>) => [...mapa].map(([categoria, v]) => ({ categoria, valor: reais(v) })).sort((a, b) => b.valor - a.valor);
  const tr = [...r.values()].reduce((s, v) => s + v, 0);
  const td = [...d.values()].reduce((s, v) => s + v, 0);
  return { receitas: linhas(r), despesas: linhas(d), totalReceitas: reais(tr), totalDespesas: reais(td), resultado: reais(tr - td), margem: tr ? Math.round(((tr - td) / tr) * 1000) / 10 : null };
}

/** Lançamentos ligados a um repasse: honorários (receita) e o repasse ao cliente (despesa, sai da conta). */
export function lancamentosDoRepasse(rp: Repasse, nomeCliente: string, novoId: () => string): Lancamento[] {
  const base = { processoId: rp.processoId || null, clienteId: rp.clienteId, repasseId: rp.id, contaId: rp.contaId || null };
  const lista: Lancamento[] = [];
  if (rp.honorarios > 0) {
    lista.push({ ...base, id: novoId(), tipo: 'receita', descricao: `Honorários (${rp.percentualHonorarios}%) — ${ROTULO_ORIGEM[rp.origem]} ${nomeCliente}`, valor: rp.honorarios, vencimento: rp.recebidoEm, pago: true, pagoEm: rp.recebidoEm, categoria: rp.origem === 'rpv' ? 'Honorários RPV' : 'Honorários de êxito' });
  }
  if (rp.despesas > 0) {
    lista.push({ ...base, id: novoId(), tipo: 'receita', descricao: `Reembolso de despesas — ${nomeCliente}`, valor: rp.despesas, vencimento: rp.recebidoEm, pago: true, pagoEm: rp.recebidoEm, categoria: 'Reembolso de despesas' });
  }
  return lista;
}

export const ROTULO_ORIGEM: Record<Repasse['origem'], string> = {
  alvara: 'Alvará', rpv: 'RPV', precatorio: 'Precatório', acordo: 'Acordo', outro: 'Valor',
};
