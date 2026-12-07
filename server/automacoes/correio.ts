// Envio de e-mails das automações (alertas de prazo, relatório da semana, avisos de cobrança) por SMTP.
// Qualquer provedor serve (Brevo, SES, Zoho, o SMTP do próprio domínio). Sem SMTP_HOST, nada é enviado
// por e-mail: os avisos continuam no sino do sistema.
// Variáveis: SMTP_HOST, SMTP_PORTA (padrão 587), SMTP_USUARIO, SMTP_SENHA, SMTP_REMETENTE ("Spartacus <avisos@...>").
import nodemailer, { type Transporter } from 'nodemailer';
import { env } from '../http.js';

export const correioConfigurado = () => !!(env('SMTP_HOST') && env('SMTP_REMETENTE'));

let transporte: Transporter | null = null;
function obterTransporte(): Transporter {
  if (transporte) return transporte;
  const porta = Number(env('SMTP_PORTA')) || 587;
  transporte = nodemailer.createTransport({
    host: env('SMTP_HOST'),
    port: porta,
    secure: porta === 465,
    auth: env('SMTP_USUARIO') ? { user: env('SMTP_USUARIO'), pass: env('SMTP_SENHA') } : undefined,
  });
  return transporte;
}

export interface Mensagem { para: string[]; assunto: string; texto: string; html?: string; nomeRemetente?: string }

/** Envia; devolve false quando o SMTP não está configurado ou não há destinatário. */
export async function enviarEmail(m: Mensagem): Promise<boolean> {
  const para = [...new Set(m.para.map((e) => e.trim().toLowerCase()).filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)))];
  if (!correioConfigurado() || !para.length) return false;
  const remetente = env('SMTP_REMETENTE');
  // O nome do escritório aparece como remetente; o endereço é sempre o da plataforma (SPF/DKIM)
  const endereco = remetente.match(/<([^>]+)>/)?.[1] || remetente;
  const from = m.nomeRemetente ? { name: m.nomeRemetente.replace(/["<>]/g, '').slice(0, 80), address: endereco } : remetente;
  await obterTransporte().sendMail({ from, to: para, subject: m.assunto.slice(0, 200), text: m.texto, html: m.html });
  return true;
}
