// Agenda das automações (horário de Brasília). Liga sozinha no servidor próprio quando há SUPABASE_SECRET_KEY;
// AUTOMACOES_ATIVAS=0 desliga. Independe do monitor de publicações (MONITOR_ATIVO), que usa serviços externos.
import { env } from '../http.js';
import { bancoMonitorConfigurado } from '../monitor/banco.js';
import { hojeBrasil } from '../monitor/rotinas.js';
import { correioConfigurado } from './correio.js';
import { executarAutomacao, RotinaAutomacao } from './rotinas.js';

/** [rotina, hora, minuto, dias da semana (0 = domingo; null = todo dia)] */
const AGENDA: [RotinaAutomacao, number, number, number[] | null][] = [
  ['alertas', 7, 30, null],
  ['compromissos', 8, 0, null],
  ['relatorio', 8, 0, [1]],
  ['corretores', 8, 30, [1, 4]],
  ['cobranca', 9, 0, null],
  ['documentos', 10, 0, [1, 2, 3, 4, 5]],
  ['gestao', 18, 0, [1, 2, 3, 4, 5]],
];
const SEMANA = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const automacoesLigadas = () => bancoMonitorConfigurado() && env('AUTOMACOES_ATIVAS') !== '0';

const feitas = new Set<string>();

function agoraBrasil(): { hora: number; minuto: number; dia: number } {
  const partes = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false }).formatToParts(new Date());
  const v = (t: string) => partes.find((p) => p.type === t)?.value || '';
  return { hora: Number(v('hour')) % 24, minuto: Number(v('minute')), dia: SEMANA.indexOf(v('weekday')) };
}

function verificar() {
  const { hora, minuto, dia: diaSemana } = agoraBrasil();
  const dia = hojeBrasil();
  for (const [rotina, h, m, dias] of AGENDA) {
    if (dias && !dias.includes(diaSemana)) continue;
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
  console.log(`[automacoes] ligadas: alertas de prazo e CNIS às 7h30, lembretes de audiência e perícia às 8h, relatório às segundas 8h, corretores seg/qui 8h30, cobrança às 9h, documentos pendentes nos dias úteis às 10h, gestão nos dias úteis às 18h; e-mail ${correioConfigurado() ? 'ligado' : 'desligado (sem SMTP_HOST)'}`);
  setInterval(verificar, 60_000).unref();
}
