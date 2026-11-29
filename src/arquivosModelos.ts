// Arquivos .docx dos modelos do escritório.
// Na nuvem: Supabase Storage, balde privado "modelos", pasta do escritório (<escritorio>/<id>.docx);
// o banco só deixa cada escritório ler e gravar a própria pasta. No modo de testes: no navegador.
import { escritorioAtualId, supabase } from './nuvem';

const BALDE = 'modelos';
const LOCAL = 'spartacus:modelo:';

export const caminhoDoModelo = (id: string) => `${escritorioAtualId() || 'local'}/${id}.docx`;

const base64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const deBase64 = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

export async function salvarArquivoModelo(caminho: string, conteudo: Uint8Array): Promise<void> {
  if (!supabase) {
    try { localStorage.setItem(LOCAL + caminho, base64(conteudo)); } catch { throw new Error('Sem espaço no navegador para guardar o modelo (modo de testes).'); }
    return;
  }
  const { error } = await supabase.storage.from(BALDE).upload(caminho, new Blob([conteudo as BlobPart]), {
    upsert: true, contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  if (error) throw new Error(/bucket|not found/i.test(error.message)
    ? 'O armazenamento de modelos não está ligado no banco. Rode de novo o supabase/schema.sql no Supabase.'
    : `Não foi possível guardar o modelo: ${error.message}`);
}

export async function baixarArquivoModelo(caminho: string): Promise<Uint8Array> {
  if (!supabase) {
    const t = localStorage.getItem(LOCAL + caminho);
    if (!t) throw new Error('Arquivo do modelo não encontrado neste navegador.');
    return deBase64(t);
  }
  const { data, error } = await supabase.storage.from(BALDE).download(caminho);
  if (error || !data) throw new Error(`Não foi possível abrir o modelo: ${error?.message || 'arquivo não encontrado'}`);
  return new Uint8Array(await data.arrayBuffer());
}

export async function apagarArquivoModelo(caminho: string): Promise<void> {
  if (!supabase) { localStorage.removeItem(LOCAL + caminho); return; }
  await supabase.storage.from(BALDE).remove([caminho]);
}

/** Baixa um arquivo gerado no computador de quem está usando. */
export function baixarNoComputador(conteudo: Uint8Array, nome: string, tipo: string) {
  const url = URL.createObjectURL(new Blob([conteudo as BlobPart], { type: tipo }));
  const a = document.createElement('a');
  a.href = url; a.download = nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const emBase64 = base64;
export const deBase64Arquivo = deBase64;
