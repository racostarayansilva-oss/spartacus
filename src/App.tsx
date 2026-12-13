import { useEffect, useRef, useState } from 'react';
import { aplicarMigracoes, migracoesPendentes } from './migracoes';
import { NavLink, Route, Routes, Navigate, useLocation } from 'react-router-dom';
import Inicio from './pages/Inicio';
import { Privacidade, Termos } from './pages/Legal';
import Contratar from './pages/Contratar';
import Portal from './pages/Portal';
import { Capacete, Icone, LogoSpartacus } from './components/icones';
import { alterar, MODO_NUVEM, useBanco, usuarioAtual } from './store';
import { sair, useNuvem } from './nuvem';
import { AguardandoLiberacao, Carregando, ErroNuvem, Login, NovaSenha, OutroEscritorio } from './pages/Acesso';
import Painel from './pages/Painel';
import Controladoria from './pages/Controladoria';
import Agenda from './pages/Agenda';
import Processos from './pages/Processos';
import FichaProcesso from './pages/FichaProcesso';
import Tarefas from './pages/Tarefas';
import Clientes from './pages/Clientes';
import Financeiro from './pages/Financeiro';
import Normas from './pages/Normas';
import ConsultaCpf from './pages/ConsultaCpf';
import Integracoes from './pages/Integracoes';
import Automacoes from './pages/Automacoes';
import Configuracoes from './pages/Configuracoes';
import Crm from './pages/Crm';
import Documentos from './pages/Documentos';
import Ditado from './pages/Ditado';
import Producao from './pages/Producao';
import AreaTrabalho from './pages/AreaTrabalho';
import FerramentaPdf, { type TipoFerramenta } from './pages/FerramentaPdf';
import FerramentasPdf from './pages/FerramentasPdf';
import OrganizarPdf from './pages/OrganizarPdf';
import EditorPdf from './pages/EditorPdf';
import { FERRAMENTAS_PDF } from './lib/ferramentasPdf';
import IndicadoresCnis from './pages/IndicadoresCnis';
import Repositorio from './pages/Repositorio';
import ConferenciaCnis from './pages/ConferenciaCnis';
import BasesGov from './pages/BasesGov';
import Gestao from './pages/Gestao';
import Agentes from './pages/Agentes';
import EmailsClientes from './pages/EmailsClientes';
import DiretorioSenhas from './pages/DiretorioSenhas';
import Plataforma from './pages/Plataforma';
import { SinoNotificacoes } from './components/Notificacoes';
import { BuscaGlobal, NovoRapido } from './components/BarraTopo';
import { MENU_MOVEL, menuVisivel, rotaLiberada, SECOES, Secao } from './menu';
import { EscritorioPublico, nomeExibido, useMarca } from './marca';
import { diasDeAtraso, DIA_SOMENTE_LEITURA } from './lib/cobranca';
import { hoje } from './lib/datas';
import { rotasBloqueadas } from './lib/planos';
import { Cavalgada } from './components/Cavalgada';

export default function App() {
  const n = useNuvem();
  const { pathname } = useLocation();
  // Termos e Privacidade: públicos, com ou sem login, em qualquer endereço
  if (pathname === '/termos') return <Termos />;
  if (pathname === '/privacidade') return <Privacidade />;
  if (pathname === '/contratar') return <Contratar />;
  // Portal do cliente do escritório: sem login; o link secreto vem depois do "#"
  if (pathname === '/portal') return <Portal />;
  // Página inicial pública: em /inicio sempre (inclusive logado e no modo de testes)
  if (pathname === '/inicio') return <Inicio destinoEntrar="/" logado={!MODO_NUVEM || n.fase === 'pronto'} />;
  if (MODO_NUVEM) {
    if (n.fase === 'carregando') return <Carregando />;
    if (n.fase === 'login') {
      // Sem login: "/" mostra a página inicial e "/entrar" o formulário.
      // Qualquer outro endereço (link direto, sessão expirada) vai direto ao login e, depois de entrar, abre aquela página.
      if (pathname === '/') return <Inicio destinoEntrar="/entrar" />;
      return <Login />;
    }
    if (n.fase === 'novaSenha') return <NovaSenha />;
    if (n.fase === 'pendente') return <AguardandoLiberacao email={n.perfil?.email} />;
    if (n.fase === 'outroEscritorio') return <OutroEscritorio email={n.perfil?.email} />;
    if (n.fase === 'plataforma') return <Plataforma sozinha />;
    if (n.fase === 'erro') return <ErroNuvem erro={n.erro} />;
  }
  return <Aplicativo />;
}

function Aplicativo() {
  const b = useBanco();
  const n = useNuvem();
  const { marca, escritorio } = useMarca();
  const { pathname } = useLocation();

  // Correções de dados pendentes (rodam uma vez, já com os dados do banco carregados)
  const migrou = useRef(false);
  useEffect(() => {
    if (migrou.current || !migracoesPendentes(b).length) return;
    migrou.current = true;
    alterar(aplicarMigracoes);
  }, [b]);

  useEffect(() => {
    const raiz = document.documentElement;
    if (b.config.tema === 'claro') raiz.dataset.theme = 'light';
    else if (b.config.tema === 'escuro') raiz.dataset.theme = 'dark';
    else raiz.dataset.theme = 'system';
  }, [b.config.tema]);

  const eu = usuarioAtual(b);
  const administrador = eu?.papel === 'advogado';
  // Módulos desligados pela plataforma + os que o plano do escritório não inclui
  const desligados = rotasBloqueadas(escritorio);
  const menu = menuVisivel(desligados, administrador);
  const secoes = [...new Set(menu.map((m) => m[3]))] as Secao[];
  const liberada = rotaLiberada(pathname, desligados);

  // Celular: a lateral vira um painel aberto pelo botão "Mais" da barra de baixo
  const [menuAberto, setMenuAberto] = useState(false);
  useEffect(() => { setMenuAberto(false); }, [pathname]);
  useEffect(() => {
    if (!menuAberto) return;
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuAberto(false); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [menuAberto]);

  return (
    <div className="app">
      <Cavalgada />
      {menuAberto && <div className="lateral-fundo" onClick={() => setMenuAberto(false)} aria-hidden="true" />}
      <aside className={`lateral${menuAberto ? ' aberta' : ''}`} id="menu-lateral">
        <button className="lateral-fechar icone-btn" onClick={() => setMenuAberto(false)} aria-label="Fechar menu"><Icone nome="fechar" /></button>
        <NavLink to="/" className="marca">
          {!marca.logo && !escritorio ? <LogoSpartacus tamanho={17} subtitulo={false} /> : (
            <>
              {marca.logo ? <img src={marca.logo} width={34} height={34} alt="" className="marca-logo" /> : <Capacete tamanho={34} />}
              <span className="marca-texto">
                <b>{nomeExibido(marca)}</b>
                <small>{marca.subtitulo || 'Software jurídico'}</small>
              </span>
            </>
          )}
        </NavLink>
        <nav className="nav">
          {secoes.map((s) => (
            <div key={s} className="nav-secao">
              {SECOES[s] && <span className="nav-titulo">{SECOES[s]}</span>}
              {menu.filter((m) => m[3] === s).map(([to, rotulo, icone]) => (
                <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'ativo' : '')}>
                  <Icone nome={icone} />
                  {rotulo}
                </NavLink>
              ))}
            </div>
          ))}
          {n.ehPlataforma && (
            <div className="nav-secao">
              <span className="nav-titulo">Spartacus</span>
              <NavLink to="/plataforma" className={({ isActive }) => (isActive ? 'ativo' : '')}><Icone nome="camadas" />Plataforma</NavLink>
            </div>
          )}
        </nav>
        <div className="lateral-rodape">
          {MODO_NUVEM ? (
            <>
              <div className="lateral-usuario">{eu?.nome}</div>
              <div title={n.syncErro}>
                {n.sync === 'salvando' ? 'Salvando…' : n.sync === 'erro' ? <span className="texto-vermelho">Erro ao salvar</span> : 'Tudo salvo'}
              </div>
              <button className="btn pequeno" style={{ marginTop: 8 }} onClick={() => sair()}>Sair</button>
            </>
          ) : (
            <label className="campo">
              Usuário (modo de testes)
              <select
                value={b.config.usuarioAtualId}
                onChange={(e) => alterar((db) => { db.config.usuarioAtualId = e.target.value; })}
              >
                {b.usuarios.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}
              </select>
            </label>
          )}
          <p className="lateral-produto">Spartacus</p>
        </div>
      </aside>

      <div className="coluna-principal">
        <header className="barra-topo">
          <BuscaGlobal />
          <NovoRapido />
          <SinoNotificacoes />
        </header>
        <main className="principal">
          <FaixaCobranca escritorio={escritorio} administrador={administrador} />
          {n.sync === 'erro' && !escritorio?.somente_leitura && (
            <div className="erro" style={{ marginBottom: 12 }}>
              Uma alteração não foi salva no banco ({n.syncErro}). Recarregue a página antes de continuar.
            </div>
          )}
          {!liberada ? (
            <div className="cartao">
              <h2>Módulo não contratado</h2>
              <p className="mudo">Este módulo não está ligado para o seu escritório. Fale com o administrador para incluir no plano.</p>
            </div>
          ) : (
            <Routes>
              <Route path="/" element={<AreaTrabalho />} />
              <Route path="/painel" element={<Painel />} />
              <Route path="/ferramentas/cnis" element={<IndicadoresCnis />} />
              <Route path="/ferramentas/pdf" element={<FerramentasPdf />} />
              {FERRAMENTAS_PDF.map((f) => (
                <Route key={f.id} path={`/ferramentas/${f.id}`} element={
                  f.tela === 'organizar' ? <OrganizarPdf key={f.id} />
                    : f.tela === 'editor' ? <EditorPdf key={f.id} modo={f.id as 'assinar' | 'tarjar'} />
                      : <FerramentaPdf key={f.id} tipo={f.id as TipoFerramenta} />
                } />
              ))}
              <Route path="/controladoria" element={<Controladoria />} />
              <Route path="/agenda" element={<Agenda />} />
              <Route path="/processos" element={<Processos />} />
              <Route path="/processos/:id" element={<FichaProcesso />} />
              <Route path="/tarefas" element={<Tarefas />} />
              <Route path="/audiencias" element={<Tarefas key="audiencia" tipoFixo="audiencia" />} />
              <Route path="/pericias" element={<Tarefas key="pericia" tipoFixo="pericia" />} />
              <Route path="/fluxos" element={<Tarefas key="fluxo" tipoFixo="fluxo" />} />
              <Route path="/repositorio" element={<Repositorio />} />
              <Route path="/conferencia-cnis" element={<ConferenciaCnis />} />
              <Route path="/bases" element={<BasesGov />} />
              <Route path="/gestao" element={<Gestao />} />
              <Route path="/agentes" element={<Agentes />} />
              <Route path="/clientes" element={<Clientes />} />
              <Route path="/documentos" element={<Documentos />} />
              <Route path="/ditado" element={<Ditado />} />
              <Route path="/producao" element={<Producao />} />
              <Route path="/atividades" element={<Navigate to="/tarefas" replace />} />
              <Route path="/relatorios" element={<Navigate to="/producao?aba=mensal" replace />} />
              <Route path="/financeiro" element={<Financeiro />} />
              <Route path="/normas" element={<Normas />} />
              <Route path="/cpf" element={<ConsultaCpf />} />
              <Route path="/integracoes" element={administrador ? <Integracoes /> : <Navigate to="/" replace />} />
              <Route path="/emails" element={<EmailsClientes />} />
              <Route path="/automacoes" element={<Automacoes />} />
              <Route path="/senhas" element={administrador ? <DiretorioSenhas /> : <Navigate to="/" replace />} />
              <Route path="/crm" element={<Crm />} />
              <Route path="/config" element={<Configuracoes />} />
              <Route path="/plataforma" element={n.ehPlataforma ? <Plataforma /> : <Navigate to="/" replace />} />
              <Route path="/entrar" element={<Navigate to="/" replace />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          )}
        </main>
      </div>

      <nav className="barra-movel" aria-label="Navegação">
        <SinoNotificacoes compacto />
        {menu.filter(([to]) => MENU_MOVEL.includes(to)).map(([to, rotulo, icone]) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'ativo' : '')}>
            <Icone nome={icone} />
            {rotulo.split(' ')[0]}
          </NavLink>
        ))}
        <button className={`barra-mais${menuAberto ? ' ativo' : ''}`} onClick={() => setMenuAberto((v) => !v)} aria-expanded={menuAberto} aria-controls="menu-lateral">
          <Icone nome="pontos" />
          Mais
        </button>
      </nav>
    </div>
  );
}

/** Mensalidade em atraso (A20): aviso para todos; link da fatura para o administrador. Só leitura no 11º dia. */
function FaixaCobranca({ escritorio, administrador }: { escritorio: EscritorioPublico | null; administrador: boolean }) {
  const atraso = escritorio?.cobranca?.atrasoDesde;
  if (!escritorio || (!atraso && !escritorio.somente_leitura)) return null;
  const dias = diasDeAtraso(escritorio.cobranca, hoje());
  const fatura = administrador ? escritorio.cobranca?.fatura : null;
  return (
    <div className={`faixa-cobranca${escritorio.somente_leitura ? ' bloqueio' : ''}`} role="status">
      {escritorio.somente_leitura && escritorio.cobranca?.canceladaEm
        ? <span><b>Assinatura cancelada.</b> Os dados continuam disponíveis para consulta e exportação, mas não é possível gravar. {administrador ? 'Para voltar a usar, fale com a equipe Spartacus.' : 'Avise o administrador do escritório.'}</span>
        : escritorio.somente_leitura
        ? <span><b>Modo só leitura.</b> A mensalidade está em atraso: os dados continuam disponíveis para consulta e exportação, mas não é possível gravar até a confirmação do pagamento.</span>
        : <span><b>Mensalidade em atraso{dias ? ` há ${dias} dia${dias === 1 ? '' : 's'}` : ''}.</b> {administrador ? `Pague a fatura para evitar o modo só leitura (a partir do ${DIA_SOMENTE_LEITURA}º dia).` : 'Avise o administrador do escritório.'}</span>}
      {fatura && <a className="btn pequeno primario" href={fatura} target="_blank" rel="noreferrer">Pagar a fatura</a>}
    </div>
  );
}
