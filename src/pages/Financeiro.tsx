// Financeiro do escritório: lançamentos (todos os planos) e, a partir do General, contratos de honorários,
// fluxo de caixa, DRE, contas com conciliação e repasses de alvarás/RPVs ao cliente. Regras em src/lib/financeiro.ts.
import React, { useMemo, useState } from 'react';
import { alterar, Banco, ContaFinanceira, ContratoHonorarios, Lancamento, nomeCliente, novoId, Repasse, useBanco } from '../store';
import { honorariosSobreRpv, moeda } from '../lib/honorarios';
import { formatar, hoje, somarDias } from '../lib/datas';
import {
  calcularRepasse, CATEGORIAS_DESPESA, CATEGORIAS_RECEITA, dre, fluxoDeCaixa, gerarParcelas, honorariosDeExito, lancamentosDoRepasse,
  resumoContrato, ROTULO_ORIGEM, saldoDaConta, transferencia, TRANSFERENCIA,
} from '../lib/financeiro';
import { temRecurso } from '../lib/planos';
import { baixarXlsx } from '../lib/xlsx';
import { imprimirDocumento } from '../lib/modelosEstilo';
import { useMarca } from '../marca';
import { Campo, Segmentos, SoPlano, Stat, TagPlano, Topo, usePlano, Vazio } from '../components/ui';
import { RpvsProcessos } from '../components/RpvsProcessos';

type Aba = 'lancamentos' | 'contratos' | 'fluxo' | 'dre' | 'contas' | 'repasses' | 'rpv';
const ABAS: [Aba, string, boolean][] = [
  ['lancamentos', 'Lançamentos', false], ['contratos', 'Contratos de honorários', true], ['fluxo', 'Fluxo de caixa', true],
  ['dre', 'DRE', true], ['contas', 'Contas e conciliação', true], ['repasses', 'Repasses e alvarás', true], ['rpv', 'RPVs', false],
];
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const soma = (ls: Lancamento[]) => ls.reduce((s, l) => s + l.valor, 0);
const valorNum = (v: string) => Number(String(v).replace(',', '.')) || 0;

export default function Financeiro() {
  const b = useBanco();
  const completo = temRecurso(usePlano(), 'financeiroCompleto');
  const [aba, setAba] = useState<Aba>(() => (new URLSearchParams(window.location.search).get('aba') as Aba) || 'lancamentos');

  const semTransf = b.lancamentos.filter((l) => l.categoria !== TRANSFERENCIA);
  const receitas = semTransf.filter((l) => l.tipo === 'receita');
  const despesas = semTransf.filter((l) => l.tipo === 'despesa');
  const aReceber = soma(receitas.filter((l) => !l.pago));
  const recebido = soma(receitas.filter((l) => l.pago));
  const aPagar = soma(despesas.filter((l) => !l.pago));
  const pago = soma(despesas.filter((l) => l.pago));
  const vencidas = receitas.filter((l) => !l.pago && l.vencimento < hoje());
  const aRepassar = b.repasses.filter((r) => r.situacao === 'a_repassar').reduce((s, r) => s + r.liquidoCliente, 0);

  return (
    <>
      <Topo titulo="Financeiro" subtitulo="Receitas, despesas, contratos de honorários, fluxo de caixa, contas e repasses ao cliente.">
        <button className="btn" onClick={() => exportarExcel(b)}>Exportar Excel</button>
      </Topo>
      <div className="grade g4 manter">
        <Stat rotulo="A receber" valor={<span className="valor-fin">{moeda(aReceber)}</span>} detalhe={vencidas.length ? `${vencidas.length} vencida(s): ${moeda(soma(vencidas))}` : undefined} alerta={vencidas.length > 0} />
        <Stat rotulo="Recebido" valor={<span className="valor-fin">{moeda(recebido)}</span>} />
        <Stat rotulo="Despesas (pagas + a pagar)" valor={<span className="valor-fin">{moeda(pago + aPagar)}</span>} detalhe={`${moeda(aPagar)} a pagar`} />
        <Stat rotulo={completo && aRepassar ? 'A repassar a clientes' : 'Saldo previsto'} valor={<span className="valor-fin">{moeda(completo && aRepassar ? aRepassar : recebido + aReceber - pago - aPagar)}</span>} />
      </div>

      <div className="abas secao" role="tablist">
        {ABAS.map(([id, rotulo, pago]) => (
          <button key={id} role="tab" aria-selected={aba === id} className={aba === id ? 'ativo' : ''} onClick={() => setAba(id)}>
            {rotulo}{pago && !completo && <TagPlano recurso="financeiroCompleto" />}
          </button>
        ))}
      </div>

      {aba === 'lancamentos' && <Lancamentos completo={completo} />}
      {aba === 'contratos' && <SoPlano recurso="financeiroCompleto"><Contratos /></SoPlano>}
      {aba === 'fluxo' && <SoPlano recurso="financeiroCompleto"><Fluxo /></SoPlano>}
      {aba === 'dre' && <SoPlano recurso="financeiroCompleto"><Demonstrativo /></SoPlano>}
      {aba === 'contas' && <SoPlano recurso="financeiroCompleto"><Contas /></SoPlano>}
      {aba === 'repasses' && <SoPlano recurso="financeiroCompleto"><Repasses /></SoPlano>}
      {aba === 'rpv' && (
        <>
          <div className="cartao" style={{ marginBottom: 20 }}>
            <h3>Calculadora de honorários sobre RPV <TagPlano recurso="painelAvancado" /></h3>
            <SoPlano recurso="painelAvancado"><CalculadoraRpv /></SoPlano>
          </div>
          <RpvsProcessos />
        </>
      )}
    </>
  );
}

// ---------- Lançamentos ----------

function Lancamentos({ completo }: { completo: boolean }) {
  const b = useBanco();
  const [filtro, setFiltro] = useState<'aberto' | 'pago' | 'todos'>('aberto');
  const [tipo, setTipo] = useState<'todos' | 'receita' | 'despesa'>('todos');
  const [mes, setMes] = useState('');
  const contasAtivas = b.contas.filter((c) => c.ativa);
  const vazio = { tipo: 'receita' as Lancamento['tipo'], descricao: '', valor: '', vencimento: hoje(), categoria: '', contaId: '', clienteId: '' };
  const [novo, setNovo] = useState(vazio);

  const lista = b.lancamentos
    .filter((l) => filtro === 'todos' || (filtro === 'pago' ? l.pago : !l.pago))
    .filter((l) => tipo === 'todos' || l.tipo === tipo)
    .filter((l) => !mes || (l.pago ? l.pagoEm : l.vencimento)?.startsWith(mes))
    .sort((x, y) => x.vencimento.localeCompare(y.vencimento));

  const adicionar = (e: React.FormEvent) => {
    e.preventDefault();
    const valor = valorNum(novo.valor);
    if (!novo.descricao.trim() || !(valor > 0)) return;
    alterar((db) => {
      db.lancamentos.push({
        id: novoId(), tipo: novo.tipo, descricao: novo.descricao.trim(), valor, vencimento: novo.vencimento, pago: false,
        categoria: novo.categoria.trim() || undefined, contaId: novo.contaId || null, clienteId: novo.clienteId || null,
      });
    });
    setNovo({ ...vazio, tipo: novo.tipo });
  };

  const alternarPago = (l: Lancamento) => alterar((db) => {
    const x = db.lancamentos.find((y) => y.id === l.id)!;
    x.pago = !x.pago;
    x.pagoEm = x.pago ? hoje() : null;
    if (!x.pago) x.conciliado = false;
  });

  const excluir = (l: Lancamento) => {
    const par = l.transferenciaId ? ' (e o outro lado da transferência)' : '';
    if (!confirm(`Excluir o lançamento "${l.descricao}" (${moeda(l.valor)})${par}?`)) return;
    alterar((db) => {
      db.lancamentos = db.lancamentos.filter((x) => x.id !== l.id && !(l.transferenciaId && x.transferenciaId === l.transferenciaId));
      for (const p of db.processos) if (p.rpv?.lancamentoId === l.id) delete p.rpv.lancamentoId;
    });
  };

  const nomeConta = (id?: string | null) => b.contas.find((c) => c.id === id)?.nome;
  const categorias = novo.tipo === 'receita' ? CATEGORIAS_RECEITA : CATEGORIAS_DESPESA;

  return (
    <div className="cartao tabela-wrap">
      <div className="cartao-cab">
        <h3>Lançamentos</h3>
        <div className="flex">
          <Segmentos valor={tipo} aoMudar={setTipo} opcoes={[['todos', 'Tudo'], ['receita', 'Receitas'], ['despesa', 'Despesas']]} />
          <Segmentos valor={filtro} aoMudar={setFiltro} opcoes={[['aberto', 'Em aberto'], ['pago', 'Pagos'], ['todos', 'Todos']]} />
          <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} aria-label="Mês" style={{ width: 'auto' }} />
        </div>
      </div>
      {lista.length === 0 ? <Vazio>Nada aqui.</Vazio> : (
        <table>
          <thead><tr><th>{filtro === 'pago' ? 'Pago em' : 'Vencimento'}</th><th>Descrição</th>{completo && <th>Conta</th>}<th className="dir">Valor</th><th></th></tr></thead>
          <tbody>
            {lista.map((l) => (
              <tr key={l.id} className={!l.pago && l.vencimento < hoje() ? 'linha-vermelha' : ''}>
                <td className="num">{formatar(filtro === 'pago' && l.pagoEm ? l.pagoEm : l.vencimento)}</td>
                <td>
                  {l.descricao}
                  <div className="mudo">{[l.categoria, l.clienteId ? nomeCliente(b, l.clienteId) : l.processoId ? nomeCliente(b, b.processos.find((p) => p.id === l.processoId)?.clienteId) : '', l.pago && l.pagoEm && filtro !== 'pago' ? `pago em ${formatar(l.pagoEm)}` : ''].filter(Boolean).join(' · ')}</div>
                </td>
                {completo && <td className="mudo">{nomeConta(l.contaId) || '—'}{l.conciliado && <span className="etiqueta verde" style={{ marginLeft: 6 }}>conciliado</span>}</td>}
                <td className="num dir" style={{ color: l.tipo === 'despesa' ? 'var(--vermelho)' : 'var(--verde)', whiteSpace: 'nowrap' }}>{l.tipo === 'despesa' ? '−' : '+'}{moeda(l.valor)}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  {!l.transferenciaId && <button className="btn pequeno" onClick={() => alternarPago(l)}>{l.pago ? 'Desfazer' : l.tipo === 'receita' ? 'Recebido' : 'Pago'}</button>}
                  {' '}<button className="btn pequeno fantasma" onClick={() => excluir(l)} aria-label={`Excluir ${l.descricao}`}>Excluir</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <form className="linha-campos mt" style={{ alignItems: 'end' }} onSubmit={adicionar}>
        <Campo rotulo="Tipo"><select value={novo.tipo} onChange={(e) => setNovo({ ...novo, tipo: e.target.value as Lancamento['tipo'], categoria: '' })}><option value="receita">Receita</option><option value="despesa">Despesa</option></select></Campo>
        <Campo rotulo="Descrição"><input value={novo.descricao} onChange={(e) => setNovo({ ...novo, descricao: e.target.value })} required /></Campo>
        <Campo rotulo="Categoria">
          <input value={novo.categoria} onChange={(e) => setNovo({ ...novo, categoria: e.target.value })} list="categorias-lancamento" />
          <datalist id="categorias-lancamento">{categorias.map((c) => <option key={c} value={c} />)}</datalist>
        </Campo>
        <Campo rotulo="Valor (R$)"><input inputMode="decimal" value={novo.valor} onChange={(e) => setNovo({ ...novo, valor: e.target.value })} required /></Campo>
        <Campo rotulo="Vencimento"><input type="date" value={novo.vencimento} onChange={(e) => setNovo({ ...novo, vencimento: e.target.value })} required /></Campo>
        <Campo rotulo="Cliente (opcional)">
          <select value={novo.clienteId} onChange={(e) => setNovo({ ...novo, clienteId: e.target.value })}>
            <option value="">—</option>{[...b.clientes].sort((x, y) => x.nome.localeCompare(y.nome)).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
        </Campo>
        {completo && contasAtivas.length > 0 && (
          <Campo rotulo="Conta">
            <select value={novo.contaId} onChange={(e) => setNovo({ ...novo, contaId: e.target.value })}><option value="">—</option>{contasAtivas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>
          </Campo>
        )}
        <button className="btn primario" type="submit">Adicionar</button>
      </form>
    </div>
  );
}

// ---------- Contratos de honorários ----------

function Contratos() {
  const b = useBanco();
  const [mostrar, setMostrar] = useState<'ativo' | 'todos'>('ativo');
  const [exito, setExito] = useState<{ id: string; valor: string } | null>(null);
  const vazio = { clienteId: '', processoId: '', descricao: '', valorFixo: '', entrada: '', dataEntrada: hoje(), parcelas: '1', primeiroVencimento: somarDias(hoje(), 30), percentualExito: '', contaId: '' };
  const [f, setF] = useState(vazio);
  const [erro, setErro] = useState('');
  const contratos = b.contratos.filter((c) => mostrar === 'todos' || c.situacao === 'ativo').sort((x, y) => y.criadoEm.localeCompare(x.criadoEm));
  const processosDoCliente = b.processos.filter((p) => p.clienteId === f.clienteId);

  const salvar = (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    const valorFixo = valorNum(f.valorFixo), entrada = valorNum(f.entrada), exitoPerc = valorNum(f.percentualExito);
    if (!f.clienteId) return setErro('Escolha o cliente.');
    if (!(valorFixo > 0) && !(exitoPerc > 0)) return setErro('Informe o valor fixo, o percentual de êxito ou os dois.');
    if (entrada > valorFixo) return setErro('A entrada não pode ser maior que o valor fixo.');
    if (exitoPerc < 0 || exitoPerc > 100) return setErro('Percentual de êxito entre 0 e 100.');
    const c: ContratoHonorarios = {
      id: novoId(), clienteId: f.clienteId, processoId: f.processoId || null, descricao: f.descricao.trim() || 'Contrato de honorários',
      valorFixo, entrada, dataEntrada: f.dataEntrada, parcelas: Math.max(1, Math.floor(valorNum(f.parcelas))), primeiroVencimento: f.primeiroVencimento,
      percentualExito: exitoPerc || undefined, contaId: f.contaId || null, situacao: 'ativo', assinadoEm: hoje(), criadoEm: new Date().toISOString(),
    };
    alterar((db) => {
      db.contratos.push(c);
      db.lancamentos.push(...gerarParcelas(c, nomeCliente(db, c.clienteId), novoId));
    });
    setF(vazio);
  };

  const mudarSituacao = (c: ContratoHonorarios, situacao: ContratoHonorarios['situacao']) => {
    const abertas = b.lancamentos.filter((l) => l.contratoId === c.id && !l.pago);
    if (situacao === 'cancelado' && !confirm(`Cancelar o contrato? ${abertas.length} parcela(s) em aberto serão excluídas.`)) return;
    alterar((db) => {
      db.contratos.find((x) => x.id === c.id)!.situacao = situacao;
      if (situacao === 'cancelado') db.lancamentos = db.lancamentos.filter((l) => !(l.contratoId === c.id && !l.pago));
    });
  };

  const lancarExito = (c: ContratoHonorarios) => {
    const obtido = valorNum(exito?.valor || '');
    const valor = honorariosDeExito(c, obtido);
    if (!(valor > 0)) return;
    alterar((db) => {
      db.lancamentos.push({
        id: novoId(), tipo: 'receita', descricao: `Êxito ${c.percentualExito}% sobre ${moeda(obtido)} — ${nomeCliente(db, c.clienteId)}`, valor,
        vencimento: somarDias(hoje(), 30), pago: false, categoria: 'Honorários de êxito', contratoId: c.id, clienteId: c.clienteId, processoId: c.processoId || null, contaId: c.contaId || null,
      });
    });
    setExito(null);
  };

  return (
    <div className="grade" style={{ gap: 20 }}>
      <div className="cartao tabela-wrap">
        <div className="cartao-cab">
          <h3>Contratos</h3>
          <Segmentos valor={mostrar} aoMudar={setMostrar} opcoes={[['ativo', 'Ativos'], ['todos', 'Todos']]} />
        </div>
        {contratos.length === 0 ? <Vazio>Nenhum contrato. Cadastre abaixo: as parcelas entram sozinhas em Lançamentos.</Vazio> : (
          <table>
            <thead><tr><th>Cliente</th><th>Contrato</th><th className="dir">Fixo</th><th className="dir">Êxito</th><th className="dir">Recebido</th><th className="dir">A receber</th><th></th></tr></thead>
            <tbody>
              {contratos.map((c) => {
                const r = resumoContrato(c, b.lancamentos);
                return (
                  <React.Fragment key={c.id}>
                    <tr>
                      <td><strong>{nomeCliente(b, c.clienteId)}</strong><div className="mudo">{c.processoId ? b.processos.find((p) => p.id === c.processoId)?.numero : ''}</div></td>
                      <td>{c.descricao}<div className="mudo">{c.entrada ? `entrada ${moeda(c.entrada)} + ` : ''}{c.valorFixo > (c.entrada || 0) ? `${c.parcelas}x` : ''} · {r.pagas}/{r.parcelas} pagas{c.situacao !== 'ativo' ? ` · ${c.situacao}` : ''}</div></td>
                      <td className="num dir">{c.valorFixo ? moeda(c.valorFixo) : '—'}</td>
                      <td className="num dir">{c.percentualExito ? `${c.percentualExito}%` : '—'}</td>
                      <td className="num dir">{moeda(r.recebido)}</td>
                      <td className="num dir">{moeda(r.aReceber)}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {c.situacao === 'ativo' && !!c.percentualExito && <button className="btn pequeno" onClick={() => setExito({ id: c.id, valor: '' })}>Lançar êxito</button>}
                        {c.situacao === 'ativo' && <> <button className="btn pequeno fantasma" onClick={() => mudarSituacao(c, 'encerrado')}>Encerrar</button><button className="btn pequeno fantasma perigo" onClick={() => mudarSituacao(c, 'cancelado')}>Cancelar</button></>}
                        {c.situacao !== 'ativo' && <button className="btn pequeno fantasma" onClick={() => mudarSituacao(c, 'ativo')}>Reabrir</button>}
                      </td>
                    </tr>
                    {exito?.id === c.id && (
                      <tr><td colSpan={7}>
                        <div className="flex">
                          <Campo rotulo="Valor obtido pelo cliente (R$)"><input inputMode="decimal" value={exito.valor} onChange={(e) => setExito({ ...exito, valor: e.target.value })} autoFocus /></Campo>
                          <span className="mudo">Honorários: <strong>{moeda(honorariosDeExito(c, valorNum(exito.valor)))}</strong></span>
                          <button className="btn primario pequeno" onClick={() => lancarExito(c)}>Lançar a receber</button>
                          <button className="btn pequeno fantasma" onClick={() => setExito(null)}>Fechar</button>
                        </div>
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <form className="cartao grade" style={{ gap: 12 }} onSubmit={salvar}>
        <h3>Novo contrato de honorários</h3>
        <div className="linha-campos">
          <Campo rotulo="Cliente">
            <select value={f.clienteId} onChange={(e) => setF({ ...f, clienteId: e.target.value, processoId: '' })} required>
              <option value="">Escolha…</option>{[...b.clientes].sort((x, y) => x.nome.localeCompare(y.nome)).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Processo (opcional)">
            <select value={f.processoId} onChange={(e) => setF({ ...f, processoId: e.target.value })} disabled={!processosDoCliente.length}>
              <option value="">—</option>{processosDoCliente.map((p) => <option key={p.id} value={p.id}>{p.numero}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Descrição"><input value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} placeholder="Ex.: Aposentadoria rural — fase judicial" /></Campo>
        </div>
        <div className="linha-campos">
          <Campo rotulo="Valor fixo total (R$)"><input inputMode="decimal" value={f.valorFixo} onChange={(e) => setF({ ...f, valorFixo: e.target.value })} placeholder="0 se for só êxito" /></Campo>
          <Campo rotulo="Entrada (R$)"><input inputMode="decimal" value={f.entrada} onChange={(e) => setF({ ...f, entrada: e.target.value })} /></Campo>
          <Campo rotulo="Data da entrada"><input type="date" value={f.dataEntrada} onChange={(e) => setF({ ...f, dataEntrada: e.target.value })} /></Campo>
          <Campo rotulo="Nº de parcelas"><input type="number" min={1} max={120} value={f.parcelas} onChange={(e) => setF({ ...f, parcelas: e.target.value })} /></Campo>
          <Campo rotulo="1º vencimento"><input type="date" value={f.primeiroVencimento} onChange={(e) => setF({ ...f, primeiroVencimento: e.target.value })} /></Campo>
          <Campo rotulo="Êxito (%)"><input inputMode="decimal" value={f.percentualExito} onChange={(e) => setF({ ...f, percentualExito: e.target.value })} placeholder="Ex.: 30" /></Campo>
          {b.contas.some((c) => c.ativa) && (
            <Campo rotulo="Conta de recebimento">
              <select value={f.contaId} onChange={(e) => setF({ ...f, contaId: e.target.value })}><option value="">—</option>{b.contas.filter((c) => c.ativa).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select>
            </Campo>
          )}
        </div>
        {erro && <div className="erro">{erro}</div>}
        <div><button className="btn primario" type="submit">Salvar contrato e gerar parcelas</button></div>
      </form>
    </div>
  );
}

// ---------- Fluxo de caixa ----------

function Fluxo() {
  const b = useBanco();
  const [ano, setAno] = useState(Number(hoje().slice(0, 4)));
  const meses = useMemo(() => fluxoDeCaixa(b.lancamentos, ano), [b.lancamentos, ano]);
  const maior = Math.max(1, ...meses.flatMap((m) => [m.receitasRealizadas, m.despesasRealizadas, m.receitasPrevistas, m.despesasPrevistas]));
  const total = (k: 'receitasPrevistas' | 'despesasPrevistas' | 'receitasRealizadas' | 'despesasRealizadas') => meses.reduce((s, m) => s + m[k], 0);
  return (
    <div className="cartao tabela-wrap">
      <div className="cartao-cab">
        <h3>Fluxo de caixa {ano}</h3>
        <div className="flex">
          <button className="btn pequeno" onClick={() => setAno(ano - 1)} aria-label="Ano anterior">‹</button>
          <strong className="num">{ano}</strong>
          <button className="btn pequeno" onClick={() => setAno(ano + 1)} aria-label="Próximo ano">›</button>
        </div>
      </div>
      <p className="mudo" style={{ marginTop: 0 }}>Previsto: pelo vencimento, pago ou não. Realizado: pela data em que o dinheiro entrou ou saiu. Transferências entre contas não entram.</p>
      <table>
        <thead><tr><th>Mês</th><th className="dir">Receitas previstas</th><th className="dir">Despesas previstas</th><th className="dir">Recebido</th><th className="dir">Pago</th><th className="dir">Saldo do mês</th><th className="dir">Acumulado</th><th style={{ width: '18%' }}></th></tr></thead>
        <tbody>
          {meses.map((m, i) => (
            <tr key={m.mes}>
              <td>{MESES[i]}</td>
              <td className="num dir">{moeda(m.receitasPrevistas)}</td>
              <td className="num dir">{moeda(m.despesasPrevistas)}</td>
              <td className="num dir">{moeda(m.receitasRealizadas)}</td>
              <td className="num dir">{moeda(m.despesasRealizadas)}</td>
              <td className="num dir" style={{ color: m.saldoRealizado < 0 ? 'var(--vermelho)' : undefined, fontWeight: 600 }}>{moeda(m.saldoRealizado)}</td>
              <td className="num dir">{moeda(m.acumulado)}</td>
              <td aria-hidden="true">
                <div className="barra-fluxo"><span className="entrada" style={{ width: `${(m.receitasRealizadas / maior) * 100}%` }} /></div>
                <div className="barra-fluxo"><span className="saida" style={{ width: `${(m.despesasRealizadas / maior) * 100}%` }} /></div>
              </td>
            </tr>
          ))}
          <tr className="linha-total">
            <td>Ano</td>
            <td className="num dir">{moeda(total('receitasPrevistas'))}</td>
            <td className="num dir">{moeda(total('despesasPrevistas'))}</td>
            <td className="num dir">{moeda(total('receitasRealizadas'))}</td>
            <td className="num dir">{moeda(total('despesasRealizadas'))}</td>
            <td className="num dir">{moeda(total('receitasRealizadas') - total('despesasRealizadas'))}</td>
            <td></td><td></td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

// ---------- DRE ----------

function Demonstrativo() {
  const b = useBanco();
  const h = hoje();
  const [periodo, setPeriodo] = useState<'mes' | 'ano' | 'outro'>('mes');
  const [ini, setIni] = useState(`${h.slice(0, 7)}-01`);
  const [fim, setFim] = useState(h);
  const inicio = periodo === 'mes' ? `${h.slice(0, 7)}-01` : periodo === 'ano' ? `${h.slice(0, 4)}-01-01` : ini;
  const final = periodo === 'outro' ? fim : `${h.slice(0, 4)}-12-31`;
  const d = useMemo(() => dre(b.lancamentos, inicio, final), [b.lancamentos, inicio, final]);
  return (
    <div className="cartao">
      <div className="cartao-cab">
        <h3>Demonstrativo de resultado (DRE)</h3>
        <div className="flex">
          <Segmentos valor={periodo} aoMudar={setPeriodo} opcoes={[['mes', 'Este mês'], ['ano', 'Este ano'], ['outro', 'Período']]} />
          {periodo === 'outro' && <><input type="date" value={ini} onChange={(e) => setIni(e.target.value)} style={{ width: 'auto' }} /><input type="date" value={fim} onChange={(e) => setFim(e.target.value)} style={{ width: 'auto' }} /></>}
        </div>
      </div>
      <p className="mudo" style={{ marginTop: 0 }}>Regime de caixa: o que foi efetivamente recebido e pago de {formatar(inicio)} a {formatar(final)}. Valores de clientes em repasse não entram, só os honorários.</p>
      <table className="tabela-dre">
        <tbody>
          <tr className="linha-grupo"><td>Receitas</td><td className="num dir">{moeda(d.totalReceitas)}</td></tr>
          {d.receitas.map((l) => <tr key={`r-${l.categoria}`}><td className="recuo">{l.categoria}</td><td className="num dir">{moeda(l.valor)}</td></tr>)}
          <tr className="linha-grupo"><td>(−) Despesas</td><td className="num dir">{moeda(d.totalDespesas)}</td></tr>
          {d.despesas.map((l) => <tr key={`d-${l.categoria}`}><td className="recuo">{l.categoria}</td><td className="num dir">{moeda(l.valor)}</td></tr>)}
          <tr className="linha-total"><td>Resultado do período{d.margem !== null ? ` (margem ${d.margem.toLocaleString('pt-BR')}%)` : ''}</td><td className="num dir" style={{ color: d.resultado < 0 ? 'var(--vermelho)' : 'var(--verde)' }}>{moeda(d.resultado)}</td></tr>
        </tbody>
      </table>
    </div>
  );
}

// ---------- Contas e conciliação ----------

function Contas() {
  const b = useBanco();
  const vazio = { nome: '', tipo: 'banco' as ContaFinanceira['tipo'], banco: '', saldoInicial: '', saldoInicialEm: hoje() };
  const [nova, setNova] = useState(vazio);
  const [tr, setTr] = useState({ de: '', para: '', valor: '', data: hoje() });
  const [erro, setErro] = useState('');
  const [conciliar, setConciliar] = useState('');
  const ativas = b.contas.filter((c) => c.ativa);
  const daConta = b.lancamentos.filter((l) => l.contaId === conciliar && l.pago).sort((x, y) => (y.pagoEm || '').localeCompare(x.pagoEm || ''));
  const conta = b.contas.find((c) => c.id === conciliar);
  const conciliado = conta ? saldoDaConta(conta, b.lancamentos.filter((l) => l.conciliado)) : 0;

  const criar = (e: React.FormEvent) => {
    e.preventDefault();
    if (!nova.nome.trim()) return;
    alterar((db) => { db.contas.push({ id: novoId(), nome: nova.nome.trim(), tipo: nova.tipo, banco: nova.banco.trim() || undefined, saldoInicial: valorNum(nova.saldoInicial), saldoInicialEm: nova.saldoInicialEm, ativa: true }); });
    setNova(vazio);
  };
  const transferir = (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    const de = b.contas.find((c) => c.id === tr.de), para = b.contas.find((c) => c.id === tr.para);
    if (!de || !para) return setErro('Escolha as duas contas.');
    try {
      const par = transferencia(de, para, valorNum(tr.valor), tr.data, novoId);
      alterar((db) => { db.lancamentos.push(...par); });
      setTr({ ...tr, valor: '' });
    } catch (er: any) { setErro(er.message); }
  };

  return (
    <div className="grade" style={{ gap: 20 }}>
      <div className="grade g3">
        {b.contas.map((c) => (
          <div key={c.id} className={`cartao stat${c.ativa ? '' : ' inativa'}`}>
            <span className="rotulo">{c.nome}{c.banco ? ` · ${c.banco}` : ''}{!c.ativa ? ' · desativada' : ''}</span>
            <span className="valor num valor-fin">{moeda(saldoDaConta(c, b.lancamentos))}</span>
            <span className="detalhe">
              {b.lancamentos.filter((l) => l.contaId === c.id && l.pago && !l.conciliado).length} a conciliar ·{' '}
              <button className="btn pequeno fantasma" onClick={() => setConciliar(c.id)}>Conciliar</button>
              <button className="btn pequeno fantasma" onClick={() => alterar((db) => { const x = db.contas.find((y) => y.id === c.id)!; x.ativa = !x.ativa; })}>{c.ativa ? 'Desativar' : 'Reativar'}</button>
            </span>
          </div>
        ))}
        {!b.contas.length && <Vazio>Cadastre as contas do escritório (banco, caixa, aplicação) para acompanhar o saldo de cada uma.</Vazio>}
      </div>

      {conta && (
        <div className="cartao tabela-wrap">
          <div className="cartao-cab">
            <h3>Conciliação — {conta.nome}</h3>
            <button className="btn pequeno fantasma" onClick={() => setConciliar('')}>Fechar</button>
          </div>
          <p className="mudo" style={{ marginTop: 0 }}>Marque cada movimento que aparece no extrato do banco. Saldo no sistema: <strong>{moeda(saldoDaConta(conta, b.lancamentos))}</strong> · saldo conciliado: <strong>{moeda(conciliado)}</strong>. Se o extrato mostrar outro valor, falta lançar ou conferir algum movimento.</p>
          {!daConta.length ? <Vazio>Nenhum movimento pago nesta conta.</Vazio> : (
            <table>
              <thead><tr><th>Data</th><th>Descrição</th><th className="dir">Valor</th><th>No extrato</th></tr></thead>
              <tbody>
                {daConta.map((l) => (
                  <tr key={l.id}>
                    <td className="num">{formatar(l.pagoEm!)}</td>
                    <td>{l.descricao}<div className="mudo">{l.categoria}</div></td>
                    <td className="num dir" style={{ color: l.tipo === 'despesa' ? 'var(--vermelho)' : 'var(--verde)' }}>{l.tipo === 'despesa' ? '−' : '+'}{moeda(l.valor)}</td>
                    <td><input type="checkbox" checked={!!l.conciliado} onChange={() => alterar((db) => { const x = db.lancamentos.find((y) => y.id === l.id)!; x.conciliado = !x.conciliado; })} aria-label={`Conciliado: ${l.descricao}`} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      <div className="grade g2">
        <form className="cartao grade" style={{ gap: 12 }} onSubmit={criar}>
          <h3>Nova conta</h3>
          <div className="linha-campos">
            <Campo rotulo="Nome"><input value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} placeholder="Conta corrente" required /></Campo>
            <Campo rotulo="Tipo"><select value={nova.tipo} onChange={(e) => setNova({ ...nova, tipo: e.target.value as ContaFinanceira['tipo'] })}><option value="banco">Banco</option><option value="caixa">Caixa</option><option value="aplicacao">Aplicação</option></select></Campo>
            <Campo rotulo="Banco"><input value={nova.banco} onChange={(e) => setNova({ ...nova, banco: e.target.value })} /></Campo>
          </div>
          <div className="linha-campos">
            <Campo rotulo="Saldo inicial (R$)"><input inputMode="decimal" value={nova.saldoInicial} onChange={(e) => setNova({ ...nova, saldoInicial: e.target.value })} /></Campo>
            <Campo rotulo="Saldo em"><input type="date" value={nova.saldoInicialEm} onChange={(e) => setNova({ ...nova, saldoInicialEm: e.target.value })} /></Campo>
          </div>
          <div><button className="btn primario" type="submit">Criar conta</button></div>
        </form>
        <form className="cartao grade" style={{ gap: 12 }} onSubmit={transferir}>
          <h3>Transferência entre contas</h3>
          <div className="linha-campos">
            <Campo rotulo="De"><select value={tr.de} onChange={(e) => setTr({ ...tr, de: e.target.value })}><option value="">—</option>{ativas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>
            <Campo rotulo="Para"><select value={tr.para} onChange={(e) => setTr({ ...tr, para: e.target.value })}><option value="">—</option>{ativas.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>
          </div>
          <div className="linha-campos">
            <Campo rotulo="Valor (R$)"><input inputMode="decimal" value={tr.valor} onChange={(e) => setTr({ ...tr, valor: e.target.value })} /></Campo>
            <Campo rotulo="Data"><input type="date" value={tr.data} onChange={(e) => setTr({ ...tr, data: e.target.value })} /></Campo>
          </div>
          {erro && <div className="erro">{erro}</div>}
          <div><button className="btn" type="submit" disabled={ativas.length < 2}>Transferir</button></div>
        </form>
      </div>
    </div>
  );
}

// ---------- Repasses e alvarás ----------

function Repasses() {
  const b = useBanco();
  const { marca } = useMarca();
  const [mostrar, setMostrar] = useState<'a_repassar' | 'todos'>('a_repassar');
  const vazio = { clienteId: '', processoId: '', origem: 'alvara' as Repasse['origem'], valorBruto: '', percentual: '30', despesas: '', recebidoEm: hoje(), contaId: '' };
  const [f, setF] = useState(vazio);
  const [erro, setErro] = useState('');
  const [repassando, setRepassando] = useState<{ id: string; forma: string } | null>(null);
  let calc: ReturnType<typeof calcularRepasse> | null = null;
  try { calc = calcularRepasse(valorNum(f.valorBruto), valorNum(f.percentual), valorNum(f.despesas)); } catch { calc = null; }
  const lista = b.repasses.filter((r) => mostrar === 'todos' || r.situacao === 'a_repassar').sort((x, y) => y.recebidoEm.localeCompare(x.recebidoEm));
  const processosDoCliente = b.processos.filter((p) => p.clienteId === f.clienteId);

  const salvar = (e: React.FormEvent) => {
    e.preventDefault();
    setErro('');
    if (!f.clienteId) return setErro('Escolha o cliente.');
    if (!(valorNum(f.valorBruto) > 0)) return setErro('Informe o valor recebido.');
    let c;
    try { c = calcularRepasse(valorNum(f.valorBruto), valorNum(f.percentual), valorNum(f.despesas)); } catch (er: any) { return setErro(er.message); }
    const rp: Repasse = {
      id: novoId(), clienteId: f.clienteId, processoId: f.processoId || null, origem: f.origem, valorBruto: valorNum(f.valorBruto),
      percentualHonorarios: valorNum(f.percentual), honorarios: c.honorarios, despesas: c.despesas, liquidoCliente: c.liquidoCliente,
      recebidoEm: f.recebidoEm, contaId: f.contaId || null, situacao: 'a_repassar',
    };
    alterar((db) => {
      db.repasses.push(rp);
      db.lancamentos.push(...lancamentosDoRepasse(rp, nomeCliente(db, rp.clienteId), novoId));
    });
    setF(vazio);
  };

  const confirmarRepasse = () => {
    if (!repassando) return;
    alterar((db) => {
      const x = db.repasses.find((y) => y.id === repassando.id)!;
      x.situacao = 'repassado'; x.repassadoEm = hoje(); x.formaRepasse = repassando.forma.trim() || undefined;
    });
    setRepassando(null);
  };
  const excluir = (r: Repasse) => {
    if (!confirm('Excluir este repasse e os honorários lançados por ele?')) return;
    alterar((db) => { db.repasses = db.repasses.filter((x) => x.id !== r.id); db.lancamentos = db.lancamentos.filter((l) => l.repasseId !== r.id); });
  };

  const recibo = (r: Repasse) => {
    const cli = b.clientes.find((c) => c.id === r.clienteId);
    const proc = b.processos.find((p) => p.id === r.processoId);
    const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
    const escritorio = esc(marca.nome || b.config.nomeEscritorio || 'o escritório');
    const foro = b.config.documentos?.foro;
    const corpo = `
      <h1>Recibo de repasse</h1>
      <p>Eu, <b>${esc(cli?.nome || '')}</b>${cli?.cpf ? `, CPF ${esc(cli.cpf)}` : ''}, declaro que recebi de ${escritorio} o valor líquido abaixo, referente ao ${esc(ROTULO_ORIGEM[r.origem].toLowerCase())}${proc ? ` do processo nº ${esc(proc.numero)}` : ''}, recebido pelo escritório em ${formatar(r.recebidoEm)}.</p>
      <table class="tabela-doc">
        <tr><td>Valor recebido (${esc(ROTULO_ORIGEM[r.origem])})</td><td style="text-align:right">${moeda(r.valorBruto)}</td></tr>
        <tr><td>(−) Honorários contratuais (${r.percentualHonorarios}%)</td><td style="text-align:right">${moeda(r.honorarios)}</td></tr>
        <tr><td>(−) Reembolso de despesas</td><td style="text-align:right">${moeda(r.despesas)}</td></tr>
        <tr><td><b>Valor líquido repassado</b></td><td style="text-align:right"><b>${moeda(r.liquidoCliente)}</b></td></tr>
      </table>
      <p>Forma do repasse: ${esc(r.formaRepasse || '________________')}. Data: ${r.repassadoEm ? formatar(r.repassadoEm) : '____/____/______'}.</p>
      <p class="local-data">${foro ? `${esc(foro)}, ` : ''}${formatar(r.repassadoEm || hoje())}.</p>
      <p class="linha-assinatura">_____________________________________________</p>
      <p class="legenda-assinatura">${esc(cli?.nome || 'Cliente')}</p>`;
    if (!imprimirDocumento(`Recibo de repasse — ${cli?.nome || ''}`, corpo)) setErro('Libere as janelas pop-up do navegador para imprimir o recibo.');
  };

  return (
    <div className="grade" style={{ gap: 20 }}>
      <div className="cartao tabela-wrap">
        <div className="cartao-cab">
          <h3>Repasses ao cliente</h3>
          <Segmentos valor={mostrar} aoMudar={setMostrar} opcoes={[['a_repassar', 'A repassar'], ['todos', 'Todos']]} />
        </div>
        {lista.length === 0 ? <Vazio>Nada a repassar.</Vazio> : (
          <table>
            <thead><tr><th>Recebido em</th><th>Cliente</th><th className="dir">Bruto</th><th className="dir">Honorários</th><th className="dir">Despesas</th><th className="dir">Líquido do cliente</th><th></th></tr></thead>
            <tbody>
              {lista.map((r) => (
                <React.Fragment key={r.id}>
                  <tr>
                    <td className="num">{formatar(r.recebidoEm)}<div className="mudo">{ROTULO_ORIGEM[r.origem]}</div></td>
                    <td>{nomeCliente(b, r.clienteId)}<div className="mudo">{r.situacao === 'repassado' ? `repassado em ${formatar(r.repassadoEm!)}${r.formaRepasse ? ` · ${r.formaRepasse}` : ''}` : 'a repassar'}</div></td>
                    <td className="num dir">{moeda(r.valorBruto)}</td>
                    <td className="num dir">{moeda(r.honorarios)}<div className="mudo">{r.percentualHonorarios}%</div></td>
                    <td className="num dir">{moeda(r.despesas)}</td>
                    <td className="num dir"><strong>{moeda(r.liquidoCliente)}</strong></td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {r.situacao === 'a_repassar' && <button className="btn pequeno" onClick={() => setRepassando({ id: r.id, forma: 'PIX' })}>Repassado</button>}
                      {' '}<button className="btn pequeno fantasma" onClick={() => recibo(r)}>Recibo</button>
                      <button className="btn pequeno fantasma" onClick={() => excluir(r)}>Excluir</button>
                    </td>
                  </tr>
                  {repassando?.id === r.id && (
                    <tr><td colSpan={7}>
                      <div className="flex">
                        <Campo rotulo="Forma do repasse"><input value={repassando.forma} onChange={(e) => setRepassando({ ...repassando, forma: e.target.value })} placeholder="PIX, TED, transferência…" autoFocus /></Campo>
                        <button className="btn primario pequeno" onClick={confirmarRepasse}>Confirmar repasse de {moeda(r.liquidoCliente)} hoje</button>
                        <button className="btn pequeno fantasma" onClick={() => setRepassando(null)}>Fechar</button>
                      </div>
                    </td></tr>
                  )}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <form className="cartao grade" style={{ gap: 12 }} onSubmit={salvar}>
        <h3>Registrar valor recebido (alvará, RPV, precatório, acordo)</h3>
        <div className="linha-campos">
          <Campo rotulo="Cliente">
            <select value={f.clienteId} onChange={(e) => setF({ ...f, clienteId: e.target.value, processoId: '' })} required>
              <option value="">Escolha…</option>{[...b.clientes].sort((x, y) => x.nome.localeCompare(y.nome)).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Processo (opcional)">
            <select value={f.processoId} onChange={(e) => setF({ ...f, processoId: e.target.value })} disabled={!processosDoCliente.length}>
              <option value="">—</option>{processosDoCliente.map((p) => <option key={p.id} value={p.id}>{p.numero}</option>)}
            </select>
          </Campo>
          <Campo rotulo="Origem">
            <select value={f.origem} onChange={(e) => setF({ ...f, origem: e.target.value as Repasse['origem'] })}>
              {Object.entries(ROTULO_ORIGEM).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
            </select>
          </Campo>
        </div>
        <div className="linha-campos">
          <Campo rotulo="Valor recebido (R$)"><input inputMode="decimal" value={f.valorBruto} onChange={(e) => setF({ ...f, valorBruto: e.target.value })} required /></Campo>
          <Campo rotulo="Honorários (%)"><input inputMode="decimal" value={f.percentual} onChange={(e) => setF({ ...f, percentual: e.target.value })} /></Campo>
          <Campo rotulo="Despesas a reembolsar (R$)"><input inputMode="decimal" value={f.despesas} onChange={(e) => setF({ ...f, despesas: e.target.value })} /></Campo>
          <Campo rotulo="Recebido em"><input type="date" value={f.recebidoEm} onChange={(e) => setF({ ...f, recebidoEm: e.target.value })} /></Campo>
          {b.contas.some((c) => c.ativa) && (
            <Campo rotulo="Conta"><select value={f.contaId} onChange={(e) => setF({ ...f, contaId: e.target.value })}><option value="">—</option>{b.contas.filter((c) => c.ativa).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}</select></Campo>
          )}
        </div>
        {calc && valorNum(f.valorBruto) > 0 && (
          <p className="mudo" style={{ margin: 0 }}>Honorários <strong>{moeda(calc.honorarios)}</strong> · despesas <strong>{moeda(calc.despesas)}</strong> · líquido do cliente <strong>{moeda(calc.liquidoCliente)}</strong>. Honorários e reembolso entram como receitas recebidas; o valor do cliente fica em "a repassar".</p>
        )}
        {erro && <div className="erro">{erro}</div>}
        <div><button className="btn primario" type="submit">Registrar</button></div>
      </form>
    </div>
  );
}

// ---------- RPV ----------

function CalculadoraRpv() {
  const b = useBanco();
  const [valor, setValor] = useState(0);
  const [perc, setPerc] = useState(30);
  const [proc, setProc] = useState('');
  let r = null;
  let erro = '';
  try { r = honorariosSobreRpv(valor || 0, perc); } catch (e: any) { erro = e.message; }

  const lancar = () => {
    if (!r || !r.honorarios) return;
    const p = b.processos.find((x) => x.id === proc);
    alterar((db) => {
      db.lancamentos.push({
        id: novoId(), tipo: 'receita', descricao: `Honorários RPV ${perc}%${p ? ' — ' + nomeCliente(db, p.clienteId) : ''}`,
        valor: r!.honorarios, vencimento: somarDias(hoje(), 60), pago: false, processoId: proc || null, clienteId: p?.clienteId || null, categoria: 'Honorários RPV',
      });
    });
  };

  return (
    <div className="grade" style={{ gap: 10 }}>
      <div className="linha-campos">
        <Campo rotulo="Valor da RPV (R$)"><input type="number" min={0} step="0.01" value={valor || ''} onChange={(e) => setValor(Number(e.target.value))} /></Campo>
        <Campo rotulo="Percentual contratual (%)"><input type="number" min={0} max={100} step="0.5" value={perc} onChange={(e) => setPerc(Number(e.target.value))} /></Campo>
        <Campo rotulo="Processo (opcional)">
          <select value={proc} onChange={(e) => setProc(e.target.value)}>
            <option value="">—</option>
            {b.processos.map((p) => <option key={p.id} value={p.id}>{p.numero} — {nomeCliente(b, p.clienteId)}</option>)}
          </select>
        </Campo>
      </div>
      {erro && <div className="erro">{erro}</div>}
      {r && (
        <ul className="lista">
          <li><span>Valor da RPV</span><span className="num">{moeda(r.valorRpv)}</span></li>
          <li><span>Honorários ({r.percentual}%)</span><strong className="num">{moeda(r.honorarios)}</strong></li>
          <li><span>Líquido do cliente</span><strong className="num">{moeda(r.liquidoCliente)}</strong></li>
        </ul>
      )}
      <div><button className="btn primario" onClick={lancar} disabled={!r?.honorarios}>Lançar honorários a receber</button></div>
      <p className="mudo" style={{ margin: 0 }}>RPV no JEF é paga em até 60 dias da requisição (Lei 10.259/01, art. 17); o vencimento é sugerido com essa data. Quando o valor cair, registre em Repasses e alvarás.</p>
    </div>
  );
}

// ---------- Excel ----------

function exportarExcel(b: Banco) {
  const ano = Number(hoje().slice(0, 4));
  const conta = (id?: string | null) => b.contas.find((c) => c.id === id)?.nome || '';
  const d = dre(b.lancamentos, `${ano}-01-01`, `${ano}-12-31`);
  baixarXlsx(`financeiro-${hoje()}.xlsx`, [
    {
      nome: 'Lançamentos', colunasMoeda: [4], larguras: [12, 10, 44, 24, 14, 12, 12, 22, 28, 12],
      linhas: [['Vencimento', 'Tipo', 'Descrição', 'Categoria', 'Valor', 'Situação', 'Pago em', 'Conta', 'Cliente', 'Conciliado'],
        ...[...b.lancamentos].sort((x, y) => x.vencimento.localeCompare(y.vencimento)).map((l) => [
          formatar(l.vencimento), l.tipo === 'receita' ? 'Receita' : 'Despesa', l.descricao, l.categoria || '', l.tipo === 'despesa' ? -l.valor : l.valor,
          l.pago ? 'Pago' : 'Em aberto', l.pagoEm ? formatar(l.pagoEm) : '', conta(l.contaId), l.clienteId ? nomeCliente(b, l.clienteId) : '', l.conciliado ? 'Sim' : '',
        ])],
    },
    {
      nome: `Fluxo ${ano}`, colunasMoeda: [1, 2, 3, 4, 5, 6], larguras: [10, 18, 18, 14, 14, 16, 14],
      linhas: [['Mês', 'Receitas previstas', 'Despesas previstas', 'Recebido', 'Pago', 'Saldo do mês', 'Acumulado'],
        ...fluxoDeCaixa(b.lancamentos, ano).map((m, i) => [MESES[i], m.receitasPrevistas, m.despesasPrevistas, m.receitasRealizadas, m.despesasRealizadas, m.saldoRealizado, m.acumulado])],
    },
    {
      nome: `DRE ${ano}`, colunasMoeda: [1], larguras: [36, 16],
      linhas: [['Conta', 'Valor'], ['Receitas', d.totalReceitas], ...d.receitas.map((l) => [`  ${l.categoria}`, l.valor]),
        ['(−) Despesas', d.totalDespesas], ...d.despesas.map((l) => [`  ${l.categoria}`, l.valor]), ['Resultado', d.resultado]],
    },
    {
      nome: 'Repasses', colunasMoeda: [3, 4, 5, 6], larguras: [12, 28, 12, 14, 14, 14, 16, 12],
      linhas: [['Recebido em', 'Cliente', 'Origem', 'Bruto', 'Honorários', 'Despesas', 'Líquido do cliente', 'Situação'],
        ...b.repasses.map((r) => [formatar(r.recebidoEm), nomeCliente(b, r.clienteId), ROTULO_ORIGEM[r.origem], r.valorBruto, r.honorarios, r.despesas, r.liquidoCliente, r.situacao === 'repassado' ? 'Repassado' : 'A repassar'])],
    },
  ]);
}
