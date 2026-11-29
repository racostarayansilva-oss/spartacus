// Robô gerador a partir dos modelos Word do escritório: enviar o .docx marcado com {{campo}},
// escolher o cliente (e o processo, se quiser), responder o que o modelo pergunta e baixar em Word ou PDF.
import { ChangeEvent, useMemo, useRef, useState } from 'react';
import { alterar, Banco, novoId, useBanco, usuarioAtual } from '../store';
import { Campo, Topo, Vazio } from '../components/ui';
import { Icone } from '../components/icones';
import { api } from '../api';
import { hoje } from '../lib/datas';
import { BENEFICIOS } from '../lib/dossie';
import { useDadosDocumento } from '../dadosDocumento';
import {
  CAMPOS, campoConhecido, dadosDoModelo, ehConcordancia, ErroModelo, gerarDocx, lerMarcadores, ModeloWord, nomeArquivo, perguntas,
} from '../lib/modelosWord';
import {
  apagarArquivoModelo, baixarArquivoModelo, baixarNoComputador, caminhoDoModelo, caminhoNoDossie, deBase64Arquivo, emBase64,
  salvarArquivo, salvarArquivoModelo, TIPO_DOCX,
} from '../arquivosModelos';
const rotuloPergunta = (m: string) => m.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const mensagemDeErro = (e: unknown) =>
  e instanceof ErroModelo ? [e.message, ...e.detalhes].join(' · ') : String((e as Error)?.message || e);

export default function ModelosWord({ aoVoltar }: { aoVoltar: () => void }) {
  const b = useBanco();
  const modelos = b.config.modelosWord || [];
  const [aberto, setAberto] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [ajuda, setAjuda] = useState(modelos.length === 0);
  const entrada = useRef<HTMLInputElement>(null);
  const substituir = useRef<string | null>(null);

  const escolherArquivo = (idSubstituir: string | null) => { substituir.current = idSubstituir; entrada.current?.click(); };

  const enviar = async (e: ChangeEvent<HTMLInputElement>) => {
    const arq = e.target.files?.[0];
    e.target.value = '';
    if (!arq) return;
    setMsg(null);
    if (!/\.docx$/i.test(arq.name)) return setMsg({ tipo: 'erro', texto: 'Envie um arquivo do Word em .docx (no Word: Salvar como → Documento do Word).' });
    if (arq.size > 10 * 1024 * 1024) return setMsg({ tipo: 'erro', texto: 'O modelo passa de 10 MB. Reduza as imagens no Word e envie de novo.' });
    setEnviando(true);
    try {
      const bytes = new Uint8Array(await arq.arrayBuffer());
      const marcadores = lerMarcadores(bytes);
      const existente = modelos.find((m) => m.id === substituir.current);
      const id = existente?.id || novoId();
      const caminho = existente?.arquivo || caminhoDoModelo(id);
      await salvarArquivoModelo(caminho, bytes);
      const modelo: ModeloWord = {
        id, nome: existente?.nome || arq.name.replace(/\.docx$/i, ''), arquivo: caminho, tamanho: arq.size, marcadores,
        enviadoEm: new Date().toISOString(), enviadoPor: usuarioAtual(b)?.nome,
      };
      alterar((db) => {
        const lista = db.config.modelosWord || (db.config.modelosWord = []);
        const i = lista.findIndex((m) => m.id === id);
        if (i >= 0) lista[i] = modelo; else lista.push(modelo);
      });
      setAberto(id);
      setMsg(marcadores.length
        ? { tipo: 'ok', texto: `Modelo “${modelo.nome}” ${existente ? 'atualizado' : 'salvo'} com ${marcadores.length} lacuna(s).` }
        : { tipo: 'erro', texto: `Modelo “${modelo.nome}” salvo, mas nenhuma lacuna {{campo}} foi encontrada. Ele vai sair igual ao original. Veja “Como preparar o modelo”.` });
    } catch (err) {
      setMsg({ tipo: 'erro', texto: mensagemDeErro(err) });
    } finally {
      setEnviando(false);
    }
  };

  const excluir = async (m: ModeloWord) => {
    if (!confirm(`Excluir o modelo “${m.nome}”? O arquivo sai do Spartacus (o original no seu computador continua).`)) return;
    await apagarArquivoModelo(m.arquivo).catch(() => {});
    alterar((db) => { db.config.modelosWord = (db.config.modelosWord || []).filter((x) => x.id !== m.id); });
    if (aberto === m.id) setAberto(null);
  };

  const renomear = (m: ModeloWord) => {
    const nome = prompt('Nome do modelo', m.nome)?.trim();
    if (nome) alterar((db) => { const x = (db.config.modelosWord || []).find((y) => y.id === m.id); if (x) x.nome = nome; });
  };

  return (
    <>
      <Topo titulo="Modelos do escritório" subtitulo="Envie os modelos Word com as lacunas marcadas; o robô preenche com os dados do cliente e entrega em Word ou PDF.">
        <button className="btn fantasma" onClick={aoVoltar}><Icone nome="seta-esq" tamanho={16} />Voltar</button>
        <button className="btn" onClick={() => setAjuda(!ajuda)}>{ajuda ? 'Esconder instruções' : 'Como preparar o modelo'}</button>
        <button className="btn primario" onClick={() => escolherArquivo(null)} disabled={enviando}>{enviando ? 'Lendo o modelo…' : '+ Enviar modelo (.docx)'}</button>
      </Topo>
      <input ref={entrada} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={enviar} />
      {msg && <div className={msg.tipo === 'erro' ? 'erro' : 'aviso'} style={{ marginBottom: 12 }}>{msg.texto}</div>}

      {ajuda && <ComoPreparar />}

      <div className="grade" style={{ gap: 12 }}>
        {modelos.length === 0 && <div className="cartao"><Vazio>Nenhum modelo ainda. Marque as lacunas no Word com {'{{nome}}'}, {'{{cpf}}'}… e clique em “Enviar modelo”.</Vazio></div>}
        {[...modelos].sort((x, y) => x.nome.localeCompare(y.nome)).map((m) => (
          <div key={m.id} className="cartao">
            <div className="cartao-cab">
              <span><strong>{m.nome}</strong> <span className="mudo">· {m.marcadores.length} lacuna(s) · {(m.tamanho / 1024).toFixed(0)} KB</span></span>
              <span className="flex" style={{ gap: 6 }}>
                <button className="btn primario pequeno" onClick={() => setAberto(aberto === m.id ? null : m.id)}>{aberto === m.id ? 'Fechar' : 'Gerar documento'}</button>
                <button className="btn pequeno" onClick={() => renomear(m)}>Renomear</button>
                <button className="btn pequeno" onClick={() => escolherArquivo(m.id)} title="Enviar uma versão nova do mesmo modelo">Trocar arquivo</button>
                <button className="icone-btn" title="Excluir modelo" aria-label={`Excluir ${m.nome}`} onClick={() => excluir(m)}><Icone nome="lixeira" tamanho={16} /></button>
              </span>
            </div>
            <Lacunas m={m} />
            {aberto === m.id && <Gerar b={b} m={m} />}
          </div>
        ))}
      </div>
    </>
  );
}

function Lacunas({ m }: { m: ModeloWord }) {
  if (!m.marcadores.length) return <p className="mudo" style={{ margin: '6px 0 0' }}>Sem lacunas marcadas.</p>;
  const tipo = (x: string) => (campoConhecido(x) ? 'verde' : ehConcordancia(x) ? 'violeta' : 'ambar');
  return (
    <div className="flex" style={{ flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
      {m.marcadores.map((x) => (
        <span key={x} className={`etiqueta ${tipo(x)}`} title={campoConhecido(x) ? 'Preenchido com o cadastro' : ehConcordancia(x) ? 'Concordância pelo sexo do cliente' : 'Perguntado na hora de gerar'}>
          {`{{${x}}}`}
        </span>
      ))}
    </div>
  );
}

function Gerar({ b, m }: { b: Banco; m: ModeloWord }) {
  const escritorio = useDadosDocumento();
  const [busca, setBusca] = useState('');
  const [clienteId, setClienteId] = useState('');
  const [processoId, setProcessoId] = useState('');
  const [respostas, setRespostas] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<'' | 'docx' | 'pdf'>('');
  const [erro, setErro] = useState('');
  const [guardar, setGuardar] = useState(true);
  const [guardado, setGuardado] = useState('');

  const cliente = b.clientes.find((c) => c.id === clienteId);
  const processos = b.processos.filter((p) => p.clienteId === clienteId);
  const processo = processos.find((p) => p.id === processoId);
  const aPerguntar = perguntas(m.marcadores);
  const usaProcesso = m.marcadores.some((x) => CAMPOS.find((c) => c.chave === x)?.grupo === 'Processo');
  const lista = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const d = q.replace(/\D/g, '');
    return b.clientes.filter((c) => !q || c.nome.toLowerCase().includes(q) || (d && c.cpf.includes(d))).slice(0, 40);
  }, [b.clientes, busca]);

  const vazios = cliente ? CAMPOS.filter((c) => c.grupo === 'Cliente' && m.marcadores.includes(c.chave)) : [];
  const dados = dadosDoModelo({
    cliente, processo, hoje: hoje(), escritorio,
    rotuloBeneficio: cliente?.beneficio ? BENEFICIOS[cliente.beneficio].rotulo : '',
  });
  const faltando = vazios.filter((c) => !dados[c.chave]);

  /** Guarda o arquivo gerado na pasta do cliente (dossiê). */
  const guardarNoDossie = async (conteudo: Uint8Array, ext: 'docx' | 'pdf', tipo: string) => {
    if (!cliente) return;
    const id = novoId();
    const caminho = caminhoNoDossie(cliente.id, id, ext);
    await salvarArquivo('documentos', caminho, conteudo, tipo);
    alterar((db) => {
      const c = db.clientes.find((x) => x.id === cliente.id);
      if (!c) return;
      (c.arquivos ||= []).push({
        id, nome: nomeArquivo(m.nome, cliente.nome, ext), tipo, tamanho: conteudo.length, arquivo: caminho,
        origem: 'modelo', modelo: m.nome, criadoEm: new Date().toISOString(), criadoPor: usuarioAtual(db)?.nome,
      });
    });
    setGuardado(`Guardado na pasta de ${cliente.nome} (dossiê do cliente).`);
  };

  const gerar = async (formato: 'docx' | 'pdf') => {
    setErro('');
    setGuardado('');
    setOcupado(formato);
    try {
      const original = await baixarArquivoModelo(m.arquivo);
      const docx = gerarDocx(original, dados, respostas, cliente?.sexo);
      if (formato === 'docx') {
        baixarNoComputador(docx, nomeArquivo(m.nome, cliente?.nome), TIPO_DOCX);
        if (guardar) await guardarNoDossie(docx, 'docx', TIPO_DOCX);
      } else {
        const r = await api<{ pdf: string }>('documentos/pdf', { method: 'POST', body: JSON.stringify({ arquivo: emBase64(docx) }) });
        const pdf = deBase64Arquivo(r.pdf);
        baixarNoComputador(pdf, nomeArquivo(m.nome, cliente?.nome, 'pdf'), 'application/pdf');
        if (guardar) await guardarNoDossie(pdf, 'pdf', 'application/pdf');
      }
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado('');
    }
  };

  return (
    <div className="gerar-modelo">
      <div className="grade-2">
        <div>
          <Campo rotulo="Cliente">
            <input placeholder="Buscar por nome ou CPF" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </Campo>
          <div className="lista-escolha">
            {lista.map((c) => (
              <button key={c.id} className={c.id === clienteId ? 'ativo' : ''} onClick={() => { setClienteId(c.id); setProcessoId(''); }}>
                <b>{c.nome}</b> <span className="mudo">· {c.cpf}</span>
              </button>
            ))}
            {!lista.length && <div className="mudo" style={{ padding: 10 }}>Nenhum cliente encontrado.</div>}
          </div>
        </div>
        <div style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
          {usaProcesso && (
            <Campo rotulo="Processo">
              <select value={processoId} onChange={(e) => setProcessoId(e.target.value)} disabled={!cliente}>
                <option value="">{cliente ? (processos.length ? '— escolha —' : 'Cliente sem processo cadastrado') : 'Escolha o cliente primeiro'}</option>
                {processos.map((p) => <option key={p.id} value={p.id}>{p.numero} · {p.assunto}</option>)}
              </select>
            </Campo>
          )}
          {aPerguntar.map((k) => (
            <Campo key={k} rotulo={rotuloPergunta(k)}>
              <input value={respostas[k] || ''} onChange={(e) => setRespostas((r) => ({ ...r, [k]: e.target.value }))} placeholder={`Valor de {{${k}}}`} />
            </Campo>
          ))}
          {cliente && faltando.length > 0 && (
            <div className="aviso">Sem dado no cadastro (sai em branco): {faltando.map((c) => c.rotulo.toLowerCase()).join(', ')}. Complete o cadastro do cliente se precisar.</div>
          )}
        </div>
      </div>
      {erro && <div className="erro mt">{erro}</div>}
      {guardado && <div className="aviso mt">{guardado}</div>}
      <label className="check mt" style={{ fontSize: 13 }}>
        <input type="checkbox" checked={guardar} onChange={(e) => setGuardar(e.target.checked)} /> Guardar uma cópia na pasta do cliente (dossiê)
      </label>
      <div className="flex mt" style={{ gap: 8 }}>
        <button className="btn primario" disabled={!cliente || !!ocupado} onClick={() => gerar('docx')}>{ocupado === 'docx' ? 'Gerando…' : 'Baixar Word'}</button>
        <button className="btn" disabled={!cliente || !!ocupado} onClick={() => gerar('pdf')}>{ocupado === 'pdf' ? 'Convertendo…' : 'Baixar PDF'}</button>
        {!cliente && <span className="mudo">Escolha o cliente para gerar.</span>}
      </div>
    </div>
  );
}

function ComoPreparar() {
  const [copiado, setCopiado] = useState('');
  const copiar = async (t: string) => { try { await navigator.clipboard.writeText(t); setCopiado(t); setTimeout(() => setCopiado(''), 1500); } catch { /* sem área de transferência */ } };
  const grupos = ['Cliente', 'Processo', 'Escritório', 'Data'] as const;
  return (
    <div className="cartao secao">
      <h3>Como preparar o modelo no Word</h3>
      <ol className="passos-modelo">
        <li>Abra uma peça pronta do escritório no Word e salve uma cópia com o nome do modelo (ex.: “Procuração INSS”).</li>
        <li>Troque cada dado do cliente pela marcação entre chaves duplas. Ex.: <code>MARIA DA SILVA</code> → <code>{'{{nome_maiusculo}}'}</code>, o CPF → <code>{'{{cpf}}'}</code>.</li>
        <li>Para o que não está no cadastro, invente o nome: <code>{'{{der}}'}</code>, <code>{'{{nb}}'}</code>, <code>{'{{vara}}'}</code>. O robô pergunta na hora de gerar.</li>
        <li>Concordância pelo sexo do cliente: <code>{'{{o|a}}'}</code>, <code>{'{{inscrito|inscrita}}'}</code>, <code>{'{{domiciliado|domiciliada}}'}</code> (primeiro o masculino).</li>
        <li>Salve em .docx e clique em “Enviar modelo”. Logotipo, fontes, cabeçalho e rodapé ficam como no original.</li>
      </ol>
      <p className="mudo" style={{ margin: '4px 0 10px' }}>Clique numa marcação para copiar. Maiúsculas, acentos e espaços não importam ({'{{Estado Civil}}'} = {'{{estado_civil}}'}).</p>
      <div className="grade-2">
        {grupos.map((g) => (
          <div key={g}>
            <h4 style={{ margin: '8px 0 6px' }}>{g}</h4>
            <table className="tabela-marcadores">
              <tbody>
                {CAMPOS.filter((c) => c.grupo === g).map((c) => (
                  <tr key={c.chave}>
                    <td><button className="marcador" onClick={() => copiar(`{{${c.chave}}}`)}>{copiado === `{{${c.chave}}}` ? 'copiado!' : `{{${c.chave}}}`}</button></td>
                    <td>{c.rotulo}<div className="mudo" style={{ fontSize: 12 }}>{c.exemplo}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </div>
  );
}
