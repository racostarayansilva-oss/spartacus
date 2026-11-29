import PizZip from 'pizzip';
import { concordar, dadosDoModelo, ErroModelo, gerarDocx, lerMarcadores, nomeArquivo, normalizarMarcador, perguntas } from './modelosWord';

/** .docx mínimo com os parágrafos dados (cada parágrafo é uma lista de "pedaços" = runs do Word). */
function docx(paragrafos: string[][], cabecalho?: string): Uint8Array {
  const zip = new PizZip();
  const p = (runs: string[]) => `<w:p>${runs.map((t) => `<w:r><w:t xml:space="preserve">${t}</w:t></w:r>`).join('')}</w:p>`;
  zip.file('[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>${cabecalho ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ''}</Types>`);
  zip.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file('word/_rels/document.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${cabecalho ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}</Relationships>`);
  zip.file('word/document.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>${paragrafos.map(p).join('')}<w:sectPr>${cabecalho ? '<w:headerReference w:type="default" r:id="rId2"/>' : ''}</w:sectPr></w:body></w:document>`);
  if (cabecalho) zip.file('word/header1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">${p([cabecalho])}</w:hdr>`);
  return zip.generate({ type: 'uint8array' }) as Uint8Array;
}

/** Texto de todos os parágrafos do documento gerado. */
function texto(arquivo: Uint8Array, parte = 'word/document.xml'): string {
  const xml = new PizZip(arquivo).file(parte)!.asText();
  return xml.split('</w:p>').map((p) => p.replace(/<[^>]+>/g, '')).filter(Boolean).join('\n');
}

const cliente = {
  nome: 'Maria das Graças Souza', cpf: '52998224725', rg: '1648274', sexo: 'F' as const, nascimento: '1969-03-12',
  estadoCivil: 'casada', profissao: 'agricultora', endereco: 'Rua das Flores', numero: '120', bairro: 'Centro', cidade: 'Tomé-Açu', uf: 'PA', cep: '68680-000',
};

describe('Robô gerador: modelos Word do escritório', () => {
  it('normaliza as marcações (maiúsculas, acento, espaço, apelidos)', () => {
    expect(normalizarMarcador(' Estado Civil ')).toBe('estado_civil');
    expect(normalizarMarcador('Endereço')).toBe('endereco');
    expect(normalizarMarcador('DATA DE NASCIMENTO')).toBe('nascimento');
    expect(normalizarMarcador('Inscrito | Inscrita')).toBe('inscrito|inscrita');
    expect(normalizarMarcador('DER')).toBe('der');
  });

  it('lê as marcações do corpo e do cabeçalho, inclusive as que o Word dividiu em pedaços', () => {
    const arq = docx([['{{nome}}, {{nacionalidade}}, CPF {{c', 'pf}}'], ['DER: {{DER}} · NB: {{nb}}']], 'Processo {{numero_processo}}');
    const m = lerMarcadores(arq);
    expect(m.sort()).toEqual(['cpf', 'der', 'nacionalidade', 'nb', 'nome', 'numero_processo']);
    expect(perguntas(m).sort()).toEqual(['der', 'nb']);
  });

  it('preenche com os dados do cliente, as respostas e a concordância, mantendo o resto do texto', () => {
    const arq = docx([
      ['{{NOME_MAIUSCULO}}, {{nacionalidade}}, {{estado civil}}, {{profissao}}, {{inscrito|inscrita}} no CPF nº {{cpf}}, RG {{rg}},'],
      ['residente em {{endereco_completo}}.'],
      ['DER: {{der}}'],
    ]);
    const dados = dadosDoModelo({ cliente, hoje: '2026-11-29' });
    const saida = texto(gerarDocx(arq, dados, { der: '31/07/2024' }, 'F'));
    expect(saida).toBe(
      'MARIA DAS GRAÇAS SOUZA, brasileira, casada, agricultora, inscrita no CPF nº 529.982.247-25, RG 1648274,\n' +
      'residente em Rua das Flores, nº 120, Centro, Tomé-Açu/PA, CEP 68680-000.\n' +
      'DER: 31/07/2024',
    );
  });

  it('dados vazios ficam em branco (não sobra marcação no documento)', () => {
    const saida = texto(gerarDocx(docx([['Telefone: {{telefone}}.']]), dadosDoModelo({ cliente: { nome: 'X' }, hoje: '2026-11-29' })));
    expect(saida).toBe('Telefone: .');
  });

  it('data por extenso e concordância sem sexo informado', () => {
    const d = dadosDoModelo({ hoje: '2026-11-29' });
    expect(d.data_extenso).toBe('29 de novembro de 2026');
    expect(concordar('inscrito|inscrita')).toBe('inscrito(a)');
    expect(concordar('autor|autora')).toBe('autor(a)');
    expect(concordar('o|a')).toBe('o/a');
    expect(concordar('o|a', 'M')).toBe('o');
  });

  it('avisa quando o arquivo não é Word ou a marcação está quebrada', () => {
    expect(() => lerMarcadores(new TextEncoder().encode('não é zip'))).toThrow(ErroModelo);
    expect(() => lerMarcadores(docx([['{{nome}']]))).toThrow(ErroModelo);
  });

  it('nome do arquivo gerado sem caracteres proibidos', () => {
    expect(nomeArquivo('Procuração', 'Maria / Souza')).toBe('Procuração - Maria Souza.docx');
  });
});
