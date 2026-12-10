import React, { useEffect, useState } from 'react';
import { alterar, Corretor, exportarJson, importarJson, MODO_NUVEM, novoId, Papel, restaurarExemplo, useBanco, usuarioAtual } from '../store';
import { AcessoAutorizado, alterarPerfil, listarAcessos, listarPerfis, Perfil, PapelPerfil, recarregarUsuarios, removerAcesso } from '../nuvem';
import { DadosDocumentos, MarcaEscritorio } from '../components/MarcaEscritorio';
import { cpfValido } from '../lib/cpf';
import { dadosDoPlano, limiteDeUsuarios, nomeDoPlano, recursosDoPlano, RECURSOS } from '../lib/planos';
import { api } from '../api';
import { usePlano } from '../components/ui';

const ROTULO_PAPEL: Record<PapelPerfil, string> = {
  pendente: 'Aguardando liberação', advogado: 'Advogado (administrador)', equipe: 'Equipe', cliente: 'Cliente', bloqueado: 'Bloqueado',
};

/** Plano contratado: vem do cadastro do escritório no banco; só a equipe Spartacus muda. */
function PlanoDoEscritorio() {
  const plano = usePlano();
  const dados = dadosDoPlano(plano);
  const inclui = recursosDoPlano(plano);
  return (
    <div className="plano-escritorio">
      <span className="mudo">Plano contratado</span>
      <strong className="plano-nome">{dados.nome}</strong>
      <span className="mudo">{dados.resumo} {dados.usuarios === null ? 'Usuários ilimitados.' : `Até ${dados.usuarios} usuários da equipe.`}</span>
      {inclui.length > 0 && <ul>{inclui.map((r) => <li key={r}>{RECURSOS[r].nome}</li>)}</ul>}
      <span className="mudo">Para mudar de plano, fale com a equipe Spartacus.</span>
    </div>
  );
}

/** Logins do Supabase: o advogado libera, muda o papel ou bloqueia. */
function EquipeNuvem() {
  const b = useBanco();
  const souAdvogado = usuarioAtual(b)?.papel === 'advogado';
  const [perfis, setPerfis] = useState<Perfil[]>([]);
  const [erro, setErro] = useState('');
  const [acessos, setAcessos] = useState<AcessoAutorizado[]>([]);
  const [novo, setNovo] = useState<AcessoAutorizado>({ email: '', nome: '', papel: 'equipe' });
  const [senha, setSenha] = useState('');
  const [comSenha, setComSenha] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState('');
  const plano = usePlano();
  const carregar = () => {
    listarPerfis().then(setPerfis).catch((e) => setErro(e.message));
    if (souAdvogado) {
      listarAcessos().then(setAcessos).catch(() => {});
      api<{ criarComSenha: boolean }>('equipe/contas').then((r) => setComSenha(r.criarComSenha)).catch(() => setComSenha(false));
    }
  };
  useEffect(() => { carregar(); }, []);
  const comLogin = new Set(perfis.map((p) => (p.email || '').toLowerCase()));
  const aguardando = acessos.filter((a) => !comLogin.has(a.email));
  // Vagas do plano: equipe e administradores, com login ou só liberados (clientes não contam)
  const emUso = new Set([
    ...perfis.filter((p) => p.papel === 'advogado' || p.papel === 'equipe').map((p) => (p.email || '').toLowerCase()),
    ...acessos.filter((a) => a.papel !== 'cliente').map((a) => a.email.toLowerCase()),
  ]).size;
  const vagas = limiteDeUsuarios(plano, emUso);
  const ocupaVaga = novo.papel !== 'cliente' && !acessos.some((a) => a.email === novo.email.trim().toLowerCase());

  const liberar = async (e: React.FormEvent) => {
    e.preventDefault();
    setErro(''); setAviso('');
    const email = novo.email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setErro('E-mail inválido.');
    if (senha && senha.length < 8) return setErro('A senha provisória precisa de pelo menos 8 caracteres.');
    setEnviando(true);
    try {
      const r = await api<{ loginCriado: boolean; jaTinhaLogin: boolean }>('equipe/contas', { method: 'POST', body: JSON.stringify({ ...novo, email, senha }) });
      setAviso(r.loginCriado
        ? `Conta de ${email} criada. Passe o endereço ${window.location.origin} e a senha provisória; no primeiro acesso a pessoa escolhe a senha dela.`
        : r.jaTinhaLogin
          ? `${email} já tinha login: foi ligado ao escritório e entra com a senha que já usa.`
          : `${email} liberado. Envie o endereço ${window.location.origin} e peça para clicar em “Primeiro acesso? Criar senha”.`);
      setNovo({ email: '', nome: '', papel: 'equipe' });
      setSenha('');
      await recarregarUsuarios().catch(() => {});
      carregar();
    } catch (er: any) { setErro(er.message); }
    setEnviando(false);
  };

  const mudar = async (p: Perfil, m: Partial<Perfil>) => {
    setErro('');
    if (m.papel && p.auth_id === b.config.usuarioAtualId && m.papel !== 'advogado') {
      if (!confirm('Você vai tirar o seu próprio acesso de administrador. Continuar?')) return;
    }
    if (m.cpf && !cpfValido(m.cpf)) return setErro('CPF inválido.');
    try { await alterarPerfil(p.auth_id, m); await carregar(); } catch (e: any) { setErro(e.message); }
  };

  return (
    <div className="cartao">
      <h3>Equipe e acessos</h3>
      {souAdvogado && (
        <p className="mudo" style={{ marginTop: 0 }}>
          {vagas.limite === null ? `${emUso} usuários da equipe (plano ${nomeDoPlano(plano)}, sem limite).` : `${emUso} de ${vagas.limite} usuários do plano ${nomeDoPlano(plano)}.`} Clientes não contam.
        </p>
      )}
      {souAdvogado && (
        <form onSubmit={liberar} className="linha-form" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12 }}>
          <label className="campo" style={{ flex: '2 1 200px' }}>E-mail<input type="email" value={novo.email} onChange={(e) => setNovo({ ...novo, email: e.target.value })} required /></label>
          <label className="campo" style={{ flex: '2 1 160px' }}>Nome<input value={novo.nome} onChange={(e) => setNovo({ ...novo, nome: e.target.value })} required /></label>
          <label className="campo" style={{ flex: '1 1 140px' }}>Papel
            <select value={novo.papel} onChange={(e) => setNovo({ ...novo, papel: e.target.value as AcessoAutorizado['papel'] })}>
              <option value="equipe">Equipe</option><option value="advogado">Advogado (administrador)</option><option value="cliente">Cliente</option>
            </select>
          </label>
          {comSenha && (
            <label className="campo" style={{ flex: '1 1 160px' }}>Senha provisória (opcional)
              <input type="text" value={senha} onChange={(e) => setSenha(e.target.value)} minLength={8} autoComplete="off" placeholder="mín. 8 caracteres" />
            </label>
          )}
          <button className="btn primario" type="submit" disabled={enviando || (ocupaVaga && vagas.atingido)}>
            {enviando ? 'Salvando…' : senha ? 'Criar conta' : 'Liberar acesso'}
          </button>
        </form>
      )}
      {souAdvogado && ocupaVaga && vagas.atingido && <div className="aviso" style={{ marginBottom: 10 }}>O plano {nomeDoPlano(plano)} permite até {vagas.limite} usuários. Para incluir mais pessoas, fale com a equipe Spartacus.</div>}
      {souAdvogado && (
        <p className="mudo" style={{ margin: '0 0 10px', fontSize: 13 }}>
          {comSenha
            ? 'Com senha provisória, a conta já é criada no banco e a pessoa troca a senha no primeiro acesso. Sem senha, o e-mail fica liberado e a pessoa cria a senha em “Primeiro acesso”.'
            : 'O e-mail fica liberado no banco e a pessoa cria a senha em “Primeiro acesso”. Para criar a conta já com senha, configure SUPABASE_SECRET_KEY no servidor.'}
        </p>
      )}
      {aviso && <div className="aviso" role="status" style={{ marginBottom: 10 }}>{aviso}</div>}
      {erro && <div className="erro">{erro}</div>}
      {aguardando.length > 0 && (
        <>
          <p className="mudo" style={{ margin: '4px 0' }}>Liberados, ainda sem senha criada:</p>
          <ul className="lista">
            {aguardando.map((a) => (
              <li key={a.email}>
                <span style={{ flex: 1 }}><strong>{a.nome}</strong><div className="mudo">{a.email}</div></span>
                <span className="etiqueta ambar">{ROTULO_PAPEL[a.papel]}</span>
                <button className="btn pequeno fantasma" onClick={async () => { await removerAcesso(a.email).catch((e) => setErro(e.message)); carregar(); }}>Cancelar</button>
              </li>
            ))}
          </ul>
        </>
      )}
      <ul className="lista">
        {perfis.map((p) => (
          <li key={p.auth_id} style={{ flexWrap: 'wrap' }}>
            <span style={{ minWidth: 180, flex: 1 }}>
              {souAdvogado ? (
                <input defaultValue={p.nome} onBlur={(e) => e.target.value !== p.nome && mudar(p, { nome: e.target.value })} aria-label="Nome" />
              ) : <strong>{p.nome}</strong>}
              <div className="mudo">{p.email}</div>
              {p.papel === 'cliente' && souAdvogado && (
                <input placeholder="CPF do cliente" defaultValue={p.cpf || ''} onBlur={(e) => mudar(p, { cpf: e.target.value.replace(/\D/g, '') })} style={{ marginTop: 4 }} />
              )}
            </span>
            {souAdvogado ? (
              <select value={p.papel} onChange={(e) => mudar(p, { papel: e.target.value as PapelPerfil })} style={{ width: 'auto' }}>
                {Object.entries(ROTULO_PAPEL).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
              </select>
            ) : (
              <span className={`etiqueta ${p.papel === 'pendente' ? 'ambar' : ''}`}>{ROTULO_PAPEL[p.papel]}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
import { formatar } from '../lib/datas';
import { gerarChaveEmails } from '../nuvem';
import { codigoWorker, limparDominio } from '../lib/emailCliente';
import { DOMINIO_EMAILS } from '../config';
import { useMarca } from '../marca';
import { SoPlano, TagPlano } from '../components/ui';

/** Administrador: domínio dos e-mails gerados e o passo a passo do Cloudflare para recebê-los. */
function EmailsClientesConfig() {
  const b = useBanco();
  const [dominio, setDominio] = useState(b.config.dominioEmails ?? '');
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState('');
  const [copiado, setCopiado] = useState(false);
  const limpo = limparDominio(dominio);
  const mudou = limpo !== (b.config.dominioEmails ?? '') || (!dominio.trim() && !!b.config.dominioEmails);
  const comEmail = b.clientes.filter((c) => c.emailGerado).length;

  const salvarDominio = () => {
    setErro('');
    if (!dominio.trim() && DOMINIO_EMAILS) {
      // Campo vazio: volta ao domínio da plataforma
      alterar((db) => { db.config.dominioEmails = undefined; });
      return;
    }
    if (!limpo) return setErro('Domínio inválido. Exemplo: clientes.seuescritorio.adv.br');
    if (comEmail && b.config.dominioEmails && !confirm(`${comEmail} cliente(s) já têm e-mail em @${b.config.dominioEmails}. Eles continuam com o endereço antigo; só os novos usarão @${limpo}. Continuar?`)) return;
    alterar((db) => { db.config.dominioEmails = limpo; });
    setDominio(limpo);
  };
  const gerar = async () => {
    setErro('');
    if (codigo && !confirm('Gerar outra chave desliga a anterior: o Worker do Cloudflare terá de ser atualizado com o código novo. Continuar?')) return;
    try {
      const chave = await gerarChaveEmails();
      setCodigo(codigoWorker(`${window.location.origin}/api/email/entrada`, chave));
    } catch (e: any) { setErro(e.message); }
  };
  const copiar = async () => {
    try { await navigator.clipboard.writeText(codigo); setCopiado(true); setTimeout(() => setCopiado(false), 1500); } catch { setErro('Não foi possível copiar. Selecione o código e copie com Ctrl+C.'); }
  };

  const { escritorio } = useMarca();
  const daPlataforma = !!(DOMINIO_EMAILS && escritorio?.slug);
  const proprio = (
    <>
      <div className="linha-campos" style={{ alignItems: 'end' }}>
        <Campo rotulo="Domínio dos e-mails"><input value={dominio} onChange={(e) => setDominio(e.target.value)} placeholder="clientes.seuescritorio.adv.br" className="mono" /></Campo>
        <button className="btn" onClick={salvarDominio} disabled={!mudou}>Salvar domínio</button>
      </div>
      {erro && <div className="erro">{erro}</div>}
      {MODO_NUVEM ? (
        <details className="passo-a-passo">
          <summary>Como ligar a recepção (Cloudflare, gratuito)</summary>
          <ol>
            <li>O domínio (ou o domínio principal do subdomínio) precisa estar no Cloudflare.</li>
            <li>No Cloudflare: <b>Email → Email Routing</b> → ative para o domínio acima (ele cria os registros MX).</li>
            <li>Clique em <b>Gerar chave e código</b> aqui embaixo e copie o código.</li>
            <li>No Cloudflare: <b>Workers &amp; Pages → Create → Worker</b>, dê o nome <span className="mono">spartacus-emails</span>, apague o código de exemplo, cole o copiado e clique em <b>Deploy</b>.</li>
            <li>Volte em <b>Email Routing → Routing rules → Catch-all address</b>: ação <b>Send to a Worker</b>, escolha <span className="mono">spartacus-emails</span> e ative.</li>
            <li>Teste: gere o e-mail de um cliente, mande uma mensagem para ele e veja em E-mails dos clientes.</li>
          </ol>
          <button className="btn" onClick={gerar}><Icone nome="chave" tamanho={15} />{codigo ? 'Gerar outra chave' : 'Gerar chave e código'}</button>
          {codigo && (
            <div className="codigo-worker">
              <div className="flex entre"><span className="mudo">Código do Worker (contém a chave: não compartilhe)</span><button className="btn pequeno" onClick={copiar}>{copiado ? 'Copiado' : 'Copiar código'}</button></div>
              <pre className="mono">{codigo}</pre>
            </div>
          )}
        </details>
      ) : (
        <p className="mudo" style={{ margin: 0 }}>No modo de testes os endereços são gerados, mas a recepção só funciona com o banco na nuvem (Supabase).</p>
      )}
    </>
  );

  return (
    <div className="cartao grade" style={{ gap: 12, alignContent: 'start' }}>
      <h3>E-mails dos clientes <TagPlano recurso="emails" /></h3>
      <SoPlano recurso="emails">
        {daPlataforma ? (
          <>
            <p style={{ margin: 0 }}>
              {b.config.dominioEmails
                ? <>Os e-mails dos clientes usam o domínio próprio do escritório: <span className="mono">@{b.config.dominioEmails}</span>.</>
                : <>Já está funcionando, sem configurar nada: cada cliente ganha um endereço como <span className="mono">maria.souza.k3f9.{escritorio!.slug}@{DOMINIO_EMAILS}</span> no dossiê, e o que chegar aparece em E-mails dos clientes.</>}
            </p>
            <details className="passo-a-passo">
              <summary>Usar o domínio do próprio escritório (opcional)</summary>
              <p className="mudo" style={{ margin: '8px 0' }}>Só para quem quer endereços com o domínio do escritório. Exige o domínio no Cloudflare. Clientes que já têm e-mail continuam com o endereço antigo. Para voltar ao domínio da plataforma, salve o campo vazio.</p>
              {proprio}
            </details>
          </>
        ) : (
          <>
            <p className="mudo" style={{ margin: 0 }}>
              Cada cliente pode ganhar um e-mail (ex.: maria.souza.k3f9@{limpo || 'clientes.seuescritorio.adv.br'}) para o cadastro no gov.br e no Meu INSS. As mensagens chegam em E-mails dos clientes.
            </p>
            {proprio}
          </>
        )}
      </SoPlano>
    </div>
  );
}
import { Campo, Segmentos, Topo } from '../components/ui';
import { Icone } from '../components/icones';
import { EscopoFeriado } from '../lib/prazos';

export default function Configuracoes() {
  const b = useBanco();
  const [fer, setFer] = useState({ data: '', nome: '', escopo: 'municipal' as EscopoFeriado });
  const [usu, setUsu] = useState({ nome: '', papel: 'equipe' as Papel, cpf: '' });
  const [cor, setCor] = useState({ nome: '', telefone: '', regioes: '' });
  const [msg, setMsg] = useState('');

  const baixar = () => {
    const blob = new Blob([exportarJson()], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `spartacus-backup-${new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000); // libera o backup da memória
  };

  return (
    <>
      <Topo titulo="Configurações" />
      <div className="grade g2">
        <div className="cartao grade" style={{ gap: 12 }}>
          <h3>Escritório</h3>
          <Campo rotulo="Nome usado na assinatura das respostas"><input value={b.config.nomeEscritorio} onChange={(e) => alterar((db) => { db.config.nomeEscritorio = e.target.value; })} /></Campo>
          <div className="flex">
            <span className="mudo">Tema</span>
            <Segmentos valor={b.config.tema} aoMudar={(v) => alterar((db) => { db.config.tema = v; })} opcoes={[['sistema', 'Automático'], ['claro', 'Claro'], ['escuro', 'Escuro']]} />
          </div>
          <PlanoDoEscritorio />
          <div>
            <span className="mudo">OABs monitoradas no DJEN (inscrição suplementar com a letra, ex.: 30733A)</span>
            <ul className="lista">
              {b.config.oabs.map((o, i) => (
                <li key={i}>
                  <span className="flex" style={{ flex: 1 }}>
                    <input value={o.uf} maxLength={2} style={{ width: 60 }} aria-label="UF"
                      onChange={(e) => alterar((db) => { db.config.oabs[i].uf = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); })} />
                    <input value={o.numero} style={{ width: 120 }} className="mono" aria-label="Número"
                      onChange={(e) => alterar((db) => { db.config.oabs[i].numero = e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, ''); })} />
                  </span>
                  <button className="btn pequeno perigo" onClick={() => { if (confirm(`Remover a OAB ${o.numero || ''}/${o.uf || ''}? As publicações dela deixam de ser monitoradas no DJEN.`)) alterar((db) => { db.config.oabs.splice(i, 1); }); }} aria-label={`Remover OAB ${o.numero}/${o.uf}`}>✕</button>
                </li>
              ))}
            </ul>
            <button className="btn pequeno" onClick={() => alterar((db) => { db.config.oabs.push({ numero: '', uf: '' }); })}>+ OAB</button>
          </div>
        </div>

        <div className="cartao">
          <h3>Feriados locais e suspensões</h3>
          <p className="mudo" style={{ marginTop: 0 }}>Cadastre os feriados municipais das comarcas onde o escritório atua e as suspensões de expediente. Eles entram no cálculo de prazos.</p>
          <div className="linha-campos" style={{ alignItems: 'end' }}>
            <Campo rotulo="Data"><input type="date" value={fer.data} onChange={(e) => setFer({ ...fer, data: e.target.value })} /></Campo>
            <Campo rotulo="Nome"><input value={fer.nome} onChange={(e) => setFer({ ...fer, nome: e.target.value })} placeholder="Aniversário da cidade" /></Campo>
            <Campo rotulo="Escopo">
              <select value={fer.escopo} onChange={(e) => setFer({ ...fer, escopo: e.target.value as EscopoFeriado })}>
                <option value="municipal">Municipal</option><option value="MA">MA</option><option value="PA">PA</option><option value="forense">Suspensão do tribunal</option>
              </select>
            </Campo>
            <button className="btn" onClick={() => { if (!fer.data || !fer.nome) return; alterar((db) => { db.config.feriadosExtras.push({ ...fer }); }); setFer({ ...fer, data: '', nome: '' }); }}>Adicionar</button>
          </div>
          <ul className="lista mt">
            {b.config.feriadosExtras.map((f, i) => (
              <li key={i}><span><span className="num">{formatar(f.data)}</span> {f.nome} <span className="etiqueta">{f.escopo}</span></span>
                <button className="btn pequeno perigo" onClick={() => { if (confirm(`Remover o feriado ${f.nome} (${formatar(f.data)})? Os prazos passam a contar esse dia como útil.`)) alterar((db) => { db.config.feriadosExtras.splice(i, 1); }); }} aria-label={`Remover feriado ${f.nome}`}>✕</button></li>
            ))}
          </ul>
        </div>

        {MODO_NUVEM && <MarcaEscritorio />}
        <DadosDocumentos />
        {MODO_NUVEM ? <EquipeNuvem /> : <div className="cartao">
          <h3>Equipe</h3>
          <ul className="lista">{b.usuarios.map((u) => <li key={u.id}><span>{u.nome}</span><span className="etiqueta">{u.papel}</span></li>)}</ul>
          <div className="linha-campos mt" style={{ alignItems: 'end' }}>
            <Campo rotulo="Nome"><input value={usu.nome} onChange={(e) => setUsu({ ...usu, nome: e.target.value })} /></Campo>
            <Campo rotulo="Papel"><select value={usu.papel} onChange={(e) => setUsu({ ...usu, papel: e.target.value as Papel })}><option value="equipe">Equipe</option><option value="advogado">Advogado</option><option value="cliente">Cliente</option></select></Campo>
            {usu.papel === 'cliente' && <Campo rotulo="CPF"><input value={usu.cpf} onChange={(e) => setUsu({ ...usu, cpf: e.target.value.replace(/\D/g, '') })} /></Campo>}
            <button className="btn" onClick={() => { if (!usu.nome) return; alterar((db) => { db.usuarios.push({ id: novoId(), ...usu }); }); setUsu({ nome: '', papel: 'equipe', cpf: '' }); }}>Adicionar</button>
          </div>
        </div>}

        {usuarioAtual(b)?.papel === 'advogado' && <EmailsClientesConfig />}

        <div className="cartao">
          <h3>Corretores parceiros</h3>
          <ul className="lista">{b.corretores.map((k: Corretor) => <li key={k.id}><span>{k.nome}<div className="mudo">{k.regioes.join(', ')}</div></span><span className="num mudo">{k.telefone}</span></li>)}</ul>
          <div className="linha-campos mt" style={{ alignItems: 'end' }}>
            <Campo rotulo="Nome"><input value={cor.nome} onChange={(e) => setCor({ ...cor, nome: e.target.value })} /></Campo>
            <Campo rotulo="Telefone"><input value={cor.telefone} onChange={(e) => setCor({ ...cor, telefone: e.target.value })} /></Campo>
            <Campo rotulo="Regiões (vírgula)"><input value={cor.regioes} onChange={(e) => setCor({ ...cor, regioes: e.target.value })} /></Campo>
            <button className="btn" onClick={() => { if (!cor.nome) return; alterar((db) => { db.corretores.push({ id: novoId(), nome: cor.nome, telefone: cor.telefone, regioes: cor.regioes.split(',').map((s) => s.trim()).filter(Boolean) }); }); setCor({ nome: '', telefone: '', regioes: '' }); }}>Adicionar</button>
          </div>
        </div>

        <div className="cartao">
          <h3>Dados</h3>
          <p className="mudo" style={{ marginTop: 0 }}>
            {MODO_NUVEM
              ? 'Os dados ficam no banco do escritório (Supabase), com backup diário no plano Pro. Importar um backup substitui os dados atuais da equipe.'
              : 'Modo de testes: os dados ficam só neste navegador. Faça backup com frequência.'}
          </p>
          <div className="flex">
            <button className="btn" onClick={baixar}>Baixar backup</button>
            <label className="btn">Importar backup
              <input type="file" accept="application/json" hidden onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                if (MODO_NUVEM && !confirm('Substituir os dados da equipe pelos do arquivo?')) return;
                try { importarJson(await f.text()); setMsg('Backup importado.'); } catch (er: any) { setMsg(er.message); }
              }} />
            </label>
            {!MODO_NUVEM && <button className="btn perigo" onClick={() => { if (confirm('Apagar tudo e voltar aos dados de exemplo?')) restaurarExemplo(); }}>Restaurar dados de exemplo</button>}
          </div>
          {msg && <p className="mudo">{msg}</p>}
        </div>
      </div>
    </>
  );
}
