// Animações do chat dos agentes: espadas em combate enquanto a IA pensa e a explosão quando a resposta chega.
// Só SVG e CSS (src/batalha.css). Quem pede menos movimento no sistema vê a cena parada e não vê a explosão.
import { type CSSProperties, useEffect, useState } from 'react';
import { CAPACETE_CRISTA, CAPACETE_ELMO } from './icones';
import '../batalha.css';

const FRASES = ['Reunindo a legião…', 'Afiando os argumentos…', 'Estudando o campo de batalha…', 'Erguendo os escudos…', 'Procurando a brecha na defesa…', 'Preparando o golpe decisivo…'];
/** Quanto dura a chegada da resposta, em ms (igual ao batalha.css). */
export const DURACAO_EXPLOSAO = 1700;

// Posições fixas (sem sorteio a cada desenho): ângulo áureo espalha bem
const vars = (v: Record<string, string>) => v as CSSProperties;
const FAISCAS = Array.from({ length: 12 }, (_, i) => vars({ '--a': `${i * 30 + (i % 3) * 7}deg`, '--d': `${26 + (i * 17) % 30}px` }));
const BRASAS = Array.from({ length: 14 }, (_, i) => vars({ left: `${(i * 61.8) % 100}%`, '--t': `${2.4 + (i % 5) * 0.5}s`, '--e': `${-(i * 0.37)}s`, '--x': `${(i % 2 ? 1 : -1) * (6 + (i * 5) % 16)}px` }));
const ESTILHACOS = Array.from({ length: 30 }, (_, i) => vars({
  '--a': `${(i * 137.5) % 360}deg`, '--d': `${120 + (i * 53) % 260}px`, '--g': i % 3 ? `${200 + (i * 97) % 400}deg` : '0deg',
  // Um terço é faísca comprida (aponta para fora); o resto, pedaço de ferro em brasa
  '--w': `${i % 3 ? 10 + (i * 7) % 14 : 26 + (i * 11) % 22}px`, '--h': `${i % 3 ? 9 + (i * 5) % 11 : 2}px`, '--c': i % 3 ? ['#3a2a26', '#5a2a1c', '#a80f16', '#2a2121'][i % 4] : '#ffd98a',
}));
const LEGIAO = Array.from({ length: 22 }, (_, i) => i * 20);

const Espada = () => (
  <g>
    <path d="M-5 -16 L-5 -94 L0 -108 L5 -94 L5 -16Z" fill="#d9d4cd" />
    <path d="M0 -16 L0 -108 L5 -94 L5 -16Z" fill="#8f8880" />
    <path d="M-15 -17H15V-11H-15Z" fill="#c6a064" />
    <path d="M-3.5 -11H3.5V8H-3.5Z" fill="#5a2a1c" />
    <path d="M-6 8H6V15H-6Z" fill="#c6a064" />
  </g>
);

export function Batalha({ nome }: { nome: string }) {
  const [n, setN] = useState(0);
  useEffect(() => { const t = setInterval(() => setN((x) => x + 1), 2600); return () => clearInterval(t); }, []);
  return (
    <div className="batalha" role="status" aria-label={`${nome} está preparando a resposta`}>
      <div className="batalha-cena"><svg viewBox="0 0 360 150" aria-hidden="true">
        <defs>
          <radialGradient id="batalha-luz"><stop offset="0" stopColor="#e0484f" stopOpacity=".55" /><stop offset="1" stopColor="#e0484f" stopOpacity="0" /></radialGradient>
        </defs>
        <ellipse className="batalha-luz" cx="180" cy="80" rx="150" ry="78" fill="url(#batalha-luz)" />
        {/* Legião marchando ao fundo */}
        <g className="batalha-legiao" fill="#2c1a18">
          {LEGIAO.map((x, i) => <path key={x} d={`M${x} 150V${126 - (i % 2) * 3}H${x + 13}V150Z M${x + 15} 150V${92 - (i % 2) * 4}L${x + 16.5} ${84 - (i % 2) * 4}L${x + 18} ${92 - (i % 2) * 4}V150Z`} />)}
        </g>
        <g className="batalha-elmo" transform="translate(142 22) scale(.76)"><path d={CAPACETE_CRISTA} /><path d={CAPACETE_ELMO} /></g>
        <g transform="translate(122 134)"><g className="batalha-espada esquerda"><Espada /></g></g>
        <g transform="translate(238 134)"><g className="batalha-espada direita"><Espada /></g></g>
      </svg>
      <span className="batalha-impacto" aria-hidden="true"><b />{FAISCAS.map((s, i) => <i key={i} style={s} />)}</span></div>
      <span className="batalha-brasas" aria-hidden="true">{BRASAS.map((s, i) => <i key={i} style={s} />)}</span>
      <p key={n} aria-hidden="true">{FRASES[n % FRASES.length]}</p>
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
