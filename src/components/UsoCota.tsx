// "12 de 100 usos de IA neste mês": quanto da cota do plano o escritório já usou.
import { useEffect, useState } from 'react';
import { api } from '../api';
import { MODO_NUVEM } from '../store';
import { NOMES_COTA, type RecursoCota, type UsoDoMes } from '../lib/planos';

/** `ocupado`: enquanto a chamada que gasta a cota está em andamento; quando termina, o número é lido de novo. */
export function UsoCota({ recurso, ocupado }: { recurso: RecursoCota; ocupado: boolean }) {
  const [uso, setUso] = useState<UsoDoMes[RecursoCota] | null>(null);
  useEffect(() => {
    if (!MODO_NUVEM || ocupado) return;
    let vivo = true;
    // Só informativo: se a leitura falhar, some da tela (o servidor confere a cota de qualquer forma)
    api<UsoDoMes | null>('uso').then((u) => { if (vivo) setUso(u?.[recurso] || null); }).catch(() => { if (vivo) setUso(null); });
    return () => { vivo = false; };
  }, [recurso, ocupado]);
  if (!uso || !uso.limite) return null;
  const atingida = uso.usado >= uso.limite;
  const f = (n: number) => n.toLocaleString('pt-BR');
  return (
    <small className={atingida ? 'etiqueta ambar' : 'mudo'} role="status">
      {f(uso.usado)} de {f(uso.limite)} {NOMES_COTA[recurso]} neste mês{atingida ? ' · cota atingida, renova no dia 1º' : ''}
    </small>
  );
}
