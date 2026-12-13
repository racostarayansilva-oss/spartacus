import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { MODO_NUVEM } from '../store';
import { Campo, SoPlano, TagPlano, Topo } from '../components/ui';

interface ConfigCrm { url: string; apiUrl: string; caminhoSso: string; temToken: boolean }

/** Instância do Evo CRM deste escritório. O token de SSO é gravado no servidor e nunca volta para a tela. */
function CrmDoEscritorio() {
  const [cfg, setCfg] = useState<ConfigCrm | null>(null);
  const [form, setForm] = useState({ url: '', apiUrl: '', caminhoSso: '/api/v1/sso/spartacus', token: '' });
  const [msg, setMsg] = useState<{ tipo: 'aviso' | 'erro'; texto: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const aplicar = (c: ConfigCrm | null) => {
    setCfg(c);
    if (c) setForm({ url: c.url, apiUrl: c.apiUrl, caminhoSso: c.caminhoSso, token: '' });
  };
  useEffect(() => {
    if (!MODO_NUVEM) return;
    api<{ config: ConfigCrm | null }>('crm/config').then((r) => aplicar(r.config)).catch((e) => setMsg({ tipo: 'erro', texto: e.message }));
  }, []);
  if (!MODO_NUVEM) return <p className="mudo">O CRM de cada escritório é configurado com o login do Spartacus (fora do modo de testes).</p>;
  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setSalvando(true); setMsg(null);
    try {
      const r = await api<{ config: ConfigCrm }>('crm/config', { method: 'PUT', body: JSON.stringify(form) });
      aplicar(r.config);
      setMsg({ tipo: 'aviso', texto: 'CRM salvo. Abra o CRM pelo menu para conferir a conexão.' });
    } catch (er: any) { setMsg({ tipo: 'erro', texto: er.message }); }
    setSalvando(false);
  };
  const remover = async () => {
    if (!confirm('Desconectar o CRM? A configuração e o token de SSO serão apagados e ninguém do escritório conseguirá abrir o CRM pelo Spartacus até conectar de novo.')) return;
    setMsg(null); setSalvando(true);
    try { await api('crm/config', { method: 'DELETE' }); aplicar(null); setForm({ url: '', apiUrl: '', caminhoSso: '/api/v1/sso/spartacus', token: '' }); setMsg({ tipo: 'aviso', texto: 'CRM desconectado.' }); }
    catch (er: any) { setMsg({ tipo: 'erro', texto: er.message }); }
    setSalvando(false);
  };
  return (
    <form className="cartao grade" style={{ gap: 12 }} onSubmit={salvar}>
      <p className="mudo" style={{ margin: 0 }}>
        Cada escritório usa a própria instância do Evo CRM. A equipe entra no CRM já logada, pelo e-mail do Spartacus (o usuário precisa existir no CRM).
        {cfg ? ' Situação: conectado.' : ' Situação: não configurado.'}
      </p>
      <div className="grade-2">
        <Campo rotulo="Endereço do CRM"><input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder="https://crm.seuescritorio.com.br" required /></Campo>
        <Campo rotulo="Endereço da API do CRM"><input value={form.apiUrl} onChange={(e) => setForm({ ...form, apiUrl: e.target.value })} placeholder="https://api-crm.seuescritorio.com.br" required /></Campo>
        <Campo rotulo="Caminho do SSO"><input value={form.caminhoSso} onChange={(e) => setForm({ ...form, caminhoSso: e.target.value })} className="mono" /></Campo>
        <Campo rotulo={cfg?.temToken ? 'Token de SSO (em branco mantém o atual)' : 'Token de SSO'}>
          <input type="password" value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} autoComplete="off" required={!cfg?.temToken} />
        </Campo>
      </div>
      {msg && <div className={msg.tipo} role={msg.tipo === 'erro' ? 'alert' : 'status'}>{msg.texto}</div>}
      <div className="flex">
        <button className="btn primario" type="submit" disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar CRM'}</button>
        {cfg && <button className="btn fantasma" type="button" onClick={remover} disabled={salvando}>Desconectar</button>}
      </div>
    </form>
  );
}

const NOMES: Record<string, [string, string]> = {
  datajud: ['DataJud (CNJ)', 'Capa e movimentações pelo número CNJ. Gratuito.'],
  djen: ['DJEN / Comunica PJe (CNJ)', 'Intimações por OAB, usadas na Controladoria. Gratuito.'],
  normas: ['normas.leg.br', 'Texto oficial dos artigos. Gratuito.'],
  senado: ['Senado / LexML', 'Identificação oficial da norma. Gratuito.'],
  tst: ['TST', 'Jurisprudência por palavras. Gratuito.'],
  tcu: ['TCU', 'Acórdãos. Gratuito.'],
  carf: ['CARF', 'Acórdãos pelo número do processo. Gratuito.'],
  camara: ['Câmara dos Deputados', 'Projetos de lei. Gratuito.'],
  stj: ['STJ — dados abertos', 'Conjuntos de dados abertos. Gratuito.'],
  claude: ['Claude (Anthropic)', 'Resumo Inteligente, resumo do ditado e agentes. Pago por uso — precisa de ANTHROPIC_API_KEY.'],
  deepseek: ['DeepSeek', 'O mesmo que o Claude; usado só quando o Claude não está configurado.'],
  gemini: ['Gemini (Google)', 'Só o Resumo Inteligente, quando não há Claude nem DeepSeek. Precisa de GEMINI_API_KEY.'],
  cpf: ['Consulta por CPF', 'HydraCPF: nome, nascimento e sexo dos clientes. Precisa da chave HYDRA_CPF_CHAVE no servidor.'],
  crm: ['CRM do escritório (Evo CRM)', 'Instância própria do escritório, configurada abaixo.'],
};

type Teste = { id: string; rotulo: string; placeholder: string; padrao: string; rota: (v: string) => string; dica?: string };
const TESTES: Teste[] = [
  { id: 'datajud', rotulo: 'DataJud por número', placeholder: 'Número CNJ', padrao: '', rota: (v) => `processo/${encodeURIComponent(v)}`, dica: 'O servidor do CNJ tem levado de 30 a 50 segundos para responder.' },
  { id: 'tst', rotulo: 'Jurisprudência do TST', placeholder: 'Palavras', padrao: 'trabalhador rural', rota: (v) => `tst?q=${encodeURIComponent(v)}` },
  { id: 'tcu', rotulo: 'Acórdãos do TCU', placeholder: 'Palavras', padrao: 'aposentadoria rural', rota: (v) => `tcu?q=${encodeURIComponent(v)}` },
  { id: 'camara', rotulo: 'Projetos de lei na Câmara', placeholder: 'Palavras', padrao: 'segurado especial', rota: (v) => `camara?q=${encodeURIComponent(v)}` },
  { id: 'stj', rotulo: 'Dados abertos do STJ', placeholder: 'Palavras', padrao: 'precedentes', rota: (v) => `stj?q=${encodeURIComponent(v)}` },
  { id: 'carf', rotulo: 'CARF por processo', placeholder: 'Número do processo administrativo', padrao: '', rota: (v) => `carf?processo=${encodeURIComponent(v)}` },
];

export default function Integracoes() {
  const [status, setStatus] = useState<Record<string, any> | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    api('status').then(setStatus).catch((e) => setErro(e.message));
  }, []);

  return (
    <>
      <Topo titulo="Integrações" subtitulo="Status de cada API e testes direto no app." />
      {erro && <div className="erro" style={{ marginBottom: 12 }}>Servidor da API indisponível: {erro}</div>}
      <div className="cartao tabela-wrap">
        <table>
          <thead><tr><th>Fonte</th><th>Uso</th><th>Status</th></tr></thead>
          <tbody>
            {Object.entries(NOMES).map(([k, [nome, desc]]) => {
              const s = status?.[k];
              return (
                <tr key={k}>
                  <td><strong>{nome}</strong></td>
                  <td className="mudo">{desc}{k === 'cpf' && s?.provedores?.length ? ` Configurados: ${s.provedores.join(', ')}.` : ''}</td>
                  <td>{!status ? '…' : s?.configurado ? <span className="etiqueta verde">configurado</span> : <span className="etiqueta ambar">não configurado</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <h2 className="secao">CRM do escritório <TagPlano recurso="crm" /></h2>
      <div className="mt"><SoPlano recurso="crm"><CrmDoEscritorio /></SoPlano></div>
      <h2 className="secao">Testes</h2>
      <div className="grade g2 mt">{TESTES.map((t) => <CaixaTeste key={t.id} t={t} />)}</div>
    </>
  );
}

function CaixaTeste({ t }: { t: Teste }) {
  const [v, setV] = useState(t.padrao);
  const [res, setRes] = useState<string>('');
  const [carregando, setCarregando] = useState(false);
  const rodar = async () => {
    if (!v.trim()) return;
    setCarregando(true);
    setRes('');
    const inicio = performance.now();
    try {
      const r = await api(t.rota(v.trim()));
      setRes(`✓ ${Math.round(performance.now() - inicio)} ms\n` + JSON.stringify(r, null, 2).slice(0, 3000));
    } catch (e: any) {
      setRes(`✕ ${e.message}`);
    } finally {
      setCarregando(false);
    }
  };
  return (
    <div className="cartao">
      <h3>{t.rotulo}</h3>
      <div className="flex">
        <input value={v} onChange={(e) => setV(e.target.value)} placeholder={t.placeholder} style={{ flex: 1 }} onKeyDown={(e) => e.key === 'Enter' && rodar()} />
        <button className="btn" onClick={rodar} disabled={carregando}>{carregando ? 'Consultando…' : 'Testar'}</button>
      </div>
      {t.dica && <p className="mudo" style={{ margin: '8px 0 0' }}>{t.dica}</p>}
      {res && <pre className="pre mono mt" style={{ maxHeight: 260, overflow: 'auto', fontSize: '0.75rem' }}>{res}</pre>}
    </div>
  );
}
