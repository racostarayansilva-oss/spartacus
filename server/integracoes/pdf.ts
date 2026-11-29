// Word (.docx) → PDF pelo LibreOffice instalado no servidor (imagem Docker da VPS).
// Uma conversão por vez, cada uma com pasta e perfil próprios do LibreOffice (sem sobras entre documentos).
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ErroApi, env } from '../http.js';

const LIMITE = 4 * 1024 * 1024; // em base64 cabe no limite de 6 MB do corpo
let fila = Promise.resolve();
let emUso = 0;

function rodar(cmd: string, args: string[], timeout: number): Promise<void> {
  return new Promise((ok, falha) => {
    execFile(cmd, args, { timeout }, (erro, _out, saidaErro) => {
      if (!erro) return ok();
      if ((erro as any).code === 'ENOENT') return falha(new ErroApi(503, 'A conversão para PDF não está instalada neste servidor. Baixe o Word e salve como PDF.'));
      falha(new ErroApi(502, 'O LibreOffice não conseguiu converter o documento.', String(saidaErro || erro.message).slice(0, 300)));
    });
  });
}

/** Converte o .docx (base64) e devolve o PDF em base64. */
export async function docxParaPdf(base64: string): Promise<{ pdf: string }> {
  const docx = Buffer.from(String(base64 || ''), 'base64');
  if (!docx.length) throw new ErroApi(400, 'Envie o documento.');
  if (docx.length > LIMITE) throw new ErroApi(413, 'Documento grande demais para converter (máx. 4 MB).');
  if (docx.subarray(0, 2).toString() !== 'PK') throw new ErroApi(400, 'O arquivo enviado não é um Word (.docx).');
  if (emUso >= 6) throw new ErroApi(429, 'Muitas conversões ao mesmo tempo. Tente de novo em alguns segundos.');

  emUso++;
  // Uma por vez: o LibreOffice é pesado e a VPS é compartilhada com o resto do sistema
  const vez = fila.then(async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'spartacus-pdf-'));
    try {
      const entrada = join(pasta, 'documento.docx');
      await writeFile(entrada, docx);
      await rodar(env('SOFFICE') || 'soffice', [
        `-env:UserInstallation=${pathToFileURL(join(pasta, 'perfil')).href}`,
        '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', pasta, entrada,
      ], 90_000);
      return { pdf: (await readFile(join(pasta, 'documento.pdf'))).toString('base64') };
    } finally {
      await rm(pasta, { recursive: true, force: true }).catch(() => {});
    }
  });
  fila = vez.then(() => undefined, () => undefined);
  try { return await vez; } finally { emUso--; }
}
