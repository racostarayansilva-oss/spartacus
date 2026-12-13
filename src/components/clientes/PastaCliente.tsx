// Pasta do cliente no dossiê: documentos gerados pelo robô (modelos Word) e arquivos enviados pela equipe.
// Os arquivos ficam no balde privado "documentos" (pasta do escritório); a lista fica no cadastro do cliente.
import { ChangeEvent, useRef, useState } from 'react';
import { alterar, ArquivoCliente, Cliente, novoId, usuarioAtual } from '../../store';
import { apagarArquivo, baixarArquivo, baixarNoComputador, caminhoNoDossie, salvarArquivo, TIPO_DOCX } from '../../arquivosModelos';
import { formatar } from '../../lib/datas';
import { Icone } from '../icones';
import { Vazio } from '../ui';

const ACEITOS: Record<string, string> = { pdf: 'application/pdf', docx: TIPO_DOCX, jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
const LIMITE = 10 * 1024 * 1024;
const tamanho = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const rotuloTipo = (t: string) => (t === 'application/pdf' ? 'PDF' : t === TIPO_DOCX ? 'Word' : t.startsWith('image/') ? 'Imagem' : 'Arquivo');

export function PastaCliente({ c }: { c: Cliente }) {
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState('');
  const entrada = useRef<HTMLInputElement>(null);
  const arquivos = [...(c.arquivos || [])].sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));

  const mudar = (fn: (x: Cliente) => void) => alterar((db) => { const x = db.clientes.find((y) => y.id === c.id); if (x) fn(x); });

  const baixar = async (a: ArquivoCliente) => {
    setMsg(null); setOcupado(a.id);
    try { baixarNoComputador(await baixarArquivo('documentos', a.arquivo), a.nome, a.tipo); }
    catch (e: any) { setMsg({ tipo: 'erro', texto: e.message }); }
    finally { setOcupado(''); }
  };

  const excluir = async (a: ArquivoCliente) => {
    if (!confirm(`Excluir “${a.nome}” da pasta de ${c.nome}?`)) return;
    // Só tira da pasta depois de apagar do armazenamento: senão o arquivo do cliente fica lá sem referência (LGPD)
    setOcupado(a.id); setMsg(null);
    try {
      await apagarArquivo('documentos', a.arquivo);
      mudar((x) => { x.arquivos = (x.arquivos || []).filter((y) => y.id !== a.id); });
    } catch (e: any) {
      setMsg({ tipo: 'erro', texto: e.message });
    } finally {
      setOcupado('');
    }
  };

  const enviar = async (e: ChangeEvent<HTMLInputElement>) => {
    const lista = [...(e.target.files || [])];
    e.target.value = '';
    setMsg(null);
    for (const f of lista) {
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      const tipo = ACEITOS[ext];
      if (!tipo) { setMsg({ tipo: 'erro', texto: `“${f.name}”: envie PDF, Word (.docx), JPG ou PNG.` }); continue; }
      if (f.size > LIMITE) { setMsg({ tipo: 'erro', texto: `“${f.name}” passa de 10 MB.` }); continue; }
      const id = novoId();
      const caminho = caminhoNoDossie(c.id, id, ext === 'jpeg' ? 'jpg' : ext);
      setOcupado('envio');
      try {
        await salvarArquivo('documentos', caminho, new Uint8Array(await f.arrayBuffer()), tipo);
        alterar((db) => {
          const x = db.clientes.find((y) => y.id === c.id);
          if (x) (x.arquivos ||= []).push({ id, nome: f.name, tipo, tamanho: f.size, arquivo: caminho, origem: 'envio', criadoEm: new Date().toISOString(), criadoPor: usuarioAtual(db)?.nome });
        });
        setMsg({ tipo: 'ok', texto: `“${f.name}” guardado na pasta.` });
      } catch (err: any) {
        setMsg({ tipo: 'erro', texto: err.message });
      } finally {
        setOcupado('');
      }
    }
  };

  return (
    <div className="cartao">
      <div className="cartao-cab">
        <h3>Pasta do cliente</h3>
        <button className="btn pequeno" onClick={() => entrada.current?.click()} disabled={ocupado === 'envio'}>{ocupado === 'envio' ? 'Enviando…' : '+ Enviar arquivo'}</button>
      </div>
      <input ref={entrada} type="file" multiple hidden accept=".pdf,.docx,.jpg,.jpeg,.png" onChange={enviar} />
      {msg && <div className={msg.tipo === 'erro' ? 'erro' : 'aviso'} style={{ marginBottom: 8 }}>{msg.texto}</div>}
      {!arquivos.length ? (
        <Vazio>Nenhum documento ainda. Os documentos gerados em Documentos → Modelos do escritório aparecem aqui, e você pode enviar PDFs e fotos.</Vazio>
      ) : (
        <ul className="lista pasta-cliente">
          {arquivos.map((a) => (
            <li key={a.id}>
              <span style={{ minWidth: 0 }}>
                <button className="link-arquivo" onClick={() => baixar(a)} disabled={ocupado === a.id} title="Baixar">{a.nome}</button>
                <div className="mudo" style={{ fontSize: 12 }}>
                  {rotuloTipo(a.tipo)} · {tamanho(a.tamanho)} · {a.origem === 'modelo' ? `gerado pelo robô${a.modelo ? ` (${a.modelo})` : ''}` : a.origem === 'portal' ? 'enviado pelo cliente' : 'enviado'} · {formatar(a.criadoEm.slice(0, 10))}{a.criadoPor ? ` · ${a.criadoPor}` : ''}
                </div>
              </span>
              <span className="flex" style={{ gap: 4 }}>
                <button className="icone-btn" title="Baixar" aria-label={`Baixar ${a.nome}`} onClick={() => baixar(a)} disabled={ocupado === a.id}><Icone nome="baixar" tamanho={16} /></button>
                <button className="icone-btn" title="Excluir" aria-label={`Excluir ${a.nome}`} onClick={() => excluir(a)} disabled={ocupado === a.id}><Icone nome="lixeira" tamanho={16} /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
