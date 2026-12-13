// Agentes de IA por área (Seshat, Atena, Thoth, Métis e Hermes). A conversa fica só nesta tela;
// o servidor guarda as instruções de cada agente e não grava nada do que é perguntado.
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useBanco } from '../store';
import { api } from '../api';
import { hoje } from '../lib/datas';
import { AGENTES, agentePorId, IdAgente, MensagemAgente } from '../lib/agentes';
import { panoramaCorretores, panoramaEquipe, relatorioGestao } from '../lib/gestao';
import { useVoz } from '../lib/voz';
import { BENEFICIOS } from '../lib/dossie';
import { SoPlano, Topo } from '../components/ui';
import { Icone } from '../components/icones';
import { DURACAO_EXPLOSAO, Explosao, Pensando, SeloAgente } from '../components/ChatAgente';
import { Emblema } from '../components/Emblema';
import { TextoIA } from '../components/TextoIA';
import { UsoCota } from '../components/UsoCota';

export default function Agentes() {
  const b = useBanco();
  const [params, setParams] = useSearchParams();
  const id = (agentePorId(params.get('agente') || '')?.id || 'seshat') as IdAgente;
  const agente = agentePorId(id)!;
  const [conversas, setConversas] = useState<Record<string, MensagemAgente[]>>({});
  const [texto, setTexto] = useState('');
  const [processoId, setProcessoId] = useState('');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  // Agente cuja resposta acabou de chegar: só ela explode (trocar de agente não repete)
  const [chegou, setChegou] = useState<IdAgente | null>(null);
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
  const msgs = conversas[id] || [];
  // Resposta nova: mostra o começo dela (dá para ler de cima para baixo); pergunta nova: vai para o fim
  useEffect(() => {
    const c = caixa.current;
    if (!c) return;
    const respostas = c.querySelectorAll<HTMLElement>('.agente-msg.agente');
    const ultima = respostas[respostas.length - 1];
    const respondeu = !carregando && !erro && msgs[msgs.length - 1]?.papel === 'agente';
    c.scrollTop = respondeu && ultima ? c.scrollTop + ultima.getBoundingClientRect().top - c.getBoundingClientRect().top : c.scrollHeight;
  }, [id, msgs.length, carregando, erro]);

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
    if (!q || carregando) return;
    voz.cancelar();
    const nova = [...msgs, { papel: 'usuario' as const, texto: q }];
    setConversas((c) => ({ ...c, [id]: nova }));
    setTexto(''); setErro(''); setCarregando(true);
    try {
      const r = await api<{ texto: string }>('ia/agente', { method: 'POST', body: JSON.stringify({ agente: id, mensagens: nova, contexto }) });
      setConversas((c) => ({ ...c, [id]: [...nova, { papel: 'agente', texto: r.texto }] }));
      setChegou(id);
    } catch (e: any) {
      setErro(e?.message || 'Não deu para falar com o agente.');
    } finally {
      setCarregando(false);
    }
  };
  const aoEnviar = (e: FormEvent) => { e.preventDefault(); void enviar(texto); };

  return (
    <>
      <Topo titulo="Agentes" subtitulo="Especialistas de IA por área. Apoiam a análise; a decisão e a assinatura são do advogado." />
      <SoPlano recurso="agentes">
        <div className="agentes-grade" role="tablist">
          {AGENTES.map((a) => (
            <button key={a.id} role="tab" aria-selected={a.id === id} className={`agente-cartao${a.id === id ? ' ativo' : ''}`} onClick={() => setParams({ agente: a.id }, { replace: true })}>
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

          <div className="agente-mensagens" ref={caixa} aria-live="polite">
            {!msgs.length && (
              <div className="agente-sugestoes">
                <Emblema key={id} id={id} tamanho={230} marca />
                {agente.sugestoes.map((s) => <button key={s} className="btn pequeno" onClick={() => void enviar(s)}>{s}</button>)}
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={`agente-msg ${m.papel}${chegou === id && i === msgs.length - 1 && m.papel === 'agente' ? ' chegou' : ''}`}>
                {m.papel === 'agente' && <SeloAgente id={id} />}
                <div className="agente-texto">{m.papel === 'agente' ? <>{chegou === id && i === msgs.length - 1 && <Explosao />}<TextoIA texto={m.texto} /></> : m.texto}</div>
              </div>
            ))}
            {carregando && <Pensando id={id} nome={agente.nome} />}
            {erro && <div className="erro">{erro}</div>}
          </div>

          <form className="agente-entrada" onSubmit={aoEnviar}>
            <div className={`agente-campo${voz.ouvindo ? ' ouvindo' : ''}`}>
              <textarea ref={campo} rows={1} value={texto} onChange={(e) => { voz.cancelar(); setTexto(e.target.value); }} placeholder={voz.ouvindo ? 'Pode falar…' : `Pergunte a ${agente.nome}…`} aria-label={`Pergunta para ${agente.nome}`}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void enviar(texto); } }} />
              <button type="button" className="agente-mic" onClick={falar} aria-pressed={voz.ouvindo} aria-label={voz.ouvindo ? 'Parar de ouvir' : 'Perguntar por voz'} title={voz.ouvindo ? 'Parar de ouvir' : 'Perguntar por voz'}><Icone nome="speak" tamanho={18} /></button>
              <button className="agente-enviar" disabled={!texto.trim() || carregando} aria-label="Enviar" title="Enviar"><Icone nome="enviar" tamanho={17} /></button>
            </div>
            {(voz.ouvindo || voz.erro) && (
              <p className={`agente-voz${voz.erro ? ' falhou' : ''}`} role="status">
                {voz.erro || 'Ouvindo. Evite nomes e CPF: quem transcreve a voz é o serviço do navegador.'}
              </p>
            )}
            <div className="agente-rodape">
              <UsoCota recurso="ia" ocupado={carregando} />
              {msgs.length > 0 && <button type="button" className="btn pequeno fantasma" onClick={() => setConversas((c) => ({ ...c, [id]: [] }))}>Nova conversa</button>}
            </div>
          </form>
        </section>
      </SoPlano>
    </>
  );
}
