// Assinar PDF e Tarjar dados: a página aparece na tela e a pessoa marca a área com o mouse (ou o dedo).
//   assinar: a assinatura (desenhada aqui ou enviada como imagem) entra em cada área marcada.
//   tarjar:  cada área vira tarja preta e a página tarjada vira imagem — o texto de baixo some do arquivo.
import { PointerEvent, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icone } from '../components/icones';
import { Segmentos, Topo } from '../components/ui';
import { baixar, deDataUrl, ehPdf, renderizarPaginas, semExtensao, tarjar, type PaginaRenderizada } from '../lib/pdf';
import type { Area } from '../lib/pdfEdicao';

type Modo = 'assinar' | 'tarjar';

export default function EditorPdf({ modo }: { modo: Modo }) {
  const [arquivo, setArquivo] = useState<{ nome: string; bytes: Uint8Array; total: number } | null>(null);
  const [pagina, setPagina] = useState(0);
  const [imagens, setImagens] = useState<Record<number, PaginaRenderizada>>({});
  const [areas, setAreas] = useState<Area[]>([]);
  const [desenho, setDesenho] = useState<{ x0: number; y0: number; x: number; y: number } | null>(null);
  const [assinatura, setAssinatura] = useState<string | null>(null);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const entrada = useRef<HTMLInputElement>(null);
  const folha = useRef<HTMLDivElement>(null);

  const abrir = async (f: File | undefined) => {
    if (!f) return;
    setErro('');
    if (!ehPdf(f)) return setErro('Escolha um arquivo PDF.');
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const { abrirPdf } = await import('../lib/pdfEdicao');
      const total = (await abrirPdf(bytes, f.name)).getPageCount();
      setArquivo({ nome: f.name, bytes, total });
      setImagens({}); setAreas([]); setPagina(modo === 'assinar' ? total - 1 : 0);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível abrir este PDF.');
    }
  };

  // Desenha a página atual (uma vez por página)
  useEffect(() => {
    if (!arquivo || imagens[pagina]) return;
    let vivo = true;
    setProgresso('Carregando a página…');
    renderizarPaginas(arquivo.bytes, 1.4, [pagina + 1])
      .then(([img]) => { if (vivo) setImagens((x) => ({ ...x, [pagina]: img })); })
      .catch(() => vivo && setErro('Não foi possível mostrar esta página.'))
      .finally(() => vivo && setProgresso(null));
    return () => { vivo = false; };
  }, [arquivo, pagina]);

  const ponto = (e: PointerEvent) => {
    const r = folha.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  };
  const comecar = (e: PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const p = ponto(e);
    setDesenho({ x0: p.x, y0: p.y, x: p.x, y: p.y });
  };
  const arrastar = (e: PointerEvent) => { if (desenho) { const p = ponto(e); setDesenho({ ...desenho, x: p.x, y: p.y }); } };
  const terminar = () => {
    if (!desenho) return;
    const x = Math.min(desenho.x0, desenho.x), y = Math.min(desenho.y0, desenho.y);
    const largura = Math.abs(desenho.x - desenho.x0), altura = Math.abs(desenho.y - desenho.y0);
    setDesenho(null);
    // Clique sem arrastar na assinatura: caixa de tamanho padrão centrada no clique
    if (largura < 0.02 || altura < 0.01) {
      if (modo !== 'assinar') return;
      setAreas((a) => [...a, { pagina, x: Math.min(0.72, Math.max(0, desenho.x0 - 0.14)), y: Math.min(0.9, Math.max(0, desenho.y0 - 0.04)), largura: 0.28, altura: 0.08 }]);
      return;
    }
    setAreas((a) => [...a, { pagina, x, y, largura, altura }]);
  };

  const salvar = async () => {
    if (!arquivo) return;
    setErro('');
    try {
      if (modo === 'assinar') {
        if (!assinatura) throw new Error('Desenhe ou envie a assinatura primeiro.');
        if (!areas.length) throw new Error('Clique na página onde a assinatura deve entrar.');
        setProgresso('Assinando…');
        const { carimbarImagem } = await import('../lib/pdfEdicao');
        baixar(`${semExtensao(arquivo.nome)} - assinado.pdf`, await carimbarImagem(arquivo.bytes, deDataUrl(assinatura), areas));
      } else {
        if (!areas.length) throw new Error('Marque com o mouse as áreas a tarjar.');
        const bytes = await tarjar(arquivo.bytes, areas, (k, t) => setProgresso(`Tarjando: página ${k + 1} de ${t}…`));
        baixar(`${semExtensao(arquivo.nome)} - tarjado.pdf`, bytes);
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível gerar o PDF.');
    } finally {
      setProgresso(null);
    }
  };

  const daPagina = areas.map((a, i) => ({ a, i })).filter(({ a }) => a.pagina === pagina);
  const img = imagens[pagina];
  const titulo = modo === 'assinar' ? 'Assinar PDF' : 'Tarjar dados (LGPD)';
  const subtitulo = modo === 'assinar'
    ? 'Desenhe a assinatura, clique (ou arraste) na página onde ela deve entrar e baixe o PDF.'
    : 'Arraste sobre CPF, endereço ou dados de terceiros. A tarja é definitiva: o texto embaixo some do arquivo.';

  return (
    <>
      <Link to="/ferramentas/pdf" className="btn fantasma pequeno voltar"><Icone nome="seta-esq" tamanho={15} />Ferramentas de PDF</Link>
      <Topo titulo={titulo} subtitulo={subtitulo}>
        {arquivo && <button className="btn primario" onClick={salvar} disabled={!!progresso}><Icone nome="baixar" tamanho={16} />{modo === 'assinar' ? 'Baixar assinado' : 'Baixar tarjado'}</button>}
      </Topo>

      {!arquivo && (
        <div className="cartao">
          <div className="pdf-soltar" role="button" tabIndex={0}
            onClick={() => entrada.current?.click()}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && entrada.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); abrir(e.dataTransfer.files[0]); }}>
            <Icone nome="upload" tamanho={26} />
            <b>Solte aqui o PDF</b>
            <span>ou clique para escolher</span>
            <input ref={entrada} type="file" hidden accept="application/pdf,.pdf" onChange={(e) => { abrir(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        </div>
      )}
      {erro && <div className="erro mt">{erro}</div>}

      {arquivo && (
        <div className="pdf-editor">
          <div className="cartao pdf-editor-pagina">
            <div className="flex entre" style={{ marginBottom: 10 }}>
              <span className="flex">
                <button className="icone-btn" onClick={() => setPagina(pagina - 1)} disabled={pagina === 0} aria-label="Página anterior"><Icone nome="seta-esq" tamanho={16} /></button>
                <span className="num">Página {pagina + 1} de {arquivo.total}</span>
                <button className="icone-btn" onClick={() => setPagina(pagina + 1)} disabled={pagina >= arquivo.total - 1} aria-label="Próxima página"><Icone nome="seta-dir" tamanho={16} /></button>
              </span>
              <button className="btn fantasma pequeno" onClick={() => { setArquivo(null); setAreas([]); }}>Trocar arquivo</button>
            </div>
            {img ? (
              <div ref={folha} className={`pdf-folha ${modo}`} style={{ aspectRatio: `${img.largura} / ${img.altura}` }}
                onPointerDown={comecar} onPointerMove={arrastar} onPointerUp={terminar} onPointerCancel={() => setDesenho(null)}>
                <img src={img.url} alt={`Página ${pagina + 1}`} draggable={false} />
                {daPagina.map(({ a, i }) => (
                  <div key={i} className="pdf-area" style={{ left: `${a.x * 100}%`, top: `${a.y * 100}%`, width: `${a.largura * 100}%`, height: `${a.altura * 100}%` }}>
                    {modo === 'assinar' && assinatura && <img src={assinatura} alt="" draggable={false} />}
                    <button className="pdf-area-x" onClick={() => setAreas((x) => x.filter((_, k) => k !== i))} aria-label="Remover esta área">×</button>
                  </div>
                ))}
                {desenho && (
                  <div className="pdf-area desenhando" style={{
                    left: `${Math.min(desenho.x0, desenho.x) * 100}%`, top: `${Math.min(desenho.y0, desenho.y) * 100}%`,
                    width: `${Math.abs(desenho.x - desenho.x0) * 100}%`, height: `${Math.abs(desenho.y - desenho.y0) * 100}%`,
                  }} />
                )}
              </div>
            ) : <p className="mudo">{progresso || 'Carregando…'}</p>}
          </div>

          <div className="cartao pdf-opcoes">
            {modo === 'assinar' ? <PainelAssinatura valor={assinatura} aoMudar={setAssinatura} /> : (
              <>
                <h3>Como tarjar</h3>
                <ol className="mudo pdf-ajuda" style={{ paddingLeft: 18 }}>
                  <li>Arraste o mouse sobre cada dado a esconder.</li>
                  <li>Troque de página nas setas e repita.</li>
                  <li>Clique em <b>Baixar tarjado</b>.</li>
                </ol>
                <p className="mudo pdf-ajuda">As páginas com tarja viram imagem no arquivo novo: o texto escondido não pode ser copiado nem buscado. Guarde o original em local seguro.</p>
              </>
            )}
            <p className="mudo pdf-ajuda num">{areas.length} área(s) marcada(s){areas.length ? ` em ${new Set(areas.map((a) => a.pagina)).size} página(s)` : ''}.</p>
            {areas.length > 0 && <button className="btn pequeno" onClick={() => setAreas([])}>Limpar todas as áreas</button>}
            {progresso && <p className="mudo pdf-ajuda" aria-live="polite">{progresso}</p>}
            <p className="pdf-privado"><Icone nome="concluir" tamanho={14} />O PDF é processado neste computador e não é enviado a nenhum servidor.</p>
          </div>
        </div>
      )}
    </>
  );
}

/** Assinatura: desenhar com o mouse/dedo ou enviar uma imagem. Sai sempre como PNG com fundo transparente. */
function PainelAssinatura({ valor, aoMudar }: { valor: string | null; aoMudar: (png: string | null) => void }) {
  const [jeito, setJeito] = useState<'desenhar' | 'imagem'>('desenhar');
  const tela = useRef<HTMLCanvasElement>(null);
  const traco = useRef<{ x: number; y: number } | null>(null);
  const [vazio, setVazio] = useState(true);
  const arquivo = useRef<HTMLInputElement>(null);

  const pos = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * e.currentTarget.width, y: ((e.clientY - r.top) / r.height) * e.currentTarget.height };
  };
  const desenhar = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!traco.current) return;
    const ctx = e.currentTarget.getContext('2d')!;
    const p = pos(e);
    ctx.strokeStyle = '#10204a'; ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(traco.current.x, traco.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    traco.current = p;
    setVazio(false);
  };
  const usar = () => { if (tela.current && !vazio) aoMudar(tela.current.toDataURL('image/png')); };
  const limpar = () => { tela.current?.getContext('2d')!.clearRect(0, 0, tela.current.width, tela.current.height); setVazio(true); aoMudar(null); };

  const daImagem = async (f: File | undefined) => {
    if (!f) return;
    const bmp = await createImageBitmap(f).catch(() => null);
    if (!bmp) return;
    const c = document.createElement('canvas');
    const escala = Math.min(1, 900 / bmp.width);
    c.width = Math.round(bmp.width * escala); c.height = Math.round(bmp.height * escala);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    // Fundo branco da foto vira transparente (a assinatura fica por cima do texto sem caixa branca)
    const d = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < d.data.length; i += 4) if (d.data[i] > 215 && d.data[i + 1] > 215 && d.data[i + 2] > 215) d.data[i + 3] = 0;
    ctx.putImageData(d, 0, 0);
    aoMudar(c.toDataURL('image/png'));
  };

  return (
    <>
      <h3>Assinatura</h3>
      <Segmentos valor={jeito} aoMudar={setJeito} opcoes={[['desenhar', 'Desenhar'], ['imagem', 'Enviar imagem']]} />
      {jeito === 'desenhar' ? (
        <>
          <canvas ref={tela} width={560} height={200} className="pdf-assinatura-tela" aria-label="Área para desenhar a assinatura"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); traco.current = pos(e); }}
            onPointerMove={desenhar}
            onPointerUp={() => { traco.current = null; usar(); }}
            onPointerLeave={() => { if (traco.current) { traco.current = null; usar(); } }} />
          <div className="flex mt"><button className="btn pequeno" onClick={limpar}>Limpar</button></div>
        </>
      ) : (
        <>
          <button className="btn mt" onClick={() => arquivo.current?.click()}><Icone nome="upload" tamanho={15} />Escolher imagem da assinatura</button>
          <input ref={arquivo} type="file" hidden accept="image/png,image/jpeg,image/webp" onChange={(e) => { daImagem(e.target.files?.[0]); e.target.value = ''; }} />
          <p className="mudo pdf-ajuda">Foto da assinatura em papel branco. O fundo branco fica transparente.</p>
        </>
      )}
      {valor && <div className="pdf-assinatura-previa"><img src={valor} alt="Assinatura escolhida" /></div>}
      <p className="mudo pdf-ajuda">Depois, clique na página onde a assinatura deve entrar (ou arraste para definir o tamanho). Esta é uma assinatura em imagem, não uma assinatura digital com certificado ICP-Brasil.</p>
    </>
  );
}
