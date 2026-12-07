// Agenda das automações (horário de Brasília). Liga sozinha no servidor próprio quando há SUPABASE_SECRET_KEY;
// AUTOMACOES_ATIVAS=0 desliga. Independe do monitor de publicações (MONITOR_ATIVO), que usa serviços externos.
import { env } from '../http.js';
import { bancoMonitorConfigurado } from '../monitor/banco.js';
import { hojeBrasil } from '../monitor/rotinas.js';
import { correioConfigurado } from './correio.js';
import { executarAutomacao, RotinaAutomacao } from './rotinas.js';

/** [rotina, hora, minuto, só às segundas] */
const AGENDA: [RotinaAutomacao, number, number, boolean][] = [
  ['alertas', 7, 30, false],
  ['relatorio', 8, 0, true],
  ['cobranca', 9, 0, false],
];

export const automacoesLigadas = () => bancoMonitorConfigurado() && env('AUTOMACOES_ATIVAS') !== '0';

const feitas = new Set<string>();

function agoraBrasil(): { hora: number; minuto: number; segunda: boolean } {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false }).formatToParts(new Date());
  const v = (t: string) => partes.find((p) => p.type === t)?.value || '';
  return { hora: Number(v('hour')) % 24, minuto: Number(v('minute')), segunda: v('weekday') === 'Mon' };
}

function verificar() {
  const { hora, minuto, segunda } = agoraBrasil();
  const dia = hojeBrasil();
  for (const [rotina, h, m, soSegunda] of AGENDA) {
    if (soSegunda && !segunda) continue;
    // Passou do horário e ainda não rodou hoje (se o servidor reiniciar às 7h40, os alertas saem às 7h40)
    if (hora * 60 + minuto < h * 60 + m || hora >= 22) continue;
    const chave = `${rotina}:${dia}`;
    if (feitas.has(chave)) continue;
    feitas.add(chave);
    void executarAutomacao(rotina);
  }
  for (const k of feitas) if (!k.endsWith(dia)) feitas.delete(k);
}

export function iniciarAutomacoes() {
  if (!automacoesLigadas()) {
    console.log('[automacoes] desligadas (falta SUPABASE_SECRET_KEY ou AUTOMACOES_ATIVAS=0)');
    return;
  }
  console.log(`[automacoes] ligadas: alertas de prazo às 7h30, relatório às segundas 8h, cobrança às 9h; e-mail ${correioConfigurado() ? 'ligado' : 'desligado (sem SMTP_HOST)'}`);
  setInterval(verificar, 60_000).unref();
}
