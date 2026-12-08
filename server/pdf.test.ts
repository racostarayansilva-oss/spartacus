import { describe, expect, it } from 'vitest';
import { planejar, tipoPelosBytes } from './integracoes/pdf.js';

const PDF = Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj\n');
const DOCX = Buffer.concat([Buffer.from('PK\u0003\u0004'), Buffer.alloc(20)]);
const DOC = Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(20)]);

describe('Ferramentas de PDF no servidor', () => {
  it('reconhece o tipo pelos bytes', () => {
    expect(tipoPelosBytes(PDF)).toBe('pdf');
    expect(tipoPelosBytes(DOCX)).toBe('zip');
    expect(tipoPelosBytes(DOC)).toBe('ole');
    expect(tipoPelosBytes(Buffer.from('{\\rtf1 olá}'))).toBe('rtf');
    expect(tipoPelosBytes(Buffer.from('nome;cpf\nAna;1'))).toBe('texto');
  });

  it('Office → PDF com o LibreOffice, conferindo o conteúdo', () => {
    const p = planejar({ acao: 'office', arquivo: '', nome: 'Planilha de cálculos.xlsx' }, DOCX);
    expect(p.entrada).toBe('entrada.xlsx');
    expect(p.saida).toBe('entrada.pdf');
    expect(p.nomeSaida).toBe('Planilha de cálculos.pdf');
    expect(p.args('/tmp/x')).toEqual(expect.arrayContaining(['--convert-to', 'pdf']));
    expect(() => planejar({ acao: 'office', arquivo: '', nome: 'laudo.docx' }, PDF)).toThrow(/não é de um .docx/);
    expect(() => planejar({ acao: 'office', arquivo: '', nome: 'virus.exe' }, DOCX)).toThrow(/Word, Excel/);
    expect(planejar({ acao: 'office', arquivo: '', nome: 'antigo.doc' }, DOC).entrada).toBe('entrada.doc');
  });

  it('PDF → Word usa a importação de PDF', () => {
    const p = planejar({ acao: 'pdf-word', arquivo: '', nome: 'sentenca.pdf' }, PDF);
    expect(p.args('/tmp/x')).toContain('--infilter=writer_pdf_import');
    expect(p.nomeSaida).toBe('sentenca.docx');
    expect(() => planejar({ acao: 'pdf-word', arquivo: '', nome: 'x.pdf' }, DOCX)).toThrow(/PDF/);
  });

  it('senha: proteger exige de 4 a 64 caracteres; desbloquear e reparar pelo qpdf', () => {
    expect(() => planejar({ acao: 'proteger', arquivo: '', senha: '12' }, PDF)).toThrow(/4 a 64/);
    const prot = planejar({ acao: 'proteger', arquivo: '', nome: 'contrato.pdf', senha: 'segredo1' }, PDF);
    const args = prot.args('/tmp/x');
    expect(args).toEqual(expect.arrayContaining(['--encrypt', '--user-password=segredo1', '--bits=256']));
    expect(args.find((a) => a.startsWith('--owner-password='))).not.toBe('--owner-password=segredo1');
    expect(planejar({ acao: 'desbloquear', arquivo: '', senha: 'x' }, PDF).args('/t')).toEqual(expect.arrayContaining(['--password=x', '--decrypt']));
    expect(planejar({ acao: 'reparar', arquivo: '' }, PDF).codigosOk).toContain(3);
  });

  it('recusa ação desconhecida, arquivo vazio ou grande demais', () => {
    expect(() => planejar({ acao: 'apagar' as any, arquivo: '' }, PDF)).toThrow(/desconhecida/);
    expect(() => planejar({ acao: 'reparar', arquivo: '' }, Buffer.alloc(0))).toThrow(/Envie/);
    expect(() => planejar({ acao: 'reparar', arquivo: '' }, Buffer.concat([PDF, Buffer.alloc(11 * 1024 * 1024)]))).toThrow(/10 MB/);
  });
});
