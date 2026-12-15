// Diretório de senhas: acessos do escritório e dos clientes (gov.br, Meu INSS, PJe…).
// Só administradores veem e alteram; na nuvem o próprio banco bloqueia os demais (tabela "senhas").
// Na nuvem a senha vai cifrada para o banco: o servidor cifra antes de salvar e abre quando a pessoa pede para ver
// ou copiar (server/senhas.ts). Senhas antigas, em texto puro, são cifradas quando o administrador abre a página.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { alterar, MODO_NUVEM, nomeUsuario, novoId, Senha, useBanco, usuarioAtual } from '../store';
import { semTabela } from '../nuvem';
import { normalizar } from '../lib/importacao';
import { Icone } from '../components/icones';
import { Campo, Modal, Topo, Vazio } from '../components/ui';
import { dataHora } from './EmailsClientes';
import { api } from '../api';
import { estaCifrado } from '../lib/senhaCifrada';

const cifrarNoServidor = async (id: string, senha: string) => (await api<{ senha: string }>('senhas/cifrar', { method: 'POST', body: JSON.stringify({ id, senha }) })).senha;
const revelarNoServidor = (id: string) => api<{ senha: string; regravar?: string }>('senhas/revelar', { method: 'POST', body: JSON.stringify({ id }) });

type Rascunho = Omit<Senha, 'id' | 'atualizadoEm' | 'atualizadoPor'>;
const VAZIO: Rascunho = { titulo: '', email: '', telefone: '', usuario: '', senha: '', observacao: '' };

/** Copia um valor que pode precisar ser buscado antes (senha cifrada). */
async function copiarTexto(valor: string | (() => Promise<string>)) {
  if (typeof valor === 'string') return navigator.clipboard.writeText(valor);
  // Safari só copia dentro do clique: o ClipboardItem aceita o texto ainda por chegar
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
    try {
      return await navigator.clipboard.write([new ClipboardItem({ 'text/plain': valor().then((t) => new Blob([t], { type: 'text/plain' })) })]);
    } catch (e) {
      if ((e as Error)?.name !== 'NotAllowedError' && (e as Error)?.name !== 'TypeError') throw e;
    }
  }
  return navigator.clipboard.writeText(await valor());
}

function Copiar({ valor, rotulo }: { valor: string | (() => Promise<string>); rotulo: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button className="icone-btn" title={ok ? 'Copiado' : `Copiar ${rotulo}`} aria-label={`Copiar ${rotulo}`} onClick={async () => {
      try { await copiarTexto(valor); setOk(true); setTimeout(() => setOk(false), 1500); } catch (e) { alert((e as Error)?.message || 'Não foi possível copiar.'); }
    }}>
      <Icone nome={ok ? 'concluir' : 'copiar'} tamanho={14} />
    </button>
  );
}

function Formulario({ inicial, aoSalvar, aoFechar, novo, senhaGuardada }: {
  inicial: Rascunho; aoSalvar: (r: Rascunho, apagarSenha: boolean) => Promise<void>; aoFechar: () => void; novo: boolean;
  /** Já há senha cifrada no banco: o campo vem vazio e em branco mantém a atual */
  senhaGuardada: boolean;
}) {
  const [r, setR] = useState(inicial);
  const [ver, setVer] = useState(novo);
  const [apagar, setApagar] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');
  const campo = (k: keyof Rascunho) => ({ value: r[k] ?? '', onChange: (e: { target: { value: string } }) => setR({ ...r, [k]: e.target.value }) });
  return (
    <Modal titulo={novo ? 'Nova senha' : 'Editar senha'} aoFechar={aoFechar}>
      <form className="grade" style={{ gap: 12 }} onSubmit={async (e) => {
        e.preventDefault();
        if (!r.titulo.trim() || salvando) return;
        setSalvando(true); setErro('');
        try { await aoSalvar({ ...r, titulo: r.titulo.trim() }, apagar); } catch (x) { setErro((x as Error)?.message || 'Não foi possível salvar.'); } finally { setSalvando(false); }
      }}>
        <Campo rotulo="Título *"><input {...campo('titulo')} placeholder="Ex.: Meu INSS — Maria das Graças" autoFocus required /></Campo>
        <div className="linha-campos">
          <Campo rotulo="E-mail"><input type="email" {...campo('email')} autoComplete="off" /></Campo>
          <Campo rotulo="Telefone"><input type="tel" {...campo('telefone')} autoComplete="off" /></Campo>
        </div>
        <div className="linha-campos">
          <Campo rotulo="Usuário / login"><input {...campo('usuario')} autoComplete="off" placeholder="CPF, e-mail ou nome de usuário" /></Campo>
          <label className="campo">
            Senha
            <span className="senha-campo">
              <input type={ver ? 'text' : 'password'} {...campo('senha')} autoComplete="new-password" className="mono" disabled={apagar}
                placeholder={senhaGuardada ? 'Em branco mantém a senha atual' : undefined} />
              <button type="button" className="icone-btn" onClick={() => setVer(!ver)} aria-label={ver ? 'Esconder senha' : 'Mostrar senha'} title={ver ? 'Esconder' : 'Mostrar'}>
                <Icone nome={ver ? 'olho-fechado' : 'olho'} tamanho={15} />
              </button>
            </span>
          </label>
        </div>
        {senhaGuardada && (
          <label className="flex" style={{ gap: 6 }}>
            <input type="checkbox" checked={apagar} onChange={(e) => setApagar(e.target.checked)} /> Apagar a senha guardada
          </label>
        )}
        <Campo rotulo="Observação"><textarea rows={3} {...campo('observacao')} placeholder="Ex.: conta gov.br nível prata; código chega no e-mail gerado do cliente." /></Campo>
        <div className="flex" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn fantasma" onClick={aoFechar}>Cancelar</button>
          <button type="submit" className="btn primario" disabled={!r.titulo.trim() || salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
        </div>
        {erro && <div className="erro">{erro}</div>}
      </form>
    </Modal>
  );
}

/** Senha escondida. Cifrada, ela só é buscada no servidor quando a pessoa pede para ver ou copiar. */
function SenhaOculta({ s }: { s: Senha }) {
  const [ver, setVer] = useState(false);
  const [aberta, setAberta] = useState<string | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const cifrada = estaCifrado(s.senha);
  useEffect(() => { setAberta(null); setVer(false); }, [s.senha]);

  const abrir = async (): Promise<string> => {
    if (!cifrada) return s.senha || '';
    if (aberta !== null) return aberta;
    const r = await revelarNoServidor(s.id);
    // Aberta com a chave antiga: grava de novo com a atual
    const regravar = r.regravar;
    if (regravar) alterar((db) => { const x = db.senhas.find((y) => y.id === s.id); if (x) x.senha = regravar; });
    setAberta(r.senha);
    return r.senha;
  };
  const alternar = async () => {
    if (ver) return setVer(false);
    setAbrindo(true);
    try { await abrir(); setVer(true); } catch (e) { alert((e as Error)?.message || 'Não foi possível abrir a senha.'); } finally { setAbrindo(false); }
  };
  return (
    <span className="senha-valor">
      <span className="mono">{ver ? (cifrada ? aberta : s.senha) : '••••••••'}</span>
      <button className="icone-btn" onClick={alternar} disabled={abrindo} aria-label={ver ? 'Esconder senha' : 'Mostrar senha'} title={ver ? 'Esconder' : 'Mostrar'}>
        <Icone nome={ver ? 'olho-fechado' : 'olho'} tamanho={14} />
      </button>
      <Copiar valor={cifrada ? abrir : s.senha || ''} rotulo="senha" />
    </span>
  );
}

/** Na nuvem, cifra as senhas que ainda estão em texto puro (cadastradas antes da cifragem). */
function useCifrarAntigas(senhas: Senha[], ligado: boolean): string {
  const [aviso, setAviso] = useState('');
  const rodando = useRef(false);
  const pendentes = senhas.filter((s) => s.senha && !estaCifrado(s.senha));
  useEffect(() => {
    if (!ligado || !pendentes.length || rodando.current) return;
    rodando.current = true;
    (async () => {
      const prontas = new Map<string, { de: string; para: string }>();
      try {
        for (const s of pendentes) prontas.set(s.id, { de: s.senha!, para: await cifrarNoServidor(s.id, s.senha!) });
        setAviso('');
      } catch (e) {
        setAviso(`${pendentes.length - prontas.size} senha(s) ainda sem cifragem: ${(e as Error)?.message || 'erro no servidor'}`);
      } finally {
        // Só troca se a senha não mudou enquanto cifrava
        if (prontas.size) alterar((db) => { for (const x of db.senhas) { const p = prontas.get(x.id); if (p && x.senha === p.de) x.senha = p.para; } });
        rodando.current = false;
      }
    })();
  }, [ligado, pendentes.map((s) => s.id).join()]);
  return aviso;
}

export default function DiretorioSenhas() {
  const b = useBanco();
  const eu = usuarioAtual(b);
  const [busca, setBusca] = useState('');
  const [editando, setEditando] = useState<Senha | 'nova' | null>(null);
  const avisoCifragem = useCifrarAntigas(b.senhas, MODO_NUVEM && eu?.papel === 'advogado' && !semTabela('senhas'));

  const lista = useMemo(() => {
    const q = normalizar(busca.trim());
    return [...b.senhas]
      .filter((s) => !q || normalizar(`${s.titulo} ${s.email} ${s.telefone} ${s.usuario} ${s.observacao}`).includes(q))
      .sort((x, y) => x.titulo.localeCompare(y.titulo, 'pt-BR'));
  }, [b.senhas, busca]);

  if (eu?.papel !== 'advogado') {
    return (
      <>
        <Topo titulo="Diretório de senhas" />
        <div className="cartao"><Vazio>Disponível só para administradores.</Vazio></div>
      </>
    );
  }

  const salvar = async (r: Rascunho, apagarSenha: boolean) => {
    const agora = new Date().toISOString();
    const existente = editando && editando !== 'nova' ? editando : null;
    const id = existente?.id ?? novoId();
    const dados: Partial<Rascunho> = { ...r };
    if (apagarSenha) dados.senha = '';
    else if (!r.senha && existente && MODO_NUVEM) delete dados.senha; // em branco: não mexe na guardada (a do banco, não a da tela)
    else if (r.senha && MODO_NUVEM) dados.senha = await cifrarNoServidor(id, r.senha);
    alterar((db) => {
      const s = existente && db.senhas.find((x) => x.id === existente.id);
      if (s) Object.assign(s, dados, { atualizadoEm: agora, atualizadoPor: eu.id });
      else db.senhas.push({ id, ...dados, titulo: r.titulo, atualizadoEm: agora, atualizadoPor: eu.id });
    });
    setEditando(null);
  };
  const excluir = (s: Senha) => {
    if (confirm(`Excluir "${s.titulo}" do diretório? Não dá para desfazer.`)) alterar((db) => { db.senhas = db.senhas.filter((x) => x.id !== s.id); });
  };

  return (
    <>
      <Link to="/" className="btn fantasma pequeno voltar"><Icone nome="seta-esq" tamanho={15} />Área de trabalho</Link>
      <Topo titulo="Diretório de senhas" subtitulo="Acessos do escritório e dos clientes. Só administradores veem e alteram.">
        <button className="btn primario" onClick={() => setEditando('nova')}><Icone nome="mais" tamanho={16} />Nova senha</button>
      </Topo>

      {MODO_NUVEM && semTabela('senhas') && (
        <div className="erro" style={{ marginBottom: 12 }}>A tabela de senhas ainda não existe no banco. Rode o supabase/schema.sql de novo no Supabase (SQL Editor) para começar a salvar.</div>
      )}
      {avisoCifragem && <div className="erro" style={{ marginBottom: 12 }}>{avisoCifragem}</div>}

      <div className="cartao secao">
        <div className="filtros-clientes">
          <div className="busca-campo">
            <Icone nome="busca" tamanho={16} />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar por título, e-mail, telefone, usuário ou observação" aria-label="Buscar senha" />
          </div>
          <span className="mudo num">{b.senhas.length} {b.senhas.length === 1 ? 'acesso' : 'acessos'}</span>
        </div>

        {lista.length === 0 ? <Vazio>{b.senhas.length ? 'Nada encontrado com essa busca.' : 'Nenhuma senha cadastrada ainda.'}</Vazio> : (
          <div className="tabela-wrap">
            <table className="tabela-senhas">
              <thead><tr><th>Título</th><th>E-mail</th><th>Telefone</th><th>Usuário</th><th>Senha</th><th>Observação</th><th><span className="sr">Ações</span></th></tr></thead>
              <tbody>
                {lista.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="cli-nome">{s.titulo}</div>
                      <div className="cli-sub">Alterado em {dataHora(s.atualizadoEm)}{s.atualizadoPor && ` por ${nomeUsuario(b, s.atualizadoPor)}`}</div>
                    </td>
                    <td>{s.email ? <span className="copiavel"><span>{s.email}</span><Copiar valor={s.email} rotulo="e-mail" /></span> : <span className="sem-dado">—</span>}</td>
                    <td className="num">{s.telefone || <span className="sem-dado">—</span>}</td>
                    <td>{s.usuario ? <span className="copiavel"><span className="mono">{s.usuario}</span><Copiar valor={s.usuario} rotulo="usuário" /></span> : <span className="sem-dado">—</span>}</td>
                    <td>{s.senha ? <SenhaOculta s={s} /> : <span className="sem-dado">—</span>}</td>
                    <td className="senha-obs">{s.observacao || <span className="sem-dado">—</span>}</td>
                    <td className="email-acoes">
                      <button className="icone-btn" title="Editar" aria-label={`Editar ${s.titulo}`} onClick={() => setEditando(s)}><Icone nome="editar" tamanho={15} /></button>
                      <button className="icone-btn" title="Excluir" aria-label={`Excluir ${s.titulo}`} onClick={() => excluir(s)}><Icone nome="lixeira" tamanho={15} /></button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {editando && (
        <Formulario
          novo={editando === 'nova'}
          senhaGuardada={editando !== 'nova' && MODO_NUVEM && !!editando.senha}
          inicial={editando === 'nova' ? VAZIO : { titulo: editando.titulo, email: editando.email, telefone: editando.telefone, usuario: editando.usuario, senha: MODO_NUVEM ? '' : editando.senha, observacao: editando.observacao }}
          aoSalvar={salvar}
          aoFechar={() => setEditando(null)}
        />
      )}
    </>
  );
}
