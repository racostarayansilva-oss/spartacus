// Campo de CEP que busca o endereço no ViaCEP assim que o CEP fica completo (8 números).
import { useRef, useState } from 'react';
import { buscarCep, cepLimpo, EnderecoCep, ErroCep, formatarCep } from '../lib/cep';

export default function CampoCep({ valor, aoMudar, aoAchar, rotulo = 'CEP' }: {
  valor: string | undefined;
  aoMudar: (cep: string) => void;
  /** Chamado com o endereço encontrado; quem usa decide o que preencher (ver aplicarCep) */
  aoAchar: (e: EnderecoCep) => void;
  rotulo?: string;
}) {
  const [s, setS] = useState<{ buscando?: boolean; erro?: string; achou?: boolean }>({});
  const ultima = useRef('');

  const mudar = (texto: string) => {
    const formatado = formatarCep(texto);
    aoMudar(formatado);
    const d = cepLimpo(formatado);
    if (d.length !== 8) { ultima.current = ''; setS({}); return; }
    if (d === ultima.current) return;
    ultima.current = d;
    setS({ buscando: true });
    buscarCep(d)
      .then((e) => { if (ultima.current !== d) return; aoAchar(e); setS({ achou: true }); })
      .catch((e) => { if (ultima.current === d) setS({ erro: e instanceof ErroCep ? e.message : 'Não foi possível consultar o CEP.' }); });
  };

  const situacao = s.buscando ? 'Buscando o endereço…' : s.erro || (s.achou ? 'Endereço preenchido. Confira e complete o número.' : 'Digite o CEP para preencher o endereço.');

  return (
    <label className="campo campo-cep">
      {rotulo}
      <input value={valor ?? ''} onChange={(e) => mudar(e.target.value)} inputMode="numeric" placeholder="00000-000" maxLength={9} autoComplete="postal-code" />
      <small className={s.erro ? 'erro-texto' : 'mudo'} aria-live="polite">{situacao}</small>
    </label>
  );
}
