// Robô gerador a partir dos modelos Word do escritório.
// O escritório marca as lacunas no próprio .docx com {{campo}} (ex.: {{nome}}, {{cpf}}, {{endereco_completo}}).
// O robô lê as marcações, preenche com os dados do cliente/processo/escritório e devolve o .docx com o
// mesmo layout (logotipo, fontes, cabeçalho e rodapé). Marcação que não é campo conhecido vira pergunta
// na hora de gerar (ex.: {{der}}, {{nb}}, {{vara}}). Concordância: {{o|a}}, {{brasileiro|brasileira}}…
// escolhe a forma pelo sexo do cliente.
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import type { Cliente, Processo } from '../store.js';
import { formatarCpf } from './cpf.js';
import { DataISO, formatar, idade } from './datas.js';

export interface ModeloWord {
  id: string;
  nome: string;
  /** Caminho do arquivo no armazenamento (Supabase Storage: <escritorio>/<id>.docx) */
  arquivo: string;
  tamanho: number;
  /** Marcações encontradas no arquivo, já normalizadas */
  marcadores: string[];
  enviadoEm: string;
  enviadoPor?: string;
}

export interface Campo { chave: string; rotulo: string; grupo: 'Cliente' | 'Processo' | 'Escritório' | 'Data'; exemplo: string }

export const CAMPOS: Campo[] = [
  { chave: 'nome', rotulo: 'Nome do cliente', grupo: 'Cliente', exemplo: 'Maria das Graças Souza' },
  { chave: 'nome_maiusculo', rotulo: 'Nome em maiúsculas', grupo: 'Cliente', exemplo: 'MARIA DAS GRAÇAS SOUZA' },
  { chave: 'cpf', rotulo: 'CPF', grupo: 'Cliente', exemplo: '529.982.247-25' },
  { chave: 'rg', rotulo: 'RG', grupo: 'Cliente', exemplo: '1648274' },
  { chave: 'nascimento', rotulo: 'Data de nascimento', grupo: 'Cliente', exemplo: '12/03/1969' },
  { chave: 'idade', rotulo: 'Idade', grupo: 'Cliente', exemplo: '57' },
  { chave: 'nacionalidade', rotulo: 'brasileiro / brasileira (pelo sexo)', grupo: 'Cliente', exemplo: 'brasileira' },
  { chave: 'estado_civil', rotulo: 'Estado civil', grupo: 'Cliente', exemplo: 'casada' },
  { chave: 'profissao', rotulo: 'Profissão', grupo: 'Cliente', exemplo: 'agricultora' },
  { chave: 'telefone', rotulo: 'Telefone', grupo: 'Cliente', exemplo: '(91) 99111-0001' },
  { chave: 'email', rotulo: 'E-mail', grupo: 'Cliente', exemplo: 'maria@email.com' },
  { chave: 'endereco', rotulo: 'Rua / logradouro', grupo: 'Cliente', exemplo: 'Rua das Flores' },
  { chave: 'numero', rotulo: 'Número', grupo: 'Cliente', exemplo: '120' },
  { chave: 'bairro', rotulo: 'Bairro', grupo: 'Cliente', exemplo: 'Centro' },
  { chave: 'cidade', rotulo: 'Cidade', grupo: 'Cliente', exemplo: 'Tomé-Açu' },
  { chave: 'uf', rotulo: 'UF', grupo: 'Cliente', exemplo: 'PA' },
  { chave: 'cep', rotulo: 'CEP', grupo: 'Cliente', exemplo: '68680-000' },
  { chave: 'endereco_completo', rotulo: 'Endereço completo', grupo: 'Cliente', exemplo: 'Rua das Flores, nº 120, Centro, Tomé-Açu/PA, CEP 68680-000' },
  { chave: 'beneficio', rotulo: 'Benefício pretendido', grupo: 'Cliente', exemplo: 'Aposentadoria por idade rural' },
  { chave: 'numero_processo', rotulo: 'Número do processo', grupo: 'Processo', exemplo: '1001234-56.2025.4.01.3900' },
  { chave: 'tribunal', rotulo: 'Tribunal', grupo: 'Processo', exemplo: 'TRF1' },
  { chave: 'vara', rotulo: 'Vara / órgão julgador', grupo: 'Processo', exemplo: '1ª Vara Federal de Belém' },
  { chave: 'assunto', rotulo: 'Assunto do processo', grupo: 'Processo', exemplo: 'Aposentadoria por idade rural' },
  { chave: 'escritorio_nome', rotulo: 'Nome do escritório', grupo: 'Escritório', exemplo: 'Silva & Souza Advocacia' },
  { chave: 'advogado_qualificacao', rotulo: 'Qualificação do advogado', grupo: 'Escritório', exemplo: 'Fulano, OAB/PA 12.345…' },
  { chave: 'escritorio_contato', rotulo: 'Contato do escritório', grupo: 'Escritório', exemplo: '(91) 3000-0000 · contato@…' },
  { chave: 'foro', rotulo: 'Foro / comarca', grupo: 'Escritório', exemplo: 'Belém/PA' },
  { chave: 'data_hoje', rotulo: 'Data de hoje', grupo: 'Data', exemplo: '29/11/2026' },
  { chave: 'data_extenso', rotulo: 'Data por extenso', grupo: 'Data', exemplo: '29 de novembro de 2026' },
  { chave: 'dia', rotulo: 'Dia', grupo: 'Data', exemplo: '29' },
  { chave: 'mes_extenso', rotulo: 'Mês por extenso', grupo: 'Data', exemplo: 'novembro' },
  { chave: 'ano', rotulo: 'Ano', grupo: 'Data', exemplo: '2026' },
];

/** Outros nomes aceitos para os mesmos campos. */
const APELIDOS: Record<string, string> = {
  nome_cliente: 'nome', cliente: 'nome', nome_completo: 'nome', cpf_cliente: 'cpf', identidade: 'rg',
  data_nascimento: 'nascimento', data_de_nascimento: 'nascimento', estadocivil: 'estado_civil',
  logradouro: 'endereco', rua: 'endereco', municipio: 'cidade', estado: 'uf', endereco_cliente: 'endereco_completo',
  processo: 'numero_processo', n_processo: 'numero_processo', numero_do_processo: 'numero_processo', orgao: 'vara', juizo: 'vara',
  data: 'data_hoje', hoje: 'data_hoje', data_atual: 'data_hoje', mes: 'mes_extenso', advogado: 'advogado_qualificacao', comarca: 'foro',
};

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** "Estado Civil" → "estado_civil"; "Endereço" → "endereco". Concordância ("o|a") fica como está. */
export function normalizarMarcador(tag: string): string {
  const t = tag.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (t.includes('|')) return t.split('|').map((p) => p.trim()).join('|');
  const k = t.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  return APELIDOS[k] || k;
}

export const ehConcordancia = (m: string) => m.includes('|');
export const campoConhecido = (m: string) => CAMPOS.some((c) => c.chave === m);
/** Marcações que o robô vai perguntar na hora (não são campo conhecido nem concordância). */
export const perguntas = (marcadores: string[]) => marcadores.filter((m) => !campoConhecido(m) && !ehConcordancia(m));

export interface EscritorioDoc { nome?: string; qualificacao?: string; contato?: string; foro?: string }

/** Valores dos campos conhecidos para um cliente (e, se escolhido, um processo). */
export function dadosDoModelo(o: { cliente?: Partial<Cliente>; processo?: Partial<Processo>; escritorio?: EscritorioDoc; hoje: DataISO; rotuloBeneficio?: string }): Record<string, string> {
  const c = o.cliente || {};
  const p = o.processo || {};
  const [a, m, d] = o.hoje.split('-');
  const cidadeUf = [c.cidade, c.uf].filter(Boolean).join('/');
  return {
    nome: c.nome || '',
    nome_maiusculo: (c.nome || '').toLocaleUpperCase('pt-BR'),
    cpf: c.cpf ? formatarCpf(c.cpf) : '',
    rg: c.rg || '',
    nascimento: c.nascimento ? formatar(c.nascimento) : '',
    idade: c.nascimento ? String(idade(c.nascimento, o.hoje)) : '',
    nacionalidade: c.sexo === 'F' ? 'brasileira' : c.sexo === 'M' ? 'brasileiro' : 'brasileiro(a)',
    estado_civil: c.estadoCivil || '',
    profissao: c.profissao || '',
    telefone: c.telefone || '',
    email: c.email || '',
    endereco: c.endereco || '',
    numero: c.numero || '',
    bairro: c.bairro || '',
    cidade: c.cidade || '',
    uf: c.uf || '',
    cep: c.cep || '',
    endereco_completo: [c.endereco, c.numero && `nº ${c.numero}`, c.bairro, cidadeUf, c.cep && `CEP ${c.cep}`].filter(Boolean).join(', '),
    beneficio: o.rotuloBeneficio || '',
    numero_processo: p.numero || '',
    tribunal: p.dadosJudiciais?.tribunal || '',
    vara: p.dadosJudiciais?.orgao || '',
    assunto: p.assunto || '',
    escritorio_nome: o.escritorio?.nome || '',
    advogado_qualificacao: o.escritorio?.qualificacao || '',
    escritorio_contato: (o.escritorio?.contato || '').split(/\n+/).map((l) => l.trim()).filter(Boolean).join(' · '),
    foro: o.escritorio?.foro || '',
    data_hoje: `${d}/${m}/${a}`,
    data_extenso: `${Number(d)} de ${MESES[Number(m) - 1]} de ${a}`,
    dia: d,
    mes_extenso: MESES[Number(m) - 1],
    ano: a,
  };
}

/** {{o|a}}: primeira forma para homem, segunda para mulher; sem sexo, "o(a)" ou "inscrito(a)". */
export function concordar(marcador: string, sexo?: 'M' | 'F'): string {
  const [masc, fem = ''] = marcador.split('|');
  if (sexo === 'M') return masc;
  if (sexo === 'F') return fem;
  let i = 0;
  while (i < masc.length && i < fem.length && masc[i] === fem[i]) i++;
  // inscrito|inscrita → inscrito(a); autor|autora → autor(a); o|a → o/a
  if (i > 0 && i === masc.length) return `${masc}(${fem.slice(i)})`;
  if (i > 0 && i === masc.length - 1) return `${masc}(${fem.slice(i)})`;
  return `${masc}/${fem}`;
}

export class ErroModelo extends Error {
  constructor(message: string, public detalhes: string[] = []) { super(message); }
}

function abrir(arquivo: ArrayBuffer | Uint8Array, parser: (tag: string) => { get: () => string }): Docxtemplater {
  let zip: PizZip;
  try { zip = new PizZip(arquivo); } catch { throw new ErroModelo('O arquivo não é um Word (.docx) válido. Salve no Word como "Documento do Word (.docx)".'); }
  try {
    return new Docxtemplater(zip, {
      delimiters: { start: '{{', end: '}}' }, paragraphLoop: true, linebreaks: true,
      parser: (tag) => parser(tag), nullGetter: () => '',
      errorLogging: false,
    });
  } catch (e: any) {
    const erros: any[] = e?.properties?.errors || [];
    throw new ErroModelo(
      'O modelo tem marcações com problema. Confira as chaves {{ }} no Word.',
      erros.map((x) => `${x?.properties?.explanation || x?.message}${x?.properties?.xtag ? ` (“${x.properties.xtag}”)` : ''}`).slice(0, 10),
    );
  }
}

function renderizar(doc: Docxtemplater) {
  try { doc.render({}); } catch (e: any) {
    const erros: any[] = e?.properties?.errors || [e];
    throw new ErroModelo('Não foi possível preencher o modelo.', erros.map((x) => x?.properties?.explanation || x?.message).slice(0, 10));
  }
}

/** Lista as marcações do modelo (corpo, cabeçalho e rodapé), normalizadas e sem repetir. */
export function lerMarcadores(arquivo: ArrayBuffer | Uint8Array): string[] {
  const vistos = new Set<string>();
  const doc = abrir(arquivo, (tag) => { vistos.add(normalizarMarcador(tag)); return { get: () => '' }; });
  renderizar(doc);
  return [...vistos].filter(Boolean);
}

/** Preenche o modelo e devolve o .docx. respostas: valores das perguntas (marcações desconhecidas). */
export function gerarDocx(arquivo: ArrayBuffer | Uint8Array, dados: Record<string, string>, respostas: Record<string, string> = {}, sexo?: 'M' | 'F'): Uint8Array {
  const doc = abrir(arquivo, (tag) => {
    const m = normalizarMarcador(tag);
    return { get: () => (ehConcordancia(m) ? concordar(m, sexo) : dados[m] ?? respostas[m] ?? '') };
  });
  renderizar(doc);
  return doc.getZip().generate({ type: 'uint8array', compression: 'DEFLATE' }) as Uint8Array;
}

/** Nome do arquivo gerado: "Procuração - Maria das Graças Souza.docx" */
export const nomeArquivo = (modelo: string, cliente?: string, ext = 'docx') =>
  `${[modelo, cliente].filter(Boolean).join(' - ').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim()}.${ext}`;
