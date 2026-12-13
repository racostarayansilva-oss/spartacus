// Página do cliente do escritório (/portal#<link secreto>): sem login e feita para o celular, com letras grandes.
// O link fica depois do "#": o navegador não o manda nos pedidos de página, então não aparece em registros do servidor.
import { ChangeEvent, FormEvent, useEffect, useRef, useState } from 'react';
import { formatarCpf } from '../lib/cpf';
import { formatar } from '../lib/datas';
import { type DadosPortal, oQueLevar, type SituacaoDocumento } from '../lib/portal';
import { emBase64 } from '../arquivosModelos';
import { Icone } from '../components/icones';
import '../portal.css';

type Escritorio = { nome: string; logo?: string };
const CHAVE = 'spartacus:portal-sessao';

async function chamar<T>(acao: string, corpo: object): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`/api/portal/${acao}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
  } catch { throw new Error('Sem internet. Confira a conexão e tente de novo.'); }
  const d = await r.json().catch(() => null);
  if (!r.ok) throw Object.assign(new Error(d?.erro || 'Não deu certo agora. Tente de novo em instantes.'), { status: r.status });
  return d as T;
}

/** Foto de celular tem 5 a 12 MB: reduz antes de enviar (gasta menos internet e tira a localização da foto). */
async function prepararArquivo(f: File): Promise<Uint8Array> {
  if (f.type.startsWith('image/')) {
    try {
      const img = await createImageBitmap(f, { imageOrientation: 'from-image' });
      const escala = Math.min(1, 2200 / Math.max(img.width, img.height));
      const tela = document.createElement('canvas');
      tela.width = Math.round(img.width * escala); tela.height = Math.round(img.height * escala);
      const ctx = tela.getContext('2d')!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, tela.width, tela.height);
      ctx.drawImage(img, 0, 0, tela.width, tela.height);
      const b = await new Promise<Blob | null>((ok) => tela.toBlob(ok, 'image/jpeg', 0.85));
      if (b) return new Uint8Array(await b.arrayBuffer());
    } catch { /* navegador não abriu a imagem: vai o original */ }
  }
  if (f.size > 10 * 1024 * 1024) throw new Error('O arquivo passa de 10 MB. Tente uma foto ou um PDF menor.');
  return new Uint8Array(await f.arrayBuffer());
}

const mascaraData = (v: string) => v.replace(/\D/g, '').slice(0, 8).replace(/^(\d{2})(\d)/, '$1/$2').replace(/^(\d{2}\/\d{2})(\d)/, '$1/$2');
const dataIso = (v: string) => { const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };

export default function Portal() {
  const [token, setToken] = useState(() => window.location.hash.slice(1));
  const [escritorio, setEscritorio] = useState<Escritorio | null>(null);
  const [sessao, setSessao] = useState('');
  const [dados, setDados] = useState<DadosPortal | null>(null);
  const [erro, setErro] = useState('');
  const [invalido, setInvalido] = useState('');

  useEffect(() => {
    document.title = 'Acompanhe seu caso';
    document.documentElement.dataset.theme = 'light';
    const mudou = () => { setToken(window.location.hash.slice(1)); setDados(null); setSessao(''); setInvalido(''); setErro(''); };
    window.addEventListener('hashchange', mudou);
    return () => window.removeEventListener('hashchange', mudou);
  }, []);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const guardada = JSON.parse(sessionStorage.getItem(CHAVE) || 'null');
        if (guardada?.token === token) {
          try {
            const r = await chamar<{ escritorio: Escritorio; portal: DadosPortal }>('dados', { token, sessao: guardada.sessao });
            if (vivo) { setEscritorio(r.escritorio); setSessao(guardada.sessao); setDados(r.portal); }
            return;
          } catch { sessionStorage.removeItem(CHAVE); }
        }
        const r = await chamar<{ escritorio: Escritorio }>('inicio', { token });
        if (vivo) setEscritorio(r.escritorio);
      } catch (e: any) { if (vivo) setInvalido(e.message); }
    })();
    return () => { vivo = false; };
  }, [token]);

  const sair = () => { sessionStorage.removeItem(CHAVE); setSessao(''); setDados(null); };

  return (
    <div className="portal">
      <header className="portal-topo">
        {escritorio?.logo && <img src={escritorio.logo} alt="" />}
        <b>{escritorio?.nome || 'Acompanhe seu caso'}</b>
        {dados && <button type="button" onClick={sair}>Sair</button>}
      </header>
      <main>
        {invalido ? <div className="portal-cartao"><h1>Não foi possível abrir</h1><p>{invalido}</p></div>
          : !escritorio ? <p className="portal-espera">Carregando…</p>
            : !dados ? <Entrada token={token} erroInicial={erro} aoEntrar={(s, d) => { try { sessionStorage.setItem(CHAVE, JSON.stringify({ token, sessao: s })); } catch { /* sem armazenamento: só não lembra */ } setErro(''); setSessao(s); setDados(d); }} />
              : <Painel token={token} sessao={sessao} d={dados} aoMudar={setDados} aoExpirar={(m) => { setErro(m); sair(); }} />}
      </main>
      <footer className="portal-rodape"><a href="/privacidade" target="_blank" rel="noreferrer">Política de Privacidade</a></footer>
    </div>
  );
}

function Entrada({ token, erroInicial, aoEntrar }: { token: string; erroInicial: string; aoEntrar: (sessao: string, d: DadosPortal) => void }) {
  const [cpf, setCpf] = useState('');
  const [nasc, setNasc] = useState('');
  const [erro, setErro] = useState(erroInicial);
  const [enviando, setEnviando] = useState(false);
  const entrar = async (e: FormEvent) => {
    e.preventDefault();
    setErro('');
    if (cpf.replace(/\D/g, '').length !== 11) return setErro('Digite os 11 números do seu CPF.');
    if (!dataIso(nasc)) return setErro('Digite sua data de nascimento com dia, mês e ano. Exemplo: 05/03/1960.');
    setEnviando(true);
    try {
      const r = await chamar<{ sessao: string; portal: DadosPortal }>('entrar', { token, cpf, nascimento: dataIso(nasc) });
      aoEntrar(r.sessao, r.portal);
    } catch (x: any) { setErro(x.message); } finally { setEnviando(false); }
  };
  return (
    <form className="portal-cartao portal-entrada" onSubmit={entrar} noValidate>
      <h1>Acompanhe seu caso</h1>
      <p>Para sua segurança, confirme que é você.</p>
      <label>CPF<input inputMode="numeric" autoComplete="off" value={cpf} onChange={(e) => setCpf(formatarCpf(e.target.value))} placeholder="000.000.000-00" /></label>
      <label>Data de nascimento<input inputMode="numeric" autoComplete="bday" value={nasc} onChange={(e) => setNasc(mascaraData(e.target.value))} placeholder="dia/mês/ano" /></label>
      {erro && <p className="portal-erro" role="alert">{erro}</p>}
      <button className="portal-btn" disabled={enviando}>{enviando ? 'Entrando…' : 'Entrar'}</button>
    </form>
  );
}

const ROTULO: Record<SituacaoDocumento, string> = { falta: 'Falta enviar', se_tiver: 'Envie se tiver', conferindo: 'Recebemos, estamos conferindo', reenviar: 'Envie de novo', recebido: 'Tudo certo' };
const ORDEM: SituacaoDocumento[] = ['reenviar', 'falta', 'se_tiver', 'conferindo', 'recebido'];

function Painel({ token, sessao, d, aoMudar, aoExpirar }: { token: string; sessao: string; d: DadosPortal; aoMudar: (d: DadosPortal) => void; aoExpirar: (m: string) => void }) {
  const [enviando, setEnviando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ em: string; texto: string; erro?: boolean } | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const alvo = useRef('');

  const escolher = (docId: string) => { alvo.current = docId; entrada.current?.click(); };
  const enviar = async (e: ChangeEvent<HTMLInputElement>) => {
    const arquivos = [...(e.target.files || [])];
    e.target.value = '';
    const doc = alvo.current;
    if (!arquivos.length) return;
    setEnviando(doc); setAviso(null);
    let feitos = 0;
    try {
      for (const f of arquivos) {
        const conteudo = emBase64(await prepararArquivo(f));
        const r = await chamar<{ portal: DadosPortal }>('enviar', { token, sessao, documentoId: doc || undefined, nome: f.name, conteudo });
        feitos++;
        aoMudar(r.portal);
      }
      setAviso({ em: doc, texto: feitos === 1 ? 'Recebemos seu arquivo. Obrigado!' : `Recebemos seus ${feitos} arquivos. Obrigado!` });
    } catch (x: any) {
      if (x.status === 401) return aoExpirar(x.message);
      setAviso({ em: doc, erro: true, texto: feitos ? `${feitos} de ${arquivos.length} arquivos chegaram. ${x.message}` : x.message });
    } finally { setEnviando(null); }
  };

  const [confirmando, setConfirmando] = useState('');
  const confirmar = async (chave: string) => {
    setConfirmando(chave); setAviso(null);
    try { aoMudar((await chamar<{ portal: DadosPortal }>('confirmar', { token, sessao, chave })).portal); } catch (x: any) {
      if (x.status === 401) return aoExpirar(x.message);
      setAviso({ em: chave, erro: true, texto: x.message });
    } finally { setConfirmando(''); }
  };

  const docs = [...d.documentos].sort((a, b) => ORDEM.indexOf(a.situacao) - ORDEM.indexOf(b.situacao));
  const faltam = docs.filter((x) => x.situacao === 'falta' || x.situacao === 'reenviar').length;
  const mensagem = (id: string) => aviso?.em === id && <p className={aviso.erro ? 'portal-erro' : 'portal-ok'} role="status">{aviso.texto}</p>;

  return (
    <>
      <h1 className="portal-ola">Olá, {d.nome}!</h1>
      <input ref={entrada} type="file" accept="image/jpeg,image/png,application/pdf" multiple hidden onChange={enviar} />

      {d.compromissos.length > 0 && (
        <section className="portal-cartao destaque">
          <h2>Datas marcadas</h2>
          <ul>
            {d.compromissos.map((k) => (
              <li key={k.chave}>
                <b>{k.tipo}: {formatar(k.data)}{k.hora && ` às ${k.hora}`}</b>
                {k.local && <span>{k.local}</span>}
                <span>{oQueLevar(k.tipo)}</span>
                {k.confirmado
                  ? <span className="portal-ok portal-situacao"><Icone nome="concluir" tamanho={15} />Você confirmou que vai</span>
                  : <button type="button" className="portal-btn" disabled={confirmando !== ''} onClick={() => void confirmar(k.chave)}>{confirmando === k.chave ? 'Confirmando…' : 'Confirmo que vou'}</button>}
                {mensagem(k.chave)}
              </li>
            ))}
          </ul>
          <p>Chegue com antecedência. Se não puder ir, avise o escritório o quanto antes.</p>
        </section>
      )}

      <section className="portal-cartao">
        <h2>Seus documentos</h2>
        <p>{faltam ? `${faltam === 1 ? 'Falta 1 documento' : `Faltam ${faltam} documentos`}. Toque em “Enviar” e tire uma foto ou escolha um arquivo.` : docs.length ? 'Não falta nenhum documento obrigatório.' : 'O escritório ainda não pediu documentos.'}</p>
        {docs.length > 0 && (
          <ul className="portal-docs">
            {docs.map((x) => (
              <li key={x.id} className={x.situacao}>
                <div>
                  <b>{x.nome}</b>
                  <span className="portal-situacao">{x.situacao === 'recebido' && <Icone nome="concluir" tamanho={15} />}{ROTULO[x.situacao]}</span>
                  {x.motivo && <span>{x.motivo}</span>}
                  {mensagem(x.id)}
                </div>
                {x.situacao !== 'recebido' && (
                  <button type="button" className={`portal-btn${x.situacao === 'falta' || x.situacao === 'reenviar' ? '' : ' claro'}`} disabled={enviando !== null} onClick={() => escolher(x.id)} aria-label={`Enviar ${x.nome}`}>
                    {enviando === x.id ? 'Enviando…' : x.situacao === 'conferindo' ? 'Enviar mais' : 'Enviar'}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {d.avulsos.length > 0 && (
          <ul className="portal-docs">
            {d.avulsos.map((x, i) => (
              <li key={i} className={x.situacao}><div><b>{x.nome}</b><span className="portal-situacao">{ROTULO[x.situacao]}</span>{x.motivo && <span>{x.motivo}</span>}</div></li>
            ))}
          </ul>
        )}
        <button type="button" className="portal-btn claro largo" disabled={enviando !== null} onClick={() => escolher('')}>{enviando === '' ? 'Enviando…' : 'Enviar outro documento'}</button>
        {mensagem('')}
      </section>

      <section className="portal-cartao">
        <h2>{d.processos.length > 1 ? 'Seus processos' : 'Seu processo'}</h2>
        {!d.processos.length && <p>O escritório ainda está preparando o seu caso. Quando houver um processo, ele aparece aqui.</p>}
        {d.processos.map((p) => (
          <article key={p.numero} className="portal-processo">
            <b>{p.assunto || p.tipo}</b>
            {p.avisos.length > 0 ? (
              <ul className="portal-avisos">{p.avisos.map((a) => <li key={a.em}><small>{new Date(a.em).toLocaleDateString('pt-BR')}</small><p>{a.texto}</p></li>)}</ul>
            ) : <p>{p.explicacao}</p>}
            <small>Fase: {p.fase}{p.desde && `, desde ${formatar(p.desde)}`}<br />Número: {p.numero}</small>
          </article>
        ))}
      </section>
    </>
  );
}
