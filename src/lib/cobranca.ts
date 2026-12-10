// Mensalidade em atraso (A20): régua de avisos e bloqueio de gravação, sem apagar nada.
// O Asaas avisa o atraso (webhook PAYMENT_OVERDUE) e o servidor grava escritorios.cobranca.atrasoDesde
// (a data de vencimento da fatura). Uma rotina diária aplica a régua abaixo; o pagamento limpa tudo.
import { DataISO, diasEntre } from './datas.js';

export interface CobrancaEscritorio {
  /** Vencimento da fatura em aberto (o atraso conta a partir do dia seguinte) */
  atrasoDesde?: DataISO | null;
  /** Link da fatura para o escritório pagar */
  fatura?: string | null;
  /** Marcos de aviso já enviados (dias de atraso) */
  avisos?: number[];
  /** Assinatura cancelada no Asaas (o escritório fica só leitura até contratar de novo) */
  canceladaEm?: DataISO | null;
}

/** Dias de atraso em que os administradores recebem aviso. */
export const AVISOS_ATRASO = [1, 5, 9] as const;
/** A partir deste dia de atraso, o escritório fica só leitura (lê e exporta tudo, não grava). */
export const DIA_SOMENTE_LEITURA = 11;

export function diasDeAtraso(c: CobrancaEscritorio | null | undefined, hoje: DataISO): number {
  if (!c?.atrasoDesde) return 0;
  return Math.max(0, diasEntre(String(c.atrasoDesde).slice(0, 10), hoje));
}

export interface PassoCobranca {
  dias: number;
  /** Marco de aviso a enviar hoje (ainda não enviado) */
  aviso?: number;
  /** Deve ficar só leitura */
  somenteLeitura: boolean;
}

export function passoCobranca(c: CobrancaEscritorio | null | undefined, hoje: DataISO): PassoCobranca {
  const dias = diasDeAtraso(c, hoje);
  const enviados = new Set(c?.avisos || []);
  // O aviso mais recente que já passou e ainda não foi enviado (se a rotina ficou um dia sem rodar, não perde o aviso)
  const aviso = [...AVISOS_ATRASO].reverse().find((m) => dias >= m && !enviados.has(m) && dias < DIA_SOMENTE_LEITURA);
  return { dias, aviso, somenteLeitura: dias >= DIA_SOMENTE_LEITURA };
}

export function textoAvisoAtraso(dias: number, fatura?: string | null): { titulo: string; texto: string } {
  const falta = DIA_SOMENTE_LEITURA - dias;
  if (falta <= 0) {
    return {
      titulo: 'Escritório em modo só leitura por falta de pagamento',
      texto: `A mensalidade está ${dias} dias em atraso. Todos os dados continuam disponíveis para consulta e exportação; novas gravações voltam assim que o pagamento for confirmado.${fatura ? ` Fatura: ${fatura}` : ''}`,
    };
  }
  return {
    titulo: `Mensalidade em atraso há ${dias} dia${dias === 1 ? '' : 's'}`,
    texto: `Para evitar o modo só leitura em ${falta} dia${falta === 1 ? '' : 's'}, pague a fatura em aberto.${fatura ? ` Fatura: ${fatura}` : ''} Se já pagou, desconsidere: a confirmação do banco pode levar até 1 dia útil.`,
  };
}
