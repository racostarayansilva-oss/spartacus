// Ferramentas de PDF (estilo iLovePDF) que seguem o mesmo roteiro: escolher arquivo(s), opções, processar e baixar.
// Quase tudo roda no navegador; as marcadas "servidor" mandam o arquivo ao Spartacus, que converte e devolve
// na hora (nada fica guardado). Organizar, Assinar e Tarjar têm telas próprias (OrganizarPdf, EditorPdf).
import { DragEvent, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icone } from '../components/icones';
import { Campo, Segmentos, Topo } from '../components/ui';
import { api } from '../api';
import { emBase64, deBase64Arquivo } from '../arquivosModelos';
import {
  baixar, comprimir, contarPaginas, dividir, ehImagem, ehPdf, extrairTexto, imagensParaPdf, juntar, ModoDivisao, NivelCompressao, NIVEIS,
  OpcoesImagem, pdfParaImagens, Saida, semExtensao, tamanhoLegivel, zipar,
} from '../lib/pdf';
import type { OpcoesMarca, OpcoesNumeros, Margens } from '../lib/pdfEdicao';
import { infoPdf, type IdFerramentaPdf } from '../lib/ferramentasPdf';

export type TipoFerramenta = Exclude<IdFerramentaPdf, 'organizar' | 'assinar' | 'tarjar'>;

const PDF = 'application/pdf,.pdf';
const OFFICE = '.docx,.doc,.odt,.rtf,.txt,.xlsx,.xls,.ods,.csv,.pptx,.ppt,.odp';
const ehOffice = (f: File) => /\.(docx?|odt|rtf|txt|xlsx?|ods|csv|pptx?|odp)$/i.test(f.name);

const ENTRADA: Record<TipoFerramenta, { aceita: string; varios: boolean; dica: string; acao: string }> = {
  juntar: { aceita: `${PDF},image/jpeg,image/png,image/webp`, varios: true, dica: 'Solte aqui os PDFs e imagens', acao: 'Juntar arquivos' },
  dividir: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF que será dividido', acao: 'Dividir' },
  remover: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF', acao: 'Remover páginas' },
  extrair: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF', acao: 'Extrair páginas' },
  comprimir: { aceita: PDF, varios: true, dica: 'Solte aqui um ou mais PDFs', acao: 'Comprimir' },
  reparar: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF com defeito', acao: 'Reparar' },
  imagens: { aceita: 'image/jpeg,image/png,image/webp,image/gif,image/bmp', varios: true, dica: 'Solte aqui as imagens (JPG, PNG ou WebP)', acao: 'Gerar PDF' },
  office: { aceita: OFFICE, varios: false, dica: 'Solte aqui o arquivo do Word, Excel ou PowerPoint', acao: 'Converter para PDF' },
  pdfjpg: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF', acao: 'Converter em imagens' },
  pdfword: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF', acao: 'Converter para Word' },
  pdftexto: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF', acao: 'Extrair o texto' },
  girar: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF', acao: 'Girar' },
  numeros: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF', acao: 'Numerar páginas' },
  marca: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF', acao: 'Aplicar marca-d\'água' },
  cortar: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF', acao: 'Cortar' },
  proteger: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF', acao: 'Proteger com senha' },
  desbloquear: { aceita: PDF, varios: false, dica: 'Solte aqui o PDF protegido', acao: 'Desbloquear' },
};

type Item = { id: string; arquivo: File; paginas?: number };
type Resultado = { saidas: (Saida & { antes?: number; aviso?: string })[]; nota?: string; texto?: string; zip?: string };

const edicao = () => import('../lib/pdfEdicao');
const bytesDe = async (f: File) => new Uint8Array(await f.arrayBuffer());

export default function FerramentaPdf({ tipo }: { tipo: TipoFerramenta }) {
  const info = infoPdf(tipo)!;
  const ent = ENTRADA[tipo];
  const [itens, setItens] = useState<Item[]>([]);
  const [arrastando, setArrastando] = useState(false);
  const [erro, setErro] = useState('');
  const [progresso, setProgresso] = useState<string | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [nome, setNome] = useState('');
  // Opções de cada ferramenta
  const [nivel, setNivel] = useState<NivelCompressao>('recomendada');
  const [modo, setModo] = useState<ModoDivisao['tipo']>('intervalos');
  const [intervalos, setIntervalos] = useState('');
  const [porArquivo, setPorArquivo] = useState(10);
  const [mb, setMb] = useState(5);
  const [img, setImg] = useState<OpcoesImagem>({ pagina: 'a4', margem: 20 });
  const [paginas, setPaginas] = useState('');
  const [giro, setGiro] = useState<'90' | '180' | '270'>('90');
  const [numeros, setNumeros] = useState<OpcoesNumeros>({ posicao: 'base-direita', formato: 'n-de-t', inicio: 1, tamanho: 10, pularPrimeira: false });
  const [marca, setMarca] = useState<OpcoesMarca>({ texto: 'CÓPIA', tamanho: 72, opacidade: 0.18, cor: 'cinza', diagonal: true });
  const [margens, setMargens] = useState<Margens>({ topo: 5, base: 5, esquerda: 5, direita: 5 });
  const [jpg, setJpg] = useState<{ formato: 'jpg' | 'png'; dpi: number }>({ formato: 'jpg', dpi: 150 });
  const [senha, setSenha] = useState('');
  const [senha2, setSenha2] = useState('');
  const entrada = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);

  const aceito = (f: File) => (tipo === 'imagens' ? ehImagem(f) : tipo === 'juntar' ? ehPdf(f) || ehImagem(f) : tipo === 'office' ? ehOffice(f) : ehPdf(f));

  const adicionar = async (lista: FileList | File[]) => {
    setErro(''); setResultado(null);
    const todos = Array.from(lista);
    const validos = todos.filter(aceito);
    if (validos.length < todos.length) setErro(`${todos.length - validos.length} arquivo(s) ignorado(s): formato não aceito nesta ferramenta.`);
    if (!validos.length) return;
    const novos = validos.map((arquivo) => ({ id: `${arquivo.name}-${arquivo.size}-${Math.random().toString(36).slice(2, 7)}`, arquivo }));
    setItens((x) => (ent.varios ? [...x, ...novos] : novos.slice(0, 1)));
    if (!nome) setNome(semExtensao(validos[0].name));
    // Desbloquear: o PDF tem senha e não dá para contar as páginas antes
    if (tipo === 'desbloquear' || tipo === 'reparar') return;
    for (const n of novos.filter((i) => ehPdf(i.arquivo))) {
      contarPaginas(n.arquivo)
        .then((p) => setItens((x) => x.map((i) => (i.id === n.id ? { ...i, paginas: p } : i))))
        .catch((e) => setErro(e.message));
    }
  };

  const soltar = (e: DragEvent) => { e.preventDefault(); setArrastando(false); adicionar(e.dataTransfer.files); };
  const mover = (i: number, d: -1 | 1) => setItens((x) => { const y = [...x]; const j = i + d; if (j < 0 || j >= y.length) return x; [y[i], y[j]] = [y[j], y[i]]; return y; });
  const remover = (id: string) => { setItens((x) => x.filter((i) => i.id !== id)); setResultado(null); };
  const limpar = () => { setItens([]); setResultado(null); setErro(''); setNome(''); };

  const nomeFinal = (sufixo = '') => `${(nome.trim() || 'documento').replace(/[\\/:*?"<>|]/g, '-')}${sufixo}.pdf`;
  const um = () => itens[0].arquivo;
  const base = () => semExtensao(um().name);

  /** Ferramentas que o servidor faz (LibreOffice / qpdf). */
  const noServidor = async (acao: string, extra: Record<string, string> = {}): Promise<Saida> => {
    setProgresso('Enviando ao servidor e convertendo… (pode levar até um minuto)');
    const f = um();
    const r = await api<{ arquivo: string; nome: string }>('pdf/converter', {
      method: 'POST', body: JSON.stringify({ acao, arquivo: emBase64(await bytesDe(f)), nome: f.name, ...extra }),
    });
    return { nome: r.nome, bytes: deBase64Arquivo(r.arquivo) };
  };

  const executar = async () => {
    setErro(''); setResultado(null);
    try {
      const ed = await edicao();
      switch (tipo) {
        case 'comprimir': {
          const saidas: Resultado['saidas'] = [];
          for (const [k, it] of itens.entries()) {
            const r = await comprimir(it.arquivo, nivel, (f, t) => setProgresso(`Comprimindo ${itens.length > 1 ? `arquivo ${k + 1} de ${itens.length}, ` : ''}página ${f + 1} de ${t}…`));
            const aviso = r.bytes.length >= it.arquivo.size ? 'Este arquivo já estava otimizado; a versão original foi mantida.' : r.rasterizado ? undefined : 'Arquivo reorganizado sem perda de qualidade.';
            saidas.push({ nome: `${semExtensao(it.arquivo.name)} - comprimido.pdf`, bytes: r.bytes, antes: it.arquivo.size, aviso });
          }
          return setResultado({ saidas, nota: 'Na compressão, as páginas viram imagem: o texto deixa de ser selecionável. Guarde o original.' });
        }
        case 'dividir': {
          const m: ModoDivisao = modo === 'intervalos' ? { tipo: 'intervalos', texto: intervalos } : modo === 'paginas' ? { tipo: 'paginas', n: porArquivo } : { tipo: 'tamanho', mb };
          const saidas = await dividir(um(), m, (f, t) => setProgresso(`Separando ${f + 1} de ${t}…`));
          const grande = m.tipo === 'tamanho' ? saidas.filter((s) => s.bytes.length > mb * 1024 * 1024).length : 0;
          return setResultado({ saidas, nota: grande ? `${grande} página(s) sozinha(s) já passam de ${mb} MB. Comprima essas partes antes de enviar.` : undefined });
        }
        case 'imagens':
          setProgresso('Montando o PDF…');
          return setResultado({ saidas: [{ nome: nomeFinal(), bytes: await imagensParaPdf(itens.map((i) => i.arquivo), img) }] });
        case 'juntar': {
          const bytes = await juntar(itens.map((i) => i.arquivo), (i) => setProgresso(`Juntando arquivo ${i + 1} de ${itens.length}…`));
          return setResultado({ saidas: [{ nome: nomeFinal(), bytes }] });
        }
        case 'remover':
        case 'extrair': {
          const total = itens[0].paginas ?? (await contarPaginas(um()));
          const lista = ed.lerPaginas(paginas, total);
          const bytes = await ed.selecionarPaginas(await bytesDe(um()), lista, tipo === 'extrair' ? 'manter' : 'remover');
          const sufixo = tipo === 'extrair' ? ` - páginas ${paginas.replace(/\s+/g, '')}` : ' - editado';
          return setResultado({ saidas: [{ nome: `${base()}${sufixo}.pdf`, bytes }], nota: `${tipo === 'extrair' ? 'Ficaram' : 'Saíram'} ${lista.length} página(s).` });
        }
        case 'girar': {
          const total = itens[0].paginas ?? (await contarPaginas(um()));
          const alvo = paginas.trim() ? ed.lerPaginas(paginas, total) : [];
          return setResultado({ saidas: [{ nome: `${base()} - girado.pdf`, bytes: await ed.girar(await bytesDe(um()), Number(giro), alvo) }] });
        }
        case 'numeros':
          return setResultado({ saidas: [{ nome: `${base()} - numerado.pdf`, bytes: await ed.numerar(await bytesDe(um()), numeros) }] });
        case 'marca':
          return setResultado({ saidas: [{ nome: `${base()} - marca-dagua.pdf`, bytes: await ed.marcaDagua(await bytesDe(um()), marca) }] });
        case 'cortar':
          return setResultado({ saidas: [{ nome: `${base()} - cortado.pdf`, bytes: await ed.cortar(await bytesDe(um()), margens) }] });
        case 'pdfjpg': {
          const saidas = await pdfParaImagens(um(), jpg.formato, jpg.dpi, (f, t) => setProgresso(`Convertendo página ${f + 1} de ${t}…`));
          return setResultado({ saidas, zip: saidas.length > 1 ? `${base()} - imagens.zip` : undefined });
        }
        case 'pdftexto': {
          setProgresso('Lendo o texto…');
          const r = await extrairTexto(um());
          const total = itens[0].paginas ?? 0;
          const nota = r.paginasSemTexto === total && total
            ? 'Este PDF não tem texto (é uma digitalização ou foto). Para ler o texto seria preciso OCR.'
            : r.paginasSemTexto ? `${r.paginasSemTexto} página(s) sem texto: provavelmente digitalizadas.` : undefined;
          return setResultado({ saidas: [{ nome: `${base()}.txt`, bytes: new TextEncoder().encode(r.texto) }], texto: r.texto, nota });
        }
        case 'office':
          return setResultado({ saidas: [await noServidor('office')] });
        case 'pdfword':
          return setResultado({ saidas: [await noServidor('pdf-word')], nota: 'Confira a formatação no Word: tabelas e colunas podem precisar de ajuste. PDF digitalizado vira imagem, sem texto editável.' });
        case 'reparar':
          return setResultado({ saidas: [await noServidor('reparar')] });
        case 'proteger':
          if (senha.length < 4) throw new Error('A senha precisa ter pelo menos 4 caracteres.');
          if (senha !== senha2) throw new Error('As duas senhas não são iguais.');
          return setResultado({ saidas: [await noServidor('proteger', { senha })], nota: 'Guarde a senha: sem ela, nem o Spartacus consegue abrir o arquivo.' });
        case 'desbloquear':
          return setResultado({ saidas: [await noServidor('desbloquear', { senha })] });
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : 'Não foi possível processar os arquivos.');
    } finally {
      setProgresso(null);
    }
  };

  const total = itens.reduce((s, i) => s + i.arquivo.size, 0);
  const qtdPaginas = itens.reduce((s, i) => s + (i.paginas ?? (ehImagem(i.arquivo) ? 1 : 0)), 0);
  const precisaPaginas = tipo === 'remover' || tipo === 'extrair' || (tipo === 'dividir' && modo === 'intervalos');
  const pronto = itens.length > 0 && (tipo !== 'juntar' || itens.length > 1)
    && (!precisaPaginas || (tipo === 'dividir' ? intervalos.trim() : paginas.trim()))
    && (tipo !== 'proteger' || (senha && senha2)) && (tipo !== 'marca' || marca.texto.trim());
  const baixarTudo = async () => {
    if (!resultado) return;
    if (resultado.zip) return baixar(resultado.zip, await zipar(resultado.saidas));
    resultado.saidas.forEach((s, i) => setTimeout(() => baixar(s.nome, s.bytes), i * 350));
  };

  return (
    <>
      <Link to="/ferramentas/pdf" className="btn fantasma pequeno voltar"><Icone nome="seta-esq" tamanho={15} />Ferramentas de PDF</Link>
      <Topo titulo={info.titulo} subtitulo={info.descricao} />

      <div className="pdf-layout">
        <div className="cartao">
          <div
            className={`pdf-soltar ${arrastando ? 'ativo' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setArrastando(true); }}
            onDragLeave={() => setArrastando(false)}
            onDrop={soltar}
            onClick={() => entrada.current?.click()}
            role="button" tabIndex={0}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && entrada.current?.click()}
          >
            <Icone nome="upload" tamanho={26} />
            <b>{ent.dica}</b>
            <span>ou clique para escolher {ent.varios ? 'os arquivos' : 'o arquivo'}</span>
            <input ref={entrada} type="file" hidden accept={ent.aceita} multiple={ent.varios} onChange={(e) => { if (e.target.files) adicionar(e.target.files); e.target.value = ''; }} />
          </div>
          {tipo === 'imagens' && (
            <>
              <button className="btn mt pdf-camera" onClick={() => camera.current?.click()}><Icone nome="imagem" tamanho={16} />Tirar foto com a câmera (celular)</button>
              <input ref={camera} type="file" hidden accept="image/*" capture="environment" onChange={(e) => { if (e.target.files) adicionar(e.target.files); e.target.value = ''; }} />
            </>
          )}

          {itens.length > 0 && (
            <>
              <div className="pdf-lista-cab">
                <span className="mudo">{itens.length} arquivo{itens.length > 1 ? 's' : ''} · {tamanhoLegivel(total)}{qtdPaginas ? ` · ${qtdPaginas} página${qtdPaginas > 1 ? 's' : ''}` : ''}</span>
                <button className="btn fantasma pequeno" onClick={limpar}>Limpar</button>
              </div>
              <ol className="pdf-lista">
                {itens.map((it, i) => (
                  <li key={it.id}>
                    <span className="pdf-ordem num">{i + 1}</span>
                    <Icone nome={ehImagem(it.arquivo) ? 'imagem' : 'documentos'} tamanho={18} />
                    <span className="pdf-nome">
                      <b title={it.arquivo.name}>{it.arquivo.name}</b>
                      <span className="mudo">{tamanhoLegivel(it.arquivo.size)}{it.paginas ? ` · ${it.paginas} pág.` : ''}</span>
                    </span>
                    {ent.varios && itens.length > 1 && (
                      <>
                        <button className="icone-btn" onClick={() => mover(i, -1)} disabled={i === 0} aria-label="Subir" title="Subir"><Icone nome="seta-cima" tamanho={14} /></button>
                        <button className="icone-btn" onClick={() => mover(i, 1)} disabled={i === itens.length - 1} aria-label="Descer" title="Descer"><Icone nome="seta-baixo" tamanho={14} /></button>
                      </>
                    )}
                    <button className="icone-btn" onClick={() => remover(it.id)} aria-label={`Remover ${it.arquivo.name}`} title="Remover"><Icone nome="fechar" tamanho={14} /></button>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>

        <div className="cartao pdf-opcoes">
          <h3>Opções</h3>
          {tipo === 'comprimir' && (
            <div className="pdf-niveis" role="radiogroup" aria-label="Nível de compressão">
              {(Object.keys(NIVEIS) as NivelCompressao[]).map((k) => (
                <label key={k} className={nivel === k ? 'ativo' : ''}>
                  <input type="radio" name="nivel" checked={nivel === k} onChange={() => setNivel(k)} />
                  <span><b>{NIVEIS[k].rotulo}</b><span>{NIVEIS[k].detalhe}</span></span>
                </label>
              ))}
            </div>
          )}

          {tipo === 'dividir' && (
            <>
              <Segmentos valor={modo} aoMudar={setModo} opcoes={[['intervalos', 'Intervalos'], ['paginas', 'N páginas'], ['tamanho', 'Tamanho']]} />
              <div className="mt">
                {modo === 'intervalos' && <Campo rotulo="Páginas de cada arquivo"><input value={intervalos} onChange={(e) => setIntervalos(e.target.value)} placeholder="Ex.: 1-3, 4-10, 11-" /></Campo>}
                {modo === 'intervalos' && <p className="mudo pdf-ajuda">Cada intervalo vira um arquivo. "11-" vai da página 11 até o fim.</p>}
                {modo === 'paginas' && <Campo rotulo="Páginas por arquivo"><input type="number" min={1} value={porArquivo} onChange={(e) => setPorArquivo(Math.max(1, Number(e.target.value) || 1))} /></Campo>}
                {modo === 'tamanho' && (
                  <>
                    <Campo rotulo="Tamanho máximo de cada parte (MB)"><input type="number" min={0.5} step={0.5} value={mb} onChange={(e) => setMb(Math.max(0.5, Number(e.target.value) || 5))} /></Campo>
                    <p className="mudo pdf-ajuda">Use o limite por arquivo do sistema onde vai protocolar (PJe, Meu INSS etc.).</p>
                  </>
                )}
              </div>
            </>
          )}

          {(tipo === 'remover' || tipo === 'extrair' || tipo === 'girar') && (
            <>
              <Campo rotulo={tipo === 'girar' ? 'Quais páginas (vazio = todas)' : tipo === 'remover' ? 'Páginas a remover' : 'Páginas a manter'}>
                <input value={paginas} onChange={(e) => setPaginas(e.target.value)} placeholder="Ex.: 1-3, 5, 8-" />
              </Campo>
              {itens[0]?.paginas && <p className="mudo pdf-ajuda">O documento tem {itens[0].paginas} página(s). Para ver as miniaturas, use <Link to="/ferramentas/organizar">Organizar páginas</Link>.</p>}
            </>
          )}
          {tipo === 'girar' && (
            <div className="mt"><Segmentos valor={giro} aoMudar={setGiro} opcoes={[['90', '↻ 90°'], ['180', '180°'], ['270', '↺ 90°']]} /></div>
          )}

          {tipo === 'numeros' && (
            <div className="grade" style={{ gap: 12 }}>
              <Campo rotulo="Posição">
                <select value={numeros.posicao} onChange={(e) => setNumeros({ ...numeros, posicao: e.target.value as OpcoesNumeros['posicao'] })}>
                  <option value="base-direita">Embaixo, à direita</option><option value="base-centro">Embaixo, no centro</option><option value="base-esquerda">Embaixo, à esquerda</option>
                  <option value="topo-direita">Em cima, à direita</option><option value="topo-centro">Em cima, no centro</option>
                </select>
              </Campo>
              <Campo rotulo="Formato">
                <select value={numeros.formato} onChange={(e) => setNumeros({ ...numeros, formato: e.target.value as OpcoesNumeros['formato'] })}>
                  <option value="n-de-t">3 de 20</option><option value="n">3</option><option value="pagina-n">Página 3</option>
                </select>
              </Campo>
              <div className="linha-campos">
                <Campo rotulo="Começar no número"><input type="number" min={1} value={numeros.inicio} onChange={(e) => setNumeros({ ...numeros, inicio: Math.max(1, Number(e.target.value) || 1) })} /></Campo>
                <Campo rotulo="Tamanho da letra"><input type="number" min={6} max={24} value={numeros.tamanho} onChange={(e) => setNumeros({ ...numeros, tamanho: Math.min(24, Math.max(6, Number(e.target.value) || 10)) })} /></Campo>
              </div>
              <label className="flex"><input type="checkbox" checked={numeros.pularPrimeira} onChange={(e) => setNumeros({ ...numeros, pularPrimeira: e.target.checked })} />Não numerar a primeira página (capa)</label>
            </div>
          )}

          {tipo === 'marca' && (
            <div className="grade" style={{ gap: 12 }}>
              <Campo rotulo="Texto"><input value={marca.texto} onChange={(e) => setMarca({ ...marca, texto: e.target.value })} maxLength={60} placeholder="CÓPIA" /></Campo>
              <div className="linha-campos">
                <Campo rotulo="Cor">
                  <select value={marca.cor} onChange={(e) => setMarca({ ...marca, cor: e.target.value as OpcoesMarca['cor'] })}>
                    <option value="cinza">Cinza</option><option value="vermelho">Vermelho</option><option value="azul">Azul</option>
                  </select>
                </Campo>
                <Campo rotulo={`Transparência (${Math.round((1 - marca.opacidade) * 100)}%)`}>
                  <input type="range" min={0.05} max={0.6} step={0.01} value={marca.opacidade} onChange={(e) => setMarca({ ...marca, opacidade: Number(e.target.value) })} />
                </Campo>
              </div>
              <label className="flex"><input type="checkbox" checked={marca.diagonal} onChange={(e) => setMarca({ ...marca, diagonal: e.target.checked })} />Na diagonal</label>
            </div>
          )}

          {tipo === 'cortar' && (
            <>
              <div className="linha-campos">
                {(['topo', 'base', 'esquerda', 'direita'] as const).map((k) => (
                  <Campo key={k} rotulo={`${k === 'topo' ? 'Em cima' : k === 'base' ? 'Embaixo' : k === 'esquerda' ? 'Esquerda' : 'Direita'} (mm)`}>
                    <input type="number" min={0} max={100} value={margens[k]} onChange={(e) => setMargens({ ...margens, [k]: Math.max(0, Number(e.target.value) || 0) })} />
                  </Campo>
                ))}
              </div>
              <p className="mudo pdf-ajuda">Vale para todas as páginas. 10 mm = 1 cm.</p>
            </>
          )}

          {tipo === 'pdfjpg' && (
            <div className="grade" style={{ gap: 12 }}>
              <Segmentos valor={jpg.formato} aoMudar={(v) => setJpg({ ...jpg, formato: v })} opcoes={[['jpg', 'JPG'], ['png', 'PNG']]} />
              <Campo rotulo="Qualidade">
                <select value={jpg.dpi} onChange={(e) => setJpg({ ...jpg, dpi: Number(e.target.value) })}>
                  <option value={100}>Normal (100 dpi)</option><option value={150}>Boa (150 dpi)</option><option value={300}>Alta (300 dpi, arquivos maiores)</option>
                </select>
              </Campo>
            </div>
          )}

          {tipo === 'proteger' && (
            <div className="grade" style={{ gap: 12 }}>
              <Campo rotulo="Senha para abrir"><input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" maxLength={64} /></Campo>
              <Campo rotulo="Repita a senha"><input type="password" value={senha2} onChange={(e) => setSenha2(e.target.value)} autoComplete="new-password" maxLength={64} /></Campo>
            </div>
          )}
          {tipo === 'desbloquear' && (
            <Campo rotulo="Senha do PDF"><input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="off" /></Campo>
          )}

          {tipo === 'imagens' && (
            <div className="grade" style={{ gap: 12 }}>
              <Campo rotulo="Tamanho da página">
                <select value={img.pagina} onChange={(e) => setImg({ ...img, pagina: e.target.value as OpcoesImagem['pagina'] })}>
                  <option value="a4">A4 (recomendado)</option>
                  <option value="imagem">Mesmo tamanho da imagem</option>
                </select>
              </Campo>
              {img.pagina === 'a4' && (
                <Campo rotulo="Margem">
                  <select value={img.margem} onChange={(e) => setImg({ ...img, margem: Number(e.target.value) })}>
                    <option value={0}>Sem margem</option><option value={20}>Pequena</option><option value={45}>Normal</option>
                  </select>
                </Campo>
              )}
            </div>
          )}

          {(tipo === 'imagens' || tipo === 'juntar') && (
            <div className="mt"><Campo rotulo="Nome do arquivo final"><input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="documento" /></Campo></div>
          )}
          {tipo === 'juntar' && itens.length === 1 && <p className="mudo pdf-ajuda">Adicione pelo menos mais um arquivo para juntar.</p>}
          {['reparar', 'office', 'pdfword', 'pdftexto'].includes(tipo) && !itens.length && <p className="mudo pdf-ajuda">Escolha o arquivo e clique no botão abaixo.</p>}

          <button className="btn primario pdf-executar" onClick={executar} disabled={!pronto || !!progresso}>
            {progresso ? 'Processando…' : ent.acao}
          </button>
          {progresso && <p className="mudo pdf-ajuda" aria-live="polite">{progresso}</p>}
          {erro && <div className="erro mt">{erro}</div>}
          <p className="pdf-privado">
            <Icone nome="concluir" tamanho={14} />
            {info.onde === 'navegador'
              ? 'Os arquivos são processados neste computador e não são enviados a nenhum servidor.'
              : 'O arquivo vai ao servidor do Spartacus só para a conversão e é apagado em seguida. Limite: 10 MB.'}
          </p>
        </div>
      </div>

      {resultado && (
        <div className="cartao secao">
          <div className="cartao-cab">
            <h3>Pronto</h3>
            {resultado.saidas.length > 1 && <button className="btn" onClick={baixarTudo}><Icone nome="baixar" tamanho={16} />{resultado.zip ? 'Baixar tudo (.zip)' : `Baixar todos (${resultado.saidas.length})`}</button>}
          </div>
          {resultado.texto !== undefined && (
            <>
              <textarea className="pdf-texto" readOnly value={resultado.texto} rows={14} aria-label="Texto extraído" />
              <div className="flex mt"><button className="btn pequeno" onClick={() => navigator.clipboard?.writeText(resultado.texto || '')}><Icone nome="copiar" tamanho={14} />Copiar o texto</button></div>
            </>
          )}
          <ul className="pdf-resultado">
            {resultado.saidas.map((s) => {
              const reducao = s.antes ? Math.round((1 - s.bytes.length / s.antes) * 100) : null;
              return (
                <li key={s.nome}>
                  <span className="pdf-nome">
                    <b>{s.nome}</b>
                    <span className="mudo num">
                      {s.antes ? `${tamanhoLegivel(s.antes)} → ${tamanhoLegivel(s.bytes.length)}` : tamanhoLegivel(s.bytes.length)}
                      {reducao !== null && reducao > 0 && <span className="pdf-reducao"> · {reducao}% menor</span>}
                    </span>
                    {s.aviso && <span className="mudo">{s.aviso}</span>}
                  </span>
                  <button className="btn pequeno" onClick={() => baixar(s.nome, s.bytes)}><Icone nome="baixar" tamanho={14} />Baixar</button>
                </li>
              );
            })}
          </ul>
          {resultado.nota && <p className="mudo pdf-ajuda">{resultado.nota}</p>}
        </div>
      )}
    </>
  );
}
