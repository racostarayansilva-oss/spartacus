// Organizar páginas: miniaturas do PDF para arrastar (nova ordem), girar e apagar. Tudo no navegador.
import { DragEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icone } from '../components/icones';
import { Topo } from '../components/ui';
import { baixar, ehPdf, renderizarPaginas, semExtensao, tamanhoLegivel, type PaginaRenderizada } from '../lib/pdf';

type Cartao = { indice: number; giro: number; img: PaginaRenderizada };

export default function OrganizarPdf() {
  const [arquivo, setArquivo] = useState<{ nome: string; bytes: Uint8Array } | null>(null);
  const [paginas, setPaginas] = useState<Cartao[]>([]);
  const [original, setOriginal] = useState<Cartao[]>([]);
  const [arrastando, setArrastando] = useState<number | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const [progresso, setProgresso] = useState<string | null>(null);
  const [erro, setErro] = useState('');
  const entrada = useRef<HTMLInputElement>(null);

  const abrir = async (f: File | undefined) => {
    if (!f) return;
    setErro('');
    if (!ehPdf(f)) return setErro('Escolha um arquivo PDF.');
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const imgs = await renderizarPaginas(bytes, 0.28, undefined, (k, t) => setProgresso(`Preparando as miniaturas: ${k + 1} de ${t}…`));
      const cartoes = imgs.map((img, indice) => ({ indice, giro: 0, img }));
      setArquivo({ nome: f.name, bytes });
      setPaginas(cartoes);
      setOriginal(cartoes);
    } catch (e) {
      setErro(String(e).includes('Password') ? 'Este PDF tem senha. Use "Desbloquear PDF" antes.' : 'Não foi possível abrir este PDF.');
    } finally {
      setProgresso(null);
    }
  };

  const girar = (i: number, graus: number) => setPaginas((x) => x.map((p, k) => (k === i ? { ...p, giro: (p.giro + graus + 360) % 360 } : p)));
  const apagar = (i: number) => setPaginas((x) => x.filter((_, k) => k !== i));
  const mover = (de: number, para: number) => setPaginas((x) => {
    if (para < 0 || para >= x.length || de === para) return x;
    const y = [...x];
    const [p] = y.splice(de, 1);
    y.splice(para, 0, p);
    return y;
  });
  const soltar = (e: DragEvent, i: number) => { e.preventDefault(); if (arrastando !== null) mover(arrastando, i); setArrastando(null); setSobre(null); };

  const salvar = async () => {
    if (!arquivo) return;
    setErro('');
    setProgresso('Montando o PDF…');
    try {
      const { organizar } = await import('../lib/pdfEdicao');
      const bytes = await organizar(arquivo.bytes, paginas.map((p) => ({ indice: p.indice, giro: p.giro })));
      baixar(`${semExtensao(arquivo.nome)} - organizado.pdf`, bytes);
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível montar o PDF.');
    } finally {
      setProgresso(null);
    }
  };

  const mudou = JSON.stringify(paginas.map((p) => [p.indice, p.giro])) !== JSON.stringify(original.map((p) => [p.indice, p.giro]));

  return (
    <>
      <Link to="/ferramentas/pdf" className="btn fantasma pequeno voltar"><Icone nome="seta-esq" tamanho={15} />Ferramentas de PDF</Link>
      <Topo titulo="Organizar páginas" subtitulo="Arraste as miniaturas para mudar a ordem. Gire ou apague o que precisar e baixe o PDF novo.">
        {arquivo && (
          <>
            <button className="btn" onClick={() => setPaginas(original)} disabled={!mudou || !!progresso}>Desfazer tudo</button>
            <button className="btn primario" onClick={salvar} disabled={!paginas.length || !!progresso}><Icone nome="baixar" tamanho={16} />Baixar PDF ({paginas.length} pág.)</button>
          </>
        )}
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

      {progresso && <p className="mudo" aria-live="polite">{progresso}</p>}
      {erro && <div className="erro mt">{erro}</div>}

      {arquivo && (
        <>
          <p className="mudo" style={{ marginTop: 0 }}>
            <b>{arquivo.nome}</b> · {tamanhoLegivel(arquivo.bytes.length)} · {original.length} página(s) no original
            <button className="btn fantasma pequeno" style={{ marginLeft: 8 }} onClick={() => { if (mudou && !confirm('Trocar de arquivo descarta as alterações nas páginas. Continuar?')) return; setArquivo(null); setPaginas([]); setOriginal([]); }}>Trocar arquivo</button>
          </p>
          <ol className="pdf-miniaturas">
            {paginas.map((p, i) => (
              <li key={p.indice} draggable
                className={`${arrastando === i ? 'arrastando' : ''}${sobre === i && arrastando !== i ? ' sobre' : ''}`}
                onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setArrastando(i); }}
                onDragEnd={() => { setArrastando(null); setSobre(null); }}
                onDragOver={(e) => { e.preventDefault(); if (sobre !== i) setSobre(i); }}
                onDrop={(e) => soltar(e, i)}>
                <div className="pdf-mini-img">
                  <img src={p.img.url} alt={`Página ${p.indice + 1}`} style={{ transform: `rotate(${p.giro}deg)` }} draggable={false} />
                </div>
                <div className="pdf-mini-rodape">
                  <span className="num">{i + 1}{p.indice !== i ? <span className="mudo"> (era {p.indice + 1})</span> : ''}</span>
                  <span className="pdf-mini-acoes">
                    <button className="icone-btn" title="Mover para a esquerda" aria-label="Mover para a esquerda" onClick={() => mover(i, i - 1)} disabled={i === 0}><Icone nome="seta-esq" tamanho={14} /></button>
                    <button className="icone-btn" title="Girar" aria-label={`Girar página ${i + 1}`} onClick={() => girar(i, 90)}><Icone nome="recarregar" tamanho={14} /></button>
                    <button className="icone-btn" title="Apagar" aria-label={`Apagar página ${i + 1}`} onClick={() => apagar(i)}><Icone nome="lixeira" tamanho={14} /></button>
                    <button className="icone-btn" title="Mover para a direita" aria-label="Mover para a direita" onClick={() => mover(i, i + 1)} disabled={i === paginas.length - 1}><Icone nome="seta-dir" tamanho={14} /></button>
                  </span>
                </div>
              </li>
            ))}
          </ol>
          {!paginas.length && <div className="erro">Todas as páginas foram apagadas. Clique em "Desfazer tudo".</div>}
          <p className="pdf-privado"><Icone nome="concluir" tamanho={14} />O PDF é processado neste computador e não é enviado a nenhum servidor.</p>
        </>
      )}
    </>
  );
}
