// Emblemas dos agentes: uma moeda antiga para cada divindade, com o símbolo dela.
// Seshat: estrela de sete pontas sob os chifres · Atena: coruja · Thoth: íbis com a lua · Hermes: caduceu.
// Métis não tem símbolo clássico: usamos a lamparina (o bom conselho) sobre as ondas (é filha do Oceano).
import type { ReactNode } from 'react';
import type { IdAgente } from '../lib/agentes';
import '../emblema.css';

const petalas = Array.from({ length: 7 }, (_, i) => (i * 360) / 7);
const penas = [[41, 66], [50, 66], [59, 66], [45.5, 73], [54.5, 73]];

// Traço e preenchimento em currentColor (ouro); detalhes "vazados" usam a cor de fundo da moeda
const SIMBOLOS: Record<IdAgente, ReactNode> = {
  seshat: (
    <>
      <path d="M17 54C13 28 30 13 50 13S87 28 83 54C79 34 68 24 50 24S21 34 17 54Z" />
      {petalas.map((a) => <path key={a} d="M50 41C45.4 35.5 46 27.5 50 22.5C54 27.5 54.6 35.5 50 41Z" transform={`translate(0 5) rotate(${a} 50 45)`} />)}
      <circle cx="50" cy="50" r="3.6" />
      <path d="M48 73H52V86H48ZM41 86H59V89.5H41Z" />
    </>
  ),
  atena: (
    <>
      <path d="M25 17C31 24 39 26 50 26S69 24 75 17C79 28 78 38 75 46C79 66 69 84 50 88C31 84 21 66 25 46C22 38 21 28 25 17Z" />
      <g className="vazado">
        <circle cx="38.5" cy="41" r="10.5" /><circle cx="61.5" cy="41" r="10.5" />
        {penas.map(([x, y]) => <path key={`${x}${y}`} d={`M${x - 3.6} ${y}Q${x} ${y + 7} ${x + 3.6} ${y}Q${x} ${y + 3} ${x - 3.6} ${y}Z`} />)}
        <path d="M31 57C30 67 33 75 39 80C35 73 34 65 35 58ZM69 57C70 67 67 75 61 80C65 73 66 65 65 58Z" />
      </g>
      <circle cx="38.5" cy="41" r="5.2" /><circle cx="61.5" cy="41" r="5.2" />
      <path className="vazado" d="M50 45L44.5 52L50 61L55.5 52Z" />
      <path d="M50 48.5L47.2 52.3L50 57L52.8 52.3Z" />
    </>
  ),
  thoth: (
    <>
      <path d="M39 13A19 19 0 0 0 77 13A20.5 14 0 0 1 39 13Z" />
      <circle cx="58" cy="14.5" r="6.5" />
      <path d="M58 35C45 35 25 45 14 76C13 79 16 79.5 17.5 77C27 62 38 55 49 54.5C53 58 53 62 51 67C48 75 49 82 52 89H80C71 82 68 76 71 67C75 56 74 35 58 35Z" />
      <circle className="vazado" cx="56.5" cy="45" r="3" />
      <path className="vazado" d="M56 73Q63 78 69 74L69.5 76.5Q62 81 55.5 76ZM57 80Q65 85 72 81L74 83.5Q65 88 57.5 83Z" />
    </>
  ),
  metis: (
    <>
      <path d="M79 13C87 22 89 28 85 34C82 38.5 75 38.5 72.5 34C70 29 74 25 75.5 21C77.5 23 78 25 78 27C80 22 80 17 79 13Z" />
      <path d="M44 40H58C59 44 62 46 66 45.5L87 41C86 55 74 66 55 66C39 66 27 60 23 48C28 48 35 48 39 46C42 45 43.5 43 44 40Z" />
      <path d="M45 36H57V38.5H45ZM49 31H53V36H49Z" />
      <path fillRule="evenodd" d="M24 38A10 10 0 1 0 29 56L26.5 51.5A5 5 0 1 1 25 43Z" />
      <path d="M46 66H60L63 72H43Z" />
      <path className="traco" d="M18 79Q26 73 34 79T50 79T66 79T82 79M28 87.5Q35 82 42 87.5T56 87.5T70 87.5" />
    </>
  ),
  hermes: (
    <>
      <circle cx="50" cy="14" r="5.5" />
      <path d="M48.2 18H51.8V91H48.2Z" />
      <path d="M47 35C37 34 22 32 10 18C20 21 26 20 33 20C41 20 46 25 47 35ZM46 38C37 39 27 37 19 29C28 34 37 33 46 38ZM53 35C63 34 78 32 90 18C80 21 74 20 67 20C59 20 54 25 53 35ZM54 38C63 39 73 37 81 29C72 34 63 33 54 38Z" />
      <path className="traco" d="M50 86C41 83 41 77 50 74C64 69 64 60 50 57C38 54 37 46 42 43.5M50 86C59 83 59 77 50 74C36 69 36 60 50 57C62 54 63 46 58 43.5" />
      <circle cx="41" cy="43.5" r="3.2" /><circle cx="59" cy="43.5" r="3.2" />
    </>
  ),
};

/** `marca`: só o símbolo, sem a moeda (para o fundo da conversa). */
export function Emblema({ id, tamanho = 48, marca = false }: { id: IdAgente; tamanho?: number; marca?: boolean }) {
  return (
    <span className={`emblema ${marca ? 'emblema-marca' : `emblema-${id}`}`} style={{ width: tamanho, height: tamanho }} aria-hidden="true">
      <svg viewBox="0 0 100 100" fill="currentColor">{SIMBOLOS[id]}</svg>
    </span>
  );
}
