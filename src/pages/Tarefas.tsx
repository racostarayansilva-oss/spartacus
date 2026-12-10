// Central de atividades: atividades, prazos, audiências, perícias e fluxos.
// Indicadores no topo (que também filtram), filtros na coluna da esquerda e quatro visões: Quadro, Lista, Agenda e Resumo.
// Audiências, Perícias e Fluxos têm página própria no menu: a mesma central, já filtrada no tipo (tipoFixo).
// Pontos pela complexidade (1, 2, 3, 5, 8) contam para o responsável principal.
import { CSSProperties, ReactNode, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { alterar, Banco, Beneficio, nomeCliente, nomeUsuario, novoId, Tarefa, TipoTarefa, useBanco } from '../store';
import { diasEntre, hoje, somarDias } from '../lib/datas';
import {
  atrasada, COLUNAS_QUADRO, ColunaQuadro, colunaDoQuadro, contarFiltros, desempenho, envolvidos, filtrarTarefas, GRUPOS_PRAZO, GrupoPrazo,
  grupoDoPrazo, infoTipo, inicioDoMes, MESES_CURTOS, moverNoQuadro, mudarPrazoPara, NOMES_MESES, ordenarParaQuadro, PERIODOS, PeriodoTarefa,
  ROTULO_SITUACAO, resumoTarefas, rotuloPrazo, semanasDoMes, tipoDaTarefa, TIPOS_TAREFA,
} from '../lib/tarefas';
import { ROTEIROS, tarefasDoRoteiro } from '../lib/automacoes';
import { CORES_ETIQUETA } from '../lib/dadosIniciais';
import { Icone } from '../components/icones';
import { AbaTarefa, Avatares, BuscaProcesso, CartaoTarefa, etiquetasDaTarefa, ModalTarefa, novaTarefa } from '../components/TarefaUI';
import { Campo, cortar, Modal, Segmentos, SoPlano, TagPlano, Topo, useSinalNaUrl, Vazio } from '../components/ui';

type Visao = 'quadro' | 'lista' | 'calendario' | 'geral' | 'desempenho' | 'config';
const VISOES: { id: Visao; rotulo: string; icone: string }[] = [
  { id: 'quadro', rotulo: 'Quadro', icone: 'tarefas' },
  { id: 'lista', rotulo: 'Lista', icone: 'lista' },
  { id: 'calendario', rotulo: 'Agenda', icone: 'calendario' },
  { id: 'geral', rotulo: 'Resumo', icone: 'painel' },
];
const TODAS_VISOES: Visao[] = ['quadro', 'lista', 'calendario', 'geral', 'desempenho', 'config'];

/** Páginas próprias no menu (Audiências, Perícias, Fluxos): a mesma central, já filtrada no tipo. */
const PAGINA_TIPO: Partial<Record<TipoTarefa, { subtitulo: string; visaoPadrao: Visao }>> = {
  audiencia: { subtitulo: 'Data, hora, local e quem vai. As audiências marcadas nos processos também aparecem na agenda.', visaoPadrao: 'calendario' },
  pericia: { subtitulo: 'Perícias médicas e avaliações sociais: data, local e preparo do cliente.', visaoPadrao: 'calendario' },
  fluxo: { subtitulo: 'Passos dos fluxos aplicados aos processos. "Aplicar fluxo" cria todos os passos de um caso de uma vez.', visaoPadrao: 'lista' },
};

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

const corDoTipo = (t: Tarefa) => ({ '--tipo': infoTipo(tipoDaTarefa(t)).cor }) as CSSProperties;

export default function Tarefas({ tipoFixo }: { tipoFixo?: TipoTarefa } = {}) {
  const b = useBanco();
  const [params, setParams] = useSearchParams();
  const pagina = tipoFixo ? PAGINA_TIPO[tipoFixo] : undefined;
  const visaoPadrao: Visao = pagina?.visaoPadrao || 'quadro';
  const pedida = params.get('aba') as Visao | null;
  const visao: Visao = pedida && TODAS_VISOES.includes(pedida) && !(tipoFixo && (pedida === 'desempenho' || pedida === 'config')) ? pedida : visaoPadrao;
  const irPara = (v: Visao) => setParams(v === visaoPadrao ? {} : { aba: v }, { replace: true });

  const [busca, setBusca] = useState('');
  const [pessoa, setPessoa] = useState(lerPessoa);
  const [etiqueta, setEtiqueta] = useState('');
  const [periodo, setPeriodo] = useState<PeriodoTarefa | ''>('');
  const [tipo, setTipo] = useState<TipoTarefa | ''>('');
  const [menuNova, setMenuNova] = useState(false);
  const [fluxo, setFluxo] = useState(false);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  // Link direto da Área de trabalho e da busca: ?tarefa=id abre a atividade; ?nova=1 abre uma nova
  // (também quando a pessoa já está nesta página; o parâmetro sai da URL ao abrir)
  const [aberta, setAberta] = useState<{ t: Partial<Tarefa>; aba: AbaTarefa } | null>(null);
  useSinalNaUrl('tarefa', (id) => { const t = b.tarefas.find((x) => x.id === id); if (t) setAberta({ t, aba: 'detalhes' }); });
  useSinalNaUrl('nova', (v) => { if (v === '1' && tipoFixo !== 'fluxo') setAberta({ t: novaTarefa(b, tipoFixo ? { tipo: tipoFixo } : {}), aba: 'detalhes' }); });

  useEffect(() => { try { localStorage.setItem(CHAVE_PESSOA, pessoa); } catch { /* sem armazenamento */ } }, [pessoa]);

  const h = hoje();
  const extra = useMemo(() => textoDoProcesso(b), [b.processos, b.clientes]);
  // Base: busca, pessoa, etiqueta (e o tipo da página). Indicadores e tipos contam sobre a base e filtram por cima dela.
  const base = useMemo(() => filtrarTarefas(b.tarefas, { busca, pessoa, etiqueta, tipo: tipoFixo, usuarioAtualId: b.config.usuarioAtualId }, extra),
    [b.tarefas, busca, pessoa, etiqueta, tipoFixo, b.config.usuarioAtualId, extra]);
  const contagem = useMemo(() => contarFiltros(base, h), [base, h]);
  const lista = useMemo(() => (periodo || tipo ? filtrarTarefas(base, { periodo: periodo || undefined, tipo: tipo || undefined, hoje: h }) : base), [base, periodo, tipo, h]);
  const r = resumoTarefas(base, h);
  const pontosAbertos = base.filter((t) => t.coluna !== 'concluido').reduce((s, t) => s + t.pontos, 0);

  const tipoEf = tipoFixo || tipo;
  const infoFixo = tipoFixo ? infoTipo(tipoFixo) : undefined;
  const abrir = (t: Partial<Tarefa>, a: AbaTarefa = 'detalhes') => setAberta({ t, aba: a });
  const nova = (tp: TipoTarefa, extraT: Partial<Tarefa> = {}) => {
    setMenuNova(false);
    if (tp === 'fluxo') return setFluxo(true);
    abrir(novaTarefa(b, { tipo: tp, pontos: tp === 'audiencia' || tp === 'pericia' ? 3 : 2, ...extraT }));
  };
  const filtrosAtivos = (busca ? 1 : 0) + (etiqueta ? 1 : 0) + (periodo ? 1 : 0) + (tipo ? 1 : 0) + (pessoa !== 'eu' ? 1 : 0);
  const limpar = () => { setBusca(''); setEtiqueta(''); setPeriodo(''); setTipo(''); setPessoa('eu'); };
  const comFiltros = visao !== 'desempenho' && visao !== 'config';

  return (
    <div className="central">
      <Topo titulo={infoFixo ? infoFixo.plural : 'Atividades'} subtitulo={pagina?.subtitulo || 'Tudo o que a equipe tem para fazer, com prazo e responsável.'}>
        {!tipoFixo && (
          <>
            <button className={`icone-alerta${visao === 'desempenho' ? ' ligado' : ''}`} title="Desempenho da equipe" aria-label="Desempenho da equipe" onClick={() => irPara('desempenho')}><Icone nome="pontos" tamanho={20} /></button>
            <button className={`icone-alerta${visao === 'config' ? ' ligado' : ''}`} title="Etiquetas e configurações" aria-label="Etiquetas e configurações" onClick={() => irPara('config')}><Icone nome="config" tamanho={20} /></button>
          </>
        )}
        {tipoFixo ? (
          <button className="btn primario" onClick={() => nova(tipoFixo)}>{tipoFixo === 'fluxo' ? '+ Aplicar fluxo' : `+ Nova ${infoFixo!.rotulo.toLowerCase()}`}</button>
        ) : (
          <div className="menu-nova">
            <button className="btn primario" onClick={() => setMenuNova(!menuNova)} aria-expanded={menuNova} aria-haspopup="menu">+ Nova ▾</button>
            {menuNova && (
              <>
                <div className="menu-nova-fundo" onClick={() => setMenuNova(false)} />
                <div className="menu-nova-lista" role="menu">
                  {TIPOS_TAREFA.map((x) => (
                    <button key={x.id} role="menuitem" onClick={() => nova(x.id)} style={{ '--tipo': x.cor } as CSSProperties}>
                      <span className="tipo-marca"><Icone nome={x.icone} tamanho={18} /></span>
                      <span><strong>{x.id === 'fluxo' ? 'Aplicar fluxo' : x.rotulo}</strong><small>{x.dica}</small></span>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </Topo>

      {comFiltros && (
        <div className="indicadores" role="group" aria-label="Filtrar pelo prazo">
          {PERIODOS.map((p) => {
            const n = contagem.periodo[p.id];
            const alerta = p.id === 'atrasadas' && n > 0;
            return (
              <button key={p.id} className={`indicador${periodo === p.id ? ' ligado' : ''}${alerta ? ' alerta' : ''}`} onClick={() => setPeriodo(periodo === p.id ? '' : p.id)} aria-pressed={periodo === p.id}>
                <span className="indicador-rotulo">
                  {alerta && <Icone nome="sino" tamanho={14} />}{p.rotulo}
                </span>
                <span className="indicador-valor num">{n}</span>
                <span className="indicador-detalhe">{periodo === p.id ? 'filtrando · clique para tirar' : 'pendente(s)'}</span>
              </button>
            );
          })}
          <div className="indicador fixo">
            <span className="indicador-rotulo">Pontos do mês</span>
            <span className="indicador-valor num">{r.pontos}</span>
            <span className="medidor" aria-hidden="true"><span style={{ width: `${(r.pontos / Math.max(1, r.pontos + pontosAbertos)) * 100}%` }} /></span>
            <span className="indicador-detalhe num">{r.finalizadas} concluída(s) · {pontosAbertos} pts em aberto</span>
          </div>
        </div>
      )}

      <div className={comFiltros ? 'central-corpo' : ''}>
        {comFiltros && (
          <aside className={`central-filtros${filtrosAbertos ? ' aberto' : ''}`} aria-label="Filtros">
            <button className="central-filtros-botao" onClick={() => setFiltrosAbertos(!filtrosAbertos)} aria-expanded={filtrosAbertos}>
              <Icone nome="filtro" tamanho={16} />Filtros{filtrosAbertos ? '' : filtrosAtivos ? ` (${filtrosAtivos})` : ''}
            </button>
            <div className="central-filtros-corpo">
              <label className="filtro-busca">
                <Icone nome="busca" tamanho={16} />
                <input placeholder="Buscar atividade…" title="Título, cliente, nº do processo ou local" value={busca} onChange={(e) => setBusca(e.target.value)} aria-label="Buscar" />
                {busca && <button type="button" onClick={() => setBusca('')} aria-label="Limpar busca">✕</button>}
              </label>

              <Grupo titulo="Pessoas">
                <Opcao ligado={pessoa === 'eu'} aoClicar={() => setPessoa('eu')}>Minhas</Opcao>
                <Opcao ligado={pessoa === ''} aoClicar={() => setPessoa('')}>Toda a equipe</Opcao>
                {b.usuarios.filter((u) => u.papel !== 'cliente').map((u) => (
                  <Opcao key={u.id} ligado={pessoa === u.id} aoClicar={() => setPessoa(u.id)}><Avatares b={b} ids={[u.id]} max={1} />{cortar(u.nome, 22)}</Opcao>
                ))}
              </Grupo>

              {!tipoFixo && (
                <Grupo titulo="Tipos">
                  {TIPOS_TAREFA.map((x) => (
                    <Opcao key={x.id} ligado={tipo === x.id} aoClicar={() => setTipo(tipo === x.id ? '' : x.id)} estilo={{ '--tipo': x.cor } as CSSProperties}
                      fim={<span className="num">{contagem.tipo[x.id]}</span>}>
                      <span className="tipo-marca"><Icone nome={x.icone} tamanho={15} /></span>{x.plural}
                    </Opcao>
                  ))}
                </Grupo>
              )}

              {(b.config.etiquetasTarefa || []).length > 0 && (
                <Grupo titulo="Etiquetas" acao={!tipoFixo ? <button className="link-pequeno" onClick={() => irPara('config')}>Editar</button> : undefined}>
                  {(b.config.etiquetasTarefa || []).map((e) => (
                    <Opcao key={e.id} ligado={etiqueta === e.id} aoClicar={() => setEtiqueta(etiqueta === e.id ? '' : e.id)}>
                      <span className="etiqueta-quadrado" style={{ background: e.cor }} />{e.nome}
                    </Opcao>
                  ))}
                </Grupo>
              )}

              {filtrosAtivos > 0 && <button className="btn pequeno" onClick={limpar} style={{ width: '100%' }}>Limpar filtros</button>}

              <Pendencias b={b} />
            </div>
          </aside>
        )}

        <section className="central-visao">
          {comFiltros && (
            <div className="central-barra">
              <div className="visoes" role="tablist" aria-label="Visão">
                {VISOES.map((v) => (
                  <button key={v.id} role="tab" aria-selected={visao === v.id} className={visao === v.id ? 'ligado' : ''} onClick={() => irPara(v.id)}>
                    <Icone nome={v.icone} tamanho={16} />{v.rotulo}
                  </button>
                ))}
              </div>
              <span className="mudo num central-total">
                {lista.length} {lista.length === 1 ? 'item' : 'itens'}{pessoa === 'eu' ? ' seus' : ''}{filtrosAtivos ? ' com filtro' : ''}
              </span>
            </div>
          )}
          {tipoFixo === 'audiencia' && comFiltros && <AudienciasMarcadas b={b} pessoa={pessoa} />}

          {visao === 'geral' && <Resumo b={b} lista={lista} aoAbrir={abrir} />}
          {visao === 'lista' && <ListaPorPrazo b={b} lista={lista} aoAbrir={abrir} />}
          {visao === 'quadro' && <Quadro b={b} lista={lista} aoAbrir={abrir} />}
          {visao === 'calendario' && (
            <Calendario b={b} lista={lista} pessoa={pessoa} tipo={tipoEf} periodo={periodo} aoAbrir={abrir}
              aoNova={(dia) => nova(tipoEf && tipoEf !== 'fluxo' ? tipoEf : 'atividade', { prazo: dia })} />
          )}
          {visao === 'desempenho' && <><Voltar aoVoltar={() => irPara('quadro')} /><Desempenho b={b} /></>}
          {visao === 'config' && <><Voltar aoVoltar={() => irPara('quadro')} /><ConfigTarefas b={b} /></>}
        </section>
      </div>

      {aberta && <ModalTarefa key={aberta.t.id || 'nova'} tarefa={aberta.t} abaInicial={aberta.aba} aoFechar={() => setAberta(null)} />}
      {fluxo && <ModalFluxo b={b} aoFechar={() => setFluxo(false)} />}
    </div>
  );
}

type AoAbrir = (t: Partial<Tarefa>, aba?: AbaTarefa) => void;

// ---------- Peças da coluna de filtros ----------

function Grupo({ titulo, acao, children }: { titulo: string; acao?: ReactNode; children: ReactNode }) {
  return (
    <div className="filtro-grupo" role="group" aria-label={titulo}>
      <div className="filtro-grupo-cab"><span>{titulo}</span>{acao}</div>
      {children}
    </div>
  );
}

function Opcao({ ligado, aoClicar, children, fim, estilo }: { ligado: boolean; aoClicar: () => void; children: ReactNode; fim?: ReactNode; estilo?: CSSProperties }) {
  return (
    <button className={`filtro-opcao${ligado ? ' ligado' : ''}`} onClick={aoClicar} aria-pressed={ligado} style={estilo}>
      <span className="filtro-opcao-nome">{children}</span>{fim}
    </button>
  );
}

/** Alertas do escritório: intimações sem tratar, prazos da agenda vencendo e audiências sem contato. */
function Pendencias({ b }: { b: Banco }) {
  const h = hoje();
  const intimacoes = b.intimacoes.filter((i) => i.status === 'nova').length;
  const prazos = b.compromissos.filter((c) => c.status === 'pendente' && c.data <= h).length;
  const audiencias = b.audiencias.filter((a) => a.data >= h && diasEntre(h, a.data) <= 7 && (!a.clienteContatado || !a.testemunhasConfirmadas)).length;
  const itens: [string, string, string, number][] = [
    ['/controladoria', 'caixa', 'Intimações novas', intimacoes],
    ['/agenda', 'alvo', 'Prazos vencendo', prazos],
    ['/audiencias', 'martelo', 'Audiências sem contato', audiencias],
  ];
  return (
    <div className="filtro-grupo">
      <div className="filtro-grupo-cab"><span>Do escritório</span></div>
      {itens.map(([to, icone, rotulo, n]) => (
        <Link key={to} to={to} className={`filtro-opcao${n ? ' pendente' : ''}`}>
          <span className="filtro-opcao-nome"><Icone nome={icone} tamanho={15} />{rotulo}</span><span className="num">{n}</span>
        </Link>
      ))}
    </div>
  );
}

const Voltar = ({ aoVoltar }: { aoVoltar: () => void }) => (
  <button className="btn fantasma pequeno voltar" onClick={aoVoltar} style={{ marginBottom: 12 }}><Icone nome="seta-esq" tamanho={14} />Voltar às atividades</button>
);

// ---------- Bloco de data (dia grande, mês e hora) ----------

function DataBloco({ t }: { t: Tarefa }) {
  const h = hoje();
  if (!t.prazo) return <span className="data-bloco vazio" title="Sem prazo">—</span>;
  const vencida = atrasada(t, h);
  return (
    <span className={`data-bloco${vencida ? ' vencida' : ''}${t.prazo === h ? ' hoje' : ''}`} title={rotuloPrazo(t.prazo, t.hora, h)}>
      <b className="num">{Number(t.prazo.slice(8, 10))}</b>
      <small>{MESES_CURTOS[Number(t.prazo.slice(5, 7)) - 1]}{t.hora ? ` ${t.hora}` : ''}</small>
    </span>
  );
}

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
    <div className="raias">
      {COLUNAS_QUADRO.map((c) => {
        const ts = porColuna.get(c.id)!;
        const visiveis = todas.has(c.id) ? ts : ts.slice(0, LIMITE_COLUNA);
        return (
          <section key={c.id} className={`raia${sobre === c.id ? ' sobre' : ''}`}
            onDragOver={(e) => { e.preventDefault(); if (sobre !== c.id) setSobre(c.id); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setSobre(null); }}
            onDrop={() => soltar(c.id)} aria-label={c.titulo}>
            <header className="raia-cab" title={c.dica}>
              <span className="raia-num num">{ts.length}</span>
              <span className="raia-titulo">{c.titulo}</span>
            </header>
            <div className="raia-corpo">
              {visiveis.map((t) => <CartaoTarefa key={t.id} b={b} t={t} aoAbrir={(a) => aoAbrir(t, a)} aoArrastar={() => setArrastando(t.id)} />)}
              {!ts.length && <div className="raia-vazia">{c.id === 'hoje' ? 'Nada para hoje.' : c.id === 'fazendo' ? 'Arraste para cá o que está fazendo.' : 'Nada aqui.'}</div>}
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

// ---------- Lista por prazo ----------

const POR_GRUPO = 25;

function LinhaAtividade({ b, t, aoAbrir }: { b: Banco; t: Tarefa; aoAbrir: AoAbrir }) {
  const p = t.processoId ? b.processos.find((x) => x.id === t.processoId) : undefined;
  const info = infoTipo(tipoDaTarefa(t));
  const etiquetas = etiquetasDaTarefa(b, t);
  return (
    <li>
      <button className={`linha-atividade${t.coluna === 'concluido' ? ' feita' : ''}`} style={corDoTipo(t)} onClick={() => aoAbrir(t)}>
        <DataBloco t={t} />
        <span className="linha-principal">
          <span className="linha-tipo"><span className="tipo-marca"><Icone nome={info.icone} tamanho={13} /></span>{info.rotulo}{t.local ? ` · ${cortar(t.local, 40)}` : ''}</span>
          <strong>{t.titulo}</strong>
          <span className="linha-sub">{p ? <>{cortar(nomeCliente(b, p.clienteId), 50)} <span className="mono">{p.numero}</span></> : t.descricao ? cortar(t.descricao, 80) : 'Sem processo'}</span>
        </span>
        <span className="linha-lado">
          {etiquetas.length > 0 && <span className="linha-etiquetas">{etiquetas.map((e) => <span key={e.id} className="etiqueta-quadrado" style={{ background: e.cor }} title={e.nome} />)}</span>}
          {t.coluna !== 'afazer' && <span className={`situacao ${t.coluna}`}>{ROTULO_SITUACAO[t.coluna]}</span>}
          <Avatares b={b} ids={envolvidos(t)} max={2} />
          <span className="pontos" title={`${t.pontos} pontos`}>{t.pontos}</span>
        </span>
      </button>
    </li>
  );
}

function ListaPorPrazo({ b, lista, aoAbrir }: { b: Banco; lista: Tarefa[]; aoAbrir: AoAbrir }) {
  const h = hoje();
  const [verConcluidas, setVerConcluidas] = useState(false);
  const [abertos, setAbertos] = useState<Set<GrupoPrazo>>(new Set());
  const grupos = useMemo(() => {
    const m = new Map<GrupoPrazo, Tarefa[]>(GRUPOS_PRAZO.map((g) => [g.id, []]));
    for (const t of lista) m.get(grupoDoPrazo(t, h))!.push(t);
    for (const [g, ts] of m) ts.sort(g === 'concluidas' ? (x, y) => (y.concluidaEm || '').localeCompare(x.concluidaEm || '') : ordenarParaQuadro);
    return m;
  }, [lista, h]);
  const mostrar = GRUPOS_PRAZO.filter((g) => (verConcluidas ? g.id === 'concluidas' : g.id !== 'concluidas'));
  const total = mostrar.reduce((n, g) => n + grupos.get(g.id)!.length, 0);

  return (
    <div className="lista-prazo">
      <div className="flex entre" style={{ marginBottom: 10 }}>
        <Segmentos valor={verConcluidas ? 'feitas' : 'abertas'} aoMudar={(v) => setVerConcluidas(v === 'feitas')}
          opcoes={[['abertas', `Em aberto (${lista.length - grupos.get('concluidas')!.length})`], ['feitas', `Concluídas (${grupos.get('concluidas')!.length})`]]} />
      </div>
      {!total && <Vazio>{verConcluidas ? 'Nenhuma atividade concluída com estes filtros.' : 'Nada em aberto com estes filtros.'}</Vazio>}
      {mostrar.map((g) => {
        const ts = grupos.get(g.id)!;
        if (!ts.length) return null;
        const todos = abertos.has(g.id);
        return (
          <section key={g.id} className={`grupo-prazo ${g.id}`}>
            <h3 className="grupo-prazo-titulo"><span>{g.titulo}</span><span className="num">{ts.length}</span></h3>
            <ul>{(todos ? ts : ts.slice(0, POR_GRUPO)).map((t) => <LinhaAtividade key={t.id} b={b} t={t} aoAbrir={aoAbrir} />)}</ul>
            {ts.length > POR_GRUPO && !todos && <button className="btn pequeno mt" onClick={() => setAbertos(new Set([...abertos, g.id]))}>Mostrar mais {ts.length - POR_GRUPO}</button>}
          </section>
        );
      })}
    </div>
  );
}

// ---------- Resumo ----------

function Resumo({ b, lista, aoAbrir }: { b: Banco; lista: Tarefa[]; aoAbrir: AoAbrir }) {
  const h = hoje();
  const atrasadas = lista.filter((t) => atrasada(t, h)).sort(ordenarParaQuadro);
  const paraHoje = lista.filter((t) => t.coluna !== 'concluido' && t.prazo === h).sort(ordenarParaQuadro);
  const proximas = lista.filter((t) => t.coluna !== 'concluido' && t.prazo && t.prazo > h && t.prazo <= somarDias(h, 7)).sort(ordenarParaQuadro);
  const fazendo = lista.filter((t) => t.coluna === 'fazendo' || t.coluna === 'revisao').sort(ordenarParaQuadro);
  const porTipo = TIPOS_TAREFA.map((x) => ({ x, n: lista.filter((t) => t.coluna !== 'concluido' && tipoDaTarefa(t) === x.id).length }));
  const maxTipo = Math.max(1, ...porTipo.map((p) => p.n));

  const Bloco = ({ titulo, itens, vazio }: { titulo: string; itens: Tarefa[]; vazio: string }) => (
    <section className="resumo-bloco">
      <h3 className="grupo-prazo-titulo"><span>{titulo}</span><span className="num">{itens.length}</span></h3>
      {itens.length ? <ul>{itens.slice(0, 6).map((t) => <LinhaAtividade key={t.id} b={b} t={t} aoAbrir={aoAbrir} />)}</ul> : <p className="mudo" style={{ margin: '6px 0 0' }}>{vazio}</p>}
      {itens.length > 6 && <p className="mudo" style={{ fontSize: 12.5, margin: '6px 0 0' }}>e mais {itens.length - 6} na Lista.</p>}
    </section>
  );

  return (
    <div className="resumo-grade">
      <div className="resumo-coluna">
        <Bloco titulo="Atrasadas" itens={atrasadas} vazio="Nenhuma atividade atrasada." />
        <Bloco titulo="Para hoje" itens={paraHoje} vazio="Nada com prazo hoje." />
        <Bloco titulo="Próximos 7 dias" itens={proximas} vazio="Nada nos próximos dias." />
        <Bloco titulo="Em andamento" itens={fazendo} vazio="Ninguém marcou algo como fazendo." />
      </div>
      <div className="resumo-coluna">
        <section className="resumo-bloco">
          <h3 className="grupo-prazo-titulo"><span>Em aberto por tipo</span></h3>
          <ul className="medidores">
            {porTipo.map(({ x, n }) => (
              <li key={x.id} style={{ '--tipo': x.cor } as CSSProperties} title={`${n} ${x.plural.toLowerCase()} em aberto`}>
                <span className="medidor-nome"><span className="tipo-marca"><Icone nome={x.icone} tamanho={14} /></span>{x.plural}</span>
                <span className="medidor tipo" aria-hidden="true"><span style={{ width: `${(n / maxTipo) * 100}%` }} /></span>
                <span className="num medidor-valor">{n}</span>
              </li>
            ))}
          </ul>
        </section>
        <Equipe b={b} />
      </div>
    </div>
  );
}

/** Equipe neste mês: pontos feitos (barra) e o que cada um tem em aberto. */
function Equipe({ b }: { b: Banco }) {
  const h = hoje();
  const linhas = desempenho(b.tarefas, b.usuarios.filter((u) => u.papel !== 'cliente'), inicioDoMes(h), h);
  const max = Math.max(1, ...linhas.map((l) => l.pontos));
  return (
    <section className="resumo-bloco">
      <h3 className="grupo-prazo-titulo"><span>Equipe neste mês</span></h3>
      <ul className="medidores">
        {linhas.map((l) => (
          <li key={l.u.id} title={`${l.u.nome}: ${l.pontos} pontos feitos, ${l.abertas} em aberto, ${l.atrasadas} atrasada(s)`}>
            <span className="medidor-nome"><Avatares b={b} ids={[l.u.id]} max={1} />{cortar(l.u.nome, 20)}</span>
            <span className="medidor" aria-hidden="true"><span style={{ width: `${(l.pontos / max) * 100}%` }} /></span>
            <span className="num medidor-valor">{l.pontos} pts{l.atrasadas ? <em className="atrasadas"> · {l.atrasadas} atras.</em> : ''}</span>
          </li>
        ))}
      </ul>
    </section>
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
        <ol className="placar">
          {linhas.map((l, i) => (
            <li key={l.u.id}>
              <span className="placar-pos num">{i + 1}º</span>
              <span className="placar-pessoa"><Avatares b={b} ids={[l.u.id]} max={1} /><strong>{l.u.nome}</strong></span>
              <span className="placar-barra">
                <span className="medidor" aria-hidden="true"><span style={{ width: `${(l.pontos / max) * 100}%` }} /></span>
                <b className="num">{l.pontos} pts</b>
              </span>
              <span className="placar-numeros num">
                <span><b>{l.concluidas}</b> concluída(s)</span>
                <span><b>{l.noPrazo === null ? '—' : `${l.noPrazo}%`}</b> no prazo</span>
                <span><b>{l.abertas}</b> em aberto ({l.pontosAbertos} pts)</span>
                <span className={l.atrasadas ? 'atrasadas' : ''}><b>{l.atrasadas}</b> atrasada(s)</span>
                <span><b>{producao(l.u.id)}</b> produção registrada</span>
              </span>
            </li>
          ))}
        </ol>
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
        <h3>Etiquetas</h3>
        <p className="mudo" style={{ marginTop: 0 }}>Aparecem como quadradinhos coloridos nos cartões e servem de filtro na coluna da esquerda.</p>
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
          {COLUNAS_QUADRO.map((c) => <li key={c.id}><strong>{c.titulo}</strong><span className="mudo" style={{ textAlign: 'right' }}>{c.dica}</span></li>)}
        </ul>
        <p className="mudo" style={{ marginBottom: 0, fontSize: 13 }}>
          Arrastar para <strong>Hoje</strong> põe o prazo em hoje; para <strong>Próximos dias</strong>, amanhã; para <strong>Todas</strong>, tira o prazo se ele estiver nos próximos 7 dias.
          Na <strong>Agenda</strong>, arrastar para outro dia muda o prazo. Toda mudança fica no histórico da atividade.
        </p>
      </div>
    </div>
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
    <section className="resumo-bloco" style={{ marginBottom: 14 }}>
      <h3 className="grupo-prazo-titulo"><span>Marcadas nos processos · próximos 30 dias</span><Link to="/agenda" className="link-pequeno">Abrir a Agenda</Link></h3>
      <ul>
        {itens.slice(0, 8).map(({ a, p }) => (
          <li key={a.id} className="linha-atividade estatica" style={{ '--tipo': 'var(--tipo-audiencia)' } as CSSProperties}>
            <span className="data-bloco"><b className="num">{Number(a.data.slice(8, 10))}</b><small>{MESES_CURTOS[Number(a.data.slice(5, 7)) - 1]} {a.hora}</small></span>
            <span className="linha-principal">
              <strong>{p ? <Link to={`/processos/${p.id}`}>{nomeCliente(b, p.clienteId)}</Link> : 'Processo'}</strong>
              <span className="linha-sub">{a.local || 'Local não informado'}{!a.clienteContatado ? ' · cliente não avisado' : ''}{!a.testemunhasConfirmadas && a.testemunhas.length ? ' · testemunhas a confirmar' : ''}</span>
            </span>
            {p && <span className="linha-lado"><Avatares b={b} ids={[p.responsavelId]} max={1} /></span>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ---------- Agenda (calendário do mês) ----------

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
  const porDia = useMemo(() => {
    const daPessoa = (id?: string) => pessoa === '' || (pessoa === 'eu' ? id === eu : id === pessoa);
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
          por(c.data, { id: `c-${c.id}`, titulo: c.titulo, cor: 'var(--tipo-prazo)', icone: 'alvo', link: '/agenda', feito: c.status === 'concluido' });
        }
      }
      if (!tipo || tipo === 'audiencia') {
        for (const a of b.audiencias) {
          const p = b.processos.find((x) => x.id === a.processoId);
          if (p && !daPessoa(p.responsavelId)) continue;
          por(a.data, { id: `a-${a.id}`, titulo: `Audiência — ${p ? nomeCliente(b, p.clienteId) : 'processo'}`, hora: a.hora, cor: 'var(--tipo-audiencia)', icone: 'martelo', link: '/agenda' });
        }
      }
    }
    for (const its of m.values()) its.sort((x, y) => (x.hora || '99').localeCompare(y.hora || '99') || x.titulo.localeCompare(y.titulo));
    return m;
  }, [lista, b.compromissos, b.audiencias, b.processos, b.tarefas, pessoa, tipo, periodo, eu]);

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
        <span className="tipo-marca"><Icone nome={it.icone} tamanho={12} /></span>
        {it.hora && <span className="num cal-hora">{it.hora}</span>}
        <span className="cal-titulo">{it.titulo}</span>
      </>
    );
    const classe = `cal-item${it.feito ? ' feito' : ''}${it.tarefa && atrasada(it.tarefa, h) ? ' vencida' : ''}`;
    const estilo = { '--tipo': it.cor } as CSSProperties;
    if (it.link) return <Link to={it.link} className={classe} style={estilo} title={`${it.titulo} (abre a Agenda)`}>{conteudo}</Link>;
    return (
      <button type="button" className={classe} style={estilo} title={it.titulo} draggable
        onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setArrastando(it.id); }} onDragEnd={() => { setArrastando(null); setSobre(null); }}
        onClick={(e) => { e.stopPropagation(); aoAbrir(it.tarefa!); }}>
        {conteudo}
      </button>
    );
  };

  const MAX = 3;
  return (
    <div className="agenda-mes">
      <div className="cal-cab">
        <h3>{NOMES_MESES[mes.mes - 1]} <span className="mudo num">{mes.ano}</span></h3>
        <span className="mudo num" style={{ fontSize: 13 }}>{doMes} no mês{semPrazo ? ` · ${semPrazo} sem prazo` : ''}</span>
        <div className="flex" style={{ gap: 4 }}>
          <button className="btn pequeno" onClick={() => andar(-1)} aria-label="Mês anterior"><Icone nome="seta-esq" tamanho={14} /></button>
          <button className="btn pequeno" onClick={() => setMes({ ano: Number(h.slice(0, 4)), mes: Number(h.slice(5, 7)) })}>Hoje</button>
          <button className="btn pequeno" onClick={() => andar(1)} aria-label="Próximo mês"><Icone nome="seta-dir" tamanho={14} /></button>
        </div>
      </div>
      <div className="cal-grade" role="grid">
        {['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'].map((d) => <div key={d} className="cal-semana-dia" role="columnheader">{d}</div>)}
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
        {TIPOS_TAREFA.map((x) => <span key={x.id} style={{ '--tipo': x.cor } as CSSProperties}><span className="tipo-marca"><Icone nome={x.icone} tamanho={13} /></span>{x.plural}</span>)}
        <span className="mudo">Arraste uma atividade para outro dia para mudar o prazo. Prazos da agenda e audiências marcadas abrem a Agenda.</span>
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
      {p && <p className="mudo" style={{ fontSize: 12.5 }}>Responsável: {nomeUsuario(b, p.responsavelId)}.</p>}
      <div className="modal-acoes">
        <button className="btn" onClick={aoFechar}>Cancelar</button>
        <button className="btn primario" onClick={aplicar} disabled={!p || !novas.length}>{p ? `Criar ${novas.length} atividade(s)` : 'Escolha o processo'}</button>
      </div>
    </Modal>
  );
}
