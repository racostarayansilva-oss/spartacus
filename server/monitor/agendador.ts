// Agenda do monitor (horário de Brasília), para todos os escritórios ativos. Liga sozinho no servidor próprio quando há SUPABASE_SECRET_KEY;
// só liga com MONITOR_ATIVO=1. O DataJud só entra na agenda com DATAJUD_ATIVO=1 (ver integracoes/datajud.ts).
import { env } from '../http.js';
import { bancoMonitorConfigurado } from './banco.js';
import { dataJudLigado } from '../integracoes/datajud.js';
import { executar, hojeBrasil, Rotina } from './rotinas.js';

const AGENDA: Record<Rotina, number[]> = {
  djen: [7, 13],
  publicacoes: [19],
  datajud: [6, 12, 18],
};

export const monitorLigado = () => bancoMonitorConfigurado() && env('MONITOR_ATIVO') === '1';

const feitas = new Set<string>();

function horaBrasil(): number {
  return Number(new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false })) % 24;
}

function verificar() {
  const hora = horaBrasil();
  const dia = hojeBrasil();
  for (const [rotina, horas] of Object.entries(AGENDA) as [Rotina, number[]][]) {
    const chave = `${rotina}:${dia}:${hora}`;
    if (!horas.includes(hora) || feitas.has(chave)) continue;
    if (rotina === 'datajud' && !dataJudLigado()) continue;
    feitas.add(chave);
    void executar(rotina, 'agenda');
  }
  // Limpa as chaves de outros dias (limpar tudo apagaria a da hora atual e a rotina rodaria de novo)
  for (const k of feitas) if (!k.includes(`:${dia}:`)) feitas.delete(k);
}

export function iniciarMonitor() {
  if (!monitorLigado()) {
    console.log('[monitor] desligado (falta SUPABASE_SECRET_KEY ou MONITOR_ATIVO=0)');
    return;
  }
  console.log(`[monitor] ligado: ${agendaTexto()} (horário de Brasília)`);
  setInterval(verificar, 60_000).unref();
}

export const agendaTexto = () => `intimações pela OAB às 7h e 13h; andamentos de cada processo às 19h${dataJudLigado() ? '; DataJud às 6h, 12h e 18h' : ''}`;
