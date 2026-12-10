// Arquivos do escritório no Supabase Storage (balde privado, pasta do escritório: <escritorio>/...).
//   modelos:    modelos Word do robô gerador  (<escritorio>/<id>.docx)
//   documentos: pasta de cada cliente no dossiê (<escritorio>/<cliente>/<id>.<ext>)
// O banco só deixa cada escritório ler e gravar a própria pasta. No modo de testes: no navegador.
import { escritorioAtualId, supabase } from './nuvem';

export type Balde = 'modelos' | 'documentos';
const LOCAL = 'spartacus:arquivo:';

export const TIPO_DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const caminhoDoModelo = (id: string) => `${escritorioAtualId() || 'local'}/${id}.docx`;
export const caminhoNoDossie = (clienteId: string, id: string, ext: string) => `${escritorioAtualId() || 'local'}/${clienteId}/${id}.${ext}`;

const base64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const deBase64 = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

export async function salvarArquivo(balde: Balde, caminho: string, conteudo: Uint8Array, tipo: string): Promise<void> {
  if (!supabase) {
    try { localStorage.setItem(LOCAL + balde + ':' + caminho, base64(conteudo)); } catch { throw new Error('Sem espaço no navegador para guardar o arquivo (modo de testes).'); }
    return;
  }
  const { error } = await supabase.storage.from(balde).upload(caminho, new Blob([conteudo as BlobPart], { type: tipo }), { upsert: true, contentType: tipo });
  if (error) throw new Error(/bucket|not found/i.test(error.message)
    ? 'O armazenamento de arquivos não está ligado no banco. Rode de novo o supabase/schema.sql no Supabase.'
    : /mime|type/i.test(error.message) ? 'Tipo de arquivo não aceito. Envie PDF, Word (.docx), JPG ou PNG.'
    : /size|large/i.test(error.message) ? 'Arquivo grande demais (máx. 10 MB).'
    : `Não foi possível guardar o arquivo: ${error.message}`);
}

export async function baixarArquivo(balde: Balde, caminho: string): Promise<Uint8Array> {
  if (!supabase) {
    const t = localStorage.getItem(LOCAL + balde + ':' + caminho);
    if (!t) throw new Error('Arquivo não encontrado neste navegador.');
    return deBase64(t);
  }
  const { data, error } = await supabase.storage.from(balde).download(caminho);
  if (error || !data) throw new Error(`Não foi possível abrir o arquivo: ${error?.message || 'não encontrado'}`);
  return new Uint8Array(await data.arrayBuffer());
}

export async function apagarArquivo(balde: Balde, caminho: string): Promise<void> {
  if (!supabase) { localStorage.removeItem(LOCAL + balde + ':' + caminho); return; }
  // O Supabase devolve o erro em vez de lançar: sem esta conferência a falha passava em silêncio
  const { error } = await supabase.storage.from(balde).remove([caminho]);
  if (error) throw new Error(`Não foi possível apagar o arquivo: ${error.message}`);
}

// Modelos Word (atalhos)
export const salvarArquivoModelo = (caminho: string, conteudo: Uint8Array) => salvarArquivo('modelos', caminho, conteudo, TIPO_DOCX);
export const baixarArquivoModelo = (caminho: string) => baixarArquivo('modelos', caminho);
export const apagarArquivoModelo = (caminho: string) => apagarArquivo('modelos', caminho);

/** Baixa um arquivo no computador de quem está usando. */
export function baixarNoComputador(conteudo: Uint8Array, nome: string, tipo: string) {
  const url = URL.createObjectURL(new Blob([conteudo as BlobPart], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const emBase64 = base64;
export const deBase64Arquivo = deBase64;
