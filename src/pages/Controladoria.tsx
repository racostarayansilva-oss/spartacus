import { useState } from 'react';
import { Link } from 'react-router-dom';
import { alterar, Banco, Intimacao, nomeCliente, nomeUsuario, novoId, useBanco } from '../store';
import { ROTULO_SITUACAO, tarefaDaIntimacao } from '../lib/tarefas';
import { Calendario, prazoCorrido, prazoJudicial, situacaoPrazo } from '../lib/prazos';
import { formatar, formatarComSemana, hoje, somarDias } from '../lib/datas';
import { cnjValido, formatarCnj } from '../lib/cnj';
import { api } from '../api';
import { analisarPublicacao, idIntimacaoDjen, intimacaoDaComunicacao } from '../lib/intimacoes';
import { Campo, Segmentos, Topo, Vazio } from '../components/ui';
import { MonitorAutomatico } from '../components/MonitorAutomatico';
import { automacaoLigada, lancarIntimacaoAutomatica } from '../lib/automacoes';

export function opcoesCalendario(b: Banco) {
  // Estados do escritório = UFs das OABs cadastradas. Feriados estaduais embutidos: MA e PA; os demais estados
  // entram como feriados cadastrados (Prazos e agenda → feriados) na implantação.
  const ufs = [...new Set((b.config.oabs || []).map((o) => o.uf.toUpperCase()))];
  return { ufs, extras: b.config.feriadosExtras };
}

export default function Controladoria() {
  const b = useBanco();
  const [filtro, setFiltro] = useState<'nova' | 'tratada' | 'todas'>('nova');
  const [buscando, setBuscando] = useState(false);
  const [msg, setMsg] = useState('');
  const [manual, setManual] = useState({ disponibilizacao: hoje(), tribunal: '', processoNumero: '', texto: '' });

  const lista = b.intimacoes
    .filter((i) => filtro === 'todas' || i.status === filtro)
    .sort((x, y) => y.disponibilizacao.localeCompare(x.disponibilizacao));

  const buscarDjen = async () => {
    setBuscando(true);
    setMsg('');
    let novas = 0, automaticas = 0;
    try {
      for (const oab of b.config.oabs) {
        const itens = await api<any[]>(`publicacoes?oab=${oab.numero}&uf=${oab.uf}&inicio=${somarDias(hoje(), -7)}&fim=${hoje()}`);
        alterar((db) => {
          for (const it of itens) {
            if (db.intimacoes.some((x) => x.id === idIntimacaoDjen(it))) continue;
            let i = intimacaoDaComunicacao(it);
            // Prazo automático (Automações): certeza alta + processo com responsável → prazo e tarefa já lançados
            const l = lancarIntimacaoAutomatica(db, i, hoje(), new Date().toISOString());
            if (l) {
              if (l.prazo) { db.compromissos.push(l.prazo); automaticas++; }
              if (l.evento) db.compromissos.push(l.evento);
              if (l.tarefa) db.tarefas.push(l.tarefa);
              i = l.intimacao;
            }
            db.intimacoes.push(i);
            novas++;
          }
        });
      }
      setMsg(novas
        ? `${novas} intimação(ões) nova(s) trazida(s) do DJEN${automaticas ? `; ${automaticas} com prazo lançado automaticamente (confira em Tratadas)` : ''}.`
        : 'Nenhuma intimação nova nos últimos 7 dias.');
    } catch (e: any) {
      setMsg('Não foi possível consultar o DJEN: ' + e.message);
    } finally {
      setBuscando(false);
    }
  };

  const adicionarManual = () => {
    if (!manual.texto.trim()) return;
    alterar((db) => {
      const a = analisarPublicacao(manual.texto);
      db.intimacoes.push({ id: novoId(), ...manual, processoNumero: formatarCnj(manual.processoNumero), dias: a.dias, contagem: a.contagem, status: 'nova', origem: 'manual' });
    });
    setManual({ disponibilizacao: hoje(), tribunal: '', processoNumero: '', texto: '' });
  };

  return (
    <>
      <Topo titulo="Controladoria" subtitulo="Caixa de intimações: o sistema lê cada publicação e sugere o prazo; a equipe confere e gera o prazo ou dá baixa.">
        <Segmentos valor={filtro} aoMudar={setFiltro} opcoes={[['nova', 'Sem tratar'], ['tratada', 'Tratadas'], ['todas', 'Todas']]} />
        <button className="btn primario" onClick={buscarDjen} disabled={buscando}>{buscando ? 'Buscando…' : 'Buscar no DJEN (OAB)'}</button>
      </Topo>
      {msg && <div className="aviso" style={{ marginBottom: 12 }}>{msg}</div>}
      <MonitorAutomatico />
      <p className="mudo" style={{ marginTop: 0 }}>
        {automacaoLigada(b.config, 'prazoAutomatico') && <>Prazo claro em processo com responsável é lançado sozinho (<Link to="/automacoes">Automações</Link>). </>}
        Regra: publicação no 1º dia útil após a disponibilização no DJe; o prazo começa no dia útil seguinte (CPC, arts. 219 e 224); pula fins de semana, feriados e o recesso de 20/12 a 20/01 (art. 220). Feriados locais do MA e do PA aparecem como “conferir”.
      </p>

      <div className="grade" style={{ gap: 12 }}>
        {lista.length === 0 && <div className="cartao"><Vazio>Nenhuma intimação nesta lista.</Vazio></div>}
        {lista.map((i) => <CartaoIntimacao key={i.id} b={b} i={i} />)}
      </div>

      <div className="cartao secao">
        <h3>Lançar intimação manualmente</h3>
        <div className="linha-campos">
          <Campo rotulo="Disponibilização no DJe"><input type="date" value={manual.disponibilizacao} onChange={(e) => setManual({ ...manual, disponibilizacao: e.target.value })} /></Campo>
          <Campo rotulo="Tribunal"><input value={manual.tribunal} onChange={(e) => setManual({ ...manual, tribunal: e.target.value })} placeholder="TRF1, TJMA…" /></Campo>
          <Campo rotulo="Número do processo"><input value={manual.processoNumero} onChange={(e) => setManual({ ...manual, processoNumero: e.target.value })} /></Campo>
        </div>
        <Campo rotulo="Texto da publicação"><textarea value={manual.texto} onChange={(e) => setManual({ ...manual, texto: e.target.value })} /></Campo>
        {manual.processoNumero && !cnjValido(manual.processoNumero) && <p className="mudo">Número CNJ com dígito verificador inválido — confira.</p>}
        <div className="flex mt"><button className="btn" onClick={adicionarManual}>Adicionar</button></div>
      </div>
    </>
  );
}

const CERTEZA: Record<'alta' | 'media' | 'baixa', [string, string]> = {
  alta: ['verde', 'prazo lido no texto'],
  media: ['ambar', 'confira'],
  baixa: ['vermelho', 'leia a publicação'],
};

function CartaoIntimacao({ b, i }: { b: Banco; i: Intimacao }) {
  const analise = analisarPublicacao(i.texto, { polo: i.polo });
  const [dias, setDias] = useState(i.dias);
  const [contagem, setContagem] = useState<'uteis' | 'corridos'>(i.contagem || analise.contagem);
  const [resp, setResp] = useState(i.responsavelId || b.config.usuarioAtualId);
  const [aberto, setAberto] = useState(false);
  const [criarTarefa, setCriarTarefa] = useState(true);
  const opcoes = opcoesCalendario(b);
  const n = Math.max(1, dias || 1);
  // Corridos: conta a partir da publicação (1º dia útil após a disponibilização)
  const calc = contagem === 'uteis'
    ? prazoJudicial(i.disponibilizacao, n, opcoes)
    : { ...prazoCorrido(new Calendario(opcoes).proximoUtil(i.disponibilizacao), n, opcoes), publicacao: new Calendario(opcoes).proximoUtil(i.disponibilizacao) };
  const situ = situacaoPrazo(calc.fatal, hoje());
  const proc = b.processos.find((p) => p.numero.replace(/\D/g, '') === i.processoNumero.replace(/\D/g, ''));
  const tarefa = b.tarefas.find((t) => t.intimacaoId === i.id);
  const nova = i.status === 'nova';
  const [cor, rotuloCerteza] = CERTEZA[analise.certeza];
  const evento = analise.evento;
  const eventoAgendado = evento && b.compromissos.some((c) => c.origem === 'audiencia' && c.data === evento.data && c.base === `Intimação ${i.id}`);

  const marcarTratada = (db: Banco, extra: Partial<Intimacao>) => {
    const x = db.intimacoes.find((y) => y.id === i.id)!;
    Object.assign(x, { status: 'tratada', dias, contagem, responsavelId: resp }, extra);
  };

  const tratar = () =>
    alterar((db) => {
      const prazoId = novoId();
      db.compromissos.push({
        id: prazoId, titulo: `Prazo ${dias}d${contagem === 'corridos' ? ' corridos' : ''} — ${i.processoNumero}`, data: calc.fatal, origem: 'judicial',
        responsavelId: resp, status: 'pendente', processoId: proc?.id ?? null, base: `Disponib. ${formatar(i.disponibilizacao)}`,
      });
      if (criarTarefa && !db.tarefas.some((t) => t.intimacaoId === i.id)) {
        const etiquetaPrazo = (db.config.etiquetasTarefa || []).find((e) => e.id === 'ett-prazo')?.id;
        db.tarefas.push(tarefaDaIntimacao(i, {
          id: novoId(), dias, fatal: calc.fatal, responsavelId: resp, processoId: proc?.id ?? null,
          nomeCliente: proc ? nomeCliente(db, proc.clienteId) : undefined, etiquetaPrazo, usuarioId: db.config.usuarioAtualId, agora: new Date().toISOString(),
        }));
      }
      marcarTratada(db, { prazoId, semPrazo: false });
    });

  const darBaixa = () => alterar((db) => marcarTratada(db, { semPrazo: true }));

  const agendarEvento = () => evento &&
    alterar((db) => {
      db.compromissos.push({
        id: novoId(), titulo: `${evento.tipo === 'audiencia' ? 'Audiência' : 'Perícia'}${evento.hora ? ` às ${evento.hora}` : ''} — ${proc ? nomeCliente(db, proc.clienteId) : i.processoNumero}`,
        data: evento.data, origem: 'audiencia', responsavelId: resp, status: 'pendente', processoId: proc?.id ?? null, base: `Intimação ${i.id}`,
      });
    });

  return (
    <div className="cartao">
      <div className="cartao-cab">
        <span>
          <strong>{i.tribunal}</strong> · <span className="mono">{i.processoNumero}</span>{' '}
          {i.origem === 'djen' && <span className="etiqueta violeta">DJEN</span>}{' '}
          {nova
            ? <span className="etiqueta ambar">sem tratar</span>
            : <span className="etiqueta verde">{i.semPrazo ? 'baixa sem prazo' : i.automatica ? 'prazo automático' : 'tratada'} · {nomeUsuario(b, i.responsavelId)}</span>}
        </span>
        <span className="mudo num">disponibilizada {formatar(i.disponibilizacao)}</span>
      </div>
      <p style={{ margin: '6px 0 10px', whiteSpace: aberto ? 'pre-wrap' : undefined }} className={aberto ? '' : 'mudo'}>
        {aberto || i.texto.length < 260 ? i.texto : i.texto.slice(0, 260) + '…'}{' '}
        {i.texto.length >= 260 && <button className="btn pequeno" onClick={() => setAberto(!aberto)}>{aberto ? 'menos' : 'ler tudo'}</button>}
      </p>

      {nova && (
        <div className={analise.certeza === 'baixa' ? 'aviso' : 'leitura-prazo'} style={{ marginBottom: 12 }}>
          <div><span className={`etiqueta ${cor}`}>{rotuloCerteza}</span> <b>Leitura do sistema:</b> {analise.motivo}</div>
          {analise.trecho && <div className="mudo" style={{ marginTop: 4 }}>Trecho: “{analise.trecho}”</div>}
          {analise.prazoDeOutro && <div className="mudo" style={{ marginTop: 4 }}>{analise.prazoDeOutro}</div>}
        </div>
      )}

      {!proc && (
        <div className="aviso" style={{ marginBottom: 12 }}>
          Processo não cadastrado: o prazo fica sem cliente vinculado.{' '}
          <Link to={`/processos?novo=1&numero=${encodeURIComponent(i.processoNumero)}`}>Cadastrar o processo</Link>
        </div>
      )}

      <div className="linha-campos" style={{ alignItems: 'end' }}>
        <Campo rotulo="Prazo (dias)"><input type="number" min={1} value={dias} onChange={(e) => setDias(Number(e.target.value))} disabled={!nova} /></Campo>
        <Campo rotulo="Contagem">
          <select value={contagem} onChange={(e) => setContagem(e.target.value as 'uteis' | 'corridos')} disabled={!nova}>
            <option value="uteis">Dias úteis</option>
            <option value="corridos">Dias corridos</option>
          </select>
        </Campo>
        <Campo rotulo="Responsável">
          <select value={resp} onChange={(e) => setResp(e.target.value)} disabled={!nova}>
            {b.usuarios.filter((u) => u.papel !== 'cliente').map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
          </select>
        </Campo>
        {!(i.status === 'tratada' && i.semPrazo) && (
          <div>
            <div className="mudo" style={{ fontSize: '0.8rem' }}>Publicação {formatar(calc.publicacao)} · início {formatar(calc.inicio)}</div>
            <div>Data fatal: <strong className="num" style={{ color: situ === 'vencido' || situ === 'hoje' ? 'var(--vermelho)' : undefined }}>{formatarComSemana(calc.fatal)}</strong></div>
          </div>
        )}
      </div>

      {nova && (
        <div className="flex mt" style={{ flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <label className="check" style={{ fontSize: 13 }}>
            <input type="checkbox" checked={criarTarefa} onChange={(e) => setCriarTarefa(e.target.checked)} /> Criar tarefa para o responsável
          </label>
          <button className={analise.semPrazo ? 'btn' : 'btn primario'} onClick={tratar}>Gerar prazo</button>
          <button className={analise.semPrazo ? 'btn primario' : 'btn'} onClick={darBaixa}>Dar baixa sem prazo</button>
        </div>
      )}
      {evento && (
        <div className="flex mt" style={{ gap: 8, alignItems: 'center' }}>
          <span>{evento.tipo === 'audiencia' ? 'Audiência' : 'Perícia'} em <b>{formatarComSemana(evento.data)}</b>{evento.hora && ` às ${evento.hora}`}</span>
          {eventoAgendado ? <span className="etiqueta verde">na agenda</span> : <button className="btn pequeno" onClick={agendarEvento}>Pôr na agenda</button>}
        </div>
      )}
      {proc && (
        <div className="mt"><Link to={`/processos/${proc.id}?avisar=${encodeURIComponent(i.id)}`} className="btn pequeno">Explicar ao cliente</Link></div>
      )}
      {tarefa && <div className="mt"><Link to="/tarefas?aba=lista" className="mudo" style={{ fontSize: 13 }}>Tarefa criada: {tarefa.titulo} ({ROTULO_SITUACAO[tarefa.coluna]})</Link></div>}
      {calc.avisos.filter((a) => a.includes('conferir')).map((a) => <div key={a} className="aviso mt">{a}</div>)}
    </div>
  );
}
