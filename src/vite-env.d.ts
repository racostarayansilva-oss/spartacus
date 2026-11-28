/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_DOMINIO_PLATAFORMA?: string;
  readonly VITE_DOMINIO_EMAILS?: string;
}
