// Automações que rodam no servidor próprio, para todos os escritórios em uso (não dependem de serviço contratado):
//   alertas de prazo (D-5, D-2, D-0), relatório da semana, e-mail do Meu INSS → prazo, régua de cobrança (A20)
//   e a agenda em iCalendar de cada pessoa. As regras ficam em src/lib/automacoes.ts e src/lib/cobranca.ts.
import type { Audiencia, Cliente, Compromisso, Corretor, EmailRecebido, Intimacao, Lancamento, Notificacao, Processo, Registro, Tarefa, Usuario } from '../../src/store.js';
import { BaseGestao, conferenciaCnis, JANELA_CNIS, mensagensCorretores, relatorioGestao, relatorioGestaoEmTexto } from '../../src/lib/gestao.js';
import { enviarWhatsapp, whatsappConfigurado } from '../monitor/whatsapp.js';
import { timingSafeEqual } from 'node:crypto';
import { ErroApi } from '../http.js';
import {
  alertasDePrazo, automacaoLigada, compromissoDoEmailInss, eventosDaPessoa, gerarIcs, lerEmailInss, notificacoesDosAlertas,
  opcoesCalendarioDaConfig, relatorioEmTexto, relatorioSemanal,
} from '../../src/lib/automacoes.js';
import { type AcessoPortal, type EnvioPortal, compromissosDoCliente, faltamDoCliente, horaDeLembrar, marcoDoLembrete, textoDoLembrete, textoDoPedido } from '../../src/lib/portal.js';
import { CobrancaEscritorio, passoCobranca, textoAvisoAtraso } from '../../src/lib/cobranca.js';
import {
  equipe, escritorio, EscritorioMonitor, escritoriosEmUso, gravarColecao, gravarEstado, lerColecao, lerConfig, lerEstado, lerIds, rest,
} from '../monitor/banco.js';
import { enderecoDoEscritorio, hojeBrasil } from '../monitor/rotinas.js';
import { correioConfigurado, enviarEmail } from './correio.js';

export type RotinaAutomacao = 'documentos' | 'compromissos' | 'alertas' | 'relatorio' | 'cobranca' | 'gestao' | 'corretores';
type Resumo = Record<string, number | string | boolean | undefined>;

const h = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Grava só as notificações que ainda não existem (o id fixo garante um aviso por pessoa e marco). */
export async function notificarNovas(eid: string, notificacoes: Notificacao[]): Promise<Notificacao[]> {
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
  const cnis = automacaoLigada(config, 'alertaCnis') ? await alertarCnis(esc.id, pessoas.filter((p) => p.papel === 'advogado').map((p) => p.auth_id), hoje) : 0;
  return { alertas: alertas.length, notificacoes: novas.length, emails, cnis };
}

/** Audiências na janela do CNIS (3 dias antes) sem a consulta conferida: aviso ao responsável do processo. */
async function alertarCnis(eid: string, admins: string[], hoje: string): Promise<number> {
  const [audiencias, tarefas, processos, clientes] = await Promise.all([
    lerColecao<Audiencia>('audiencias', eid), lerColecao<Tarefa>('tarefas', eid), lerColecao<Processo>('processos', eid), lerColecao<Cliente>('clientes', eid),
  ]);
  const agora = new Date().toISOString();
  const avisos: Notificacao[] = [];
  for (const l of conferenciaCnis({ audiencias, tarefas, processos, clientes }, hoje, JANELA_CNIS)) {
    if (l.situacao !== 'pendente') continue;
    const para = l.processo?.responsavelId ? [l.processo.responsavelId] : admins;
    for (const p of para) avisos.push({
      id: `cnis-${l.id}-${l.data}-${p}`, paraId: p, deId: 'sistema', tipo: 'aviso', tarefaId: '',
      tarefaTitulo: `Consultar o CNIS: ${l.cliente?.nome || 'cliente'}`,
      trecho: `Audiência em ${l.data.split('-').reverse().join('/')}${l.hora ? ` às ${l.hora}` : ''}. Confira vida contributiva e qualidade de segurado e marque como conferido.`,
      link: '/conferencia-cnis', em: agora, lida: false,
    });
  }
  return (await notificarNovas(eid, avisos)).length;
}

// ---------- Relatório de gestão (diário) e mensagens aos corretores ----------

async function baseGestao(eid: string): Promise<BaseGestao> {
  const [tarefas, compromissos, intimacoes, audiencias, processos, clientes, pessoas] = await Promise.all([
    lerColecao<Tarefa>('tarefas', eid), lerColecao<Compromisso>('compromissos', eid), lerColecao<Intimacao>('intimacoes', eid),
    lerColecao<Audiencia>('audiencias', eid), lerColecao<Processo>('processos', eid), lerColecao<Cliente>('clientes', eid), equipe(eid),
  ]);
  const usuarios: Usuario[] = pessoas.map((p) => ({ id: p.auth_id, nome: p.nome || p.email || '—', papel: p.papel }));
  return { tarefas, compromissos, intimacoes, audiencias, processos, clientes, usuarios };
}

export async function rodarGestao(esc: EscritorioMonitor, hoje = hojeBrasil()): Promise<Resumo> {
  const config = await lerConfig(esc.id);
  if (!automacaoLigada(config, 'relatorioGestao')) return { desligado: true };
  const base = await baseGestao(esc.id);
  const r = relatorioGestao(base, `${hoje.slice(0, 7)}-01`, hoje, hoje);
  const admins = base.usuarios.filter((u) => u.papel === 'advogado');
  const baixa = r.equipe.filter((l) => l.baixa).length;
  const novas = await notificarNovas(esc.id, admins.map((u) => ({
    id: `gestao-${hoje}-${u.id}`, paraId: u.id, deId: 'sistema', tipo: 'aviso' as const, tarefaId: '',
    tarefaTitulo: 'Relatório de gestão do dia',
    trecho: `${r.gargalos.length} gargalo(s), ${r.erros.length} erro(s) jurídico(s) no mês${baixa ? `, ${baixa} pessoa(s) com baixa produtividade` : ''}.`,
    link: '/gestao', em: new Date().toISOString(), lida: false,
  })));
  // Servidor reiniciado depois das 18h: o WhatsApp não vai duas vezes no mesmo dia
  if (!novas.length) return { gargalos: r.gargalos.length, erros: r.erros.length, repetido: true };
  const whatsapp = await enviarWhatsapp(relatorioGestaoEmTexto(r, esc.nome, `${enderecoDoEscritorio(esc)}/gestao`), esc.whatsapp).catch(() => false);
  return { gargalos: r.gargalos.length, erros: r.erros.length, baixa, whatsapp };
}

export async function rodarCorretores(esc: EscritorioMonitor, hoje = hojeBrasil()): Promise<Resumo> {
  const config = await lerConfig(esc.id);
  if (!automacaoLigada(config, 'mensagensCorretores')) return { desligado: true };
  if (!esc.whatsapp?.instancia) return { semWhatsapp: true };
  const estado = await lerEstado(esc.id);
  if (String(estado['auto-corretores']?.fim || '').slice(0, 10) === hoje && estado['auto-corretores']?.situacao === 'ok') return { repetido: true };
  const [corretores, clientes, processos, audiencias, tarefas] = await Promise.all([
    lerColecao<Corretor>('corretores', esc.id), lerColecao<Cliente>('clientes', esc.id), lerColecao<Processo>('processos', esc.id),
    lerColecao<Audiencia>('audiencias', esc.id), lerColecao<Tarefa>('tarefas', esc.id),
  ]);
  const hora = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', hour: '2-digit', hour12: false }).format(new Date())) % 24;
  const msgs = mensagensCorretores({ corretores, clientes, processos, audiencias, tarefas, config: { nomeEscritorio: config.nomeEscritorio || esc.nome, corretores: config.corretores } }, hoje, hora);
  let enviadas = 0, falhas = 0;
  for (const m of msgs) {
    const numero = String(m.corretor.telefone || '').replace(/\D/g, '');
    if (numero.length < 10) continue;
    const ok = await enviarWhatsapp(m.texto, { instancia: esc.whatsapp.instancia, destino: numero.length <= 11 ? `55${numero}` : numero }).catch(() => false);
    if (ok) enviadas++; else falhas++;
  }
  return { corretores: msgs.length, enviadas, falhas };
}

// ---------- Mensagens ao cliente (só com a opção "direto ao cliente" ligada) ----------

const destinoDoCliente = (esc: EscritorioMonitor, c: Cliente) => {
  const numero = String(c.telefone || '').replace(/\D/g, '');
  return { instancia: esc.whatsapp?.instancia, destino: numero.length < 10 ? undefined : numero.length <= 11 ? `55${numero}` : numero };
};
const podeAvisarCliente = (esc: EscritorioMonitor, c: Cliente) => whatsappConfigurado(destinoDoCliente(esc, c)) || (!!c.email && correioConfigurado());

/** WhatsApp do escritório; sem ele (ou se falhar), e-mail. */
async function avisarCliente(esc: EscritorioMonitor, c: Cliente, assunto: string, texto: string): Promise<boolean> {
  const enviado = await enviarWhatsapp(texto, destinoDoCliente(esc, c)).catch(() => false);
  return enviado || (!!c.email && await enviarEmail({ para: [c.email], nomeRemetente: esc.nome, assunto, texto }).catch(() => false));
}

// ---------- A17: lembrete de audiência, perícia e avaliação social ----------

export async function rodarCompromissos(esc: EscritorioMonitor, hoje = hojeBrasil()): Promise<Resumo> {
  const config = await lerConfig(esc.id);
  if (!automacaoLigada(config, 'lembreteCompromisso')) return { desligado: true };
  const [processos, audiencias, tarefas, compromissos, clientes, pessoas] = await Promise.all([
    lerColecao<Processo>('processos', esc.id), lerColecao<Audiencia>('audiencias', esc.id), lerColecao<Tarefa>('tarefas', esc.id),
    lerColecao<Compromisso>('compromissos', esc.id), lerColecao<Cliente>('clientes', esc.id), equipe(esc.id),
  ]);
  const direto = automacaoLigada(config, 'compromissoDireto');
  const itens = compromissosDoCliente({ processos, audiencias, tarefas, compromissos }, hoje).flatMap((k) => {
    const marco = marcoDoLembrete(k.data, hoje);
    const processo = processos.find((p) => p.id === k.processoId)!;
    const cliente = clientes.find((c) => c.id === processo.clienteId);
    if (!marco || !cliente) return [];
    const resp = pessoas.filter((p) => p.auth_id === processo.responsavelId);
    return [{ k, marco, cliente, para: resp.length ? resp : pessoas.filter((p) => p.papel === 'advogado'), direto: direto && podeAvisarCliente(esc, cliente) }];
  });
  if (!itens.length) return { lembretes: 0 };
  const acessos: AcessoPortal[] = (await rest(`portal_acessos?select=*&escritorio_id=eq.${esc.id}&limit=5000`)) || [];
  const acessoDe = (c: Cliente) => acessos.find((a) => a.cliente_id === c.id);
  const aviso = (i: (typeof itens)[number], titulo: string, trecho: string, sufixo = ''): Notificacao[] => i.para.map((p) => ({
    id: `lembrete-${i.k.chave}-${i.marco}${sufixo}-${p.auth_id}`, paraId: p.auth_id, deId: 'sistema', tipo: 'aviso', tarefaId: '',
    tarefaTitulo: titulo.slice(0, 160), trecho: trecho.slice(0, 300), link: `/processos/${i.k.processoId}`, em: new Date().toISOString(), lida: false,
  }));
  const dia = (i: (typeof itens)[number]) => `${i.k.tipo} em ${i.k.data.split('-').reverse().join('/')}${i.k.hora ? ` às ${i.k.hora}` : ''}.`;
  const presenca = (i: (typeof itens)[number]) => (acessoDe(i.cliente)?.confirmacoes?.[i.k.chave] ? ' O cliente já confirmou que vai.' : '');
  // O aviso à equipe é gravado antes do envio: servidor reiniciado no mesmo dia não manda duas vezes ao cliente
  const novas = new Set((await notificarNovas(esc.id, itens.flatMap((i) => (i.direto
    ? aviso(i, `Lembrete enviado ao cliente: ${i.cliente.nome}`, `${dia(i)}${presenca(i)}`)
    : aviso(i, `Lembrar o cliente: ${i.cliente.nome}`, `${dia(i)}${presenca(i)} A mensagem pronta está na ficha do processo.`))))).map((n) => n.id));
  let aoCliente = 0, falhas = 0;
  for (const i of itens) {
    if (!i.direto || !i.para.some((p) => novas.has(`lembrete-${i.k.chave}-${i.marco}-${p.auth_id}`))) continue;
    const acesso = acessoDe(i.cliente);
    const texto = textoDoLembrete({
      nome: i.cliente.nome, escritorio: esc.nome, compromisso: i.k, hoje, confirmado: !!acesso?.confirmacoes?.[i.k.chave],
      link: acesso && `${enderecoDoEscritorio(esc)}/portal#${acesso.token}`,
    });
    if (await avisarCliente(esc, i.cliente, `Lembrete: ${i.k.tipo.toLowerCase()} em ${i.k.data.split('-').reverse().join('/')}`, texto)) { aoCliente++; continue; }
    falhas++;
    await notificarNovas(esc.id, aviso(i, `O lembrete NÃO chegou ao cliente: ${i.cliente.nome}`, `${dia(i)} O envio falhou: avise o cliente pela ficha do processo.`, '-falhou'));
  }
  return { lembretes: itens.length, avisos: novas.size, aoCliente, falhas };
}

// ---------- A11: documentos pedidos que ainda não chegaram ----------

export async function rodarDocumentos(esc: EscritorioMonitor, hoje = hojeBrasil()): Promise<Resumo> {
  const config = await lerConfig(esc.id);
  if (!automacaoLigada(config, 'lembreteDocumentos')) return { desligado: true };
  const acessos: AcessoPortal[] = ((await rest(`portal_acessos?select=*&escritorio_id=eq.${esc.id}&pedido_em=not.is.null&limit=1000`)) || [])
    .filter((a: AcessoPortal) => horaDeLembrar(a, hoje));
  if (!acessos.length) return { lembretes: 0 };
  const direto = automacaoLigada(config, 'lembreteDireto');
  const [clientes, pessoas] = await Promise.all([lerColecao<Cliente>('clientes', esc.id), equipe(esc.id)]);
  let aoCliente = 0, aEquipe = 0;
  for (const a of acessos) {
    const c = clientes.find((x) => x.id === a.cliente_id);
    if (!c) continue;
    const envios: EnvioPortal[] = (await rest(`portal_envios?select=*&escritorio_id=eq.${esc.id}&cliente_id=eq.${encodeURIComponent(c.id)}`)) || [];
    const faltam = faltamDoCliente(c, envios);
    if (!faltam.length) continue;
    // Grava antes de enviar: se o servidor cair no meio, o cliente não recebe duas vezes
    await rest(`portal_acessos?token=eq.${a.token}&escritorio_id=eq.${esc.id}`, {
      method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ pedido_em: `${hoje}T12:00:00Z`, pedidos: a.pedidos + 1 }),
    });
    let enviado = false;
    if (direto) {
      const texto = textoDoPedido({ nome: c.nome, escritorio: esc.nome, faltam, link: `${enderecoDoEscritorio(esc)}/portal#${a.token}`, lembrete: true });
      enviado = await avisarCliente(esc, c, 'Documentos que faltam para o seu caso', texto);
    }
    if (enviado) { aoCliente++; continue; }
    const resp = pessoas.filter((p) => p.auth_id === c.responsavelId);
    await notificarNovas(esc.id, (resp.length ? resp : pessoas.filter((p) => p.papel === 'advogado')).map((p) => ({
      id: `documentos-${c.id}-${hoje}-${p.auth_id}`, paraId: p.auth_id, deId: 'sistema', tipo: 'aviso' as const, tarefaId: '',
      tarefaTitulo: `Lembrar o cliente dos documentos: ${c.nome}`.slice(0, 160), trecho: `Pedidos e ainda não recebidos: ${faltam.join('; ')}.`.slice(0, 300),
      link: `/clientes?cliente=${encodeURIComponent(c.id)}`, em: new Date().toISOString(), lida: false,
    })));
    aEquipe++;
  }
  return { lembretes: aoCliente + aEquipe, aoCliente, aEquipe };
}

/** API do relatório de gestão: outro sistema lê com a chave do escritório (Gestão → API). */
export async function relatorioGestaoPorChave(slug: string, chave: string, inicio?: string, fim?: string, hoje = hojeBrasil()) {
  if (!slug || !chave) throw new ErroApi(401, 'Informe o escritório e a chave da API.');
  const l: (EscritorioMonitor & { id: string })[] = await rest(`escritorios?select=id,slug,nome,dominios,plano,whatsapp&slug=eq.${encodeURIComponent(slug)}&situacao=in.(implantacao,ativo)`);
  const esc = l?.[0];
  const config = esc ? await lerConfig(esc.id) : null;
  const certa = String(config?.apiGestao?.chave || '');
  const a = Buffer.from(certa), b = Buffer.from(String(chave));
  if (!esc || !certa || a.length !== b.length || !timingSafeEqual(a, b)) throw new ErroApi(401, 'Chave da API inválida.');
  const de = /^\d{4}-\d{2}-\d{2}$/.test(inicio || '') ? inicio! : `${hoje.slice(0, 7)}-01`;
  const ate = /^\d{4}-\d{2}-\d{2}$/.test(fim || '') ? fim! : hoje;
  const r = relatorioGestao(await baseGestao(esc.id), de, ate, hoje);
  return { escritorio: esc.nome, geradoEm: new Date().toISOString(), ...r };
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
  // Pessoa bloqueada ou que saiu do escritório perde a agenda na hora (o link continua no banco, mas não serve mais)
  const [perfil] = (await rest(`perfis?select=papel&auth_id=eq.${link.auth_id}&escritorio_id=eq.${esc.id}`)) || [];
  if (!perfil || !['advogado', 'equipe'].includes(perfil.papel)) return null;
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
        const resumo = rotina === 'alertas' ? await rodarAlertas(esc) : rotina === 'gestao' ? await rodarGestao(esc) : rotina === 'corretores' ? await rodarCorretores(esc) : rotina === 'documentos' ? await rodarDocumentos(esc) : rotina === 'compromissos' ? await rodarCompromissos(esc) : await rodarRelatorio(esc);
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
