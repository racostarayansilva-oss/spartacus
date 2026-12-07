// Automações do escritório: o que roda sozinho (liga/desliga), agenda no celular, relatório da semana,
// oportunidades na carteira e roteiros por tipo de caso. As regras ficam em src/lib/automacoes.ts.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { alterar, Beneficio, MODO_NUVEM, useBanco, usuarioAtual } from '../store';
import {
  AUTOMACOES_PADRAO, automacaoLigada, ConfigAutomacoes, DESCRICAO_AUTOMACOES, oportunidades, relatorioSemanal, ROTEIROS,
} from '../lib/automacoes';
import { formatar, hoje } from '../lib/datas';
import { apagarLinkDaAgenda, tokenDaAgenda } from '../nuvem';
import { Topo, Vazio } from '../components/ui';

const reais = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const CHAVES = Object.keys(AUTOMACOES_PADRAO) as (keyof ConfigAutomacoes)[];

export default function Automacoes() {
  const b = useBanco();
  const admin = usuarioAtual(b)?.papel === 'advogado';
  const dia = hoje();

  const mudar = (chave: keyof ConfigAutomacoes, valor: boolean) =>
    alterar((db) => { db.config.automacoes = { ...(db.config.automacoes || {}), [chave]: valor }; });

  const relatorio = useMemo(() => relatorioSemanal(b, dia), [b, dia]);
  const comProcesso = useMemo(() => new Set(b.processos.map((p) => p.clienteId)), [b.processos]);
  const ops = useMemo(() => oportunidades(b.clientes, comProcesso, dia, 6), [b.clientes, comProcesso, dia]);
  const atrasadas = relatorio.atrasadas.reduce((s, a) => s + a.quantidade, 0);

  return (
    <>
      <Topo titulo="Automações" subtitulo="O que o sistema faz sozinho todos os dias, sem serviço extra contratado." />

      <div className="cartao">
        <h3>O que roda sozinho</h3>
        <ul className="lista-automacoes">
          {CHAVES.map((k) => (
            <li key={k}>
              <label>
                <input type="checkbox" checked={automacaoLigada(b.config, k)} disabled={!admin} onChange={(e) => mudar(k, e.target.checked)} />
                <span>
                  <b>{DESCRICAO_AUTOMACOES[k].titulo}</b>
                  <span className="mudo">{DESCRICAO_AUTOMACOES[k].texto}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {!admin && <p className="mudo" style={{ marginBottom: 0 }}>Só os administradores ligam e desligam as automações.</p>}
      </div>

      <AgendaNoCelular />

      {admin && (
        <div className="secao">
          <h2>Relatório da semana</h2>
          <p className="mudo">De {formatar(relatorio.de)} a {formatar(relatorio.ate)}. {automacaoLigada(b.config, 'relatorioSemanal') ? 'Toda segunda às 8h ele também chega no sino (e por e-mail, se o servidor tiver e-mail configurado).' : 'O envio de segunda está desligado acima.'}</p>
          <div className="grade g4 manter">
            <div className="cartao stat"><span className="rotulo">Prazos na semana</span><strong className="valor">{relatorio.prazos.length}</strong></div>
            <div className="cartao stat"><span className="rotulo">Atividades atrasadas</span><strong className="valor">{atrasadas}</strong></div>
            <div className="cartao stat"><span className="rotulo">Parados há +60 dias</span><strong className="valor">{relatorio.parados.length}</strong></div>
            <div className="cartao stat"><span className="rotulo">Vencido a receber</span><strong className="valor">{reais(relatorio.financeiro.vencido)}</strong></div>
          </div>
          <div className="grade g2 mt">
            <div className="cartao tabela-wrap">
              <h3>Prazos da semana</h3>
              {relatorio.prazos.length === 0 ? <Vazio>Nenhum prazo pendente nos próximos 7 dias.</Vazio> : (
                <table>
                  <thead><tr><th>Data</th><th>Prazo</th><th>Responsável</th></tr></thead>
                  <tbody>{relatorio.prazos.map((p, i) => <tr key={i}><td className="num">{formatar(p.data)}</td><td>{p.titulo}</td><td>{p.responsavel}</td></tr>)}</tbody>
                </table>
              )}
            </div>
            <div className="cartao">
              <h3>Atividades atrasadas por pessoa</h3>
              {relatorio.atrasadas.length === 0 ? <Vazio>Ninguém com atividade atrasada.</Vazio> : (
                <ul className="lista-simples">{relatorio.atrasadas.map((a) => <li key={a.pessoa}><span>{a.pessoa}</span><b className="num">{a.quantidade}</b></li>)}</ul>
              )}
              <h3 className="mt">Financeiro</h3>
              <ul className="lista-simples">
                <li><span>Recebido na semana passada</span><b className="num">{reais(relatorio.financeiro.recebidoSemanaPassada)}</b></li>
                <li><span>A receber nesta semana</span><b className="num">{reais(relatorio.financeiro.aReceberSemana)}</b></li>
                <li><span>Vencido e não recebido ({relatorio.financeiro.qtdVencidos})</span><b className="num">{reais(relatorio.financeiro.vencido)}</b></li>
              </ul>
            </div>
          </div>
          {relatorio.parados.length > 0 && (
            <div className="cartao mt tabela-wrap">
              <h3>Processos sem movimento há mais de 60 dias</h3>
              <table>
                <thead><tr><th>Processo</th><th>Cliente</th><th>Dias parado</th><th>Responsável</th></tr></thead>
                <tbody>{relatorio.parados.slice(0, 50).map((p) => <tr key={p.processo}><td className="mono">{p.processo}</td><td>{p.cliente}</td><td className="num">{p.dias}</td><td>{p.responsavel}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="secao">
        <h2>Oportunidades na carteira</h2>
        <p className="mudo">Clientes que completam a idade de um benefício nos próximos 6 meses, ou que já completaram e ainda não têm processo. A idade é só um dos requisitos: confira carência, atividade rural e renda.</p>
        <div className="cartao tabela-wrap">
          {ops.length === 0 ? <Vazio>Nenhum cliente perto da idade de um benefício. Cadastre nascimento e sexo dos clientes para esta lista funcionar.</Vazio> : (
            <table>
              <thead><tr><th>Cliente</th><th>Motivo</th><th>Quando</th></tr></thead>
              <tbody>
                {ops.map((o) => (
                  <tr key={`${o.clienteId}-${o.motivo}`}>
                    <td><Link to={`/clientes?cliente=${o.clienteId}`}>{o.nome}</Link></td>
                    <td>{o.motivo}</td>
                    <td className="num">{o.jaPode ? <span className="etiqueta verde">já completou em {formatar(o.data)}</span> : formatar(o.data)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="secao">
        <h2>Roteiros por tipo de caso</h2>
        <p className="mudo">Na ficha do processo, o botão <b>Aplicar roteiro</b> cria estas atividades para o responsável, conforme o benefício do cliente. Com a automação ligada acima, o processo novo já nasce com elas.</p>
        <div className="grade g3">
          {(Object.entries(ROTEIROS) as [Beneficio, (typeof ROTEIROS)[Beneficio]][]).map(([id, r]) => (
            <details key={id} className="cartao roteiro">
              <summary><b>{r.nome}</b> <span className="mudo">· {r.passos.length} passos</span></summary>
              <ol>{r.passos.map((p, i) => <li key={i}>{p.titulo} <span className="mudo">(em {p.dias} dia{p.dias === 1 ? '' : 's'})</span></li>)}</ol>
            </details>
          ))}
        </div>
      </div>
    </>
  );
}

/** Link secreto da agenda de cada pessoa, para assinar no Google Agenda, Outlook ou no celular. */
function AgendaNoCelular() {
  const [token, setToken] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => { if (MODO_NUVEM) tokenDaAgenda().then(setToken).catch((e) => setErro(e.message)); }, []);
  const url = token ? `${location.origin}/api/agenda/${token}.ics` : '';

  const agir = async (f: () => Promise<void>) => {
    setOcupado(true); setErro('');
    try { await f(); } catch (e: any) { setErro(e.message); } finally { setOcupado(false); }
  };
  const copiar = async () => { await navigator.clipboard.writeText(url).catch(() => {}); setCopiado(true); setTimeout(() => setCopiado(false), 2000); };

  return (
    <div className="cartao mt">
      <h3>Minha agenda no celular</h3>
      <p className="mudo">Seus prazos, audiências e atividades com data aparecem no Google Agenda, no Outlook ou no calendário do celular, e se atualizam sozinhos. O link é pessoal: quem tiver o endereço vê a sua agenda.</p>
      {!MODO_NUVEM ? <p className="mudo">Disponível no sistema em uso (não na demonstração).</p> : token ? (
        <>
          <div className="flex">
            <input readOnly value={url} className="mono" style={{ flex: 1, minWidth: 240 }} onFocus={(e) => e.target.select()} aria-label="Link da agenda" />
            <button className="btn primario" onClick={copiar}>{copiado ? 'Copiado' : 'Copiar link'}</button>
            <button className="btn" disabled={ocupado} onClick={() => confirm('Desativar o link? Os calendários que usam este endereço param de atualizar.') && agir(async () => { await apagarLinkDaAgenda(); setToken(null); })}>Desativar</button>
          </div>
          <p className="mudo" style={{ marginBottom: 0 }}>Google Agenda: Outras agendas → <b>+</b> → De URL → cole o link. iPhone: Ajustes → Calendário → Contas → Adicionar conta → Outra → Calendário assinado.</p>
        </>
      ) : (
        <button className="btn primario" disabled={ocupado} onClick={() => agir(async () => setToken(await tokenDaAgenda(true)))}>Gerar o link da minha agenda</button>
      )}
      {erro && <div className="erro mt" role="alert">{erro}</div>}
    </div>
  );
}
