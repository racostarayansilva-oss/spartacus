// Conversões de PDF que precisam do servidor (imagem Docker da VPS). O resto das ferramentas de PDF
// roda no navegador (src/lib/pdf.ts) e os arquivos nem saem do computador.
//   office       Word, Excel, PowerPoint, OpenDocument, RTF ou TXT → PDF   (LibreOffice)
//   pdf-word     PDF → Word (.docx)                                       (LibreOffice, importação de PDF)
//   proteger     PDF com senha para abrir (AES-256)                       (qpdf)
//   desbloquear  tira a senha de um PDF, sabendo a senha                  (qpdf)
//   reparar      reescreve um PDF corrompido ou mal formado               (qpdf)
// Uma conversão por vez, cada uma em pasta e perfil próprios (nada sobra entre arquivos de clientes diferentes).
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ErroApi, env } from '../http.js';

/** Tamanho máximo do arquivo (o corpo em base64 fica com ~14 MB, abaixo do limite da rota pdf/). */
export const LIMITE_ARQUIVO = 10 * 1024 * 1024;

export type AcaoPdf = 'office' | 'pdf-word' | 'proteger' | 'desbloquear' | 'reparar';
export const ACOES_PDF: AcaoPdf[] = ['office', 'pdf-word', 'proteger', 'desbloquear', 'reparar'];

const OFFICE = ['docx', 'doc', 'odt', 'rtf', 'txt', 'xlsx', 'xls', 'ods', 'csv', 'pptx', 'ppt', 'odp'];

/** Tipo real do arquivo pelos primeiros bytes (não confia só no nome). */
export function tipoPelosBytes(b: Buffer): 'pdf' | 'zip' | 'ole' | 'rtf' | 'texto' | 'outro' {
  if (b.subarray(0, 5).toString('latin1') === '%PDF-' || b.subarray(0, 1024).toString('latin1').includes('%PDF-')) return 'pdf';
  if (b[0] === 0x50 && b[1] === 0x4b) return 'zip';
  if (b.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1') return 'ole';
  if (b.subarray(0, 5).toString('latin1') === '{\\rtf') return 'rtf';
  // Texto: sem bytes nulos no começo
  return b.subarray(0, 4096).includes(0) ? 'outro' : 'texto';
}

const extensao = (nome: string) => (String(nome || '').toLowerCase().match(/\.([a-z0-9]{2,5})$/)?.[1] || '');

export interface PedidoPdf { acao: AcaoPdf; arquivo: string; nome?: string; senha?: string }
export interface Plano { entrada: string; saida: string; comando: string; args: (pasta: string) => string[]; codigosOk: number[]; tipoSaida: string; nomeSaida: string }

const base = (nome: string) => (String(nome || 'documento').replace(/\.[^.]+$/, '').replace(/[\\/:*?"<>|\r\n]+/g, '-').trim() || 'documento').slice(0, 120);

/** Confere o pedido e monta o comando. Separado da execução para dar para testar sem LibreOffice/qpdf. */
export function planejar(p: PedidoPdf, bytes: Buffer): Plano {
  if (!ACOES_PDF.includes(p.acao)) throw new ErroApi(400, 'Ferramenta desconhecida.');
  if (!bytes.length) throw new ErroApi(400, 'Envie o arquivo.');
  if (bytes.length > LIMITE_ARQUIVO) throw new ErroApi(413, 'Arquivo grande demais (máx. 10 MB). Comprima ou divida antes.');
  const tipo = tipoPelosBytes(bytes);
  const nome = base(p.nome || '');
  const soffice = env('SOFFICE') || 'soffice';
  const qpdf = env('QPDF') || 'qpdf';
  const perfil = (pasta: string) => `-env:UserInstallation=${pathToFileURL(join(pasta, 'perfil')).href}`;

  if (p.acao === 'office') {
    const ext = extensao(p.nome || '');
    if (!OFFICE.includes(ext)) throw new ErroApi(400, 'Envie um arquivo do Word, Excel, PowerPoint, OpenDocument, RTF ou TXT.');
    const esperado = ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp'].includes(ext) ? 'zip' : ['doc', 'xls', 'ppt'].includes(ext) ? 'ole' : ext === 'rtf' ? 'rtf' : 'texto';
    if (tipo !== esperado) throw new ErroApi(400, `O conteúdo do arquivo não é de um .${ext}.`);
    return {
      entrada: `entrada.${ext}`, saida: 'entrada.pdf', comando: soffice, codigosOk: [0], tipoSaida: 'application/pdf', nomeSaida: `${nome}.pdf`,
      args: (pasta) => [perfil(pasta), '--headless', '--norestore', '--convert-to', 'pdf', '--outdir', pasta, join(pasta, `entrada.${ext}`)],
    };
  }
  if (tipo !== 'pdf') throw new ErroApi(400, 'Envie um arquivo PDF.');
  if (p.acao === 'pdf-word') {
    return {
      entrada: 'entrada.pdf', saida: 'entrada.docx', comando: soffice, codigosOk: [0], nomeSaida: `${nome}.docx`,
      tipoSaida: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      args: (pasta) => [perfil(pasta), '--headless', '--norestore', '--infilter=writer_pdf_import', '--convert-to', 'docx:MS Word 2007 XML', '--outdir', pasta, join(pasta, 'entrada.pdf')],
    };
  }
  const senha = String(p.senha ?? '');
  if (p.acao === 'proteger') {
    if (senha.length < 4 || senha.length > 64) throw new ErroApi(400, 'A senha precisa ter de 4 a 64 caracteres.');
    // Senha do dono aleatória: quem tem só a senha de abrir não consegue tirar as restrições
    const dono = randomBytes(18).toString('base64url');
    return {
      entrada: 'entrada.pdf', saida: 'saida.pdf', comando: qpdf, codigosOk: [0, 3], tipoSaida: 'application/pdf', nomeSaida: `${nome} - protegido.pdf`,
      args: (pasta) => ['--encrypt', `--user-password=${senha}`, `--owner-password=${dono}`, '--bits=256', '--', join(pasta, 'entrada.pdf'), join(pasta, 'saida.pdf')],
    };
  }
  if (p.acao === 'desbloquear') {
    if (senha.length > 128) throw new ErroApi(400, 'Senha longa demais.');
    return {
      entrada: 'entrada.pdf', saida: 'saida.pdf', comando: qpdf, codigosOk: [0, 3], tipoSaida: 'application/pdf', nomeSaida: `${nome} - sem senha.pdf`,
      args: (pasta) => [`--password=${senha}`, '--decrypt', join(pasta, 'entrada.pdf'), join(pasta, 'saida.pdf')],
    };
  }
  // reparar: o qpdf reconstrói a tabela de objetos ao ler; código 3 = consertou com avisos
  return {
    entrada: 'entrada.pdf', saida: 'saida.pdf', comando: qpdf, codigosOk: [0, 3], tipoSaida: 'application/pdf', nomeSaida: `${nome} - reparado.pdf`,
    args: (pasta) => ['--object-streams=generate', join(pasta, 'entrada.pdf'), join(pasta, 'saida.pdf')],
  };
}

/** Roda o programa no próprio grupo de processos: no tempo esgotado, mata o grupo inteiro
 *  (o soffice é um script que abre o soffice.bin; matar só o script deixaria o LibreOffice rodando). */
function rodar(cmd: string, args: string[], timeout: number, codigosOk: number[]): Promise<void> {
  return new Promise((ok, falha) => {
    let saidaErro = '';
    let estourou = false;
    const filho = spawn(cmd, args, { detached: process.platform !== 'win32', stdio: ['ignore', 'ignore', 'pipe'] });
    filho.stderr?.on('data', (d) => { if (saidaErro.length < 4000) saidaErro += String(d); });
    const relogio = setTimeout(() => {
      estourou = true;
      try { if (filho.pid) process.kill(process.platform === 'win32' ? filho.pid : -filho.pid, 'SIGKILL'); } catch { /* já terminou */ }
    }, timeout);
    filho.on('error', (erro: NodeJS.ErrnoException) => {
      clearTimeout(relogio);
      falha(erro.code === 'ENOENT' ? new ErroApi(503, 'Esta conversão ainda não está instalada no servidor.') : new ErroApi(502, 'Não foi possível converter este arquivo.', erro.message));
    });
    filho.on('close', (codigo) => {
      clearTimeout(relogio);
      if (estourou) return falha(new ErroApi(504, 'O arquivo demorou demais para converter. Tente um arquivo menor.'));
      if (codigo !== null && codigosOk.includes(codigo)) return ok();
      if (/invalid password/i.test(saidaErro)) return falha(new ErroApi(400, 'Senha incorreta.'));
      falha(new ErroApi(502, 'Não foi possível converter este arquivo.', saidaErro.slice(0, 300)));
    });
  });
}

let fila: Promise<unknown> = Promise.resolve();
let emUso = 0;

export async function converterPdf(p: PedidoPdf): Promise<{ arquivo: string; nome: string; tipo: string }> {
  const bytes = Buffer.from(String(p?.arquivo || ''), 'base64');
  const plano = planejar(p, bytes);
  if (emUso >= 6) throw new ErroApi(429, 'Muitas conversões ao mesmo tempo. Tente de novo em alguns segundos.');
  emUso++;
  // Uma por vez: o LibreOffice é pesado e a VPS atende o resto do sistema
  const vez = fila.then(async () => {
    const pasta = await mkdtemp(join(tmpdir(), 'spartacus-pdf-'));
    try {
      await writeFile(join(pasta, plano.entrada), bytes);
      await rodar(plano.comando, plano.args(pasta), 120_000, plano.codigosOk);
      const arquivos = await readdir(pasta);
      if (!arquivos.includes(plano.saida)) throw new ErroApi(502, 'A conversão não gerou o arquivo. Confira se o original abre normalmente.');
      const saida = await readFile(join(pasta, plano.saida));
      return { arquivo: saida.toString('base64'), nome: plano.nomeSaida, tipo: plano.tipoSaida };
    } finally {
      await rm(pasta, { recursive: true, force: true }).catch(() => {});
    }
  });
  fila = vez.then(() => undefined, () => undefined);
  try { return await vez; } finally { emUso--; }
}

/** Robô gerador (Modelos Word): .docx → PDF. Mantido com o formato de resposta antigo. */
export async function docxParaPdf(base64: string): Promise<{ pdf: string }> {
  const docx = Buffer.from(String(base64 || ''), 'base64');
  if (docx.length && docx.subarray(0, 2).toString() !== 'PK') throw new ErroApi(400, 'O arquivo enviado não é um Word (.docx).');
  const r = await converterPdf({ acao: 'office', arquivo: base64, nome: 'documento.docx' });
  return { pdf: r.arquivo };
}
