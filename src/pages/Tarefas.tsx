// Atividades: atividades, prazos, audiências, perícias e fluxos num só lugar.
// Abas: visão geral, lista, quadro, calendário, desempenho e configurações (etiquetas).
// Pontos pela complexidade (1, 2, 3, 5, 8) contam para o responsável principal.
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { alterar, Banco, Beneficio, nomeCliente, novoId, Tarefa, TipoTarefa, useBanco } from '../store';
import { diasEntre, hoje, somarDias } from '../lib/datas';
import {
  atrasada, COLUNAS_QUADRO, ColunaQuadro, colunaDoQuadro, contarFiltros, desempenho, envolvidos, filtrarTarefas, infoTipo,
  inicioDoMes, moverNoQuadro, mudarPrazoPara, NOMES_MESES, ordenarParaQuadro, PERIODOS, PeriodoTarefa, ROTULO_SITUACAO, resumoTarefas, rotuloPrazo,
  semanasDoMes, tipoDaTarefa, TIPOS_TAREFA,
} from '../lib/tarefas';
import { ROTEIROS, tarefasDoRoteiro } from '../lib/automacoes';
import { CORES_ETIQUETA } from '../lib/dadosIniciais';
import { Icone } from '../components/icones';
import { AbaTarefa, Avatares, BuscaProcesso, CartaoTarefa, etiquetasDaTarefa, ModalTarefa, novaTarefa } from '../components/TarefaUI';
import { ChipEtiqueta } from '../components/Etiquetas';
import { Campo, cortar, Modal, Paginacao, Segmentos, SoPlano, Stat, TagPlano, Topo, Vazio } from '../components/ui';

type Aba = 'geral' | 'lista' | 'quadro' | 'calendario' | 'desempenho' | 'config';
const ABAS: [Aba, string][] = [['geral', 'Visão geral'], ['lista', 'Lista'], ['quadro', 'Quadro'], ['calendario', 'Calendário'], ['desempenho', 'Desempenho'], ['config', 'Configurações']];

const CHAVE_PESSOA = 'spartacus:tarefas:pessoa';
function lerPessoa(): string {
  try { return localStorage.getItem(CHAVE_PESSOA) ?? 'eu'; } catch { return 'eu'; }
}

/** Texto extra usado na busca: cliente e número do processo. */
const textoDoProcesso = (b: Banco) => {
  const porId = new Map(b.processos.map((p) => [p.id, p]));
  return (t: Tarefa) => {
    const p = t.processoId ? porId.get(t.processoId) : undefined;
    return p ? `${nomeCliente(b, p.clienteId)} ${p.numero} ${p.numero.replace(/\D/g, '')}` : '';
  };
};

/** Páginas próprias no menu (Audiências, Perícias, Fluxos): a mesma tela, já filtrada no tipo. */
const PAGINA_TIPO: Partial<Record<TipoTarefa, { rota: string; subtitulo: string; abaPadrao: Aba }>> = {
  audiencia: { rota: '/audiencias', subtitulo: 'Audiências do escritório: data, hora, local e quem vai. As audiências marcadas nos processos também aparecem no calendário.', abaPadrao: 'calendario' },
  pericia: { rota: '/pericias', subtitulo: 'Perícias médicas e avaliações sociais: data, local e preparo do cliente.', abaPadrao: 'calendario' },
  fluxo: { rota: '/fluxos', subtitulo: 'Passos dos fluxos aplicados aos processos. Use "Aplicar fluxo" para criar todos os passos de um caso de uma vez.', abaPadrao: 'lista' },
};

export default function Tarefas({ tipoFixo }: { tipoFixo?: TipoTarefa } = {}) {
  const b = useBanco();
  const [params, setParams] = useSearchParams();
  const pagina = tipoFixo ? PAGINA_TIPO[tipoFixo] : undefined;
  const abas = tipoFixo ? ABAS.filter(([a]) => a !== 'desempenho' && a !== 'config') : ABAS;
  const abaPadrao: Aba = pagina?.abaPadrao || 'quadro';
  const aba = (abas.some(([a]) => a === params.get('aba')) ? params.get('aba') : abaPadrao) as Aba;
  const irPara = (a: Aba) => setParams(a === abaPadrao ? {} : { aba: a }, { replace: true });

  const [busca, setBusca] = useState('');
  const [pessoa, setPessoa] = useState(lerPessoa);
  const [etiqueta, setEtiqueta] = useState('');
  const [periodo, setPeriodo] = useState<PeriodoTarefa | ''>('');
  const [tipo, setTipo] = useState<TipoTarefa | ''>('');
  const [menuNova, setMenuNova] = useState(false);
  const [fluxo, setFluxo] = useState(false);
  // Link direto da Área de trabalho e da busca: ?tarefa=id abre a atividade; ?nova=1 abre uma nova
  const [aberta, setAberta] = useState<{ t: Partial<Tarefa>; aba: AbaTarefa } | null>(() => {
    const t = b.tarefas.find((x) => x.id === params.get('tarefa'));
    if (t) return { t, aba: 'detalhes' };
    return params.get('nova') === '1' && tipoFixo !== 'fluxo' ? { t: novaTarefa(b, tipoFixo ? { tipo: tipoFixo } : {}), aba: 'detalhes' } : null;
  });

  useEffect(() => { try { localStorage.setItem(CHAVE_PESSOA, pessoa); } catch { /* sem armazenamento */ } }, [pessoa]);

  const h = hoje();
  const extra = useMemo(() => textoDoProcesso(b), [b.processos, b.clientes]);
  // Base: busca, pessoa e etiqueta. Os botões de período e tipo filtram por cima e mostram a contagem da base.
  const base = useMemo(() => filtrarTarefas(b.tarefas, { busca, pessoa, etiqueta, tipo: tipoFixo, usuarioAtualId: b.config.usuarioAtualId }, extra),
    [b.tarefas, busca, pessoa, etiqueta, tipoFixo, b.config.usuarioAtualId, extra]);
  const contagem = useMemo(() => contarFiltros(base, h), [base, h]);
  const lista = useMemo(() => (periodo || tipo ? filtrarTarefas(base, { periodo: periodo || undefined, tipo: tipo || undefined, hoje: h }) : base), [base, periodo, tipo, h]);
  const r = resumoTarefas(lista, h);

  // Alertas do escritório (os números vermelhos da barra)
  const intimacoes = b.intimacoes.filter((i) => i.status === 'nova').length;
  const prazos = b.compromissos.filter((c) => c.status === 'pendente' && c.data <= h).length;
  const audiencias = b.audiencias.filter((a) => a.data >= h && diasEntre(h, a.data) <= 7 && (!a.clienteContatado || !a.testemunhasConfirmadas)).length;

  const abrir = (t: Partial<Tarefa>, a: AbaTarefa = 'detalhes') => setAberta({ t, aba: a });
  const nova = (tp: TipoTarefa, extraT: Partial<Tarefa> = {}) => {
    setMenuNova(false);
    if (tp === 'fluxo') return setFluxo(true);
    abrir(novaTarefa(b, { tipo: tp, pontos: tp === 'audiencia' || tp === 'pericia' ? 3 : 2, ...extraT }));
  };
  const tipoEf = tipoFixo || tipo;
  const infoFixo = tipoFixo ? infoTipo(tipoFixo) : undefined;
  const filtrosAtivos = (etiqueta ? 1 : 0) + (periodo ? 1 : 0) + (tipo ? 1 : 0) + (busca ? 1 : 0);
  const limpar = () => { setBusca(''); setEtiqueta(''); setPeriodo(''); setTipo(''); };

  return (
    <>
      <Topo titulo={infoFixo ? infoFixo.plural : 'Atividades'} subtitulo={pagina?.subtitulo || 'Atividades e prazos da equipe. Arraste os cartões entre colunas ou dias.'}>
        {tipoFixo ? (
          <button className="btn primario" onClick={() => nova(tipoFixo)}>{tipoFixo === 'fluxo' ? '+ Aplicar fluxo' : `+ Nova ${infoFixo!.rotulo.toLowerCase()}`}</button>
        ) : <div className="menu-nova">
          <button className="btn primario" onClick={() => setMenuNova(!menuNova)} aria-expanded={menuNova} aria-haspopup="menu">+ Nova ▾</button>
          {menuNova && (
            <>
              <div className="menu-nova-fundo" onClick={() => setMenuNova(false)} />
              <div className="menu-nova-lista" role="menu">
                {TIPOS_TAREFA.map((x) => (
                  <button key={x.id} role="menuitem" onClick={() => nova(x.id)}>
                    <span className="tipo-icone" style={{ color: x.cor }}><Icone nome={x.icone} tamanho={18} /></span>
                    <span><strong>{x.id === 'fluxo' ? 'Aplicar fluxo' : x.rotulo}</strong><small>{x.dica}</small></span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>}
      </Topo>

      <div className="resumo-chips">
        <span className="chip-resumo" title="Concluídas neste mês"><Icone nome="feito" tamanho={18} /><b className="num">{r.finalizadas}</b> Finalizadas</span>
        <span className="chip-resumo" title="Ainda não concluídas"><Icone nome="relogio" tamanho={18} /><b className="num">{r.pendentes}</b> Pendentes</span>
        <span className="chip-resumo" title="Pontos das tarefas concluídas neste mês"><Icone nome="pontos" tamanho={18} /><b className="num">{r.pontos.toLocaleString('pt-BR')}</b> Pontos</span>
      </div>

      <div className="abas" role="tablist">
        {abas.map(([a, rotulo]) => <button key={a} role="tab" className={aba === a ? 'ativo' : ''} onClick={() => irPara(a)}>{rotulo}</button>)}
      </div>

      {aba !== 'desempenho' && aba !== 'config' && (
        <>
          <div className="barra-atividades">
            <label className="busca-atividades">
              <Icone nome="busca" tamanho={17} />
              <input placeholder="Buscar por título, cliente, processo ou local…" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar" />
              {busca && <button type="button" className="limpar-busca" onClick={() => setBusca('')} aria-label="Limpar busca">✕</button>}
            </label>
            <select value={pessoa} onChange={(e) => setPessoa(e.target.value)} aria-label="Pessoa">
              <option value="eu">Minhas tarefas</option>
              <option value="">Toda a equipe</option>
              {b.usuarios.filter((u) => u.papel !== 'cliente').map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
            </select>
            <select value={etiqueta} onChange={(e) => setEtiqueta(e.target.value)} aria-label="Etiqueta">
              <option value="">Etiqueta</option>
              {(b.config.etiquetasTarefa || []).map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
            </select>
            <span className="separador" />
            <Link to="/controladoria" className="icone-alerta" title="Intimações sem tratar"><Icone nome="caixa" tamanho={20} />{intimacoes > 0 && <span className="bolha num">{intimacoes}</span>}</Link>
            <Link to="/agenda" className="icone-alerta" title="Prazos vencendo hoje ou vencidos"><Icone nome="alvo" tamanho={20} />{prazos > 0 && <span className="bolha num">{prazos}</span>}</Link>
            <Link to="/painel" className="icone-alerta" title="Audiências nos próximos 7 dias sem contato"><Icone nome="martelo" tamanho={20} />{audiencias > 0 && <span className="bolha num">{audiencias}</span>}</Link>
            <button className="icone-alerta" title="Etiquetas e configurações" onClick={() => irPara('config')}><Icone nome="config" tamanho={20} /></button>
          </div>

          <div className="chips-filtro" role="group" aria-label="Filtros rápidos">
            {PERIODOS.map((p) => (
              <button key={p.id} className={`chip-filtro${periodo === p.id ? ' ligado' : ''}${p.id === 'atrasadas' && contagem.periodo.atrasadas ? ' alerta' : ''}`}
                onClick={() => setPeriodo(periodo === p.id ? '' : p.id)} aria-pressed={periodo === p.id}>
                {p.rotulo}<span className="num">{contagem.periodo[p.id]}</span>
              </button>
            ))}
            <span className="chips-divisor" />
            {!tipoFixo && TIPOS_TAREFA.map((x) => {
              const conteudo = <><span style={{ color: x.cor, display: 'inline-flex' }}><Icone nome={x.icone} tamanho={15} /></span>{x.plural}<span className="num">{contagem.tipo[x.id]}</span></>;
              const propria = PAGINA_TIPO[x.id];
              // Audiências, perícias e fluxos têm página própria no menu: o botão leva até ela
              if (propria) return <Link key={x.id} to={propria.rota} className="chip-filtro" title={`Abrir ${x.plural}`}>{conteudo}<span aria-hidden="true">→</span></Link>;
              return (
                <button key={x.id} className={`chip-filtro${tipo === x.id ? ' ligado' : ''}`} onClick={() => setTipo(tipo === x.id ? '' : x.id)} aria-pressed={tipo === x.id}>{conteudo}</button>
              );
            })}
            {filtrosAtivos > 0 && <button className="btn pequeno fantasma" onClick={limpar}>Limpar filtros</button>}
          </div>
          {tipoFixo === 'audiencia' && <AudienciasMarcadas b={b} pessoa={pessoa} />}
          {pessoa === 'eu' && <p className="mudo" style={{ margin: '0 0 10px', fontSize: 13 }}>Mostrando <strong>{tipoFixo ? `suas ${infoFixo!.plural.toLowerCase()}` : 'suas atividades'}</strong>. Escolha <em>Toda a equipe</em> para ver todos.</p>}
        </>
      )}

      {aba === 'geral' && <VisaoGeral b={b} lista={lista} aoAbrir={abrir} />}
      {aba === 'lista' && <ListaTarefas b={b} lista={lista} aoAbrir={abrir} />}
      {aba === 'quadro' && <Quadro b={b} lista={lista} aoAbrir={abrir} />}
      {aba === 'calendario' && (
        <Calendario b={b} lista={lista} pessoa={pessoa} tipo={tipoEf} periodo={periodo} aoAbrir={abrir}
          aoNova={(dia) => nova(tipoEf && tipoEf !== 'fluxo' ? tipoEf : 'atividade', { prazo: dia })} />
      )}
      {aba === 'desempenho' && <Desempenho b={b} />}
      {aba === 'config' && <ConfigTarefas b={b} />}

      {aberta && <ModalTarefa key={aberta.t.id || 'nova'} tarefa={aberta.t} abaInicial={aberta.aba} aoFechar={() => setAberta(null)} />}
      {fluxo && <ModalFluxo b={b} aoFechar={() => setFluxo(false)} />}
    </>
  );
}

// ---------- Audiências marcadas nos processos (cadastro da Agenda) ----------

function AudienciasMarcadas({ b, pessoa }: { b: Banco; pessoa: string }) {
  const h = hoje();
  const eu = b.config.usuarioAtualId;
  const itens = b.audiencias
    .filter((a) => a.data >= h && a.data <= somarDias(h, 30))
    .map((a) => ({ a, p: b.processos.find((x) => x.id === a.processoId) }))
    .filter(({ p }) => pessoa === '' || !p || p.responsavelId === (pessoa === 'eu' ? eu : pessoa))
    .sort((x, y) => (x.a.data + x.a.hora).localeCompare(y.a.data + y.a.hora));
  if (!itens.length) return null;
  return (
    <div className="cartao" style={{ marginBottom: 12 }}>
      <div className="cartao-cab"><h3 style={{ margin: 0 }}>Marcadas nos processos (próximos 30 dias)</h3><Link to="/agenda" className="btn pequeno">Abrir a Agenda</Link></div>
      <ul className="lista mt">
        {itens.slice(0, 8).map(({ a, p }) => (
          <li key={a.id}>
            <span style={{ minWidth: 0 }}>
              {p ? <Link to={`/processos/${p.id}`}>{nomeCliente(b, p.clienteId)}</Link> : 'Processo'}
              <div className="mudo" style={{ fontSize: 12 }}>{a.local || 'Local não informado'}{!a.clienteContatado ? ' · cliente não avisado' : ''}{!a.testemunhasConfirmadas && a.testemunhas.length ? ' · testemunhas a confirmar' : ''}</div>
            </span>
            <span className="num" style={{ whiteSpace: 'nowrap' }}>{rotuloPrazo(a.data, a.hora, h)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- Calendário ----------

interface ItemDia { id: string; titulo: string; hora?: string | null; cor: string; icone: string; tarefa?: Tarefa; link?: string; feito?: boolean }

function Calendario({ b, lista, pessoa, tipo, periodo, aoAbrir, aoNova }: {
  b: Banco; lista: Tarefa[]; pessoa: string; tipo: TipoTarefa | ''; periodo: PeriodoTarefa | ''; aoAbrir: AoAbrir; aoNova: (dia: string) => void;
}) {
  const h = hoje();
  const [mes, setMes] = useState(() => ({ ano: Number(h.slice(0, 4)), mes: Number(h.slice(5, 7)) }));
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const semanas = useMemo(() => semanasDoMes(mes.ano, mes.mes), [mes]);
  const chaveMes = `${mes.ano}-${String(mes.mes).padStart(2, '0')}`;

  // Prazos da agenda e audiências marcadas entram no calendário (só leitura; abrem a Agenda)
  const eu = b.config.usuarioAtualId;
  const daPessoa = (id?: string) => pessoa === '' || (pessoa === 'eu' ? id === eu : id === pessoa);
  const porDia = useMemo(() => {
    const m = new Map<string, ItemDia[]>();
    const por = (d: string, it: ItemDia) => { if (!m.has(d)) m.set(d, []); m.get(d)!.push(it); };
    for (const t of lista) {
      if (!t.prazo) continue;
      const i = infoTipo(tipoDaTarefa(t));
      por(t.prazo, { id: t.id, titulo: t.titulo, hora: t.hora, cor: i.cor, icone: i.icone, tarefa: t, feito: t.coluna === 'concluido' });
    }
    if (!periodo) {
      if (!tipo || tipo === 'prazo') {
        for (const c of b.compromissos) {
          if (c.origem === 'audiencia' || !daPessoa(c.responsavelId)) continue;
          // O prazo gerado pela Controladoria já tem tarefa; não repete
          if (b.tarefas.some((t) => t.prazo === c.data && t.processoId && t.processoId === c.processoId && tipoDaTarefa(t) === 'prazo')) continue;
          por(c.data, { id: `c-${c.id}`, titulo: c.titulo, cor: 'var(--vermelho)', icone: 'alvo', link: '/agenda', feito: c.status === 'concluido' });
        }
      }
      if (!tipo || tipo === 'audiencia') {
        for (const a of b.audiencias) {
          const p = b.processos.find((x) => x.id === a.processoId);
          if (p && !daPessoa(p.responsavelId)) continue;
          por(a.data, { id: `a-${a.id}`, titulo: `Audiência — ${p ? nomeCliente(b, p.clienteId) : 'processo'}`, hora: a.hora, cor: 'var(--primario)', icone: 'martelo', link: '/agenda' });
        }
      }
    }
    for (const its of m.values()) its.sort((x, y) => (x.hora || '99').localeCompare(y.hora || '99') || x.titulo.localeCompare(y.titulo));
    return m;
  }, [lista, b.compromissos, b.audiencias, b.processos, b.tarefas, pessoa, tipo, periodo]);

  const andar = (n: number) => setMes(({ ano, mes: m }) => {
    const x = m - 1 + n;
    return { ano: ano + Math.floor(x / 12), mes: ((x % 12) + 12) % 12 + 1 };
  });
  const soltar = (dia: string) => {
    if (arrastando) alterar((db) => { const t = db.tarefas.find((x) => x.id === arrastando); if (t && t.prazo !== dia) mudarPrazoPara(t, dia, db.config.usuarioAtualId, new Date().toISOString()); });
    setArrastando(null);
    setSobre(null);
  };
  const doMes = [...porDia.entries()].filter(([d]) => d.startsWith(chaveMes)).reduce((n, [, its]) => n + its.length, 0);
  const semPrazo = lista.filter((t) => !t.prazo && t.coluna !== 'concluido').length;

  const Item = ({ it }: { it: ItemDia }) => {
    const conteudo = (
      <>
        <span className="cal-icone" style={{ color: it.cor }}><Icone nome={it.icone} tamanho={13} /></span>
        {it.hora && <span className="num cal-hora">{it.hora}</span>}
        <span className="cal-titulo">{it.titulo}</span>
      </>
    );
    const classe = `cal-item${it.feito ? ' feito' : ''}${it.tarefa && atrasada(it.tarefa, h) ? ' vencida' : ''}`;
    if (it.link) return <Link to={it.link} className={classe} style={{ borderLeftColor: it.cor }} title={`${it.titulo} (abre a Agenda)`}>{conteudo}</Link>;
    return (
      <button type="button" className={classe} style={{ borderLeftColor: it.cor }} title={it.titulo} draggable
        onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setArrastando(it.id); }} onDragEnd={() => { setArrastando(null); setSobre(null); }}
        onClick={(e) => { e.stopPropagation(); aoAbrir(it.tarefa!); }}>
        {conteudo}
      </button>
    );
  };

  const MAX = 3;
  return (
    <div className="cartao calendario">
      <div className="cal-cab">
        <div className="flex" style={{ gap: 6 }}>
          <button className="btn pequeno" onClick={() => andar(-1)} aria-label="Mês anterior">‹</button>
          <button className="btn pequeno" onClick={() => setMes({ ano: Number(h.slice(0, 4)), mes: Number(h.slice(5, 7)) })}>Hoje</button>
          <button className="btn pequeno" onClick={() => andar(1)} aria-label="Próximo mês">›</button>
        </div>
        <h3>{NOMES_MESES[mes.mes - 1]} de {mes.ano}</h3>
        <span className="mudo num" style={{ fontSize: 13 }}>{doMes} no mês{semPrazo ? ` · ${semPrazo} sem prazo` : ''}</span>
      </div>
      <div className="cal-grade" role="grid">
        {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map((d) => <div key={d} className="cal-semana-dia" role="columnheader">{d}</div>)}
        {semanas.flat().map((dia) => {
          const its = porDia.get(dia) || [];
          const expandido = aberto === dia;
          const visiveis = expandido ? its : its.slice(0, MAX);
          const fora = !dia.startsWith(chaveMes);
          return (
            <div key={dia} role="gridcell"
              className={`cal-dia${fora ? ' fora' : ''}${dia === h ? ' hoje' : ''}${sobre === dia ? ' sobre' : ''}${dia < h ? ' passado' : ''}`}
              onDragOver={(e) => { if (!arrastando) return; e.preventDefault(); if (sobre !== dia) setSobre(dia); }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setSobre(null); }}
              onDrop={() => soltar(dia)}>
              <div className="cal-dia-cab">
                <span className="num cal-numero">{Number(dia.slice(8))}</span>
                <button className="cal-mais" onClick={() => aoNova(dia)} title={`Nova atividade em ${dia.split('-').reverse().join('/')}`} aria-label="Nova atividade neste dia">+</button>
              </div>
              {visiveis.map((it) => <Item key={it.id} it={it} />)}
              {its.length > MAX && (
                <button className="cal-ver" onClick={() => setAberto(expandido ? null : dia)}>{expandido ? 'Mostrar menos' : `+${its.length - MAX} mais`}</button>
              )}
            </div>
          );
        })}
      </div>
      <div className="cal-legenda">
        {TIPOS_TAREFA.map((x) => <span key={x.id}><span style={{ color: x.cor, display: 'inline-flex' }}><Icone nome={x.icone} tamanho={14} /></span>{x.plural}</span>)}
        <span className="mudo">Arraste uma atividade para outro dia para mudar o prazo. Prazos da agenda e audiências abrem a Agenda.</span>
      </div>
    </div>
  );
}

// ---------- Aplicar fluxo (roteiro de passos) a um processo ----------

function ModalFluxo({ b, aoFechar }: { b: Banco; aoFechar: () => void }) {
  const [processoId, setProcessoId] = useState<string | null>(null);
  const p = b.processos.find((x) => x.id === processoId);
  const cliente = p ? b.clientes.find((c) => c.id === p.clienteId) : undefined;
  const [escolhido, setEscolhido] = useState<Beneficio | ''>('');
  const roteiro: Beneficio = escolhido || cliente?.beneficio || 'outro';
  const opcoes = { hoje: hoje(), agora: new Date().toISOString(), usuarioId: b.config.usuarioAtualId, nomeCliente: cliente?.nome };
  const novas = p ? tarefasDoRoteiro(p, roteiro, b.tarefas, opcoes) : [];
  const passos = ROTEIROS[roteiro].passos;

  const aplicar = () => {
    if (!p) return;
    alterar((db) => { db.tarefas.push(...tarefasDoRoteiro(p, roteiro, db.tarefas, { ...opcoes, agora: new Date().toISOString() }).map((t) => ({ ...t, tipo: 'fluxo' as const }))); });
    aoFechar();
  };

  return (
    <Modal titulo="Aplicar fluxo a um processo" aoFechar={aoFechar}>
      <p className="mudo" style={{ marginTop: 0 }}>O fluxo cria, de uma vez, as atividades de cada passo do caso, com prazo contado a partir de hoje e para o responsável do processo.</p>
      <Campo rotulo="Processo" grupo><BuscaProcesso b={b} valor={processoId} aoMudar={setProcessoId} /></Campo>
      <Campo rotulo="Fluxo">
        <select value={roteiro} onChange={(e) => setEscolhido(e.target.value as Beneficio)}>
          {(Object.keys(ROTEIROS) as Beneficio[]).map((k) => <option key={k} value={k}>{ROTEIROS[k].nome}{cliente?.beneficio === k ? ' (benefício do cliente)' : ''}</option>)}
        </select>
      </Campo>
      <ol className="passos-fluxo">
        {passos.map((x, n) => <li key={n}><span>{x.titulo}</span><span className="mudo num">+{x.dias} dia(s) · {x.pontos} pt</span></li>)}
      </ol>
      {p && !novas.length && <div className="aviso">Este processo já tem os passos deste fluxo.</div>}
      {p && novas.length > 0 && novas.length < passos.length && <p className="mudo" style={{ fontSize: 13 }}>{passos.length - novas.length} passo(s) já existem neste processo e não serão repetidos.</p>}
      <div className="modal-acoes">
        <button className="btn" onClick={aoFechar}>Cancelar</button>
        <button className="btn primario" onClick={aplicar} disabled={!p || !novas.length}>{p ? `Criar ${novas.length} atividade(s)` : 'Escolha o processo'}</button>
      </div>
    </Modal>
  );
}

type AoAbrir = (t: Partial<Tarefa>, aba?: AbaTarefa) => void;

// ---------- Quadro ----------

const LIMITE_COLUNA = 40;

function Quadro({ b, lista, aoAbrir }: { b: Banco; lista: Tarefa[]; aoAbrir: AoAbrir }) {
  const h = hoje();
  const [arrastando, setArrastando] = useState<string | null>(null);
  const [sobre, setSobre] = useState<ColunaQuadro | null>(null);
  const [todas, setTodas] = useState<Set<ColunaQuadro>>(new Set());

  const porColuna = useMemo(() => {
    const m = new Map<ColunaQuadro, Tarefa[]>(COLUNAS_QUADRO.map((c) => [c.id, []]));
    for (const t of lista) { const c = colunaDoQuadro(t, h); if (c) m.get(c)!.push(t); }
    for (const [c, ts] of m) ts.sort(c === 'concluidas' ? (x, y) => x.titulo.localeCompare(y.titulo) : ordenarParaQuadro);
    return m;
  }, [lista, h]);

  const soltar = (destino: ColunaQuadro) => {
    if (arrastando) alterar((db) => { const t = db.tarefas.find((x) => x.id === arrastando); if (t) moverNoQuadro(t, destino, h, db.config.usuarioAtualId, new Date().toISOString()); });
    setArrastando(null);
    setSobre(null);
  };

  return (
    <div className="quadro">
      {COLUNAS_QUADRO.map((c) => {
        const ts = porColuna.get(c.id)!;
        const visiveis = todas.has(c.id) ? ts : ts.slice(0, LIMITE_COLUNA);
        return (
          <section key={c.id} className={`quadro-col${sobre === c.id ? ' sobre' : ''}`}
            onDragOver={(e) => { e.preventDefault(); if (sobre !== c.id) setSobre(c.id); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setSobre(null); }}
            onDrop={() => soltar(c.id)}>
            <header className="quadro-cab" title={c.dica}>
              <span className="anel" style={{ borderColor: c.cor }} />
              <span>{c.titulo}</span>
              <span className="contagem num">{ts.length}</span>
            </header>
            <div className="quadro-corpo">
              {visiveis.map((t) => <CartaoTarefa key={t.id} b={b} t={t} aoAbrir={(a) => aoAbrir(t, a)} aoArrastar={() => setArrastando(t.id)} />)}
              {!ts.length && <div className="quadro-vazio">{c.id === 'hoje' ? 'Nada para hoje.' : c.id === 'fazendo' ? 'Arraste para cá o que está fazendo.' : 'Nenhuma tarefa.'}</div>}
              {ts.length > visiveis.length && (
                <button className="btn pequeno" onClick={() => setTodas(new Set([...todas, c.id]))}>Mostrar mais {ts.length - visiveis.length}</button>
              )}
            </div>
          </section>
        );
      })}
    </div>
  );
}

// ---------- Lista ----------

function ListaTarefas({ b, lista, aoAbrir }: { b: Banco; lista: Tarefa[]; aoAbrir: AoAbrir }) {
  const h = hoje();
  const [situacao, setSituacao] = useState<'pendentes' | 'concluidas' | 'todas'>('pendentes');
  const [pagina, setPagina] = useState(1);
  const [porPagina, setPorPagina] = useState(25);
  const itens = lista
    .filter((t) => situacao === 'todas' || (situacao === 'concluidas' ? t.coluna === 'concluido' : t.coluna !== 'concluido'))
    .sort(situacao === 'concluidas' ? (x, y) => (y.concluidaEm || '').localeCompare(x.concluidaEm || '') : ordenarParaQuadro);
  const inicio = (Math.min(pagina, Math.max(1, Math.ceil(itens.length / porPagina))) - 1) * porPagina;
  const visiveis = itens.slice(inicio, inicio + porPagina);

  return (
    <div className="cartao">
      <div className="cartao-cab">
        <Segmentos valor={situacao} aoMudar={(v) => { setSituacao(v); setPagina(1); }} opcoes={[['pendentes', 'Pendentes'], ['concluidas', 'Concluídas'], ['todas', 'Todas']]} />
        <span className="mudo num">{itens.length} tarefa(s)</span>
      </div>
      <div className="tabela-wrap mt">
        {!itens.length ? <Vazio>Nenhuma tarefa.</Vazio> : (
          <table>
            <thead><tr><th>Tarefa</th><th>Processo</th><th>Pessoas</th><th>Prazo</th><th>Situação</th><th style={{ textAlign: 'right' }}>Pontos</th></tr></thead>
            <tbody>
              {visiveis.map((t) => {
                const p = t.processoId ? b.processos.find((x) => x.id === t.processoId) : undefined;
                return (
                  <tr key={t.id} className="clicavel" onClick={() => aoAbrir(t)}>
                    <td style={{ minWidth: 220 }}>
                      <strong style={{ color: 'var(--texto-forte)' }}>{t.titulo}</strong>
                      {etiquetasDaTarefa(b, t).length > 0 && <div className="flex" style={{ gap: 4, marginTop: 4 }}>{etiquetasDaTarefa(b, t).map((e) => <ChipEtiqueta key={e.id} e={e} />)}</div>}
                    </td>
                    <td>{p ? <>{cortar(nomeCliente(b, p.clienteId), 40)}<div className="mono mudo" style={{ fontSize: 12 }}>{p.numero}</div></> : <span className="mudo">—</span>}</td>
                    <td><Avatares b={b} ids={envolvidos(t)} /></td>
                    <td className="num" style={{ whiteSpace: 'nowrap', color: atrasada(t, h) ? 'var(--vermelho)' : undefined }}>{t.prazo ? rotuloPrazo(t.prazo, t.hora, h) : '—'}</td>
                    <td><span className={`etiqueta ${t.coluna === 'concluido' ? 'verde' : t.coluna === 'afazer' ? '' : 'ambar'}`}>{ROTULO_SITUACAO[t.coluna]}</span></td>
                    <td className="num" style={{ textAlign: 'right' }}><span className="pontos">{t.pontos}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
      <Paginacao total={itens.length} pagina={pagina} porPagina={porPagina} aoMudarPagina={setPagina} aoMudarPorPagina={setPorPagina} nome="tarefas" />
    </div>
  );
}

// ---------- Visão geral ----------

function VisaoGeral({ b, lista, aoAbrir }: { b: Banco; lista: Tarefa[]; aoAbrir: AoAbrir }) {
  const h = hoje();
  const r = resumoTarefas(lista, h);
  const proximos = lista.filter((t) => t.coluna !== 'concluido' && t.prazo && t.prazo > h && t.prazo <= somarDias(h, 7)).length;
  const atrasadas = lista.filter((t) => atrasada(t, h)).sort(ordenarParaQuadro);
  const paraHoje = lista.filter((t) => t.coluna !== 'concluido' && t.prazo === h).sort(ordenarParaQuadro);
  const equipe = desempenho(b.tarefas, b.usuarios.filter((u) => u.papel !== 'cliente'), inicioDoMes(h), h);

  const ListaCurta = ({ itens, vazio }: { itens: Tarefa[]; vazio: string }) =>
    itens.length === 0 ? <Vazio>{vazio}</Vazio> : (
      <ul className="lista">
        {itens.slice(0, 10).map((t) => (
          <li key={t.id} className="clicavel" style={{ cursor: 'pointer' }} onClick={() => aoAbrir(t)}>
            <span style={{ minWidth: 0 }}>{t.titulo}<div className="mudo" style={{ fontSize: 12 }}>{t.processoId ? nomeCliente(b, b.processos.find((p) => p.id === t.processoId)?.clienteId) : 'Sem processo'}</div></span>
            <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Avatares b={b} ids={envolvidos(t)} max={2} /><span className="num" style={{ color: atrasada(t, h) ? 'var(--vermelho)' : undefined, whiteSpace: 'nowrap' }}>{t.prazo ? rotuloPrazo(t.prazo, t.hora, h) : ''}</span></span>
          </li>
        ))}
      </ul>
    );

  return (
    <>
      <div className="grade g4 manter">
        <Stat rotulo="Atrasadas" valor={r.atrasadas} alerta={r.atrasadas > 0} />
        <Stat rotulo="Para hoje" valor={r.hoje} />
        <Stat rotulo="Próximos 7 dias" valor={proximos} />
        <Stat rotulo="Fazendo" valor={r.fazendo} detalhe="em andamento ou revisão" />
      </div>
      <div className="grade g2 secao">
        <div className="cartao"><h3>Atrasadas</h3><ListaCurta itens={atrasadas} vazio="Nenhuma tarefa atrasada." /></div>
        <div className="cartao"><h3>Para hoje</h3><ListaCurta itens={paraHoje} vazio="Nada com prazo hoje." /></div>
      </div>
      <div className="cartao secao tabela-wrap">
        <h3>Equipe neste mês</h3>
        <table>
          <thead><tr><th>Pessoa</th><th style={{ textAlign: 'right' }}>Em aberto</th><th style={{ textAlign: 'right' }}>Atrasadas</th><th style={{ textAlign: 'right' }}>Pontos em aberto</th><th style={{ textAlign: 'right' }}>Concluídas</th><th style={{ textAlign: 'right' }}>Pontos feitos</th></tr></thead>
          <tbody>
            {equipe.map((l) => (
              <tr key={l.u.id}>
                <td><span className="flex" style={{ gap: 8 }}><Avatares b={b} ids={[l.u.id]} max={1} />{l.u.nome}</span></td>
                <td className="num" style={{ textAlign: 'right' }}>{l.abertas}</td>
                <td className="num" style={{ textAlign: 'right', color: l.atrasadas ? 'var(--vermelho)' : undefined }}>{l.atrasadas}</td>
                <td className="num" style={{ textAlign: 'right' }}>{l.pontosAbertos}</td>
                <td className="num" style={{ textAlign: 'right' }}>{l.concluidas}</td>
                <td className="num" style={{ textAlign: 'right' }}><strong>{l.pontos}</strong></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

// ---------- Desempenho ----------

function Desempenho({ b }: { b: Banco }) {
  const h = hoje();
  const [periodo, setPeriodo] = useState<'7' | '30' | 'mes'>('mes');
  const desde = periodo === 'mes' ? inicioDoMes(h) : somarDias(h, -(Number(periodo) - 1));
  const linhas = desempenho(b.tarefas, b.usuarios.filter((u) => u.papel !== 'cliente'), desde, h);
  const producao = (id: string) => b.registros.filter((r) => r.usuarioId === id && r.data >= desde && r.data <= h).length;
  const max = Math.max(1, ...linhas.map((l) => l.pontos));
  return (
    <div className="cartao">
      <div className="cartao-cab">
        <h3>Placar de produtividade <TagPlano recurso="painelAvancado" /></h3>
        <Segmentos valor={periodo} aoMudar={setPeriodo} opcoes={[['7', '7 dias'], ['30', '30 dias'], ['mes', 'Este mês']]} />
      </div>
      <SoPlano recurso="painelAvancado">
        <div className="tabela-wrap mt">
          <table>
            <thead><tr><th>#</th><th>Pessoa</th><th style={{ width: '28%' }}>Pontos</th><th style={{ textAlign: 'right' }}>Concluídas</th><th style={{ textAlign: 'right' }}>No prazo</th><th style={{ textAlign: 'right' }}>Em aberto</th><th style={{ textAlign: 'right' }}>Atrasadas</th><th style={{ textAlign: 'right' }}>Produção registrada</th></tr></thead>
            <tbody>
              {linhas.map((l, i) => (
                <tr key={l.u.id}>
                  <td className="num">{i + 1}</td>
                  <td><span className="flex" style={{ gap: 8 }}><Avatares b={b} ids={[l.u.id]} max={1} />{l.u.nome}</span></td>
                  <td><div className="flex" style={{ gap: 8 }}><strong className="num" style={{ minWidth: 28 }}>{l.pontos}</strong><div className="barra" style={{ flex: 1 }}><span style={{ width: `${(l.pontos / max) * 100}%` }} /></div></div></td>
                  <td className="num" style={{ textAlign: 'right' }}>{l.concluidas}</td>
                  <td className="num" style={{ textAlign: 'right' }}>{l.noPrazo === null ? '—' : `${l.noPrazo}%`}</td>
                  <td className="num" style={{ textAlign: 'right' }}>{l.abertas} <span className="mudo">({l.pontosAbertos} pts)</span></td>
                  <td className="num" style={{ textAlign: 'right', color: l.atrasadas ? 'var(--vermelho)' : undefined }}>{l.atrasadas}</td>
                  <td className="num" style={{ textAlign: 'right' }}>{producao(l.u.id)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mudo" style={{ margin: '10px 0 0', fontSize: 12 }}>Pontos e tarefas contam para o responsável principal. “No prazo” = concluídas até a data do prazo. “Produção registrada” vem do botão Registrar movimentação do Painel.</p>
      </SoPlano>
    </div>
  );
}

// ---------- Configurações ----------

function ConfigTarefas({ b }: { b: Banco }) {
  const etiquetas = b.config.etiquetasTarefa || [];
  const [nova, setNova] = useState({ nome: '', cor: CORES_ETIQUETA[0] });
  const usos = (id: string) => b.tarefas.filter((t) => (t.etiquetas || []).includes(id)).length;
  const mudar = (id: string, m: { nome?: string; cor?: string }) =>
    alterar((db) => { const e = (db.config.etiquetasTarefa || []).find((x) => x.id === id); if (e) Object.assign(e, m); });
  const excluir = (id: string) => {
    const n = usos(id);
    if (n && !confirm(`A etiqueta está em ${n} tarefa(s). Excluir mesmo assim?`)) return;
    alterar((db) => {
      db.config.etiquetasTarefa = (db.config.etiquetasTarefa || []).filter((x) => x.id !== id);
      for (const t of db.tarefas) if (t.etiquetas?.includes(id)) t.etiquetas = t.etiquetas.filter((x) => x !== id);
    });
  };
  const criar = () => {
    const nome = nova.nome.trim().toUpperCase();
    if (!nome) return;
    alterar((db) => { db.config.etiquetasTarefa = [...(db.config.etiquetasTarefa || []), { id: novoId(), nome, cor: nova.cor }]; });
    setNova({ nome: '', cor: nova.cor });
  };

  return (
    <div className="grade g2">
      <div className="cartao">
        <h3>Etiquetas das tarefas</h3>
        <p className="mudo" style={{ marginTop: 0 }}>Aparecem como barrinhas coloridas no topo do cartão e servem de filtro.</p>
        <ul className="lista">
          {etiquetas.map((e) => (
            <li key={e.id}>
              <span className="flex" style={{ flex: 1 }}>
                <input type="color" value={e.cor} onChange={(ev) => mudar(e.id, { cor: ev.target.value })} style={{ width: 40, minHeight: 30, padding: 2 }} aria-label={`Cor de ${e.nome}`} />
                <input defaultValue={e.nome} onBlur={(ev) => { const n = ev.target.value.trim().toUpperCase(); if (n && n !== e.nome) mudar(e.id, { nome: n }); }} style={{ flex: 1, minWidth: 120 }} aria-label="Nome da etiqueta" />
                <span className="mudo num" style={{ fontSize: 12 }}>{usos(e.id)} tarefa(s)</span>
              </span>
              <button className="btn pequeno perigo" onClick={() => excluir(e.id)} aria-label={`Excluir ${e.nome}`}>✕</button>
            </li>
          ))}
        </ul>
        <div className="flex mt">
          <input type="color" value={nova.cor} onChange={(e) => setNova({ ...nova, cor: e.target.value })} style={{ width: 40, minHeight: 34, padding: 2 }} aria-label="Cor" />
          <input placeholder="Nova etiqueta" value={nova.nome} onChange={(e) => setNova({ ...nova, nome: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && criar()} style={{ flex: 1 }} />
          <button className="btn" onClick={criar}>Adicionar</button>
        </div>
      </div>
      <div className="cartao">
        <h3>Como o quadro organiza</h3>
        <ul className="lista">
          {COLUNAS_QUADRO.map((c) => <li key={c.id}><span className="flex" style={{ gap: 8 }}><span className="anel" style={{ borderColor: c.cor }} /><strong>{c.titulo}</strong></span><span className="mudo" style={{ textAlign: 'right' }}>{c.dica}</span></li>)}
        </ul>
        <p className="mudo" style={{ marginBottom: 0, fontSize: 13 }}>
          Arrastar para <strong>Hoje</strong> põe o prazo em hoje; para <strong>Próximos dias</strong>, amanhã; para <strong>Todas</strong>, tira o prazo se ele estiver nos próximos 7 dias.
          Toda mudança fica no histórico da tarefa. Ao gerar um prazo na Controladoria, a tarefa é criada para o responsável.
        </p>
      </div>
    </div>
  );
}
