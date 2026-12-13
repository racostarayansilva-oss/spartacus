// Página inicial pública do Spartacus (antes do login).
// Minimalista: uma mensagem, uma ação (Entrar) e uma prévia viva do produto — o prazo é calculado de verdade.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { nomeExibido, PRODUTO, SLOGAN, useMarca } from '../marca';
import { Capacete, Icone, LogoSpartacus } from '../components/icones';
import { formatarComSemana, hoje } from '../lib/datas';
import { prazoJudicial } from '../lib/prazos';
import { COTAS, NOMES_COTA, PLANOS, RECURSOS, recursosDoPlano, type RecursoCota, type PlanoId } from '../lib/planos';
import { EMPRESA } from '../lib/empresa';

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Preços e se dá para contratar pelo site (servidor próprio com Asaas configurado). */
function usePrecos() {
  const [d, setD] = useState<{ precos: Partial<Record<PlanoId, number | null>>; contratacao: boolean }>({ precos: {}, contratacao: false });
  useEffect(() => {
    fetch('/api/planos/precos').then((r) => (r.ok ? r.json() : null)).then((x) => x && setD(x)).catch(() => {});
  }, []);
  return d;
}
import '../inicio.css';

const FLUXO: { n: string; titulo: string; texto: string }[] = [
  { n: '01', titulo: 'A intimação chega', texto: 'Um clique busca no DJEN tudo o que saiu para as OABs do escritório, sem abrir diário por diário.' },
  { n: '02', titulo: 'O prazo se calcula', texto: 'Dias úteis pelo CPC, feriados nacionais, estaduais e municipais, recesso de 20/12 a 20/01. Exigência do INSS em dias corridos.' },
  { n: '03', titulo: 'Vira tarefa', texto: 'Com responsável, data fatal e etiqueta. Aparece no quadro de quem vai fazer, em Hoje ou Próximos dias.' },
  { n: '04', titulo: 'Tudo fica visível', texto: 'Painel com produção, audiências e procedência. Financeiro com contratos, fluxo de caixa e repasses.' },
];

const MODULOS: { icone: string; titulo: string; texto: string }[] = [
  { icone: 'controladoria', titulo: 'Controladoria', texto: 'Caixa de intimações do DJEN, cada uma com prazo e responsável.' },
  { icone: 'agenda', titulo: 'Prazos e agenda', texto: 'Calculadora em dias úteis e corridos, com o motivo de cada dia pulado.' },
  { icone: 'processos', titulo: 'Processos', texto: 'JEF, cível, trabalhista e INSS numa base só; fases lidas das movimentações.' },
  { icone: 'tarefas', titulo: 'Tarefas', texto: 'Quadro por dia, pontos por complexidade, comentários e histórico.' },
  { icone: 'financeiro', titulo: 'Financeiro', texto: 'Contratos de honorários, fluxo de caixa, DRE, contas e repasses ao cliente.' },
  { icone: 'clientes', titulo: 'Previdenciário rural', texto: 'Triagem do grupo familiar: aposentadoria rural, salário-maternidade e BPC.' },
];

/** O que todo plano tem (o Recruta é a base dos outros). */
const BASE_RECRUTA = [
  'Clientes e dossiê',
  'Processos e movimentações',
  'Publicações do DJEN pelas OABs do escritório',
  'Prazos, agenda e atividades',
  'Documentos, normas e ferramentas de PDF',
  'Lançamentos financeiros e RPVs',
];

/** Prévia viva: um prazo de 15 dias úteis disponibilizado hoje, calculado pelas regras reais do sistema. */
function Previa() {
  const h = hoje();
  const r = prazoJudicial(h, 15, { ufs: [] });
  const naoContados = r.pulados.length;
  const feriados = r.pulados.filter((p) => !['sábado', 'domingo'].includes(p.motivo));
  return (
    <div className="pub-previa" aria-label="Prévia do Spartacus">
      <div className="pub-janela-barra"><i /><i /><i /><span>Spartacus · Controladoria</span></div>
      <div className="pub-janela">
        <div className="pub-intimacao">
          <div className="pub-int-cab">
            <span className="pub-tag">DJEN</span>
            <span className="pub-mono">TRF1 · Intimação</span>
            <span className="pub-hoje">disponibilizada hoje</span>
          </div>
          <p>Intime-se a parte autora para se manifestar sobre a contestação no prazo de 15 dias.</p>
          <dl className="pub-calc">
            <div><dt>Publicação</dt><dd>{formatarComSemana(r.publicacao!)}</dd></div>
            <div><dt>Início</dt><dd>{formatarComSemana(r.inicio)}</dd></div>
            <div className="fatal"><dt>Data fatal</dt><dd>{formatarComSemana(r.fatal)}</dd></div>
          </dl>
          <div className="pub-pulados">
            {naoContados} dias não contados{feriados.length ? ` · inclui ${feriados.map((f) => f.motivo.replace(' (conferir)', '')).slice(0, 2).join(', ')}` : ' · fins de semana'}
          </div>
        </div>
        <div className="pub-mini-quadro">
          {[
            { t: 'Hoje', cor: 'var(--pub-cinza)', itens: [['Réplica à contestação', 'Hoje 17:00', ['#a80f17', '#c6a064']], ['Cumprir exigência do INSS', 'Ontem', ['#120d0d']]] },
            { t: 'Próximos dias', cor: '#c6a064', itens: [['Rol de testemunhas', 'Amanhã', ['#c6a064']]] },
            { t: 'Fazendo', cor: '#a80f17', itens: [['Petição inicial — BPC', 'Em 3 dias', []]] },
          ].map((c) => (
            <div key={c.t} className="pub-mini-col">
              <div className="pub-mini-cab"><span style={{ borderColor: c.cor }} />{c.t}</div>
              {c.itens.map(([titulo, quando, barras]) => (
                <div key={titulo as string} className="pub-mini-card">
                  {(barras as string[]).length > 0 && <div className="pub-barras">{(barras as string[]).map((b) => <i key={b} style={{ background: b }} />)}</div>}
                  <b>{titulo as string}</b>
                  <small className={quando === 'Ontem' ? 'atraso' : ''}>{quando as string}</small>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function Inicio({ destinoEntrar, logado = false }: { destinoEntrar: string; logado?: boolean }) {
  const [rolou, setRolou] = useState(false);
  useEffect(() => {
    const f = () => setRolou(window.scrollY > 8);
    f();
    window.addEventListener('scroll', f, { passive: true });
    return () => window.removeEventListener('scroll', f);
  }, []);
  const { marca, escritorio } = useMarca();
  const nome = escritorio ? nomeExibido(marca) : PRODUTO;
  const rotulo = logado ? `Abrir o ${escritorio ? 'sistema' : PRODUTO}` : 'Entrar';
  const ano = hoje().slice(0, 4);
  const { precos, contratacao } = usePrecos();

  return (
    <div className="pub">
      <header className={`pub-topo${rolou ? ' rolou' : ''}`}>
        <Link to="/" className="pub-marca" aria-label={`${nome} — início`}>
          {escritorio ? (
            <>
              {marca.logo ? <img src={marca.logo} alt="" width={30} height={30} /> : <Capacete tamanho={30} />}
              <span>{nome}</span>
            </>
          ) : <LogoSpartacus tamanho={17} subtitulo={false} />}
        </Link>
        <nav className="pub-nav" aria-label="Seções">
          <a href="#fluxo">Como funciona</a>
          <a href="#modulos">Módulos</a>
          {!escritorio && <a href="#planos">Planos</a>}
        </nav>
        <Link to={destinoEntrar} className="pub-btn pub-btn-contorno">{rotulo}</Link>
      </header>

      <main>
        {!escritorio && (
          <section className="pub-abertura" aria-label="Spartacus · software jurídico">
            <LogoSpartacus forma="empilhada" tamanho={64} animada />
            <span className="pub-filete" aria-hidden="true" />
            <p>{SLOGAN}</p>
          </section>
        )}
        <section className="pub-hero">
          <div className="pub-hero-texto">
            <p className="pub-sobretitulo">{escritorio ? `Sistema de ${marca.nome}` : 'Software jurídico para escritórios'}</p>
            <h1>Cada prazo, cada processo, cada cliente <span>no lugar certo.</span></h1>
            <p className="pub-lead">
              Publicações, prazos, atividades e atendimento num só lugar, com foco em quem atua em volume no INSS, na Justiça Federal e na Estadual.
            </p>
            <div className="pub-acoes">
              <Link to={destinoEntrar} className="pub-btn pub-btn-primario">{rotulo} <span aria-hidden="true">→</span></Link>
              <a href="#fluxo" className="pub-btn pub-btn-fantasma">Como funciona</a>
            </div>
            <ul className="pub-garantias">
              <li><Icone nome="cpf" tamanho={16} />Acesso só para a equipe liberada</li>
              <li><Icone nome="integracoes" tamanho={16} />DJEN (CNJ)</li>
              <li><Icone nome="agenda" tamanho={16} />Prazos com feriados nacionais, estaduais e municipais</li>
            </ul>
          </div>
          <Previa />
        </section>

        <section id="fluxo" className="pub-secao pub-escura">
          <div className="pub-dentro">
          <div className="pub-secao-cab">
            <p className="pub-sobretitulo">Como funciona</p>
            <h2>Da publicação ao cliente informado, sem planilha no meio.</h2>
          </div>
          <ol className="pub-fluxo">
            {FLUXO.map((f) => (
              <li key={f.n}>
                <span className="pub-num">{f.n}</span>
                <h3>{f.titulo}</h3>
                <p>{f.texto}</p>
              </li>
            ))}
          </ol>
          </div>
        </section>

        <section id="modulos" className="pub-secao pub-branca">
          <div className="pub-dentro">
          <div className="pub-secao-cab">
            <p className="pub-sobretitulo">Módulos</p>
            <h2>O essencial de um escritório, num lugar só.</h2>
          </div>
          <div className="pub-modulos">
            {MODULOS.map((m) => (
              <article key={m.titulo}>
                <span className="pub-icone"><Icone nome={m.icone} tamanho={20} /></span>
                <h3>{m.titulo}</h3>
                <p>{m.texto}</p>
              </article>
            ))}
          </div>
          </div>
        </section>

        {!escritorio && (
          <section id="planos" className="pub-secao pub-pergaminho">
            <div className="pub-dentro">
              <div className="pub-secao-cab">
                <p className="pub-sobretitulo">Planos</p>
                <h2>Do primeiro processo ao escritório inteiro.</h2>
                <p className="pub-lead" style={{ margin: '18px auto 0' }}>Quatro patentes. Cada uma inclui tudo da anterior, e o escritório sobe de plano quando precisar.</p>
              </div>
              <div className="pub-planos">
                {PLANOS.map((p, i) => {
                  const anteriores = i ? recursosDoPlano(PLANOS[i - 1].id) : [];
                  const novos = recursosDoPlano(p.id).filter((r) => !anteriores.includes(r));
                  const itens = i === 0 ? BASE_RECRUTA : novos.map((r) => RECURSOS[r].nome);
                  return (
                    <article key={p.id} className={`pub-plano pub-plano-${p.id}`}>
                      <span className="pub-plano-patente" aria-hidden="true">{'I'.repeat(i + 1)}</span>
                      <h3>{p.nome}</h3>
                      <p className="pub-plano-usuarios">{p.usuarios === null ? 'Usuários sem limite' : `Até ${p.usuarios} usuários`}</p>
                      {i > 0 && <p className="pub-plano-inclui">Tudo do {PLANOS[i - 1].nome}{itens.length ? ', mais:' : '.'}</p>}
                      <ul>
                        {itens.map((t) => <li key={t}>{t}</li>)}
                        {(Object.keys(COTAS) as RecursoCota[]).filter((k) => COTAS[k][p.id]).map((k) => (
                          <li key={k}>{COTAS[k][p.id].toLocaleString('pt-BR')} {NOMES_COTA[k]} por mês</li>
                        ))}
                        {p.usuarios === null && <li>Equipe do tamanho que o escritório precisar</li>}
                      </ul>
                      <div className="pub-plano-preco">
                        {precos[p.id] ? <p><b>{moeda(precos[p.id]!)}</b><span>/mês</span></p> : <p className="pub-plano-consulta">Sob consulta</p>}
                        {precos[p.id] && contratacao
                          ? <Link to={`/contratar?plano=${p.id}`} className="pub-btn pub-btn-primario">Contratar</Link>
                          : EMPRESA.emailContato && <a href={`mailto:${EMPRESA.emailContato}?subject=${encodeURIComponent(`Plano ${p.nome} - ${PRODUTO}`)}`} className="pub-btn pub-btn-contorno">Fale conosco</a>}
                      </div>
                    </article>
                  );
                })}
              </div>
              <p className="pub-planos-nota">Assinatura mensal, sem fidelidade: Pix, boleto ou cartão. Para mudar de plano, fale com a equipe Spartacus. Todos os planos têm os dados isolados por escritório e a marca do próprio escritório.</p>
            </div>
          </section>
        )}

        <section className={`pub-final${escritorio ? ' escritorio' : ''}`}>
          <h2>{escritorio ? 'Pronto para começar o dia?' : 'Pronto para a batalha?'}</h2>
          <Link to={destinoEntrar} className="pub-btn pub-btn-primario">{rotulo} <span aria-hidden="true">→</span></Link>
          <p>Ainda sem acesso? Peça ao administrador do escritório.</p>
        </section>
      </main>

      <footer className="pub-rodape">
        {!escritorio && <LogoSpartacus tamanho={15} />}
        <p>© {ano} {escritorio ? [marca.nome, marca.rodape].filter(Boolean).join(' · ') : PRODUTO}{escritorio ? ` · feito com ${PRODUTO}` : ''}</p>
        {!escritorio && <p>{EMPRESA.razaoSocial} · CNPJ {EMPRESA.cnpj}<br />{EMPRESA.endereco}</p>}
        <p className="pub-rodape-links"><a href="/termos">Termos de Uso</a> · <a href="/privacidade">Política de Privacidade</a></p>
      </footer>
    </div>
  );
}
