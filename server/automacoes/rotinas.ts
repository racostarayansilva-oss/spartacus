// Automações que rodam no servidor próprio, para todos os escritórios em uso (não dependem de serviço contratado):
//   alertas de prazo (D-5, D-2, D-0), relatório da semana, e-mail do Meu INSS → prazo, régua de cobrança (A20)
//   e a agenda em iCalendar de cada pessoa. As regras ficam em src/lib/automacoes.ts e src/lib/cobranca.ts.
import type { Audiencia, Cliente, Compromisso, EmailRecebido, Lancamento, Notificacao, Processo, Registro, Tarefa } from '../../src/store.js';
import {
  alertasDePrazo, automacaoLigada, compromissoDoEmailInss, eventosDaPessoa, gerarIcs, lerEmailInss, notificacoesDosAlertas,
  opcoesCalendarioDaConfig, relatorioEmTexto, relatorioSemanal,
} from '../../src/lib/automacoes.js';
import { CobrancaEscritorio, passoCobranca, textoAvisoAtraso } from '../../src/lib/cobranca.js';
import {
  equipe, escritorio, EscritorioMonitor, escritoriosEmUso, gravarColecao, gravarEstado, lerColecao, lerConfig, lerIds, rest,
} from '../monitor/banco.js';
import { enderecoDoEscritorio, hojeBrasil } from '../monitor/rotinas.js';
import { enviarEmail } from './correio.js';

export type RotinaAutomacao = 'alertas' | 'relatorio' | 'cobranca';
type Resumo = Record<string, number | string | boolean | undefined>;

const h = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Grava só as notificações que ainda não existem (o id fixo garante um aviso por pessoa e marco). */
async function notificarNovas(eid: string, notificacoes: Notificacao[]): Promise<Notificacao[]> {
  if (!notificacoes.length) return [];
  const existentes = await lerIds('notificacoes', eid);
  const novas = notificacoes.filter((n) => !existentes.has(n.id));
  await gravarColecao('notificacoes', eid, novas);
  return novas;
}

// ---------- A2: alertas de prazo ----------

export async function rodarAlertas(esc: EscritorioMonitor, hoje = hojeBrasil()): Promise<Resumo> {
  const config = await lerConfig(esc.id);
  if (!automacaoLigada(config, 'alertasPrazo')) return { desligado: true };
  const [compromissos, pessoas] = await Promise.all([lerColecao<Compromisso>('compromissos', esc.id), equipe(esc.id)]);
  const admins = pessoas.filter((p) => p.papel === 'advogado').map((p) => p.auth_id);
  const alertas = alertasDePrazo(compromissos, hoje, admins);
  const novas = await notificarNovas(esc.id, notificacoesDosAlertas(alertas, new Date().toISOString()));
  // Um e-mail por pessoa com os prazos novos dela
  let emails = 0;
  const link = enderecoDoEscritorio(esc);
  const porPessoa = new Map<string, Notificacao[]>();
  for (const n of novas) porPessoa.set(n.paraId, [...(porPessoa.get(n.paraId) || []), n]);
  for (const [id, lista] of porPessoa) {
    const email = pessoas.find((p) => p.auth_id === id)?.email;
    if (!email) continue;
    const hojeVence = lista.some((n) => n.id.includes('-d0-'));
    const enviado = await enviarEmail({
      para: [email], nomeRemetente: esc.nome,
      assunto: hojeVence ? `Prazo vence HOJE (${lista.length} aviso${lista.length > 1 ? 's' : ''})` : `Prazos chegando (${lista.length})`,
      texto: [...lista.map((n) => `• ${n.tarefaTitulo}\n  ${n.trecho}`), '', `${link}/agenda`].join('\n'),
      html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;color:#1d1d1f"><ul>${lista.map((n) => `<li><b>${h(n.tarefaTitulo)}</b><br>${h(n.trecho || '')}</li>`).join('')}</ul><p><a href="${h(link)}/agenda">Abrir a agenda</a></p></div>`,
    }).catch(() => false);
    if (enviado) emails++;
  }
  return { alertas: alertas.length, notificacoes: novas.length, emails };
}

// ---------- A16: relatório da semana ----------

export async function rodarRelatorio(esc: EscritorioMonitor, hoje = hojeBrasil()): Promise<Resumo> {
  const config = await lerConfig(esc.id);
  if (!automacaoLigada(config, 'relatorioSemanal')) return { desligado: true };
  const [compromissos, tarefas, processos, clientes, registros, lancamentos, pessoas] = await Promise.all([
    lerColecao<Compromisso>('compromissos', esc.id), lerColecao<Tarefa>('tarefas', esc.id), lerColecao<Processo>('processos', esc.id),
    lerColecao<Cliente>('clientes', esc.id), lerColecao<Registro>('registros', esc.id), lerColecao<Lancamento>('lancamentos', esc.id), equipe(esc.id),
  ]);
  const usuarios = pessoas.map((p) => ({ id: p.auth_id, nome: p.nome || p.email || '—' }));
  const r = relatorioSemanal({ compromissos, tarefas, processos, clientes, usuarios, registros, lancamentos }, hoje);
  const link = `${enderecoDoEscritorio(esc)}/automacoes`;
  const m = relatorioEmTexto(r, esc.nome, link);
  const admins = pessoas.filter((p) => p.papel === 'advogado');
  const atrasadas = r.atrasadas.reduce((s, a) => s + a.quantidade, 0);
  const novas = await notificarNovas(esc.id, admins.map((p) => ({
    id: `relatorio-${hoje}-${p.auth_id}`, paraId: p.auth_id, deId: 'sistema', tipo: 'aviso', tarefaId: '',
    tarefaTitulo: 'Relatório da semana', trecho: `${r.prazos.length} prazo(s) na semana, ${atrasadas} atividade(s) atrasada(s), ${r.parados.length} processo(s) parado(s) há mais de 60 dias.`,
    link: '/automacoes', em: new Date().toISOString(), lida: false,
  })));
  // Servidor reiniciado na segunda: o relatório já avisado hoje não vai de novo por e-mail
  if (!novas.length) return { prazos: r.prazos.length, atrasadas, parados: r.parados.length, repetido: true };
  const enviado = await enviarEmail({ para: novas.map((n) => admins.find((p) => p.auth_id === n.paraId)?.email || ''), nomeRemetente: esc.nome, assunto: m.assunto, texto: m.texto, html: m.html }).catch(() => false);
  return { prazos: r.prazos.length, atrasadas, parados: r.parados.length, email: enviado };
}

// ---------- A20: régua de cobrança ----------

interface EscritorioCobranca { id: string; slug: string; nome: string; dominios: string[]; cobranca: CobrancaEscritorio; somente_leitura: boolean }

/** Escritórios com mensalidade em atraso: avisos nos dias 1, 5 e 9; só leitura a partir do 11º dia. */
export async function rodarCobranca(hoje = hojeBrasil()): Promise<Resumo> {
  const lista: EscritorioCobranca[] = (await rest(
    'escritorios?select=id,slug,nome,dominios,cobranca,somente_leitura&situacao=in.(implantacao,ativo)&cobranca->>atrasoDesde=not.is.null',
  )) || [];
  let avisos = 0, bloqueados = 0;
  for (const e of lista) {
    const p = passoCobranca(e.cobranca, hoje);
    const mudancas: Record<string, unknown> = {};
    let marco: number | undefined = p.aviso;
    if (p.somenteLeitura && !e.somente_leitura) { mudancas.somente_leitura = true; bloqueados++; marco = 11; }
    if (marco === undefined) continue;
    const pessoas = await equipe(e.id);
    const admins = pessoas.filter((x) => x.papel === 'advogado');
    const t = textoAvisoAtraso(p.dias, e.cobranca.fatura);
    await notificarNovas(e.id, admins.map((a) => ({
      id: `cobranca-${e.cobranca.atrasoDesde}-d${marco}-${a.auth_id}`, paraId: a.auth_id, deId: 'sistema', tipo: 'aviso', tarefaId: '',
      tarefaTitulo: t.titulo, trecho: t.texto.slice(0, 300), link: '/', em: new Date().toISOString(), lida: false,
    })));
    await enviarEmail({ para: admins.map((a) => a.email || ''), assunto: `${t.titulo} — ${e.nome}`, texto: `${t.texto}\n\n${enderecoDoEscritorio(e)}` }).catch(() => false);
    mudancas.cobranca = { ...e.cobranca, avisos: [...new Set([...(e.cobranca.avisos || []), marco])] };
    await rest(`escritorios?id=eq.${e.id}`, { method: 'PATCH', body: JSON.stringify(mudancas) });
    avisos++;
  }
  return { emAtraso: lista.length, avisos, bloqueados };
}

// ---------- A5: e-mail do Meu INSS ----------

/** Depois de gravado o e-mail: se é do INSS, cria o prazo/compromisso e avisa o responsável. Nunca lança erro. */
export async function processarEmailInss(emailId: string, hoje = hojeBrasil()): Promise<Compromisso | null> {
  try {
    if (!/^[0-9a-f]{16,40}$/i.test(emailId)) return null;
    const [linha] = (await rest(`emails_recebidos?select=escritorio_id,dados&id=eq.${emailId}`)) || [];
    if (!linha) return null;
    const eid: string = linha.escritorio_id;
    const e: EmailRecebido = linha.dados;
    const leitura = lerEmailInss(e);
    if (!leitura.inss) return null;
    const config = await lerConfig(eid);
    const ligado = automacaoLigada(config, 'emailInss');
    let comp: Compromisso | null = null;
    if (ligado && e.clienteId) {
      const [clientes, processos, pessoas] = await Promise.all([lerColecao<Cliente>('clientes', eid), lerColecao<Processo>('processos', eid), equipe(eid)]);
      const cliente = clientes.find((c) => c.id === e.clienteId);
      const proc = processos.filter((p) => p.clienteId === e.clienteId).sort((a, b) => Number(!!b.responsavelId) - Number(!!a.responsavelId))[0];
      const responsavelId = proc?.responsavelId || pessoas.find((p) => p.papel === 'advogado')?.auth_id || '';
      comp = compromissoDoEmailInss(e, leitura, {
        nomeCliente: cliente?.nome, responsavelId, opcoes: opcoesCalendarioDaConfig(config), hoje, processoId: proc?.id ?? null,
      });
      if (comp) {
        const existentes = await lerIds('compromissos', eid);
        if (!existentes.has(comp.id)) await gravarColecao('compromissos', eid, [comp]);
        await notificarNovas(eid, [{
          id: `inss-${e.id}-${responsavelId}`, paraId: responsavelId, deId: 'sistema', tipo: 'aviso', tarefaId: '',
          tarefaTitulo: `${leitura.rotulo} (Meu INSS): ${cliente?.nome || 'cliente'}`.slice(0, 160),
          trecho: `${comp.titulo} — ${comp.data.split('-').reverse().join('/')}`.slice(0, 300), link: '/agenda', em: new Date().toISOString(), lida: false,
        }]);
      }
    }
    const lido: EmailRecebido = { ...e, inss: { tipo: leitura.tipo, rotulo: leitura.rotulo, compromissoId: comp?.id ?? null, protocolo: leitura.protocolo } };
    await gravarColecao('emails_recebidos', eid, [lido]);
    return comp;
  } catch (err: any) {
    console.error('[automacoes] e-mail do INSS:', String(err?.message || err).slice(0, 200));
    return null;
  }
}

// ---------- A15: agenda em iCalendar ----------

/** Agenda da pessoa dona do link (prazos, audiências e atividades dela). null = link inválido ou escritório inativo. */
export async function agendaIcs(token: string, hoje = hojeBrasil()): Promise<string | null> {
  if (!/^[0-9a-f]{48,64}$/.test(token)) return null;
  const [link] = (await rest(`agenda_links?select=escritorio_id,auth_id&token=eq.${token}`)) || [];
  if (!link) return null;
  const esc = await escritorio(link.escritorio_id);
  if (!esc) return null;
  const [compromissos, tarefas, audiencias, processos, clientes] = await Promise.all([
    lerColecao<Compromisso>('compromissos', esc.id), lerColecao<Tarefa>('tarefas', esc.id), lerColecao<Audiencia>('audiencias', esc.id),
    lerColecao<Processo>('processos', esc.id), lerColecao<Cliente>('clientes', esc.id),
  ]);
  const eventos = eventosDaPessoa({ compromissos, tarefas, audiencias, processos, clientes }, link.auth_id, hoje);
  return gerarIcs(`${esc.nome} — minha agenda`, eventos);
}

// ---------- execução ----------

const rodando = new Set<string>();

/** Roda a rotina em todos os escritórios em uso, um de cada vez, e grava o resultado de cada um. */
export async function executarAutomacao(rotina: RotinaAutomacao): Promise<void> {
  if (rodando.has(rotina)) return;
  rodando.add(rotina);
  try {
    if (rotina === 'cobranca') {
      const r = await rodarCobranca();
      console.log('[automacoes] cobranca ok', JSON.stringify(r));
      return;
    }
    for (const esc of await escritoriosEmUso()) {
      const inicio = new Date().toISOString();
      try {
        const resumo = rotina === 'alertas' ? await rodarAlertas(esc) : await rodarRelatorio(esc);
        await gravarEstado(esc.id, `auto-${rotina}`, { situacao: 'ok', inicio, fim: new Date().toISOString(), origem: 'agenda', resumo });
      } catch (e: any) {
        const erro = String(e?.message || e).slice(0, 300);
        console.error(`[automacoes] ${rotina} ${esc.slug} falhou:`, erro);
        await gravarEstado(esc.id, `auto-${rotina}`, { situacao: 'erro', inicio, fim: new Date().toISOString(), origem: 'agenda', erro }).catch(() => {});
      }
    }
  } catch (e: any) {
    console.error(`[automacoes] ${rotina}:`, String(e?.message || e).slice(0, 200));
  } finally {
    rodando.delete(rotina);
  }
}
