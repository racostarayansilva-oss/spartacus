import { ReactNode, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MODO_NUVEM } from '../store';
import { useMarca } from '../marca';
import { nomeDoPlano, PlanoId, planoValido, Recurso, RECURSOS, temRecurso } from '../lib/planos';

export function Topo({ titulo, subtitulo, children }: { titulo: string; subtitulo?: string; children?: ReactNode }) {
  return (
    <div className="topo">
      <div>
        <h1>{titulo}</h1>
        {subtitulo && <p className="subtitulo">{subtitulo}</p>}
      </div>
      {children && <div className="topo-acoes">{children}</div>}
    </div>
  );
}

export function Stat({ rotulo, valor, detalhe, alerta }: { rotulo: string; valor: ReactNode; detalhe?: ReactNode; alerta?: boolean }) {
  return (
    <div className={`cartao stat${alerta ? ' alerta' : ''}`}>
      <span className="rotulo">{rotulo}</span>
      <span className="valor">{valor}</span>
      {detalhe && <span className="detalhe">{detalhe}</span>}
    </div>
  );
}

const pilhaModais: { current: HTMLDivElement | null }[] = [];

export function Modal({ titulo, aoFechar, children, largo = false }: { titulo: string; aoFechar: () => void; children: ReactNode; largo?: boolean }) {
  const caixa = useRef<HTMLDivElement>(null);
  const sujo = useRef(false);
  const fechar = useRef(aoFechar);
  fechar.current = aoFechar;
  // Fechar sem salvar (Esc, clique fora, ✕) pede confirmação se algo já foi digitado no formulário
  const tentarFechar = () => {
    if (sujo.current && !confirm('Descartar o que foi preenchido?')) return;
    fechar.current();
  };
  useEffect(() => {
    pilhaModais.push(caixa);
    const anterior = document.activeElement as HTMLElement | null;
    if (!caixa.current?.contains(document.activeElement)) caixa.current?.focus();
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Só o modal de cima fecha; e o Esc que fecha um seletor de data ou lista não fecha o modal
      if (pilhaModais[pilhaModais.length - 1] !== caixa) return;
      const alvo = e.target as HTMLElement;
      if (alvo.tagName === 'SELECT' || (alvo.tagName === 'INPUT' && /date|time|month|week/.test((alvo as HTMLInputElement).type))) return;
      tentarFechar();
    };
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('keydown', esc);
      pilhaModais.splice(pilhaModais.indexOf(caixa), 1);
      anterior?.focus?.(); // devolve o foco a quem abriu
    };
  }, []);
  return (
    <div className="fundo-modal" onMouseDown={(e) => e.target === e.currentTarget && tentarFechar()}>
      <div ref={caixa} tabIndex={-1} className={`modal${largo ? ' largo' : ''}`} role="dialog" aria-modal="true" aria-label={titulo}
        onInput={(e) => {
          // Caixa de busca dentro do modal não conta como formulário preenchido
          const c = e.target as HTMLInputElement;
          if (c.type !== 'search' && !(c.placeholder || '').startsWith('Buscar')) sujo.current = true;
        }}>
        <div className="flex entre">
          <h2>{titulo}</h2>
          <button className="btn pequeno" onClick={tentarFechar} aria-label="Fechar">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** grupo: use quando o conteúdo tem botões ou listas clicáveis (um <label> repassaria o clique ao primeiro botão). */
export function Campo({ rotulo, children, grupo = false }: { rotulo: string; children: ReactNode; grupo?: boolean }) {
  if (grupo) return <div className="campo" role="group" aria-label={rotulo}><span>{rotulo}</span>{children}</div>;
  return (
    <label className="campo">
      {rotulo}
      {children}
    </label>
  );
}

export function Segmentos<T extends string>({ valor, opcoes, aoMudar }: { valor: T; opcoes: [T, string][]; aoMudar: (v: T) => void }) {
  return (
    <div className="segmentos" role="group">
      {opcoes.map(([v, r]) => (
        <button key={v} className={v === valor ? 'ativo' : ''} onClick={() => aoMudar(v)} type="button">
          {r}
        </button>
      ))}
    </div>
  );
}

/** Plano do escritório (vem do banco). No modo de testes, sem escritório, mostra tudo (Imperador). */
export function usePlano(): PlanoId {
  const { escritorio } = useMarca();
  if (escritorio) return planoValido(escritorio.plano);
  return MODO_NUVEM ? 'recruta' : 'imperador';
}

/** Mostra o conteúdo só se o plano do escritório inclui o recurso. */
export function SoPlano({ recurso, children }: { recurso: Recurso; children: ReactNode }) {
  const plano = usePlano();
  if (temRecurso(plano, recurso)) return <>{children}</>;
  return (
    <div className="cartao bloqueado">
      Disponível a partir do plano <strong>{nomeDoPlano(RECURSOS[recurso].minimo)}</strong>. O plano do escritório é {nomeDoPlano(plano)}.
    </div>
  );
}

/** Selo com o plano mínimo do recurso. */
export const TagPlano = ({ recurso }: { recurso: Recurso }) => <span className="selo-plano">{nomeDoPlano(RECURSOS[recurso].minimo)}</span>;

export function Vazio({ children }: { children: ReactNode }) {
  return <div className="vazio">{children}</div>;
}

/** Paginação no estilo do Legis: "Exibir 25 · 1–25 de 2556 processos · « ‹ [1] de 103 › »" */
export function Paginacao({ total, pagina, porPagina, aoMudarPagina, aoMudarPorPagina, nome = 'itens' }: {
  total: number; pagina: number; porPagina: number;
  aoMudarPagina: (p: number) => void; aoMudarPorPagina: (n: number) => void; nome?: string;
}) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const atual = Math.min(pagina, paginas);
  const de = total ? (atual - 1) * porPagina + 1 : 0;
  const ate = Math.min(total, atual * porPagina);
  const ir = (p: number) => aoMudarPagina(Math.min(paginas, Math.max(1, p)));
  // Texto livre enquanto digita (dá para apagar e escrever outro número); vale ao sair do campo ou no Enter
  const [digitado, setDigitado] = useState<string | null>(null);
  const confirmar = () => { if (digitado !== null) { const n = Number(digitado); if (n) ir(n); setDigitado(null); } };
  return (
    <div className="paginacao">
      <div className="lado">
        <span>Exibir:</span>
        <select value={porPagina} onChange={(e) => { aoMudarPorPagina(Number(e.target.value)); aoMudarPagina(1); }} aria-label="Itens por página">
          {[25, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        <span className="num">{de}–{ate} de {total} {nome}</span>
      </div>
      <div className="lado">
        <button className="btn" onClick={() => ir(1)} disabled={atual === 1} aria-label="Primeira página">«</button>
        <button className="btn" onClick={() => ir(atual - 1)} disabled={atual === 1} aria-label="Página anterior">‹</button>
        <input className="num" inputMode="numeric" value={digitado ?? atual} onChange={(e) => setDigitado(e.target.value.replace(/\D/g, ''))}
          onBlur={confirmar} onKeyDown={(e) => { if (e.key === 'Enter') confirmar(); if (e.key === 'Escape') setDigitado(null); }} aria-label="Página" />
        <span>de <span className="num">{paginas}</span></span>
        <button className="btn" onClick={() => ir(atual + 1)} disabled={atual === paginas} aria-label="Próxima página">›</button>
        <button className="btn" onClick={() => ir(paginas)} disabled={atual === paginas} aria-label="Última página">»</button>
      </div>
    </div>
  );
}

/** Corta o texto em até N caracteres sem quebrar palavra, com reticências. */
export function cortar(texto: string, max = 120): string {
  const t = (texto || '').trim();
  if (t.length <= max) return t;
  const corte = t.slice(0, max);
  const espaco = corte.lastIndexOf(' ');
  return (espaco > max * 0.6 ? corte.slice(0, espaco) : corte).replace(/[\s,;.—-]+$/, '') + '…';
}

/**
 * Pedido vindo da URL (?novo=1, ?tarefa=id…): chama `aoReceber` sempre que o parâmetro aparece,
 * inclusive quando a pessoa já está na página, e tira o parâmetro da URL (recarregar não reabre o formulário).
 */
export function useSinalNaUrl(chave: string, aoReceber: (valor: string, params: URLSearchParams) => void, limpar: string[] = []) {
  const [params, setParams] = useSearchParams();
  const valor = params.get(chave);
  const ref = useRef(aoReceber);
  ref.current = aoReceber;
  useEffect(() => {
    if (valor === null) return;
    ref.current(valor, params);
    const p = new URLSearchParams(params);
    for (const k of [chave, ...limpar]) p.delete(k);
    setParams(p, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valor]);
}
