// Gestão: relatório para o gestor (produtividade, acertos, gargalos e erros jurídicos), panorama da equipe e dos
// corretores, mensagens aos corretores no tom do escritório, triagem de casos com outro advogado e a API do relatório.
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { alterar, novoId, useBanco, usuarioAtual } from '../store';
import { useMarca } from '../marca';
import { formatar, hoje, somarDias } from '../lib/datas';
import {
  linkWhatsapp, maternidadeComOutroAdvogado, mensagensCorretores, oabsDoEscritorio, outrosAdvogados,
  panoramaCorretores, panoramaEquipe, relatorioGestao, relatorioGestaoEmTexto,
} from '../lib/gestao';
import { automacaoLigada } from '../lib/automacoes';
import { Campo, Segmentos, SoPlano, Stat, Topo, Vazio } from '../components/ui';
import { Icone } from '../components/icones';

type Aba = 'relatorio' | 'panorama' | 'corretores' | 'triagem' | 'api';
type Periodo = 'mes' | 'anterior' | '7';

export default function Gestao() {
  const b = useBanco();
  const eu = usuarioAtual(b);
  const admin = eu?.papel === 'advogado';
  const [params, setParams] = useSearchParams();
  const abas: [Aba, string][] = [
    ...(admin ? [['relatorio', 'Relatório do gestor'] as [Aba, string]] : []),
    ['panorama', 'Panorama da equipe'], ['corretores', 'Corretores'], ['triagem', 'Triagem'],
    ...(admin ? [['api', 'API'] as [Aba, string]] : []),
  ];
  const aba: Aba = abas.find(([a]) => a === params.get('aba'))?.[0] ?? abas[0][0];

  return (
    <>
      <Topo titulo="Gestão" subtitulo="Produtividade, gargalos e erros da equipe, panorama de pendências e a cobrança dos corretores." />
      <SoPlano recurso="gestao">
        <div className="abas" role="tablist">
          {abas.map(([a, r]) => (
            <button key={a} role="tab" aria-selected={aba === a} className={aba === a ? 'ativo' : ''} onClick={() => setParams({ aba: a }, { replace: true })}>{r}</button>
          ))}
        </div>
        {aba === 'relatorio' && <Relatorio />}
        {aba === 'panorama' && <Panorama />}
        {aba === 'corretores' && <Corretores />}
        {aba === 'triagem' && <Triagem />}
        {aba === 'api' && <Api />}
      </SoPlano>
    </>
  );
}

function intervalo(p: Periodo, h: string): [string, string] {
  if (p === '7') return [somarDias(h, -6), h];
  if (p === 'anterior') { const fim = somarDias(`${h.slice(0, 7)}-01`, -1); return [`${fim.slice(0, 7)}-01`, fim]; }
  return [`${h.slice(0, 7)}-01`, h];
}

function Relatorio() {
  const b = useBanco();
  const h = hoje();
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [ini, fim] = intervalo(periodo, h);
  const r = useMemo(() => relatorioGestao(b, ini, fim, h), [b, ini, fim, h]);
  const [aviso, setAviso] = useState('');
  const texto = relatorioGestaoEmTexto(r, b.config.nomeEscritorio || 'Escritório', `${location.origin}/gestao`);
  const copiar = async () => { try { await navigator.clipboard.writeText(texto); setAviso('Relatório copiado.'); } catch { setAviso('Não deu para copiar.'); } };
  const publicar = () => {
    const podio = r.equipe.filter((l) => l.pontos > 0).slice(0, 3);
    if (!podio.length) { setAviso('Ninguém pontuou no período ainda.'); return; }
    const trecho = podio.map((l, i) => `${i + 1}º ${l.nome} — ${l.pontos} pts`).join(' · ');
    alterar((db) => {
      const agora = new Date().toISOString();
      for (const u of db.usuarios.filter((x) => x.papel !== 'cliente')) {
        db.notificacoes.push({ id: novoId(), paraId: u.id, deId: db.config.usuarioAtualId, tipo: 'aviso', tarefaId: '', tarefaTitulo: `Placar da equipe (${formatar(ini)} a ${formatar(fim)})`, trecho, link: '/tarefas', em: agora, lida: false });
      }
    });
    setAviso('Placar publicado no sino de toda a equipe.');
  };
  const max = Math.max(1, ...r.equipe.map((l) => l.pontos));

  return (
    <>
      <div className="flex entre" style={{ margin: '4px 0 16px' }}>
        <Segmentos valor={periodo} aoMudar={setPeriodo} opcoes={[['mes', 'Este mês'], ['anterior', 'Mês passado'], ['7', 'Últimos 7 dias']]} />
        <div className="flex">
          <button className="btn" onClick={copiar}><Icone nome="copiar" tamanho={14} /> Copiar</button>
          <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(texto)}`} target="_blank" rel="noreferrer"><Icone nome="whatsapp" tamanho={14} /> Enviar no WhatsApp</a>
          <button className="btn primario" onClick={publicar}>Publicar placar para a equipe</button>
        </div>
      </div>
      {aviso && <p className="mudo" role="status">{aviso}</p>}
      <p className="mudo" style={{ marginTop: 0 }}>
        {automacaoLigada(b.config, 'relatorioGestao')
          ? 'Nos dias úteis às 18h este relatório vai sozinho para o sino dos administradores e para o WhatsApp do escritório (quando configurado).'
          : <>O envio automático está desligado. Ligue em <Link to="/automacoes">Automações</Link>.</>}
      </p>

      <div className="grade g4" style={{ marginBottom: 20 }}>
        <Stat rotulo="Pontos da equipe" valor={r.equipe.reduce((s, l) => s + l.pontos, 0)} detalhe={`mediana de ${r.medianaPontos.toLocaleString('pt-BR')} por pessoa`} />
        <Stat rotulo="Acertos" valor={r.equipe.reduce((s, l) => s + l.acertos, 0)} detalhe={`${r.equipe.reduce((s, l) => s + l.foraDoPrazo, 0)} concluída(s) fora do prazo`} />
        <Stat rotulo="Gargalos" valor={r.gargalos.length} detalhe="pontos de acúmulo" alerta={r.gargalos.length > 0} />
        <Stat rotulo="Erros jurídicos" valor={r.erros.length} detalhe="prazos perdidos ou atrasados" alerta={r.erros.length > 0} />
      </div>

      <div className="grade g2">
        <section className="cartao">
          <h3 style={{ marginTop: 0 }}>Ranking da equipe</h3>
          <ol className="placar-gestao">
            {r.equipe.map((l, i) => (
              <li key={l.id} className={l.baixa ? 'baixa' : ''}>
                <span className="pg-pos">{i + 1}º</span>
                <span className="pg-nome">{l.nome}{l.baixa && <span className="etiqueta ambar">baixa produtividade</span>}</span>
                <span className="pg-barra" aria-hidden><i style={{ width: `${(l.pontos / max) * 100}%` }} /></span>
                <span className="pg-num"><b>{l.pontos}</b> pts</span>
                <span className="pg-meta">{l.concluidas} concluída(s) · {l.acertos} no prazo{l.foraDoPrazo ? ` · ${l.foraDoPrazo} fora` : ''} · {l.abertas} aberta(s){l.atrasadas ? ` · ${l.atrasadas} atrasada(s)` : ''}</span>
              </li>
            ))}
          </ol>
        </section>
        <div className="grade" style={{ alignContent: 'start' }}>
          <section className="cartao">
            <h3 style={{ marginTop: 0 }}>Gargalos</h3>
            {!r.gargalos.length ? <Vazio>Sem acúmulo agora.</Vazio> : (
              <ul className="lista">
                {r.gargalos.map((g) => (
                  <li key={g.titulo} className="gargalo"><b className="num">{g.quantidade}</b><span><Link to={g.link}>{g.titulo}</Link>{g.detalhe && <span className="mudo gargalo-detalhe">{g.detalhe}</span>}</span></li>
                ))}
              </ul>
            )}
          </section>
          <section className="cartao">
            <h3 style={{ marginTop: 0 }}>Erros jurídicos</h3>
            {!r.erros.length ? <Vazio>Nenhum prazo perdido ou cumprido com atraso no período.</Vazio> : (
              <ul className="lista">
                {r.erros.slice(0, 12).map((e, i) => (
                  <li key={i} className="gargalo erro-juridico">
                    <span className="mono mudo">{formatar(e.data)}</span><span>{e.processoId ? <Link to={`/processos/${e.processoId}`}>{e.titulo}</Link> : e.titulo}<span className="mudo gargalo-detalhe">{e.responsavel}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </>
  );
}

function Panorama() {
  const b = useBanco();
  const h = hoje();
  const nav = useNavigate();
  const pessoas = useMemo(() => panoramaEquipe(b, h), [b.tarefas, b.usuarios, b.intimacoes, h]);
  const corretores = useMemo(() => panoramaCorretores(b, h), [b.corretores, b.clientes, b.processos, b.audiencias, b.tarefas, h]);
  return (
    <>
      <div className="flex entre" style={{ margin: '4px 0 16px' }}>
        <p className="mudo" style={{ margin: 0 }}>Pendências de cada pessoa agora. As respostas e mudanças nas demandas que você criou chegam no seu sino.</p>
        <button className="btn primario" onClick={() => nav('/agentes?agente=hermes')}><Icone nome="olho" tamanho={14} /> Pedir análise a Hermes</button>
      </div>
      <section className="cartao">
        <h3 style={{ marginTop: 0 }}>Equipe</h3>
        <div className="tabela-wrap">
          <table>
            <thead><tr><th>Pessoa</th><th className="dir">Abertas</th><th className="dir">Atrasadas</th><th className="dir">Hoje</th><th className="dir">7 dias</th><th className="dir">Revisão</th><th className="dir">Intimações</th><th>Prioridades</th></tr></thead>
            <tbody>
              {pessoas.map((p) => (
                <tr key={p.id}>
                  <td><Link to={`/tarefas?pessoa=${p.id}`}><b>{p.nome}</b></Link></td>
                  <td className="dir num">{p.abertas}</td>
                  <td className="dir num">{p.atrasadas ? <b className="texto-alerta">{p.atrasadas}</b> : 0}</td>
                  <td className="dir num">{p.hoje}</td>
                  <td className="dir num">{p.semana}</td>
                  <td className="dir num">{p.revisao}</td>
                  <td className="dir num">{p.intimacoes}</td>
                  <td className="mudo">{p.prioridades.join(' · ') || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="cartao mt">
        <h3 style={{ marginTop: 0 }}>Corretores</h3>
        {!corretores.length ? <Vazio>Nenhum corretor cadastrado.</Vazio> : (
          <div className="tabela-wrap">
            <table>
              <thead><tr><th>Corretor</th><th className="dir">Clientes</th><th className="dir">Novos no mês</th><th className="dir">Com documento pendente</th><th className="dir">Audiências e perícias (7 dias)</th></tr></thead>
              <tbody>
                {corretores.map((k) => (
                  <tr key={k.id}>
                    <td><b>{k.nome}</b></td>
                    <td className="dir num">{k.clientes}</td>
                    <td className="dir num">{k.novosNoMes}</td>
                    <td className="dir num">{k.docsPendentes}</td>
                    <td className="dir num">{k.compromissos}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Corretores() {
  const b = useBanco();
  const h = hoje();
  const remetente = b.config.corretores?.remetente ?? '';
  const msgs = useMemo(() => mensagensCorretores(b, h, new Date().getHours()), [b, h]);
  const [copiado, setCopiado] = useState('');
  const salvarRemetente = (v: string) => alterar((db) => { db.config.corretores = { ...(db.config.corretores || {}), remetente: v }; });
  const ligado = automacaoLigada(b.config, 'mensagensCorretores');
  return (
    <>
      <section className="cartao" style={{ marginBottom: 16 }}>
        <div className="flex" style={{ alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 260px' }}>
            <Campo rotulo="Quem assina as mensagens">
              <input defaultValue={remetente} placeholder="Ex.: Dr. Rômulo (vazio: só o nome do escritório)" onBlur={(e) => e.target.value !== remetente && salvarRemetente(e.target.value.trim())} />
            </Campo>
          </div>
          <p className="mudo" style={{ flex: '2 1 320px', margin: 0 }}>
            Um canal só: as mensagens saem do WhatsApp do escritório, no tom do escritório. {ligado
              ? 'Envio automático ligado: segunda e quinta às 8h30, só para quem tem algo a tratar.'
              : <>Envio automático desligado (ligue em <Link to="/automacoes">Automações</Link>). Você pode mandar daqui, uma a uma.</>}
          </p>
        </div>
      </section>
      {!msgs.length ? <Vazio>Nenhum corretor com audiência, documento pendente ou queda de clientes para cobrar agora.</Vazio> : (
        <div className="grade g2">
          {msgs.map((m) => (
            <section key={m.corretor.id} className="cartao">
              <div className="flex entre">
                <h3 style={{ margin: 0 }}>{m.corretor.nome}</h3>
                <span className="mudo">{m.corretor.telefone || 'sem telefone'}</span>
              </div>
              <pre className="mensagem-corretor">{m.texto}</pre>
              <div className="flex">
                {m.corretor.telefone && <a className="btn primario pequeno" href={linkWhatsapp(m.corretor.telefone, m.texto)} target="_blank" rel="noreferrer"><Icone nome="whatsapp" tamanho={14} /> Abrir no WhatsApp</a>}
                <button className="btn pequeno" onClick={async () => { try { await navigator.clipboard.writeText(m.texto); setCopiado(m.corretor.id); } catch { /* sem permissão */ } }}>
                  <Icone nome="copiar" tamanho={14} /> {copiado === m.corretor.id ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

function Triagem() {
  const b = useBanco();
  const [todos, setTodos] = useState<'maternidade' | 'todos'>('maternidade');
  const oabs = oabsDoEscritorio(b.config, b.usuarios);
  const lista = useMemo(() => {
    if (todos === 'maternidade') return maternidadeComOutroAdvogado(b);
    const cli = new Map(b.clientes.map((c) => [c.id, c]));
    return b.processos.map((p) => ({ processo: p, cliente: cli.get(p.clienteId), advogados: outrosAdvogados(p, oabs) })).filter((x) => x.advogados.length);
  }, [b.processos, b.clientes, b.usuarios, b.config, todos]);
  const lidos = b.processos.filter((p) => p.advogadosDjen?.length).length;
  return (
    <>
      <div className="flex entre" style={{ margin: '4px 0 16px' }}>
        <Segmentos valor={todos} aoMudar={setTodos} opcoes={[['maternidade', 'Salário-maternidade'], ['todos', 'Todos os processos']]} />
        <span className="mudo">{lidos} processo(s) com advogados lidos das publicações do DJEN (rotina das 19h).</span>
      </div>
      {!oabs.size && <div className="aviso" style={{ marginBottom: 12 }}>Cadastre as OABs do escritório em <Link to="/config">Configurações</Link> (ou a OAB de cada advogado) para a triagem saber quem é de fora.</div>}
      <section className="cartao">
        <p className="mudo" style={{ marginTop: 0 }}>Processos em que outro advogado aparece nas publicações: possível ação em duplicidade, cliente que constituiu outro escritório ou substabelecimento a conferir.</p>
        {!lista.length ? <Vazio>Nenhum caso com advogado de fora encontrado.</Vazio> : (
          <div className="tabela-wrap">
            <table>
              <thead><tr><th>Cliente</th><th>Processo</th><th>Advogado(s) de fora</th></tr></thead>
              <tbody>
                {lista.map((x) => (
                  <tr key={x.processo.id}>
                    <td><b>{x.cliente?.nome || '—'}</b></td>
                    <td><Link to={`/processos/${x.processo.id}`} className="mono">{x.processo.numero}</Link><div className="mudo">{x.processo.assunto}</div></td>
                    <td>{x.advogados.map((a) => <div key={a.oab}>{a.nome} <span className="mudo mono">OAB {a.oab}</span></div>)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Api() {
  const b = useBanco();
  const { escritorio } = useMarca();
  const chave = b.config.apiGestao?.chave;
  const [ver, setVer] = useState(false);
  const gerar = () => {
    if (chave && !confirm('Gerar uma chave nova? Os sistemas que usam a chave atual deixam de funcionar.')) return;
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    const nova = 'spg_' + [...bytes].map((x) => x.toString(16).padStart(2, '0')).join('');
    alterar((db) => { db.config.apiGestao = { chave: nova, criadaEm: new Date().toISOString() }; });
    setVer(true);
  };
  const url = `${location.origin}/api/gestao/relatorio?escritorio=${escritorio?.slug || 'SEU-ESCRITORIO'}`;
  return (
    <section className="cartao">
      <h3 style={{ marginTop: 0 }}>API do relatório de gestão</h3>
      <p className="mudo">Para o painel do gestor, um robô de WhatsApp ou outro sistema ler o relatório em tempo real (JSON com ranking, baixa produtividade, acertos, gargalos e erros). Período opcional: <span className="mono">&amp;inicio=AAAA-MM-DD&amp;fim=AAAA-MM-DD</span>.</p>
      <pre className="mensagem-corretor">{`GET ${url}\nAuthorization: Bearer ${chave ? (ver ? chave : chave.slice(0, 8) + '…') : '<gere a chave abaixo>'}`}</pre>
      <div className="flex">
        <button className="btn primario" onClick={gerar}>{chave ? 'Gerar chave nova' : 'Gerar chave'}</button>
        {chave && <button className="btn" onClick={() => setVer(!ver)}>{ver ? 'Esconder' : 'Mostrar'} a chave</button>}
        {chave && <span className="mudo">Criada em {formatar(b.config.apiGestao!.criadaEm.slice(0, 10))}</span>}
      </div>
      <p className="mudo mt">Instagram não tem API para mensagens automáticas a pessoas fora de uma conversa iniciada por elas, então o envio em tempo real fica no sino, no WhatsApp do escritório e nesta API.</p>
    </section>
  );
}
