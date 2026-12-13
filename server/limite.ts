// Limite de requisições por IP (rate limit), em memória, com janela deslizante.
// Um processo só na VPS; se um dia houver mais de um, cada um conta o seu (o limite fica mais folgado, nunca mais apertado).
import type { IncomingMessage } from 'node:http';

export interface Regra { nome: string; maximo: number; janelaMs: number }

/** Da mais específica para a mais geral: a primeira que casar com o caminho vale (além da geral). */
export const REGRAS: [RegExp, Regra][] = [
  [/^contratar$/, { nome: 'contratar', maximo: 5, janelaMs: 10 * 60_000 }],
  [/^portal\/enviar$/, { nome: 'portal-envio', maximo: 30, janelaMs: 5 * 60_000 }],
  [/^portal\//, { nome: 'portal', maximo: 40, janelaMs: 60_000 }],
  [/^cpf$/, { nome: 'cpf', maximo: 10, janelaMs: 60_000 }],
  [/^(documentos\/pdf$|pdf\/)/, { nome: 'pdf', maximo: 10, janelaMs: 60_000 }],
  [/^ia\//, { nome: 'ia', maximo: 20, janelaMs: 60_000 }],
  [/^publicacoes/, { nome: 'publicacoes', maximo: 30, janelaMs: 60_000 }],
  [/^equipe\/contas$/, { nome: 'contas', maximo: 20, janelaMs: 10 * 60_000 }],
  [/^(asaas\/webhook|email\/entrada)$/, { nome: 'entrada', maximo: 600, janelaMs: 60_000 }],
];
export const GERAL: Regra = { nome: 'geral', maximo: 300, janelaMs: 60_000 };

export class Limitador {
  private batidas = new Map<string, number[]>();
  constructor(private agora: () => number = Date.now) {}

  /** Registra a requisição; devolve quantos segundos esperar se passou do limite (0 = liberado). */
  bater(chave: string, regra: Regra): number {
    const t = this.agora();
    const k = `${regra.nome}:${chave}`;
    const lista = (this.batidas.get(k) || []).filter((x) => x > t - regra.janelaMs);
    if (lista.length >= regra.maximo) {
      this.batidas.set(k, lista);
      return Math.max(1, Math.ceil((lista[0] + regra.janelaMs - t) / 1000));
    }
    lista.push(t);
    this.batidas.set(k, lista);
    return 0;
  }

  /** Tira da memória o que já saiu de todas as janelas. */
  limpar(maiorJanelaMs = 10 * 60_000) {
    const t = this.agora();
    for (const [k, lista] of this.batidas) if (!lista.length || lista[lista.length - 1] <= t - maiorJanelaMs) this.batidas.delete(k);
  }

  get tamanho() { return this.batidas.size; }
}

/** IP de quem chamou. Atrás do Caddy (rede interna), o Caddy põe o IP real em X-Forwarded-For. */
export function ipDoCliente(req: IncomingMessage): string {
  const direto = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  const interno = /^(127\.|10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|::1$|fc|fd)/.test(direto);
  const encaminhado = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return interno && encaminhado ? encaminhado : direto || 'desconhecido';
}

/** Regras que valem para o caminho da API (sem o /api/). */
export const regrasDoCaminho = (caminho: string): Regra[] => {
  const especifica = REGRAS.find(([re]) => re.test(caminho))?.[1];
  // Entrada de e-mails e webhook vêm de poucos IPs (Cloudflare/Asaas): só a regra própria
  if (especifica?.nome === 'entrada') return [especifica];
  return especifica ? [especifica, GERAL] : [GERAL];
};
