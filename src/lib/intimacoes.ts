// Motor de leitura das publicações (DJEN e lançadas à mão): acha o prazo do escritório no texto,
// separa o que é prazo de outra parte (INSS, réu, perito…), entende prazo em horas e por extenso,
// sugere o recurso quando é sentença/acórdão sem prazo escrito e reconhece audiência e perícia marcadas.
// É só uma sugestão: a tela mostra o trecho lido e o grau de certeza para a equipe conferir.
import type { Intimacao } from '../store.js';
import type { DataISO } from './datas.js';

export type Contagem = 'uteis' | 'corridos';
export type Certeza = 'alta' | 'media' | 'baixa';

export interface AnalisePublicacao {
  /** Dias sugeridos (prazo em horas vira dias corridos, arredondando para cima) */
  dias: number;
  contagem: Contagem;
  certeza: Certeza;
  /** Explicação curta para a tela */
  motivo: string;
  /** Trecho do texto em que o prazo foi achado */
  trecho?: string;
  /** Prazo em horas, quando o texto fala em horas */
  horas?: number;
  /** Parece não ter prazo para o escritório (ciência, arquivamento, ato para outra parte…) */
  semPrazo?: boolean;
  /** Prazo achado no texto, mas dirigido a outra parte (ex.: "INSS: 30 dias para implantar") */
  prazoDeOutro?: string;
  /** Audiência ou perícia marcada no texto */
  evento?: { tipo: 'audiencia' | 'pericia'; data: DataISO; hora?: string };
}

// ---------- Números por extenso ----------
const UNIDADES: Record<string, number> = {
  um: 1, uma: 1, dois: 2, duas: 2, tres: 3, quatro: 4, cinco: 5, seis: 6, sete: 7, oito: 8, nove: 9,
  dez: 10, onze: 11, doze: 12, treze: 13, quatorze: 14, catorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
  vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90, cem: 100, cento: 100,
};
const PALAVRA = Object.keys(UNIDADES).sort((a, b) => b.length - a.length).join('|');
const EXTENSO = `(?:${PALAVRA})(?:\\s+e\\s+(?:${PALAVRA}))*`;

export function numeroPorExtenso(s: string): number | null {
  const partes = s.trim().split(/\s+e\s+/);
  let total = 0;
  for (const p of partes) {
    const v = UNIDADES[p];
    if (v === undefined) return null;
    total += v;
  }
  return total || null;
}

/** Minúsculas e sem acento, com o mesmo tamanho do original (os índices batem com o texto da tela). */
function normalizarMesmoTamanho(texto: string): string {
  let r = '';
  for (const ch of texto) {
    const base = ch.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    r += base.length === 1 ? base : ' '.repeat(ch.length);
  }
  return r;
}

// "no prazo de 15 (quinze) dias úteis", "em 72 (setenta e duas) horas", "prazo de quinze dias", "dentro de 10 dias"
const PRAZO = new RegExp(
  `(?:prazo|interregno|lapso)(?:\\s+(?:comum|sucessivo|improrrogavel|legal))?\\s+(?:de|maximo\\s+de|de\\s+ate|ate)\\s+` +
  `(?:(\\d{1,3})(?:\\s*\\(\\s*(?:${EXTENSO})\\s*\\))?|(${EXTENSO}))\\s+(dias?|horas?)(?:\\s+(uteis|corridos))?` +
  `|(?:\\bem|\\bdentro\\s+de|\\bate)\\s+(?:(\\d{1,3})(?:\\s*\\(\\s*(?:${EXTENSO})\\s*\\))?|(${EXTENSO}))\\s+(dias?|horas?)(?:\\s+(uteis|corridos))?`,
  'g',
);

// Quem recebe o prazo, olhando a frase em volta
const NOSSO_AUTOR = /parte autora|\bautora?\b|requerente|exequente|embargante|recorrente|demandante|impetrante|reclamante/;
const NOSSO_REU = /parte re\b|\bre\b|\breu\b|requerid[oa]|executad[oa]|embargad[oa]|recorrid[oa]|demandad[oa]|impetrad[oa]|reclamad[oa]/;
const PARTES = /\bas partes\b|ambas as partes|\bpartes\b|advogad|patron|procurador(?:a)? da parte|parte interessada|intimem-se\b|intime-se\b/;
const OUTROS = /\binss\b|autarquia|instituto nacional|\buniao\b|fazenda|ente publico|perit[oa]|contadoria|secretaria|serventia|cartorio|apsdj|ceab|\bagencia\b|gerencia executiva|oficial de justica|ministerio publico|\bmpf\b|\bmp\b|defensoria/;

/** Frase em que está a posição: do último ponto final/ponto e vírgula antes até o próximo. */
function frase(t: string, inicio: number, fim: number): string {
  const antes = t.slice(Math.max(0, inicio - 260), inicio);
  const corteAntes = Math.max(antes.lastIndexOf('. '), antes.lastIndexOf('; '), antes.lastIndexOf(': '));
  const depois = t.slice(fim, fim + 200);
  const m = depois.search(/[.;]\s/);
  return (corteAntes >= 0 ? antes.slice(corteAntes + 2) : antes) + t.slice(inicio, fim) + (m >= 0 ? depois.slice(0, m) : depois);
}

type Destino = 'nosso' | 'outro' | 'neutro';

function destino(f: string, polo: 'A' | 'P'): Destino {
  const nosso = polo === 'P' ? NOSSO_REU : NOSSO_AUTOR;
  const contrario = polo === 'P' ? NOSSO_AUTOR : NOSSO_REU;
  if (/\bas partes\b|ambas as partes/.test(f)) return 'nosso';
  // "Intime-se o INSS para implantar o benefício da parte autora": quem aparece primeiro é o intimado
  const iNosso = f.search(nosso), iOutro = f.search(OUTROS);
  if (iNosso >= 0 && (iOutro < 0 || iNosso < iOutro)) return 'nosso';
  if (OUTROS.test(f) || contrario.test(f)) return 'outro';
  if (PARTES.test(f)) return 'nosso';
  return 'neutro';
}

const SEM_PRAZO = /\bciencia\b|arquive-se|arquivem-se|arquivamento|remetam-se|remeta-se|aguarde-se|aguardem-se|cite-se|citem-se|conclusos|juntada|certifico|certidao|baixa definitiva|transitou em julgado|transito em julgado/;
const SENTENCA = /julgo (?:parcialmente )?(?:procedente|improcedente)|julgo extint|extingo o processo|resolvo o merito|\bsentenca\b|homologo/;
const ACORDAO = /\bacordao\b|acordam os|negou provimento|deu provimento|turma recursal|turma, por unanimidade/;
const DECISAO = /\bdefiro\b|\bindefiro\b|tutela (?:de urgencia|antecipada)|liminar|decisao interlocutoria/;
const JUIZADO = /juizado|\bjef\b|turma recursal|recurso inominado/;

/** Audiência ou perícia com data no texto ("designo audiência para o dia 10/12/2026, às 14h30"). */
function acharEvento(t: string): AnalisePublicacao['evento'] {
  const re = /(audiencia|pericia)[^.]{0,160}?(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})(?:[^.\d]{0,20}?(\d{1,2})\s*(?:h|:|horas?)\s*(\d{2})?)?/g;
  for (const m of t.matchAll(re)) {
    const ano = m[4].length === 2 ? `20${m[4]}` : m[4];
    const mes = Number(m[3]), dia = Number(m[2]);
    if (mes < 1 || mes > 12 || dia < 1 || dia > 31) continue;
    const hora = m[5] ? `${m[5].padStart(2, '0')}:${(m[6] || '00').padStart(2, '0')}` : undefined;
    return { tipo: m[1] === 'audiencia' ? 'audiencia' : 'pericia', data: `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`, hora };
  }
  return undefined;
}

const recorte = (original: string, inicio: number, fim: number) => original.slice(inicio, fim).replace(/\s+/g, ' ').trim();

/**
 * Lê a publicação e sugere o prazo do escritório.
 * polo: lado que o escritório representa (A = autor, padrão no previdenciário; P = réu).
 */
export function analisarPublicacao(texto: string, opcoes: { polo?: 'A' | 'P' } = {}): AnalisePublicacao {
  const polo = opcoes.polo || 'A';
  const t = normalizarMesmoTamanho(texto);
  const evento = acharEvento(t);
  const achados: { dias: number; horas?: number; contagem?: Contagem; destino: Destino; inicio: number; fim: number }[] = [];

  for (const m of t.matchAll(PRAZO)) {
    const num = m[1] || m[5];
    const ext = m[2] || m[6];
    const unidade = m[3] || m[7];
    const tipo = (m[4] || m[8]) as Contagem | undefined;
    const valor = num ? Number(num) : numeroPorExtenso(ext!);
    if (!valor || valor > 365) continue;
    const ehHora = unidade.startsWith('hora');
    const inicio = m.index!, fim = inicio + m[0].length;
    achados.push({
      dias: ehHora ? Math.max(1, Math.ceil(valor / 24)) : valor, horas: ehHora ? valor : undefined,
      contagem: ehHora ? 'corridos' : tipo, destino: destino(frase(t, inicio, fim), polo), inicio, fim,
    });
  }

  const escolhido = achados.find((a) => a.destino === 'nosso') || achados.find((a) => a.destino === 'neutro');
  const deOutro = achados.find((a) => a.destino === 'outro');
  const notaOutro = deOutro && deOutro !== escolhido
    ? `O texto também traz ${deOutro.horas ? `${deOutro.horas} horas` : `${deOutro.dias} dias`} para outra parte: "${recorte(texto, deOutro.inicio, deOutro.fim)}".`
    : undefined;

  if (escolhido) {
    const trecho = recorte(texto, escolhido.inicio, escolhido.fim);
    const contagem = escolhido.contagem || 'uteis';
    return {
      dias: escolhido.dias, contagem, horas: escolhido.horas,
      certeza: escolhido.destino === 'nosso' && !escolhido.horas ? 'alta' : 'media',
      motivo: escolhido.horas
        ? `Prazo em horas (${escolhido.horas}h): conte de hora em hora a partir da intimação. Sugestão de ${escolhido.dias} dia(s) corrido(s); confira.`
        : `Prazo de ${escolhido.dias} dias${escolhido.contagem ? ` ${contagem === 'uteis' ? 'úteis' : 'corridos'}` : ' (úteis, CPC art. 219)'} ${escolhido.destino === 'nosso' ? 'para a parte do escritório' : 'sem dizer para quem; confira'}.`,
      trecho, prazoDeOutro: notaOutro, evento,
    };
  }

  // Nenhum prazo para o escritório escrito no texto
  const juizado = JUIZADO.test(t);
  if (deOutro) {
    return {
      dias: 5, contagem: 'uteis', certeza: 'media', semPrazo: true, evento,
      motivo: 'O prazo do texto é para outra parte. Para o escritório, parece ser só ciência.',
      prazoDeOutro: `Prazo para outra parte: "${recorte(texto, deOutro.inicio, deOutro.fim)}".`,
    };
  }
  if (ACORDAO.test(t)) {
    return { dias: 15, contagem: 'uteis', certeza: 'media', evento, motivo: juizado
      ? 'Acórdão de turma recursal: 15 dias úteis para recurso extraordinário ou pedido de uniformização (5 para embargos de declaração).'
      : 'Acórdão: 15 dias úteis para recurso especial/extraordinário ou agravo interno (5 para embargos de declaração).' };
  }
  if (SENTENCA.test(t)) {
    return juizado
      ? { dias: 10, contagem: 'uteis', certeza: 'media', evento, motivo: 'Sentença no Juizado: 10 dias úteis para recurso inominado (Lei 9.099/95, art. 42); 5 para embargos de declaração.' }
      : { dias: 15, contagem: 'uteis', certeza: 'media', evento, motivo: 'Sentença: 15 dias úteis para apelação (CPC, art. 1.003, §5º); 5 para embargos de declaração.' };
  }
  if (evento) {
    return { dias: 5, contagem: 'uteis', certeza: 'media', semPrazo: true, evento,
      motivo: `${evento.tipo === 'audiencia' ? 'Audiência' : 'Perícia'} marcada: agende o compromisso e avise o cliente.` };
  }
  if (DECISAO.test(t)) {
    return juizado
      ? { dias: 10, contagem: 'uteis', certeza: 'baixa', evento, motivo: 'Decisão no Juizado: só a de tutela tem recurso (10 dias úteis). Confira se há algo a cumprir.' }
      : { dias: 15, contagem: 'uteis', certeza: 'baixa', evento, motivo: 'Decisão: 15 dias úteis para agravo de instrumento, se couber (CPC, art. 1.015). Confira.' };
  }
  if (SEM_PRAZO.test(t)) {
    return { dias: 5, contagem: 'uteis', certeza: 'media', semPrazo: true, evento, motivo: 'Parece ser só para ciência (sem prazo para o escritório). Confira o texto.' };
  }
  return { dias: 5, contagem: 'uteis', certeza: 'baixa', evento,
    motivo: 'Nenhum prazo escrito no texto. Sem prazo fixado, vale 5 dias úteis (CPC, art. 218, §3º). Leia a publicação.' };
}

/** Compatibilidade: só os dias sugeridos. */
export const sugerirDias = (texto: string) => analisarPublicacao(texto).dias;

export interface ComunicacaoResumo {
  id: string; disponibilizacao: string; tribunal: string; processo: string; orgao?: string; tipo?: string; texto: string;
  partes?: { nome: string; polo: string }[];
}

export const idIntimacaoDjen = (c: { id: string }) => `djen-${c.id}`;

/** Lado do escritório pela lista de intimados do DJEN: só polo passivo = réu; o resto, autor. */
export function poloDosIntimados(partes?: { polo: string }[]): 'A' | 'P' {
  const polos = (partes || []).map((p) => String(p.polo || '').toUpperCase()).filter(Boolean);
  return polos.length && polos.every((p) => p === 'P') ? 'P' : 'A';
}

export function intimacaoDaComunicacao(c: ComunicacaoResumo): Intimacao {
  const texto = `${c.tipo ? c.tipo + ' — ' : ''}${c.orgao ? c.orgao + ': ' : ''}${c.texto}`.slice(0, 4000);
  const polo = poloDosIntimados(c.partes);
  const a = analisarPublicacao(texto, { polo });
  return {
    id: idIntimacaoDjen(c), disponibilizacao: c.disponibilizacao, tribunal: c.tribunal, processoNumero: c.processo,
    texto, dias: a.dias, contagem: a.contagem, polo, status: 'nova', origem: 'djen',
  };
}
