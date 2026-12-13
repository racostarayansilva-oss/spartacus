// Peças do chat dos agentes: o selo do agente, o carregamento discreto e a explosão quando a resposta chega.
// Só SVG e CSS (src/chat-agente.css). Quem pede menos movimento no sistema vê tudo parado e sem explosão.
import { type CSSProperties, useEffect, useState } from 'react';
import type { IdAgente } from '../lib/agentes';
import { Emblema } from './Emblema';
import '../chat-agente.css';

const FRASES = ['Reunindo a legião', 'Afiando os argumentos', 'Estudando o campo de batalha', 'Procurando a brecha na defesa', 'Preparando o golpe decisivo'];
/** Quanto dura a chegada da resposta, em ms (igual ao chat-agente.css). */
export const DURACAO_EXPLOSAO = 1700;

// Posições fixas (sem sorteio a cada desenho): ângulo áureo espalha bem
const vars = (v: Record<string, string>) => v as CSSProperties;
const ESTILHACOS = Array.from({ length: 30 }, (_, i) => vars({
  '--a': `${(i * 137.5) % 360}deg`, '--d': `${120 + (i * 53) % 260}px`, '--g': i % 3 ? `${200 + (i * 97) % 400}deg` : '0deg',
  // Um terço é faísca comprida (aponta para fora); o resto, pedaço de ferro em brasa
  '--w': `${i % 3 ? 10 + (i * 7) % 14 : 26 + (i * 11) % 22}px`, '--h': `${i % 3 ? 9 + (i * 5) % 11 : 2}px`, '--c': i % 3 ? ['#3a2a26', '#5a2a1c', '#a80f16', '#2a2121'][i % 4] : '#ffd98a',
}));

/** Emblema do agente ao lado da mensagem; `pensando` liga o anel em volta. */
export const SeloAgente = ({ id, pensando = false }: { id: IdAgente; pensando?: boolean }) => (
  <span className={`selo-agente${pensando ? ' pensando' : ''}`} aria-hidden="true"><Emblema id={id} tamanho={36} /></span>
);

export function Pensando({ id, nome }: { id: IdAgente; nome: string }) {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((x) => x + 1), 2800); return () => clearInterval(t); }, []);
  return (
    <div className="agente-msg agente" role="status" aria-label={`${nome} está preparando a resposta`}>
      <SeloAgente id={id} pensando />
      <span key={n} className="pensando-frase" aria-hidden="true">{FRASES[n % FRASES.length]}</span>
    </div>
  );
}

export function Explosao() {
  return (
    <span className="explosao" aria-hidden="true">
      <span className="explosao-centro">
        <b className="clarao" /><b className="onda" /><b className="onda segunda" />
        {ESTILHACOS.map((s, i) => <i key={i} style={s} />)}
      </span>
    </span>
  );
}
