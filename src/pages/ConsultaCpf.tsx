// Consulta por CPF (HydraCPF): nome completo, nascimento e sexo do CLIENTE, para conferir e completar o cadastro.
// Regras (LGPD, art. 7º, V e VI, e art. 6º, III): só o CPF de cliente cadastrado no escritório; o advogado
// consulta qualquer cliente, a equipe só os sob sua responsabilidade, o cliente só o próprio. O servidor
// confere de novo antes de consultar, e toda consulta fica registrada (sem guardar os dados devolvidos).
import { useState } from 'react';
import { alterar, Banco, Cliente, MODO_NUVEM, nomeUsuario, useBanco, usuarioAtual } from '../store';
import { recarregarLogsCpf } from '../nuvem';
import { cpfValido, formatarCpf, mascararCpf, somenteDigitos } from '../lib/cpf';
import { formatar, hoje, idade } from '../lib/datas';
import { api } from '../api';
import { Campo, Topo, Vazio } from '../components/ui';
import { UsoCota } from '../components/UsoCota';

interface DadosCpf { provedor: string; cpf: string; nome?: string; nascimento?: string; sexo?: 'M' | 'F'; restantesNoMes?: number }
type CampoCpf = 'nome' | 'nascimento' | 'sexo';

/** Diz se o usuário logado pode consultar este CPF, e por quê. */
export function podeConsultar(b: Banco, cpf: string): { ok: boolean; motivo: string } {
  const u = usuarioAtual(b);
  const c = somenteDigitos(cpf);
  if (u.papel === 'cliente') {
    return somenteDigitos(u.cpf || '') === c ? { ok: true, motivo: 'próprio CPF' } : { ok: false, motivo: 'Cliente só pode consultar o próprio CPF.' };
  }
  const cliente = b.clientes.find((x) => x.cpf === c);
  if (!cliente) return { ok: false, motivo: 'Este CPF não é de um cliente cadastrado no escritório.' };
  if (u.papel === 'advogado') return { ok: true, motivo: `cliente do escritório (${cliente.nome})` };
  if (cliente.responsavelId === u.id) return { ok: true, motivo: `cliente sob sua responsabilidade (${cliente.nome})` };
  return { ok: false, motivo: `Cliente sob responsabilidade de ${nomeUsuario(b, cliente.responsavelId)}.` };
}

const ROTULO: Record<CampoCpf, string> = { nome: 'Nome completo', nascimento: 'Data de nascimento', sexo: 'Sexo' };
const mostrar = (k: CampoCpf, v?: string) => (!v ? '' : k === 'nascimento' ? `${formatar(v)} (${idade(v, hoje())} anos)` : k === 'sexo' ? (v === 'F' ? 'Feminino' : 'Masculino') : v);
const igual = (a?: string, b?: string) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase();

export default function ConsultaCpf() {
  const b = useBanco();
  const u = usuarioAtual(b);
  const [cpf, setCpf] = useState(u.papel === 'cliente' ? u.cpf || '' : '');
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [res, setRes] = useState<DadosCpf | null>(null);
  const [marcados, setMarcados] = useState<Set<CampoCpf>>(new Set());
  const [atualizado, setAtualizado] = useState(false);

  const valido = cpfValido(cpf);
  const acesso = valido ? podeConsultar(b, cpf) : null;
  const cliente: Cliente | undefined = res ? b.clientes.find((x) => x.cpf === somenteDigitos(cpf)) : undefined;
  const podeAtualizar = !!cliente && u.papel !== 'cliente';

  const diferencas = (r: DadosCpf, c?: Cliente): CampoCpf[] =>
    (['nome', 'nascimento', 'sexo'] as CampoCpf[]).filter((k) => r[k] && !igual(r[k], c?.[k] as string | undefined));

  const consultar = async () => {
    if (!valido || !acesso?.ok) return;
    setCarregando(true);
    setErro('');
    setRes(null);
    setAtualizado(false);
    let resultado = 'erro';
    try {
      const r = await api<DadosCpf>('cpf', { method: 'POST', body: JSON.stringify({ cpf: somenteDigitos(cpf) }) });
      setRes(r);
      // Já deixa marcado o que está vazio no cadastro; o que está diferente a pessoa decide
      const c = b.clientes.find((x) => x.cpf === somenteDigitos(cpf));
      setMarcados(new Set(diferencas(r, c).filter((k) => !c?.[k])));
      resultado = `dados cadastrais via ${r.provedor}`;
    } catch (e: any) {
      setErro(e.message);
      resultado = 'erro: ' + e.message;
    } finally {
      setCarregando(false);
      if (MODO_NUVEM) {
        // Na nuvem o servidor grava a auditoria no banco; aqui só recarrega a lista
        recarregarLogsCpf().catch(() => undefined);
      } else {
        alterar((db) => { db.logsCpf.unshift({ em: new Date().toISOString(), usuarioId: u.id, cpfMascarado: mascararCpf(cpf), resultado }); db.logsCpf = db.logsCpf.slice(0, 200); });
      }
    }
  };

  const atualizar = () => {
    if (!res || !cliente || !marcados.size) return;
    alterar((db) => {
      const c = db.clientes.find((x) => x.id === cliente.id);
      if (!c) return;
      if (marcados.has('nome') && res.nome) c.nome = res.nome;
      if (marcados.has('nascimento') && res.nascimento) c.nascimento = res.nascimento;
      if (marcados.has('sexo') && res.sexo) c.sexo = res.sexo;
    });
    setAtualizado(true);
    setMarcados(new Set());
  };

  const difs = res ? diferencas(res, cliente) : [];

  return (
    <>
      <Topo titulo="Consulta por CPF" subtitulo="Confira o nome, a data de nascimento e o sexo do cliente na base da HydraCPF e complete o cadastro." />
      <div className="grade g2">
        <div className="cartao">
          <Campo rotulo="CPF do cliente">
            <input value={formatarCpf(cpf)} onChange={(e) => { setCpf(e.target.value); setRes(null); }} inputMode="numeric" placeholder="000.000.000-00" disabled={u.papel === 'cliente'} />
          </Campo>
          {cpf.length >= 11 && !valido && <div className="erro mt">CPF inválido (dígitos verificadores não conferem).</div>}
          {acesso && !acesso.ok && <div className="erro mt">{acesso.motivo}</div>}
          {acesso?.ok && <p className="mudo">Acesso liberado: {acesso.motivo}.</p>}
          <div className="flex mt"><button className="btn primario" disabled={!acesso?.ok || carregando} onClick={consultar}>{carregando ? 'Consultando…' : 'Consultar'}</button>{u.papel !== 'cliente' && <UsoCota recurso="cpf" ocupado={carregando} />}</div>
          <p className="mudo mt" style={{ marginBottom: 0 }}>
            Só o CPF de clientes cadastrados no escritório. Base legal: LGPD, art. 7º, V (execução de contrato) e VI (exercício regular de direitos).
            Toda consulta fica registrada; os dados devolvidos não ficam guardados, a não ser os que você levar para o cadastro.
          </p>
        </div>
        <div className="cartao">
          <h3>Registro de consultas</h3>
          {b.logsCpf.length === 0 ? <Vazio>Nenhuma consulta ainda.</Vazio> : (
            <ul className="lista" style={{ maxHeight: 280, overflowY: 'auto' }}>
              {b.logsCpf.map((l, i) => (
                <li key={i}><span><span className="mono">{l.cpfMascarado}</span><div className="mudo">{nomeUsuario(b, l.usuarioId)} · {l.resultado}</div></span><span className="num mudo">{formatar(l.em.slice(0, 10))} {l.em.slice(11, 16)}</span></li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {erro && <div className="erro secao">{erro}</div>}
      {res && (
        <div className="cartao secao tabela-wrap">
          <div className="cartao-cab">
            <h3>{res.nome || 'Sem nome na base'} <span className="mudo">· {res.cpf}</span></h3>
            <span className="mudo">via HydraCPF</span>
          </div>
          <table>
            <thead><tr>{podeAtualizar && <th style={{ width: 40 }} />}<th>Dado</th><th>Na HydraCPF</th><th>No cadastro</th></tr></thead>
            <tbody>
              {(['nome', 'nascimento', 'sexo'] as CampoCpf[]).map((k) => {
                const diferente = difs.includes(k);
                return (
                  <tr key={k}>
                    {podeAtualizar && (
                      <td>
                        {diferente && (
                          <input type="checkbox" aria-label={`Levar ${ROTULO[k]} para o cadastro`} checked={marcados.has(k)}
                            onChange={(e) => setMarcados((m) => { const n = new Set(m); if (e.target.checked) n.add(k); else n.delete(k); return n; })} />
                        )}
                      </td>
                    )}
                    <td>{ROTULO[k]}</td>
                    <td>{mostrar(k, res[k]) || <span className="sem-dado">—</span>}</td>
                    <td>
                      {mostrar(k, cliente?.[k] as string | undefined) || <span className="sem-dado">vazio</span>}
                      {diferente && cliente?.[k] && <span className="etiqueta ambar" style={{ marginLeft: 8 }}>diferente</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {podeAtualizar && difs.length > 0 && (
            <div className="flex mt" style={{ gap: 8, alignItems: 'center' }}>
              <button className="btn primario" disabled={!marcados.size} onClick={atualizar}>Atualizar cadastro com os marcados</button>
              <span className="mudo">Confira antes: o nome no cadastro pode ter sido escrito como o cliente prefere.</span>
            </div>
          )}
          {podeAtualizar && !difs.length && !atualizado && <p className="mudo mt">O cadastro já está igual à base.</p>}
          {atualizado && <div className="aviso mt">Cadastro de {cliente?.nome} atualizado.</div>}
        </div>
      )}
    </>
  );
}
