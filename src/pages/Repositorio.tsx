// Repositório jurídico: atividades de reserva sem responsável. O controle abastece (ex.: 100 triagens),
// distribui em rodízio para a equipe e o que não foi distribuído fica aqui para quem tiver tempo pegar.
import { useMemo, useState } from 'react';
import { alterar, novoId, useBanco, usuarioAtual } from '../store';
import { hoje } from '../lib/datas';
import { atribuirDoRepositorio, loteDoRepositorio, noRepositorio, planoDeDistribuicao } from '../lib/gestao';
import { PONTOS, ROTULO_PONTOS, TIPOS_TAREFA } from '../lib/tarefas';
import type { Tarefa, TipoTarefa } from '../store';
import { Campo, Stat, Topo, Vazio } from '../components/ui';
import { Icone } from '../components/icones';

/** "Triar processo (3/100)" → "Triar processo" */
const tituloBase = (t: string) => t.replace(/\s*\(\d+\/\d+\)$/, '');

export default function Repositorio() {
  const b = useBanco();
  const eu = usuarioAtual(b);
  const h = hoje();
  const reserva = useMemo(() => b.tarefas.filter(noRepositorio), [b.tarefas]);
  const grupos = useMemo(() => {
    const m = new Map<string, Tarefa[]>();
    for (const t of reserva) m.set(tituloBase(t.titulo), [...(m.get(tituloBase(t.titulo)) || []), t]);
    return [...m.entries()].sort((a, b) => b[1].length - a[1].length);
  }, [reserva]);
  const equipe = b.usuarios.filter((u) => u.papel !== 'cliente');
  const abertas = useMemo(() => {
    const c: Record<string, number> = {};
    for (const t of b.tarefas) if (!t.repositorio && t.coluna !== 'concluido') c[t.responsavelId] = (c[t.responsavelId] || 0) + 1;
    return c;
  }, [b.tarefas]);
  const pegasNoMes = b.tarefas.filter((t) => (t.historico || []).some((x) => x.em.slice(0, 7) === h.slice(0, 7) && /do repositório$/.test(x.texto))).length;

  // Abastecer
  const [titulo, setTitulo] = useState('');
  const [tipo, setTipo] = useState<TipoTarefa>('atividade');
  const [pontos, setPontos] = useState<Tarefa['pontos']>(1);
  const [quantidade, setQuantidade] = useState(100);
  const [descricao, setDescricao] = useState('');
  const abastecer = () => {
    if (!titulo.trim()) return;
    alterar((db) => { db.tarefas.push(...loteDoRepositorio({ titulo: titulo.trim(), tipo, pontos, descricao }, quantidade, db.config.usuarioAtualId, new Date().toISOString(), novoId)); });
    setTitulo(''); setDescricao('');
  };

  // Distribuir
  const [prazoDias, setPrazoDias] = useState(3);
  const [porPessoa, setPorPessoa] = useState(10);
  const [pessoas, setPessoas] = useState<string[]>([]);
  const [grupo, setGrupo] = useState('');
  const [aviso, setAviso] = useState('');
  const doGrupo = (g: string) => (g ? grupos.find(([n]) => n === g)?.[1] || [] : reserva);
  const distribuir = () => {
    const plano = planoDeDistribuicao(doGrupo(grupo), pessoas, porPessoa, abertas);
    if (!plano.length) return;
    alterar((db) => {
      const agora = new Date().toISOString();
      for (const [id, para] of plano) {
        const t = db.tarefas.find((x) => x.id === id);
        if (t && t.repositorio) atribuirDoRepositorio(t, para, db.config.usuarioAtualId, agora, h, prazoDias);
      }
    });
    setAviso(`${plano.length} atividade(s) distribuída(s). Ficaram ${doGrupo(grupo).length - plano.length} no repositório.`);
  };
  const pegar = (lista: Tarefa[], n = 1) => {
    alterar((db) => {
      const agora = new Date().toISOString();
      for (const x of lista.slice(0, n)) {
        const t = db.tarefas.find((y) => y.id === x.id);
        if (t && t.repositorio) atribuirDoRepositorio(t, db.config.usuarioAtualId, db.config.usuarioAtualId, agora, h, prazoDias);
      }
    });
  };
  const descartar = (lista: Tarefa[]) => {
    if (!confirm(`Tirar ${lista.length} atividade(s) do repositório? Elas são apagadas.`)) return;
    const ids = new Set(lista.map((t) => t.id));
    alterar((db) => { db.tarefas = db.tarefas.filter((t) => !ids.has(t.id)); });
  };

  return (
    <>
      <Topo titulo="Repositório jurídico" subtitulo="Atividades de reserva: o controle abastece e distribui; o que sobra fica aqui para quem tiver tempo absorver." />

      <div className="grade g3" style={{ marginBottom: 20 }}>
        <Stat rotulo="No repositório" valor={reserva.length} detalhe={`${grupos.length} tipo(s) de atividade`} />
        <Stat rotulo="Absorvidas no mês" valor={pegasNoMes} detalhe="pegas ou distribuídas" />
        <Stat rotulo="Pontos em reserva" valor={reserva.reduce((s, t) => s + t.pontos, 0)} detalhe="contam para quem concluir" />
      </div>

      <div className="grade g2">
        <section className="cartao">
          <h3 style={{ marginTop: 0 }}>Abastecer</h3>
          <div className="form-grade">
            <div className="span-2"><Campo rotulo="Atividade"><input value={titulo} onChange={(e) => setTitulo(e.target.value)} placeholder="Ex.: Triar processo de salário-maternidade" /></Campo></div>
            <Campo rotulo="Quantidade"><input type="number" min={1} max={500} value={quantidade} onChange={(e) => setQuantidade(Number(e.target.value))} /></Campo>
            <span />
            <Campo rotulo="Tipo">
              <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoTarefa)}>{TIPOS_TAREFA.map((x) => <option key={x.id} value={x.id}>{x.rotulo}</option>)}</select>
            </Campo>
            <Campo rotulo="Pontos">
              <select value={pontos} onChange={(e) => setPontos(Number(e.target.value) as Tarefa['pontos'])}>{PONTOS.map((p) => <option key={p} value={p}>{p} — {ROTULO_PONTOS[p]}</option>)}</select>
            </Campo>
          </div>
          <Campo rotulo="Instruções (opcional)"><textarea rows={2} value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="O que fazer e onde registrar" /></Campo>
          <div className="flex mt"><button className="btn primario" onClick={abastecer} disabled={!titulo.trim()}>Colocar {quantidade} no repositório</button></div>
        </section>

        <section className="cartao">
          <h3 style={{ marginTop: 0 }}>Distribuir para a equipe</h3>
          <p className="mudo" style={{ marginTop: 0 }}>Rodízio começando por quem tem menos atividades abertas. Cada pessoa recebe um aviso no sino.</p>
          <Campo rotulo="Pessoas" grupo>
            <div className="flex">
              {equipe.map((u) => (
                <label key={u.id} className="etiqueta" style={{ cursor: 'pointer' }}>
                  <input type="checkbox" checked={pessoas.includes(u.id)} onChange={(e) => setPessoas(e.target.checked ? [...pessoas, u.id] : pessoas.filter((x) => x !== u.id))} />
                  {u.nome} <span className="mudo">· {abertas[u.id] || 0}</span>
                </label>
              ))}
            </div>
          </Campo>
          <div className="form-grade" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            <Campo rotulo="Do lote">
              <select value={grupo} onChange={(e) => setGrupo(e.target.value)}>
                <option value="">Todos ({reserva.length})</option>
                {grupos.map(([n, l]) => <option key={n} value={n}>{n} ({l.length})</option>)}
              </select>
            </Campo>
            <Campo rotulo="Por pessoa"><input type="number" min={1} value={porPessoa} onChange={(e) => setPorPessoa(Number(e.target.value))} /></Campo>
            <Campo rotulo="Prazo (dias)"><input type="number" min={0} value={prazoDias} onChange={(e) => setPrazoDias(Number(e.target.value))} /></Campo>
          </div>
          <div className="flex mt">
            <button className="btn primario" onClick={distribuir} disabled={!pessoas.length || !reserva.length}>Distribuir</button>
            {aviso && <span className="mudo" role="status">{aviso}</span>}
          </div>
        </section>
      </div>

      <section className="cartao mt">
        <h3 style={{ marginTop: 0 }}>Esperando alguém</h3>
        {!grupos.length ? <Vazio>Repositório vazio. Abasteça acima para a equipe ter o que absorver nos momentos livres.</Vazio> : (
          <div className="tabela-wrap">
            <table>
              <thead><tr><th>Atividade</th><th>Tipo</th><th className="dir">Na reserva</th><th>Criada por</th><th /></tr></thead>
              <tbody>
                {grupos.map(([n, lista]) => (
                  <tr key={n}>
                    <td><b>{n}</b>{lista[0].descricao && <div className="mudo">{lista[0].descricao}</div>}</td>
                    <td><span className="etiqueta"><Icone nome={TIPOS_TAREFA.find((x) => x.id === (lista[0].tipo || 'atividade'))!.icone} tamanho={13} /> {TIPOS_TAREFA.find((x) => x.id === (lista[0].tipo || 'atividade'))!.rotulo}</span></td>
                    <td className="dir num">{lista.length}</td>
                    <td className="mudo">{b.usuarios.find((u) => u.id === lista[0].criadaPor)?.nome || '—'}</td>
                    <td className="dir">
                      <div className="flex" style={{ justifyContent: 'flex-end' }}>
                        <button className="btn pequeno primario" onClick={() => pegar(lista)} title={`Vai para ${eu?.nome}`}>Pegar 1</button>
                        {lista.length >= 5 && <button className="btn pequeno" onClick={() => pegar(lista, 5)}>Pegar 5</button>}
                        <button className="btn pequeno fantasma" onClick={() => descartar(lista)} aria-label={`Apagar o lote ${n}`}><Icone nome="lixeira" tamanho={14} /></button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
