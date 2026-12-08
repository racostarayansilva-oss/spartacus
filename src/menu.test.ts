import { describe, expect, it } from 'vitest';
import { menuVisivel, rotaLiberada } from './menu';

describe('menu', () => {
  it('Audiências, Perícias e Fluxos seguem o módulo Atividades', () => {
    const rotas = (d: string[]) => menuVisivel(d, true).map(([r]) => r);
    expect(rotas([])).toEqual(expect.arrayContaining(['/tarefas', '/audiencias', '/pericias', '/fluxos']));
    expect(rotas(['/tarefas'])).not.toEqual(expect.arrayContaining(['/audiencias']));
    expect(rotas(['/tarefas']).some((r) => ['/audiencias', '/pericias', '/fluxos'].includes(r))).toBe(false);
    expect(rotaLiberada('/pericias', ['/tarefas'])).toBe(false);
    expect(rotaLiberada('/pericias', [])).toBe(true);
    // Desligar só Fluxos não desliga Atividades
    expect(rotaLiberada('/tarefas', ['/fluxos'])).toBe(true);
  });
});
