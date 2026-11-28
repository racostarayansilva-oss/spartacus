// Cavalgada: depois de um login bem-sucedido, cavalos atravessam a tela em vermelho espartano e a cortina
// se abre para o sistema. Dura cerca de 2 segundos, não bloqueia nada (o app já está carregado por baixo)
// e não aparece para quem pede menos movimento no sistema operacional.
import { useEffect, useState } from 'react';

const CHAVE = 'spartacus:cavalgada';

/** Chamado quando a pessoa acabou de entrar (login, primeiro acesso ou nova senha). */
export function marcarCavalgada() {
  try { sessionStorage.setItem(CHAVE, '1'); } catch { /* sem armazenamento: só não anima */ }
}

/** Verdadeiro uma única vez depois de marcarCavalgada(). ?cavalgada=1 na URL também mostra (demonstração). */
function consumirCavalgada(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  let marcada = false;
  try { marcada = sessionStorage.getItem(CHAVE) === '1'; sessionStorage.removeItem(CHAVE); } catch { /* segue */ }
  return marcada || new URLSearchParams(window.location.search).get('cavalgada') === '1';
}

/** Cavalo em silhueta angular (mesma linguagem do capacete). Dois quadros de pernas alternam no galope. */
function Cavalo() {
  return (
    <svg viewBox="0 0 220 131" aria-hidden="true" fill="currentColor">
      <g className="cavalo-corpo">
        <path d="M48 60L16 48L2 62L22 60L8 76L40 72Z" />
        <path d="M52 58L118 50L150 62L146 92L112 100L66 96L44 80Z" />
        <path d="M120 50L154 18L164 4L168 17L198 40L194 51L178 48L164 40L152 64Z" />
        <path d="M150 20L128 30L138 34L116 44L130 47Z" />
      </g>
      <g className="cavalo-pernas cavalo-esticado">
        <path d="M140 86L176 96L196 90L198 96L176 104L134 96Z" />
        <path d="M132 90L160 108L180 108L180 114L156 116L124 98Z" />
        <path d="M62 88L30 104L10 100L8 106L30 112L70 98Z" />
        <path d="M56 84L28 92L12 84L8 89L26 100L58 94Z" />
      </g>
      <g className="cavalo-pernas cavalo-recolhido">
        <path d="M136 90L128 116L140 126L134 130L120 118L126 92Z" />
        <path d="M144 88L150 112L138 124L144 128L158 114L152 88Z" />
        <path d="M64 92L84 114L74 128L80 130L94 114L76 90Z" />
        <path d="M54 88L66 112L56 126L62 128L76 112L64 86Z" />
      </g>
    </svg>
  );
}

/** [tamanho em px, distância do chão em %, atraso em s, opacidade] — os menores correm ao fundo. */
const TROPA: [number, number, number, number][] = [
  [120, 26, 0.0, 0.35],
  [150, 19, 0.18, 0.55],
  [230, 4, 0.05, 1],
  [190, 11, 0.3, 0.8],
  [130, 23, 0.42, 0.45],
];

export function Cavalgada() {
  const [ativa, setAtiva] = useState(consumirCavalgada);
  useEffect(() => {
    if (!ativa) return;
    const t = setTimeout(() => setAtiva(false), 2400);
    return () => clearTimeout(t);
  }, [ativa]);
  if (!ativa) return null;
  return (
    <div className="cavalgada" aria-hidden="true" onClick={() => setAtiva(false)}>
      <div className="cavalgada-campo">
        {TROPA.map(([tamanho, chao, atraso, opacidade], i) => (
          <div key={i} className="cavalo" style={{ width: tamanho, bottom: `${chao}%`, animationDelay: `${atraso}s`, opacity: opacidade }}>
            <Cavalo />
          </div>
        ))}
        <span className="cavalgada-chao" />
      </div>
    </div>
  );
}
