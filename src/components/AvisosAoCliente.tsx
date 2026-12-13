// Ficha do processo → "Avisos ao cliente": lembrete de audiência e perícia (A17) e novidade em linguagem simples (A3).
// A IA só rascunha; nada chega ao cliente sem alguém da equipe publicar ou enviar.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { alterar, Cliente, novoId, Processo, useBanco, usuarioAtual } from '../store';
import { api } from '../api';
import { faseAtual, ROTULO_TIPO } from '../lib/etapas';
import { formatar, formatarComSemana, hoje } from '../lib/datas';
import { type AcessoPortal, compromissosDoCliente, linkWhatsapp, semDadosPessoais, textoDaNovidade, textoDoLembrete } from '../lib/portal';
import { lerPortal, linkDoPortal } from '../portalNuvem';
import { nomeExibido, useMarca } from '../marca';
import { Icone } from './icones';
import { cortar } from './ui';
import { UsoCota } from './UsoCota';

export function AvisosAoCliente({ p, cliente }: { p: Processo; cliente: Cliente }) {
  const b = useBanco();
  const { marca } = useMarca();
  const [busca] = useSearchParams();
  const pedida = busca.get('avisar') || '';
  const [acesso, setAcesso] = useState<AcessoPortal | null>(null);
  const [origem, setOrigem] = useState(pedida);
  const [texto, setTexto] = useState('');
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState('');
  const [feito, setFeito] = useState('');
  const caixa = useRef<HTMLElement>(null);
  const dia = hoje();

  // O portal é um complemento: se não carregar, as mensagens saem sem o link
  useEffect(() => { let vivo = true; lerPortal(cliente.id).then((r) => { if (vivo) setAcesso(r.acesso); }).catch(() => {}); return () => { vivo = false; }; }, [cliente.id]);
  useEffect(() => { if (pedida) { setOrigem(pedida); caixa.current?.scrollIntoView({ block: 'center' }); } }, [pedida]);

  const fontes = useMemo(() => {
    const numero = p.numero.replace(/\D/g, '');
    const publicacoes = b.intimacoes.filter((i) => i.processoNumero.replace(/\D/g, '') === numero)
      .map((i) => ({ id: i.id, data: i.disponibilizacao, texto: i.texto }));
    const datas = new Set(publicacoes.map((x) => x.data));
    // O DJEN também aparece nas movimentações: não repete a publicação do mesmo dia
    const movimentos = (p.movimentosOficiais || []).slice(0, 30).map((m, n) => ({ id: `mov-${n}`, data: String(m.data).slice(0, 10), texto: [m.nome, m.complemento].filter(Boolean).join(' — '), djen: / no DJEN/.test(m.nome) }))
      .filter((m) => !(m.djen && datas.has(m.data)));
    const todas = [...publicacoes, ...movimentos].sort((x, y) => y.data.localeCompare(x.data));
    const escolhida = todas.find((x) => x.id === pedida);
    const recentes = todas.slice(0, 15);
    return escolhida && !recentes.includes(escolhida) ? [escolhida, ...recentes] : recentes;
  }, [b.intimacoes, p.movimentosOficiais, p.numero, pedida]);
  const fonte = fontes.find((x) => x.id === origem) || fontes[0];

  const datas = compromissosDoCliente({ processos: [p], audiencias: b.audiencias, tarefas: b.tarefas, compromissos: b.compromissos }, dia);
  const escritorio = nomeExibido(marca);
  const link = acesso ? linkDoPortal(acesso) : undefined;
  const avisos = [...(p.avisosCliente || [])].sort((x, y) => y.em.localeCompare(x.em));

  const gerar = async () => {
    if (!fonte || (texto.trim() && !confirm('Trocar o texto que está escrito?'))) return;
    setGerando(true); setErro(''); setFeito('');
    try {
      const nomes = [cliente.nome, ...p.grupoFamiliar.map((m) => m.nome), ...(p.advogadosDjen || []).map((a) => a.nome)];
      const r = await api<{ texto: string }>('ia/explicar-cliente', { method: 'POST', body: JSON.stringify({ texto: semDadosPessoais(fonte.texto, nomes), fase: faseAtual(p.etapas), tipo: ROTULO_TIPO[p.tipo] }) });
      setTexto(r.texto);
    } catch (e: any) { setErro(e.message); } finally { setGerando(false); }
  };

  const publicar = () => {
    const t = texto.trim();
    if (!t) return;
    alterar((db) => {
      const x = db.processos.find((y) => y.id === p.id);
      if (x) x.avisosCliente = [...(x.avisosCliente || []), { id: novoId(), em: new Date().toISOString(), texto: t, por: usuarioAtual(db)?.nome || '' }];
    });
    setTexto('');
    setFeito(acesso ? 'Publicado. O cliente já vê no portal.' : 'Guardado. O cliente verá quando você criar o link do portal, no dossiê dele.');
  };
  const apagar = (id: string) => {
    if (!confirm('Tirar esta novidade do portal do cliente?')) return;
    alterar((db) => { const x = db.processos.find((y) => y.id === p.id); if (x) x.avisosCliente = (x.avisosCliente || []).filter((a) => a.id !== id); });
  };
  const zap = (t: string) => linkWhatsapp(cliente.telefone, textoDaNovidade({ nome: cliente.nome, escritorio, texto: t, link }));

  return (
    <section className="cartao secao avisos-cliente" ref={caixa} aria-label="Avisos ao cliente">
      <h3 style={{ margin: 0 }}>Avisos ao cliente</h3>

      {datas.length > 0 && (
        <ul className="avisos-cliente-datas">
          {datas.map((k) => {
            const confirmado = !!acesso?.confirmacoes?.[k.chave];
            const z = linkWhatsapp(cliente.telefone, textoDoLembrete({ nome: cliente.nome, escritorio, compromisso: k, hoje: dia, link, confirmado }));
            return (
              <li key={k.chave}>
                <span>
                  <b>{k.tipo}: {formatarComSemana(k.data)}{k.hora && ` às ${k.hora}`}</b>
                  <span className="mudo" style={{ display: 'block' }}>{k.local || 'Local não informado'}</span>
                </span>
                <span className="flex" style={{ gap: 10, flexWrap: 'wrap' }}>
                  {confirmado ? <span className="etiqueta verde">cliente confirmou</span> : acesso && <span className="etiqueta">sem confirmação</span>}
                  {z ? <a className="btn" href={z} target="_blank" rel="noreferrer"><Icone nome="whatsapp" tamanho={16} />Lembrar pelo WhatsApp</a> : <span className="mudo">Cliente sem telefone</span>}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {fonte && (
        <div className="flex" style={{ gap: 10, alignItems: 'end', flexWrap: 'wrap' }}>
          <label className="campo" style={{ flex: '1 1 320px', minWidth: 0 }}>Movimentação a explicar
            <select value={fonte.id} onChange={(e) => setOrigem(e.target.value)}>
              {fontes.map((x) => <option key={x.id} value={x.id}>{formatar(x.data)} · {cortar(x.texto.replace(/\s+/g, ' '), 90)}</option>)}
            </select>
          </label>
          <button className="btn" onClick={gerar} disabled={gerando}>{gerando ? 'Escrevendo…' : 'Escrever com IA'}</button>
        </div>
      )}
      <label className="campo">Novidade para o cliente, em linguagem simples
        <textarea value={texto} maxLength={1500} onChange={(e) => { setTexto(e.target.value); setFeito(''); }} placeholder="Ex.: O juiz marcou a sua perícia. O escritório avisa a data e o que levar." />
      </label>
      {erro && <div className="erro" role="alert">{erro}</div>}
      {feito && <p role="status" style={{ margin: 0, color: 'var(--verde)' }}>{feito}</p>}
      <div className="flex" style={{ gap: 10, flexWrap: 'wrap' }}>
        <button className="btn primario" onClick={publicar} disabled={!texto.trim() || gerando}>Publicar no portal</button>
        {texto.trim() && zap(texto) && <a className="btn" href={zap(texto)!} target="_blank" rel="noreferrer"><Icone nome="whatsapp" tamanho={16} />Enviar pelo WhatsApp</a>}
        <UsoCota recurso="ia" ocupado={gerando} />
      </div>
      <p className="mudo" style={{ margin: 0, fontSize: 12 }}>Confira o texto antes de publicar: a IA pode errar. O texto vai para ela sem o nome do cliente, CPF e contatos.</p>

      {avisos.length > 0 && (
        <ul className="avisos-cliente-feitos">
          {avisos.map((a) => (
            <li key={a.id}>
              <div style={{ minWidth: 0 }}><small className="mudo">{new Date(a.em).toLocaleDateString('pt-BR')}{a.por && ` · ${a.por}`}</small><p>{a.texto}</p></div>
              <span className="flex" style={{ gap: 4, flex: 'none' }}>
                {zap(a.texto) && <a className="btn pequeno" href={zap(a.texto)!} target="_blank" rel="noreferrer" aria-label="Enviar pelo WhatsApp" title="Enviar pelo WhatsApp"><Icone nome="whatsapp" tamanho={15} /></a>}
                <button className="btn pequeno" onClick={() => apagar(a.id)} aria-label="Tirar do portal" title="Tirar do portal"><Icone nome="lixeira" tamanho={15} /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
