// Segredos guardados no banco (senhas do Diretório de senhas, token do CRM): cifrados com AES-256-GCM.
// A chave mestra fica só no servidor, em SPARTACUS_CHAVE_SEGREDOS (gere com: openssl rand -base64 32).
// Sem ela, o servidor não aceita guardar segredo (falha com mensagem clara) e não abre os já cifrados.
//
// Formato: "spc1:iv:tag:dados" (base64), com AAD "spartacus:<contexto>". O contexto amarra o valor cifrado ao lugar
// de onde ele veio (escritório + registro): copiar o valor de um escritório para outro, ou de uma senha para outra,
// não abre nada.
//
// Troca da chave mestra: ponha a nova em SPARTACUS_CHAVE_SEGREDOS e a anterior em SPARTACUS_CHAVE_SEGREDOS_ANTIGA.
// O servidor lê com as duas e avisa (precisaRegravar) quando o valor abriu com a antiga, para quem chamou regravar
// com a nova. Depois que tudo foi regravado, tire a antiga.
//
// Adaptado do Rito (api/src/segredos.js), licença MIT:
// Copyright (c) 2026 Matheus Bueno Mongarde e contribuidores do Rito.
import crypto from 'node:crypto';
import { ErroApi, env } from './http.js';
import { estaCifrado } from '../src/lib/senhaCifrada.js';

const PREFIXO = 'spc1';
const derivar = (s: string) => (s.length >= 32 ? crypto.createHash('sha256').update(s).digest() : null);
const mestra = () => derivar(env('SPARTACUS_CHAVE_SEGREDOS'));
const antiga = () => derivar(env('SPARTACUS_CHAVE_SEGREDOS_ANTIGA'));

export const podeGuardarSegredos = () => !!mestra();

/** Contextos usados (o mesmo contexto ao cifrar e ao decifrar). */
export const CONTEXTO = {
  senha: (escritorioId: string, senhaId: string) => `senha:${escritorioId}:${senhaId}`,
  crm: (escritorioId: string) => `crm:${escritorioId}`,
};

const aad = (contexto: string) => Buffer.from(`spartacus:${contexto}`, 'utf8');

export { estaCifrado };

export function cifrar(texto: string, contexto: string): string {
  const k = mestra();
  if (!k) throw new ErroApi(503, 'Para guardar senhas e tokens, defina SPARTACUS_CHAVE_SEGREDOS (32+ caracteres) nas variáveis do servidor. Gere com: openssl rand -base64 32');
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  c.setAAD(aad(contexto));
  const dados = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return `${PREFIXO}:${iv.toString('base64')}:${c.getAuthTag().toString('base64')}:${dados.toString('base64')}`;
}

export interface Aberto { texto: string; precisaRegravar: boolean }

/**
 * Abre o valor guardado. Texto puro antigo (de antes da cifragem) volta como está, com precisaRegravar = true.
 * Valor cifrado que não abre (chave trocada sem a antiga, valor copiado de outro registro, dado corrompido) dá erro:
 * nunca devolve lixo nem o valor cifrado no lugar da senha.
 */
export function decifrar(guardado: string, contexto: string): Aberto {
  if (!estaCifrado(guardado)) return { texto: guardado, precisaRegravar: true };
  const [, iv, tag, dados] = guardado.split(':');
  const chaves = [mestra(), antiga()];
  if (!chaves[0] && !chaves[1]) throw new ErroApi(503, 'SPARTACUS_CHAVE_SEGREDOS não está definida no servidor: não dá para abrir as senhas guardadas.');
  for (let i = 0; i < chaves.length; i++) {
    const k = chaves[i];
    if (!k) continue;
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(iv, 'base64'), { authTagLength: 16 });
      d.setAAD(aad(contexto));
      d.setAuthTag(Buffer.from(tag, 'base64'));
      const texto = Buffer.concat([d.update(Buffer.from(dados, 'base64')), d.final()]).toString('utf8');
      return { texto, precisaRegravar: i > 0 };
    } catch { /* tenta a próxima chave */ }
  }
  // Nunca registra o valor, só o contexto
  console.error(`[segredos] valor ilegível (${contexto.split(':')[0]}): chave trocada sem SPARTACUS_CHAVE_SEGREDOS_ANTIGA, valor copiado de outro registro ou dado corrompido`);
  throw new ErroApi(500, 'Não foi possível abrir este segredo com a chave do servidor. Cadastre-o de novo.');
}
