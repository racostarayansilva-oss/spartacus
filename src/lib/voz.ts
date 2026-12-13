// Fala → texto com a API de voz do navegador (grátis; Chrome, Edge e Safari recentes).
// Quem transcreve é o serviço do próprio navegador: o áudio não passa pelo nosso servidor.
import { useCallback, useEffect, useRef, useState } from 'react';

// Tipos mínimos da Web Speech API (o TypeScript não traz por padrão)
export type ResultadosFala = ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
export interface Reconhecedor {
  continuous: boolean; interimResults: boolean; lang: string;
  onresult: ((e: { resultIndex: number; results: ResultadosFala }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}

export function criarReconhecedor(): Reconhecedor | null {
  const w = window as unknown as { SpeechRecognition?: new () => Reconhecedor; webkitSpeechRecognition?: new () => Reconhecedor };
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) return null;
  const r = new Ctor();
  r.continuous = true;
  r.interimResults = true;
  r.lang = 'pt-BR';
  return r;
}

const ERROS: Record<string, string> = {
  'not-allowed': 'O microfone está bloqueado. Libere no cadeado ao lado do endereço do site e tente de novo.',
  'service-not-allowed': 'O navegador não permitiu a transcrição por voz. Tente pelo Chrome ou pelo Edge.',
  'audio-capture': 'Não encontrei um microfone neste aparelho.',
  'no-speech': 'Não ouvi nada. Toque no microfone e fale de novo.',
  network: 'A transcrição do navegador não respondeu. Confira a internet e tente de novo.',
};
export const mensagemErroVoz = (erro: string) => ERROS[erro] || 'Não consegui transcrever. Tente de novo.';

/** Junta o que já estava escrito com tudo o que foi falado nesta gravação. */
export function juntarFala(antes: string, resultados: ResultadosFala): string {
  const fala = Array.from(resultados, (r) => r[0].transcript.trim()).filter(Boolean).join(' ');
  if (!fala) return antes;
  const inicio = antes.trimEnd();
  return inicio ? `${inicio} ${fala}` : fala[0].toUpperCase() + fala.slice(1);
}

/** Ditado dentro de um campo de texto: `aoMudar` recebe o texto completo a cada palavra reconhecida. */
export function useVoz(aoMudar: (texto: string) => void) {
  const [ouvindo, setOuvindo] = useState(false);
  const [erro, setErro] = useState('');
  const atual = useRef<Reconhecedor | null>(null);
  const mudar = useRef(aoMudar);
  mudar.current = aoMudar;

  /** Para na hora e ignora o que ainda chegaria (a pessoa enviou ou voltou a digitar). */
  const cancelar = useCallback(() => {
    const r = atual.current;
    if (!r) return;
    atual.current = null;
    r.onresult = r.onerror = r.onend = null;
    try { r.abort(); } catch { /* já tinha parado */ }
    setOuvindo(false);
  }, []);
  useEffect(() => cancelar, [cancelar]);

  const alternar = (antes: string) => {
    // stop() ainda entrega a última palavra; quem encerra é o onend
    if (atual.current) { atual.current.stop(); return; }
    setErro('');
    const r = criarReconhecedor();
    if (!r) { setErro('Este navegador não transcreve voz. Abra no Chrome ou no Edge.'); return; }
    // No Android o modo contínuo repete as palavras: lá, cada toque grava uma fala
    if (/android/i.test(navigator.userAgent)) r.continuous = false;
    r.onresult = (e) => mudar.current(juntarFala(antes, e.results));
    r.onerror = (e) => { if (e.error !== 'aborted') setErro(mensagemErroVoz(e.error)); };
    r.onend = () => { atual.current = null; setOuvindo(false); };
    try { r.start(); atual.current = r; setOuvindo(true); } catch { setErro(mensagemErroVoz('')); }
  };

  return { ouvindo, erro, alternar, cancelar };
}
