// Agentes de IA por área (Seshat, Atena, Thoth, Métis e Hermes). O servidor guarda as instruções de cada agente;
// as conversas ficam no histórico da própria pessoa (src/conversas.ts), separadas por agente.
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useBanco } from '../store';
import { api } from '../api';
import { abrirConversa, apagarConversa, gravarConversa, listarConversas, SemHistorico } from '../conversas';
import { tituloDaConversa, type Conversa } from '../lib/conversas';
import { hoje } from '../lib/datas';
import { AGENTES, agentePorId, IdAgente, MensagemAgente } from '../lib/agentes';
import { panoramaCorretores, panoramaEquipe, relatorioGestao } from '../lib/gestao';
import { useVoz } from '../lib/voz';
import { BENEFICIOS } from '../lib/dossie';
import { SoPlano, Topo } from '../components/ui';
import { Icone } from '../components/icones';
import { DURACAO_EXPLOSAO, Explosao, Pensando, SeloAgente } from '../components/ChatAgente';
import { HistoricoAgente } from '../components/HistoricoAgente';
import { Emblema } from '../components/Emblema';
import { TextoIA } from '../components/TextoIA';
import { UsoCota } from '../components/UsoCota';

export default function Agentes() {
  const b = useBanco();
  const [params, setParams] = useSearchParams();
  const id = (agentePorId(params.get('agente') || '')?.id || 'seshat') as IdAgente;
  const agente = agentePorId(id)!;
  const [conversas, setConversas] = useState<Conversa[]>([]);
  // Sempre a lista mais nova, para a resposta que chega depois de trocar, abrir ou apagar conversas
  const lista = useRef<Conversa[]>([]);
  const mudarConversas = (fn: (l: Conversa[]) => Conversa[]) => { lista.current = fn(lista.current); setConversas(lista.current); };
  const [abertas, setAbertas] = useState<Partial<Record<IdAgente, string>>>({});
  const [listando, setListando] = useState(true);
  const [aviso, setAviso] = useState('');
  useEffect(() => {
    let vivo = true;
    listarConversas()
      .then((l) => { if (vivo) mudarConversas((atuais) => [...atuais, ...l.filter((c) => !atuais.some((x) => x.id === c.id))]); })
      .catch((e) => { if (vivo) setAviso(e instanceof SemHistorico ? e.message : 'Não deu para carregar suas conversas. Recarregue a página.'); })
      .finally(() => { if (vivo) setListando(false); });
    return () => { vivo = false; };
  }, []);
  const conversaId = abertas[id] || null;
  const conversa = conversas.find((c) => c.id === conversaId);
  const [texto, setTexto] = useState('');
  const [processoId, setProcessoId] = useState('');
  // Conversa que espera resposta (uma por vez) e o erro, cada um preso à sua conversa
  const [pensandoEm, setPensandoEm] = useState<string | null>(null);
  const [falha, setFalha] = useState<{ em: string; texto: string } | null>(null);
  const carregando = pensandoEm !== null;
  const pensandoAqui = carregando && pensandoEm === conversaId;
  const erro = falha && falha.em === conversaId ? falha.texto : '';
  // Conversa cuja resposta acabou de chegar: só ela explode (trocar de conversa não repete)
  const [chegou, setChegou] = useState<string | null>(null);
  useEffect(() => {
    if (!chegou) return;
    const t = setTimeout(() => setChegou(null), DURACAO_EXPLOSAO);
    return () => clearTimeout(t);
  }, [chegou]);
  const caixa = useRef<HTMLDivElement>(null);
  // Pergunta por voz: a fala entra no campo, a pessoa confere e envia
  const campo = useRef<HTMLTextAreaElement>(null);
  const voz = useVoz(setTexto);
  useEffect(() => { if (voz.ouvindo && campo.current) campo.current.scrollTop = campo.current.scrollHeight; }, [texto, voz.ouvindo]);
  const falar = () => {
    voz.alternar(texto);
    // No computador o cursor volta ao campo (Enter envia); no celular isso abriria o teclado
    if (window.matchMedia('(pointer: fine)').matches) campo.current?.focus();
  };
  const msgs = conversa?.mensagens || [];
  const abrindo = Boolean(conversa && !conversa.mensagens);
  // Resposta nova: mostra o começo dela (dá para ler de cima para baixo); pergunta nova: vai para o fim
  useEffect(() => {
    const c = caixa.current;
    if (!c) return;
    const respostas = c.querySelectorAll<HTMLElement>('.agente-msg.agente');
    const ultima = respostas[respostas.length - 1];
    const respondeu = !pensandoAqui && !erro && msgs[msgs.length - 1]?.papel === 'agente';
    c.scrollTop = respondeu && ultima ? c.scrollTop + ultima.getBoundingClientRect().top - c.getBoundingClientRect().top : c.scrollHeight;
  }, [conversaId, msgs.length, pensandoAqui, erro]);

  // Contexto: Hermes recebe o panorama; os demais, o processo escolhido (sem nome nem CPF do cliente)
  const contexto = useMemo(() => {
    const h = hoje();
    if (id === 'hermes') {
      const r = relatorioGestao(b, `${h.slice(0, 7)}-01`, h, h);
      return {
        hoje: h,
        equipe: panoramaEquipe(b, h).map(({ id: _id, ...p }) => p),
        corretores: panoramaCorretores(b, h).map(({ id: _id, ...k }) => k),
        gargalos: r.gargalos.map((g) => ({ titulo: g.titulo, quantidade: g.quantidade })),
        errosNoMes: r.erros.length,
      };
    }
    const p = b.processos.find((x) => x.id === processoId);
    if (!p) return null;
    const c = b.clientes.find((x) => x.id === p.clienteId);
    return {
      processo: {
        numero: p.numero, tipo: p.tipo, assunto: p.assunto, valor: p.valor,
        beneficio: c?.beneficio ? BENEFICIOS[c.beneficio]?.rotulo : undefined,
        classe: p.dadosJudiciais?.classe, orgao: p.dadosJudiciais?.orgao,
        movimentos: (p.movimentosOficiais || []).slice(0, 12).map((m) => ({ data: m.data, nome: m.nome, complemento: (m.complemento || '').slice(0, 300) })),
      },
    };
  }, [id, processoId, b]);

  const enviar = async (pergunta: string) => {
    const q = pergunta.trim();
    if (!q || carregando || abrindo) return;
    voz.cancelar();
    const nova: MensagemAgente[] = [...msgs, { papel: 'usuario', texto: q }];
    const c: Conversa = { id: conversa?.id || crypto.randomUUID(), agente: id, titulo: conversa?.titulo || tituloDaConversa(q), processoId, atualizadaEm: new Date().toISOString(), mensagens: nova };
    mudarConversas((l) => [c, ...l.filter((x) => x.id !== c.id)]);
    setAbertas((a) => ({ ...a, [id]: c.id }));
    setTexto(''); setFalha(null); setPensandoEm(c.id);
    // A pergunta já fica guardada: se a resposta falhar ou a página fechar, o tema não se perde
    const salvaPergunta = salvar(c);
    try {
      const r = await api<{ texto: string }>('ia/agente', { method: 'POST', body: JSON.stringify({ agente: id, mensagens: nova, contexto }) });
      await salvaPergunta;
      if (!lista.current.some((x) => x.id === c.id)) return; // apagada enquanto o agente pensava
      const completa: Conversa = { ...c, atualizadaEm: new Date().toISOString(), mensagens: [...nova, { papel: 'agente', texto: r.texto }] };
      mudarConversas((l) => l.map((x) => (x.id === c.id ? completa : x)));
      setChegou(c.id);
      void salvar(completa);
    } catch (e: any) {
      setFalha({ em: c.id, texto: e?.message || 'Não deu para falar com o agente.' });
    } finally {
      setPensandoEm(null);
    }
  };
  const salvar = async (c: Conversa) => {
    try { await gravarConversa(c); setAviso(''); } catch (e) {
      setAviso(e instanceof SemHistorico ? `${e.message} As conversas somem ao sair desta página.` : 'A última conversa não foi guardada. Confira a internet.');
    }
  };
  const novaConversa = () => { voz.cancelar(); setTexto(''); setFalha(null); setProcessoId(''); setAbertas((a) => ({ ...a, [id]: undefined })); campo.current?.focus(); };
  const abrir = async (c: Conversa) => {
    voz.cancelar(); setTexto(''); setFalha(null); setProcessoId(c.processoId);
    setAbertas((a) => ({ ...a, [id]: c.id }));
    if (c.mensagens) return;
    try {
      const mensagens = await abrirConversa(c.id);
      mudarConversas((l) => l.map((x) => (x.id === c.id && !x.mensagens ? { ...x, mensagens } : x)));
    } catch { setFalha({ em: c.id, texto: 'Não deu para abrir esta conversa. Clique nela de novo.' }); }
  };
  const apagar = async (c: Conversa) => {
    if (!confirm(`Apagar a conversa “${c.titulo}”? Não dá para desfazer.`)) return;
    try { await apagarConversa(c.id); } catch (e) {
      if (!(e instanceof SemHistorico)) { setAviso('Não deu para apagar a conversa. Tente de novo.'); return; }
    }
    mudarConversas((l) => l.filter((x) => x.id !== c.id));
    if (c.id === conversaId) novaConversa();
  };
  const aoEnviar = (e: FormEvent) => { e.preventDefault(); void enviar(texto); };

  return (
    <>
      <Topo titulo="Agentes" subtitulo="Especialistas de IA por área. Apoiam a análise; a decisão e a assinatura são do advogado." />
      <SoPlano recurso="agentes">
        <div className="agentes-grade" role="tablist">
          {AGENTES.map((a) => (
            <button key={a.id} role="tab" aria-selected={a.id === id} className={`agente-cartao${a.id === id ? ' ativo' : ''}`} onClick={() => { setProcessoId(conversas.find((c) => c.id === abertas[a.id])?.processoId || ''); setParams({ agente: a.id }, { replace: true }); }}>
              <Emblema id={a.id} tamanho={48} />
              <span className="agente-nome">{a.nome}</span>
              <span className="agente-area">{a.area}</span>
            </button>
          ))}
        </div>

        <section className="cartao agente-chat">
          <header className="agente-cab">
            <Emblema key={id} id={id} tamanho={76} />
            <div className="agente-cab-texto">
              <h3 style={{ margin: 0 }}>{agente.nome} <span className="mudo">· {agente.area}</span></h3>
              <p className="mudo" style={{ margin: '4px 0 0' }}>{agente.resumo} <i>{agente.origem}.</i></p>
            </div>
            {id !== 'hermes' ? (
              <label className="campo" style={{ minWidth: 260 }}>Processo em análise (opcional)
                <select value={processoId} onChange={(e) => setProcessoId(e.target.value)}>
                  <option value="">Nenhum</option>
                  {b.processos.slice(0, 2000).map((p) => <option key={p.id} value={p.id}>{p.numero} — {p.assunto}</option>)}
                </select>
              </label>
            ) : <span className="etiqueta azul">Lê o panorama da equipe e dos corretores</span>}
          </header>

          <div className="agente-corpo">
          <HistoricoAgente conversas={conversas.filter((c) => c.agente === id)} atual={conversaId} nome={agente.nome} carregando={listando} aviso={aviso} aoNova={novaConversa} aoAbrir={(c) => void abrir(c)} aoApagar={(c) => void apagar(c)} />
          <div className="agente-conversa">
          <div className="agente-mensagens" ref={caixa} aria-live="polite">
            {abrindo && !erro && <p className="mudo">Abrindo a conversa…</p>}
            {!msgs.length && !abrindo && (
              <div className="agente-sugestoes">
                <Emblema key={id} id={id} tamanho={230} marca />
                {agente.sugestoes.map((s) => <button key={s} className="btn pequeno" onClick={() => void enviar(s)}>{s}</button>)}
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`agente-msg ${m.papel}${chegou === conversaId && i === msgs.length - 1 && m.papel === 'agente' ? ' chegou' : ''}`}>
                {m.papel === 'agente' && <SeloAgente id={id} />}
                <div className="agente-texto">{m.papel === 'agente' ? <>{chegou === conversaId && i === msgs.length - 1 && <Explosao />}<TextoIA texto={m.texto} /></> : m.texto}</div>
              </div>
            ))}
            {pensandoAqui && <Pensando id={id} nome={agente.nome} />}
            {erro && <div className="erro">{erro}</div>}
          </div>

          <form className="agente-entrada" onSubmit={aoEnviar}>
            <div className={`agente-campo${voz.ouvindo ? ' ouvindo' : ''}`}>
              <textarea ref={campo} rows={1} value={texto} onChange={(e) => { voz.cancelar(); setTexto(e.target.value); }} placeholder={voz.ouvindo ? 'Pode falar…' : `Pergunte a ${agente.nome}…`} aria-label={`Pergunta para ${agente.nome}`}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void enviar(texto); } }} />
              <button type="button" className="agente-mic" onClick={falar} aria-pressed={voz.ouvindo} aria-label={voz.ouvindo ? 'Parar de ouvir' : 'Perguntar por voz'} title={voz.ouvindo ? 'Parar de ouvir' : 'Perguntar por voz'}><Icone nome="speak" tamanho={18} /></button>
              <button className="agente-enviar" disabled={!texto.trim() || carregando || abrindo} aria-label="Enviar" title="Enviar"><Icone nome="enviar" tamanho={17} /></button>
            </div>
            {(voz.ouvindo || voz.erro) && (
              <p className={`agente-voz${voz.erro ? ' falhou' : ''}`} role="status">
                {voz.erro || 'Ouvindo. Evite nomes e CPF: quem transcreve a voz é o serviço do navegador.'}
              </p>
            )}
            <div className="agente-rodape">
              <UsoCota recurso="ia" ocupado={carregando} />
            </div>
          </form>
          </div>
          </div>
        </section>
      </SoPlano>
    </>
  );
}
