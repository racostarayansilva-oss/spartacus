// /api/monitor/* — só existe no servidor próprio (na Vercel não há agenda nem chave secreta).
import { autenticar, exigirAdministrador, exigirEquipe, exigirRecurso } from '../auth.js';
import { recursoLiberado } from '../../src/lib/planos.js';
import { ErroApi, ok, Resposta } from '../http.js';
import { agendaTexto, monitorLigado } from './agendador.js';
import { escritorio, lerEstado } from './banco.js';
import { estaRodando, executar, Rotina } from './rotinas.js';
import { whatsappConfigurado } from './whatsapp.js';
import { dataJudLigado } from '../integracoes/datajud.js';

export async function atenderMonitor(metodo: string, caminho: string, autorizacao: string, corpo: any): Promise<Resposta | null> {
  if (!/^monitor(\/|$)/.test(caminho)) return null;
  try {
    const sessao = await autenticar(autorizacao);
    if (metodo === 'GET' && caminho === 'monitor/estado') {
      exigirEquipe(sessao);
      const plano = sessao ? recursoLiberado(sessao.escritorio || {}, 'monitor') : { ok: true as const };
      if (!plano.ok) return ok({ ligado: false, foraDoPlano: plano.motivo, agenda: agendaTexto(), whatsapp: false, estado: {} });
      if (!monitorLigado() || !sessao?.escritorioId) return ok({ ligado: false, agenda: agendaTexto(), whatsapp: false, estado: {} });
      const esc = await escritorio(sessao.escritorioId);
      return ok({ ligado: true, datajud: dataJudLigado(), agenda: agendaTexto(), whatsapp: whatsappConfigurado(esc?.whatsapp), estado: await lerEstado(sessao.escritorioId) });
    }
    if (metodo === 'POST' && caminho === 'monitor/executar') {
      exigirAdministrador(sessao);
      exigirRecurso(sessao, 'monitor');
      if (!monitorLigado()) throw new ErroApi(503, 'Monitor desligado: precisa de SUPABASE_SECRET_KEY e MONITOR_ATIVO=1 no servidor.');
      const rotina = corpo?.rotina as Rotina;
      if (rotina !== 'djen' && rotina !== 'publicacoes' && rotina !== 'datajud') throw new ErroApi(400, 'Rotina inválida.');
      if (rotina === 'datajud' && !dataJudLigado()) throw new ErroApi(503, 'DataJud desligado: os termos do CNJ não permitem uso comercial.');
      if (!sessao?.escritorioId) throw new ErroApi(400, 'Login sem escritório.');
      if (estaRodando(rotina, sessao.escritorioId)) return ok({ iniciado: false, mensagem: 'Já está rodando.' });
      executar(rotina, 'manual', sessao.escritorioId).catch((e) => console.error(`[monitor] ${rotina} manual:`, String(e?.message || e).slice(0, 200)));
      return ok({ iniciado: true });
    }
    return { status: 404, body: { erro: 'Rota do monitor não encontrada.' } };
  } catch (e: any) {
    if (e instanceof ErroApi) return { status: e.status, body: { erro: e.message } };
    console.error(e);
    return { status: 500, body: { erro: 'Erro interno' } };
  }
}
