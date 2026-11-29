import { afterEach, describe, expect, it } from 'vitest';
import { ehSitePublico, robots, sitemap } from './seo.js';

afterEach(() => { delete process.env.DOMINIO_PLATAFORMA; });

describe('Google (robots.txt e sitemap)', () => {
  it('só o domínio principal e o www são site público', () => {
    process.env.DOMINIO_PLATAFORMA = 'spartacusadv.com.br';
    expect(ehSitePublico('spartacusadv.com.br')).toBe(true);
    expect(ehSitePublico('WWW.spartacusadv.com.br:443')).toBe(true);
    expect(ehSitePublico('app.spartacusadv.com.br')).toBe(false);
    expect(ehSitePublico('silva.spartacusadv.com.br')).toBe(false);
    expect(ehSitePublico('sistema.silvaadv.com.br')).toBe(false);
  });

  it('robots libera o site público (sem a API) e bloqueia o resto', () => {
    const pub = robots(true, 'spartacusadv.com.br');
    expect(pub).toContain('Allow: /');
    expect(pub).toContain('Disallow: /api/');
    expect(pub).toContain('Sitemap: https://spartacusadv.com.br/sitemap.xml');
    expect(robots(false, 'spartacusadv.com.br')).toBe('User-agent: *\nDisallow: /\n');
  });

  it('sitemap com a página inicial, termos e privacidade', () => {
    const xml = sitemap('spartacusadv.com.br');
    expect(xml).toContain('<loc>https://spartacusadv.com.br/</loc>');
    expect(xml).toContain('<loc>https://spartacusadv.com.br/termos</loc>');
    expect(xml).toContain('<loc>https://spartacusadv.com.br/privacidade</loc>');
  });
});
