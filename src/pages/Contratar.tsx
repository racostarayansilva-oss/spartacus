// Contratação de um plano pelo site: dados do escritório e do responsável, aceite dos Termos e ida para a
// fatura do Asaas (Pix, boleto ou cartão). Quando o pagamento entra, o escritório é criado sozinho e o
// responsável entra pelo endereço do escritório em "Primeiro acesso? Criar senha".
import { FormEvent, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PLANOS, type PlanoId } from '../lib/planos';
import { EMPRESA } from '../lib/empresa';
import { cpfValido, cnpjValido, somenteDigitos } from '../lib/cpf';
import { LogoSpartacus } from '../components/icones';
import '../inicio.css';

const moeda = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Mesmo critério do servidor (server/integracoes/asaas.ts), para mostrar o endereço enquanto digita. */
function slugDoNome(nome: string): string {
  const base = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  let s = base(nome).replace(/\b(advocacia|advogados|associados|sociedade|de|da|do|das|dos|e)\b/g, ' ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s.length < 3) s = base(nome).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.slice(0, 40).replace(/-+$/, '');
}

const docValido = (v: string) => { const d = somenteDigitos(v); return d.length === 11 ? cpfValido(d) : d.length === 14 && cnpjValido(d); };

export default function Contratar() {
  const params = new URLSearchParams(window.location.search);
  const [precos, setPrecos] = useState<Partial<Record<PlanoId, number | null>> | null>(null);
  const [disponivel, setDisponivel] = useState(true);
  const [f, setF] = useState({
    plano: (PLANOS.find((p) => p.id === params.get('plano'))?.id || 'gladiador') as PlanoId,
    escritorio: '', slug: '', responsavel: '', email: '', cpfCnpj: '', telefone: '', aceite: false,
  });
  const [slugEditado, setSlugEditado] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState('');

  useEffect(() => {
    document.title = `Contratar · ${EMPRESA.produto}`;
    fetch('/api/planos/precos').then((r) => (r.ok ? r.json() : null))
      .then((x) => { setPrecos(x?.precos || {}); setDisponivel(!!x?.contratacao); })
      .catch(() => { setPrecos({}); setDisponivel(false); });
  }, []);

  const slug = slugEditado ? f.slug : slugDoNome(f.escritorio);
  const plano = PLANOS.find((p) => p.id === f.plano)!;
  const preco = precos?.[f.plano] || null;
  const contrataveis = useMemo(() => PLANOS.filter((p) => precos?.[p.id]), [precos]);
  const dominio = window.location.hostname.replace(/^(www|app)\./, '');
  const mudar = (m: Partial<typeof f>) => setF((x) => ({ ...x, ...m }));

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    setErro('');
    if (!docValido(f.cpfCnpj)) return setErro('CPF ou CNPJ inválido.');
    if (!f.aceite) return setErro('Para continuar, aceite os Termos de Uso e a Política de Privacidade.');
    setEnviando(true);
    try {
      const r = await fetch('/api/contratar', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...f, slug, aceite: true }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.erro || 'Não foi possível concluir agora. Tente de novo em instantes.');
      sessionStorage.setItem('spartacus:contratacao', JSON.stringify({ endereco: d.endereco, email: f.email }));
      window.location.href = d.fatura;
    } catch (err: any) {
      setErro(err.message);
      setEnviando(false);
    }
  };

  return (
    <div className="pub contratar">
      <header className="pub-topo rolou">
        <Link to="/" className="pub-marca" aria-label={`${EMPRESA.produto} — início`}><LogoSpartacus tamanho={17} subtitulo={false} /></Link>
        <nav className="pub-nav"><a href="/#planos">Planos</a></nav>
      </header>
      <main className="contratar-corpo">
        <h1>Contratar o {EMPRESA.produto}</h1>
        <p className="pub-lead">Assinatura mensal, sem fidelidade. Depois do pagamento, o sistema do seu escritório é criado na hora.</p>

        {precos && (!disponivel || !contrataveis.length) ? (
          <div className="contratar-aviso">
            A contratação pelo site ainda não está aberta.{EMPRESA.emailContato && <> Fale com a gente em <a href={`mailto:${EMPRESA.emailContato}`}>{EMPRESA.emailContato}</a>.</>}
          </div>
        ) : (
          <form className="contratar-form" onSubmit={enviar}>
            <fieldset>
              <legend>Plano</legend>
              <div className="contratar-planos">
                {contrataveis.map((p) => (
                  <label key={p.id} className={f.plano === p.id ? 'ativo' : ''}>
                    <input type="radio" name="plano" checked={f.plano === p.id} onChange={() => mudar({ plano: p.id })} />
                    <b>{p.nome}</b>
                    <span>{moeda(precos![p.id]!)}/mês · {p.usuarios === null ? 'usuários sem limite' : `até ${p.usuarios} usuários`}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend>Escritório</legend>
              <label>Nome do escritório
                <input required value={f.escritorio} onChange={(e) => mudar({ escritorio: e.target.value })} placeholder="Silva & Souza Advocacia" maxLength={120} />
              </label>
              <label>Endereço do sistema
                <span className="contratar-slug">
                  <input value={slug} onChange={(e) => { setSlugEditado(true); mudar({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }); }} maxLength={40} required minLength={3} />
                  <span>.{dominio}</span>
                </span>
                <small>É onde a equipe vai entrar. Se já estiver em uso, usamos o próximo livre (ex.: {slug || 'silva'}-2).</small>
              </label>
              <label>CPF ou CNPJ (para a cobrança)
                <input required value={f.cpfCnpj} onChange={(e) => mudar({ cpfCnpj: e.target.value })} inputMode="numeric" placeholder="000.000.000-00 ou 00.000.000/0000-00" />
              </label>
            </fieldset>

            <fieldset>
              <legend>Responsável (será o administrador)</legend>
              <label>Nome completo<input required value={f.responsavel} onChange={(e) => mudar({ responsavel: e.target.value })} maxLength={120} /></label>
              <label>E-mail<input required type="email" value={f.email} onChange={(e) => mudar({ email: e.target.value })} maxLength={160} /></label>
              <label>Celular com DDD<input value={f.telefone} onChange={(e) => mudar({ telefone: e.target.value })} inputMode="tel" placeholder="(91) 99999-0000" /></label>
            </fieldset>

            <label className="contratar-aceite">
              <input type="checkbox" checked={f.aceite} onChange={(e) => mudar({ aceite: e.target.checked })} />
              <span>Li e aceito os <a href="/termos" target="_blank" rel="noreferrer">Termos de Uso</a> e a <a href="/privacidade" target="_blank" rel="noreferrer">Política de Privacidade</a>.</span>
            </label>

            {erro && <div className="contratar-erro" role="alert">{erro}</div>}

            <div className="contratar-total">
              <span>{plano.nome}{preco ? <> · <b>{moeda(preco)}</b>/mês</> : ''}</span>
              <button className="pub-btn pub-btn-primario" disabled={enviando || !preco}>{enviando ? 'Gerando a fatura…' : 'Ir para o pagamento →'}</button>
            </div>
            <p className="contratar-nota">O pagamento é feito no Asaas (Pix, boleto ou cartão). Assim que for confirmado, entre em <b>{slug || 'seu-escritorio'}.{dominio}</b> com o e-mail acima, em “Primeiro acesso? Criar senha”.</p>
          </form>
        )}
        <p className="contratar-nota">Contratada: {EMPRESA.razaoSocial} · CNPJ {EMPRESA.cnpj} · {EMPRESA.endereco}</p>
      </main>
    </div>
  );
}
