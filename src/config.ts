// Endereço e chave pública do Supabase. Na Vercel vêm do build (VITE_*); no servidor próprio (VPS)
// vêm de /config.js, gerado pelo servidor na hora a partir das variáveis de ambiente.
const rt = ((globalThis as any).SPARTACUS_CONFIG || {}) as {
  supabaseUrl?: string; supabaseAnonKey?: string; dominioPlataforma?: string; dominioEmails?: string;
};

export const SUPABASE_URL: string = rt.supabaseUrl || import.meta.env.VITE_SUPABASE_URL || '';
export const SUPABASE_ANON_KEY: string = rt.supabaseAnonKey || import.meta.env.VITE_SUPABASE_ANON_KEY || '';
/** Domínio da plataforma (ex.: spartacusadv.com.br). Os escritórios ficam em slug.spartacusadv.com.br ou no domínio próprio. */
export const DOMINIO_PLATAFORMA: string = rt.dominioPlataforma || import.meta.env.VITE_DOMINIO_PLATAFORMA || '';
/** Domínio dos e-mails dos clientes, comum a todos os escritórios (ex.: clientes.spartacusadv.com.br). Vazio = cada escritório usa o próprio. */
export const DOMINIO_EMAILS: string = (rt.dominioEmails || import.meta.env.VITE_DOMINIO_EMAILS || '').trim().toLowerCase();
