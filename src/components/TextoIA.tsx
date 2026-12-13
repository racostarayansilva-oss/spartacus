// Mostra a resposta da IA formatada (títulos, listas, negrito, tabelas) em vez dos símbolos crus.
import { useMemo } from 'react';
import { blocos, type Trecho } from '../lib/marcacao';

function Trechos({ de }: { de: Trecho[] }) {
  return <>{de.map((x, i) => {
    if (x.estilo === 'negrito') return <strong key={i}>{x.t}</strong>;
    if (x.estilo === 'italico') return <em key={i}>{x.t}</em>;
    if (x.estilo === 'codigo') return <code key={i}>{x.t}</code>;
    return <span key={i}>{x.t}</span>;
  })}</>;
}

export function TextoIA({ texto }: { texto: string }) {
  const lista = useMemo(() => blocos(texto), [texto]);
  return (
    <div className="texto-ia">
      {lista.map((b, i) => {
        switch (b.tipo) {
          case 'titulo': return <h4 key={i}><Trechos de={b.trechos} /></h4>;
          case 'paragrafo': return <p key={i}><Trechos de={b.trechos} /></p>;
          case 'citacao': return <blockquote key={i}><Trechos de={b.trechos} /></blockquote>;
          case 'divisor': return <hr key={i} />;
          case 'lista': return (
            <ul key={i}>{b.itens.map((it, j) => (
              <li key={j} style={{ marginLeft: it.nivel * 18 }}><span className="texto-ia-marca" aria-hidden={it.marca === '•'}>{it.marca}</span><div><Trechos de={it.trechos} /></div></li>
            ))}</ul>
          );
          case 'tabela': return (
            <div key={i} className="tabela-wrap"><table>
              <thead><tr>{b.cabecalho.map((c, j) => <th key={j}><Trechos de={c} /></th>)}</tr></thead>
              <tbody>{b.linhas.map((l, j) => <tr key={j}>{l.map((c, k) => <td key={k}><Trechos de={c} /></td>)}</tr>)}</tbody>
            </table></div>
          );
        }
      })}
    </div>
  );
}
