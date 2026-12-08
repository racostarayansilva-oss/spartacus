// Endereço pelo CEP (ViaCEP, gratuito, sem chave). Chamado direto do navegador.
// https://viacep.com.br — devolve { erro: true } para CEP com formato certo que não existe.

export interface EnderecoCep { cep: string; endereco: string; bairro: string; cidade: string; uf: string }

/** "65900-000" → "65900000"; só vale com 8 dígitos. */
export const cepLimpo = (v: string) => String(v || '').replace(/\D/g, '');

/** "65900000" → "65900-000" (enquanto digita, formata só o que já tem). */
export function formatarCep(v: string): string {
  const d = cepLimpo(v).slice(0, 8);
  return d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d;
}

export class ErroCep extends Error {}

/** Consulta o ViaCEP. Erros com texto pronto para mostrar na tela. */
export async function buscarCep(valor: string, f: typeof fetch = fetch): Promise<EnderecoCep> {
  const cep = cepLimpo(valor);
  if (cep.length !== 8) throw new ErroCep('O CEP tem 8 números.');
  let r: Response;
  try {
    r = await f(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(8000) });
  } catch {
    throw new ErroCep('Não foi possível consultar o CEP agora. Preencha o endereço à mão.');
  }
  const d: any = await r.json().catch(() => null);
  if (!r.ok || !d || d.erro) throw new ErroCep('CEP não encontrado. Confira os números.');
  return {
    cep: formatarCep(cep),
    endereco: [d.logradouro, d.complemento].filter(Boolean).join(', ').trim(),
    bairro: String(d.bairro || '').trim(),
    cidade: String(d.localidade || '').trim(),
    uf: String(d.uf || '').trim().toUpperCase(),
  };
}

/**
 * Junta o que veio do CEP com o que já está no formulário. Cidade e UF sempre vêm do CEP.
 * Rua e bairro só são trocados quando o CEP traz esses dados: o CEP geral de uma cidade pequena
 * vem sem rua, e aí fica o que a pessoa já digitou.
 */
export function aplicarCep<T extends { endereco?: string; bairro?: string; cidade?: string; uf?: string; cep?: string }>(atual: T, e: EnderecoCep): T {
  return {
    ...atual,
    cep: e.cep,
    endereco: e.endereco || atual.endereco,
    bairro: e.bairro || atual.bairro,
    cidade: e.cidade || atual.cidade,
    uf: e.uf || atual.uf,
  };
}
