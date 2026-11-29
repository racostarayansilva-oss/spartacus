// Google: só o site público (domínio principal) é indexado; app., escritórios e domínios próprios ficam fora.
import { env } from './http.js';

/** Só o site público (domínio principal) aparece no Google; app., escritórios e domínios próprios ficam fora. */
export function ehSitePublico(host: string): boolean {
  const base = (env('DOMINIO_PLATAFORMA') || '').toLowerCase();
  const h = host.toLowerCase().replace(/:\d+$/, '');
  return !!base && (h === base || h === `www.${base}`);
}

const PAGINAS_PUBLICAS = ['/', '/contratar', '/termos', '/privacidade'];

export function robots(publico: boolean, base: string): string {
  return publico
    ? ['User-agent: *', 'Allow: /', 'Disallow: /api/', 'Disallow: /entrar', '', `Sitemap: https://${base}/sitemap.xml`, ''].join('\n')
    : ['User-agent: *', 'Disallow: /', ''].join('\n');
}

export function sitemap(base: string): string {
  const hoje = new Date().toISOString().slice(0, 10);
  const urls = PAGINAS_PUBLICAS.map((p) =>
    `  <url><loc>https://${base}${p}</loc><lastmod>${hoje}</lastmod><changefreq>${p === '/' ? 'weekly' : 'yearly'}</changefreq><priority>${p === '/' ? '1.0' : '0.3'}</priority></url>`);
  return ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', ''].join('\n');
}
