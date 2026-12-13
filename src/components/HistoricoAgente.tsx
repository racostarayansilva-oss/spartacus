// Lista das conversas guardadas de um agente: abrir, apagar e começar outra. No celular fica recolhida.
import { useState } from 'react';
import { agruparConversas, type Conversa } from '../lib/conversas';
import { Icone } from './icones';

export function HistoricoAgente({ conversas, atual, nome, carregando, aviso, aoNova, aoAbrir, aoApagar }: {
  conversas: Conversa[]; atual: string | null; nome: string; carregando: boolean; aviso: string;
  aoNova: () => void; aoAbrir: (c: Conversa) => void; aoApagar: (c: Conversa) => void;
}) {
  const [aberto, setAberto] = useState(false);
  return (
    <aside className={`agente-historico${aberto ? ' aberto' : ''}`} aria-label={`Conversas com ${nome}`}>
      <div className="historico-topo">
        <button type="button" className="historico-nova" onClick={() => { setAberto(false); aoNova(); }}><Icone nome="mais" tamanho={15} /> Nova conversa</button>
        <button type="button" className="historico-abrir" aria-expanded={aberto} onClick={() => setAberto(!aberto)}><Icone nome="historico" tamanho={15} /> Conversas ({conversas.length})</button>
      </div>
      <div className="historico-lista">
        {aviso && <p className="historico-vazio">{aviso}</p>}
        {!conversas.length && !aviso && <p className="historico-vazio">{carregando ? 'Carregando conversas…' : `Suas conversas com ${nome} ficam guardadas aqui.`}</p>}
        {agruparConversas(conversas).map((g) => (
          <div key={g.grupo}>
            <h4>{g.grupo}</h4>
            <ul>
              {g.itens.map((c) => (
                <li key={c.id} className={c.id === atual ? 'atual' : ''}>
                  <button type="button" className="historico-tema" aria-current={c.id === atual} title={c.titulo} onClick={() => { setAberto(false); aoAbrir(c); }}>{c.titulo}</button>
                  <button type="button" className="historico-apagar" aria-label={`Apagar conversa: ${c.titulo}`} title="Apagar" onClick={() => aoApagar(c)}><Icone nome="lixeira" tamanho={14} /></button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </aside>
  );
}
