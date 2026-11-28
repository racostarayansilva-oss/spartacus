import type { ContaFinanceira, ContratoHonorarios, Lancamento } from '../store';
import { calcularRepasse, dre, fluxoDeCaixa, gerarParcelas, honorariosDeExito, lancamentosDoRepasse, resumoContrato, saldoDaConta, somarMeses, transferencia, TRANSFERENCIA } from './financeiro';

let n = 0;
const id = () => `id${++n}`;
const contrato = (p: Partial<ContratoHonorarios> = {}): ContratoHonorarios => ({
  id: 'ct', clienteId: 'c1', descricao: 'Ação', valorFixo: 1000, entrada: 100, dataEntrada: '2026-01-10', parcelas: 3, primeiroVencimento: '2026-01-31',
  situacao: 'ativo', criadoEm: '', ...p,
});
const l = (p: Partial<Lancamento>): Lancamento => ({ id: id(), tipo: 'receita', descricao: '', valor: 0, vencimento: '2026-01-01', pago: false, ...p });

describe('contratos de honorários', () => {
  it('meses com dia que não existe vão para o último dia do mês', () => {
    expect(somarMeses('2026-01-31', 1)).toBe('2026-02-28');
    expect(somarMeses('2028-01-31', 1)).toBe('2028-02-29');
    expect(somarMeses('2026-11-15', 2)).toBe('2027-01-15');
  });

  it('entrada + parcelas somam o valor do contrato, a diferença de centavos fica na última', () => {
    const p = gerarParcelas(contrato(), 'Maria', id);
    expect(p.map((x) => x.parcela)).toEqual(['entrada', '1/3', '2/3', '3/3']);
    expect(p.map((x) => x.valor)).toEqual([100, 300, 300, 300]);
    expect(p.map((x) => x.vencimento)).toEqual(['2026-01-10', '2026-01-31', '2026-02-28', '2026-03-31']);
    const q = gerarParcelas(contrato({ valorFixo: 1000, entrada: 0, parcelas: 3 }), 'Maria', id);
    expect(q.map((x) => x.valor)).toEqual([333.33, 333.33, 333.34]);
    expect(q.reduce((s, x) => s + x.valor, 0)).toBeCloseTo(1000, 2);
    expect(q.every((x) => x.contratoId === 'ct' && x.clienteId === 'c1' && x.tipo === 'receita' && !x.pago)).toBe(true);
  });

  it('contrato só de êxito não gera parcelas; êxito calculado sobre o valor obtido', () => {
    expect(gerarParcelas(contrato({ valorFixo: 0, entrada: 0 }), 'M', id)).toEqual([]);
    expect(honorariosDeExito({ percentualExito: 30 }, 32_000)).toBe(9600);
  });

  it('resumo: recebido e a receber das parcelas do contrato', () => {
    const ls = [l({ contratoId: 'ct', valor: 100, pago: true }), l({ contratoId: 'ct', valor: 300 }), l({ contratoId: 'outro', valor: 999, pago: true })];
    expect(resumoContrato(contrato(), ls)).toEqual({ recebido: 100, aReceber: 300, parcelas: 2, pagas: 1 });
  });
});

describe('repasses ao cliente', () => {
  it('bruto − honorários − despesas = líquido do cliente', () => {
    expect(calcularRepasse(32_000, 30, 150)).toEqual({ honorarios: 9600, despesas: 150, liquidoCliente: 22_250 });
    expect(calcularRepasse(1000.01, 30)).toEqual({ honorarios: 300, despesas: 0, liquidoCliente: 700.01 });
    expect(() => calcularRepasse(100, 120)).toThrow(/0 e 100/);
  });

  it('lança honorários e reembolso como receitas pagas do escritório (o dinheiro do cliente não entra no resultado)', () => {
    const ls = lancamentosDoRepasse({ id: 'rp', clienteId: 'c1', origem: 'alvara', valorBruto: 10_000, percentualHonorarios: 30, honorarios: 3000, despesas: 200, liquidoCliente: 6800, recebidoEm: '2026-03-05', situacao: 'a_repassar' }, 'Maria', id);
    expect(ls.map((x) => [x.categoria, x.valor, x.pago])).toEqual([['Honorários de êxito', 3000, true], ['Reembolso de despesas', 200, true]]);
  });
});

describe('contas, fluxo e DRE', () => {
  const banco: ContaFinanceira = { id: 'b', nome: 'Banco', tipo: 'banco', saldoInicial: 1000, saldoInicialEm: '2026-01-01', ativa: true };
  const caixa: ContaFinanceira = { id: 'c', nome: 'Caixa', tipo: 'caixa', saldoInicial: 0, saldoInicialEm: '2026-01-01', ativa: true };

  it('saldo da conta só conta o que foi pago depois do saldo inicial', () => {
    const ls = [
      l({ contaId: 'b', valor: 500, pago: true, pagoEm: '2026-01-10' }),
      l({ contaId: 'b', tipo: 'despesa', valor: 200, pago: true, pagoEm: '2026-01-15' }),
      l({ contaId: 'b', valor: 999 }), // não pago
      l({ contaId: 'b', valor: 999, pago: true, pagoEm: '2025-12-31' }), // antes do saldo inicial
    ];
    expect(saldoDaConta(banco, ls)).toBe(1300);
    expect(saldoDaConta(banco, ls, '2026-01-12')).toBe(1500);
  });

  it('transferência move o saldo entre contas sem virar receita ou despesa', () => {
    const t = transferencia(banco, caixa, 300, '2026-02-01', id);
    expect(saldoDaConta(banco, t)).toBe(700);
    expect(saldoDaConta(caixa, t)).toBe(300);
    expect(t.every((x) => x.categoria === TRANSFERENCIA && x.transferenciaId === t[0].transferenciaId)).toBe(true);
    const d = dre(t, '2026-01-01', '2026-12-31');
    expect(d.totalReceitas + d.totalDespesas).toBe(0);
    expect(fluxoDeCaixa(t, 2026)[1].saldoRealizado).toBe(0);
    expect(() => transferencia(banco, banco, 10, '2026-02-01', id)).toThrow(/diferentes/);
  });

  it('fluxo: previsto pelo vencimento, realizado pelo pagamento, acumulado mês a mês', () => {
    const ls = [
      l({ valor: 1000, vencimento: '2026-01-20', pago: true, pagoEm: '2026-02-02' }),
      l({ tipo: 'despesa', valor: 400, vencimento: '2026-02-10', pago: true, pagoEm: '2026-02-10' }),
      l({ valor: 300, vencimento: '2026-03-10' }),
    ];
    const f = fluxoDeCaixa(ls, 2026);
    expect(f).toHaveLength(12);
    expect(f[0]).toMatchObject({ mes: '2026-01', receitasPrevistas: 1000, receitasRealizadas: 0 });
    expect(f[1]).toMatchObject({ receitasRealizadas: 1000, despesasRealizadas: 400, saldoRealizado: 600, acumulado: 600 });
    expect(f[2]).toMatchObject({ receitasPrevistas: 300, acumulado: 600 });
  });

  it('DRE por categoria, regime de caixa, com resultado e margem', () => {
    const ls = [
      l({ valor: 3000, pago: true, pagoEm: '2026-03-01', categoria: 'Honorários de êxito' }),
      l({ valor: 1000, pago: true, pagoEm: '2026-03-02', categoria: 'Honorários contratuais' }),
      l({ tipo: 'despesa', valor: 1000, pago: true, pagoEm: '2026-03-03', categoria: 'Pessoal' }),
      l({ tipo: 'despesa', valor: 500, pago: true, pagoEm: '2026-04-01', categoria: 'Pessoal' }), // fora do período
      l({ valor: 700, pagoEm: '2026-03-05' }), // não pago
    ];
    const d = dre(ls, '2026-03-01', '2026-03-31');
    expect(d.receitas).toEqual([{ categoria: 'Honorários de êxito', valor: 3000 }, { categoria: 'Honorários contratuais', valor: 1000 }]);
    expect(d).toMatchObject({ totalReceitas: 4000, totalDespesas: 1000, resultado: 3000, margem: 75 });
    expect(dre([], '2026-01-01', '2026-01-31').margem).toBeNull();
  });
});
