// Diretório de senhas na nuvem: a senha de cada acesso (gov.br, Meu INSS, PJe…) fica cifrada no banco
// (server/segredos.ts), amarrada ao escritório e ao registro. O navegador nunca recebe a chave: manda a senha para
// cifrar antes de salvar e pede para revelar quando a pessoa clica em "mostrar" ou "copiar".
//
// Revelar lê o registro do banco com o login da própria pessoa: as regras do banco (tabela "senhas": só
// administrador, só o próprio escritório) decidem se ela pode ver. O servidor não abre valor mandado pela tela.
import { ErroApi } from './http.js';
import { Sessao, supabaseRest } from './auth.js';
import { CONTEXTO, cifrar, decifrar, estaCifrado, podeGuardarSegredos } from './segredos.js';

const ID = /^[\w-]{1,64}$/;

function escritorioDa(sessao: Sessao | null): string {
  if (!sessao?.escritorioId) throw new ErroApi(400, 'A cifragem de senhas só funciona com login na nuvem.');
  return sessao.escritorioId;
}

function idValido(v: unknown): string {
  const id = String(v ?? '');
  if (!ID.test(id)) throw new ErroApi(400, 'Identificador da senha inválido.');
  return id;
}

/** Cifra a senha que a tela vai salvar no registro `id`. */
export function cifrarSenha(sessao: Sessao | null, corpo: any): { senha: string } {
  const eid = escritorioDa(sessao);
  const id = idValido(corpo?.id);
  const senha = String(corpo?.senha ?? '');
  if (!senha) throw new ErroApi(400, 'Senha vazia.');
  if (senha.length > 2000) throw new ErroApi(400, 'Senha longa demais.');
  if (estaCifrado(senha)) throw new ErroApi(400, 'Esta senha já está cifrada.');
  return { senha: cifrar(senha, CONTEXTO.senha(eid, id)) };
}

/**
 * Abre a senha do registro `id`. Se ela ainda estava em texto puro (ou cifrada com a chave antiga), devolve também
 * `regravar`: o valor cifrado com a chave atual, para a tela salvar no lugar.
 */
export async function revelarSenha(sessao: Sessao | null, corpo: any): Promise<{ senha: string; regravar?: string }> {
  const eid = escritorioDa(sessao);
  const id = idValido(corpo?.id);
  const linha = (await supabaseRest(sessao!, `senhas?select=dados&id=eq.${encodeURIComponent(id)}`))?.[0];
  if (!linha) throw new ErroApi(404, 'Senha não encontrada.');
  const guardada = linha.dados?.senha;
  if (typeof guardada !== 'string' || !guardada) return { senha: '' };
  const aberto = decifrar(guardada, CONTEXTO.senha(eid, id));
  const regravar = aberto.precisaRegravar && podeGuardarSegredos() ? cifrar(aberto.texto, CONTEXTO.senha(eid, id)) : undefined;
  return { senha: aberto.texto, ...(regravar ? { regravar } : {}) };
}
