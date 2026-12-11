// Regressões dos bugs corrigidos na revisão de dezembro/2026
import { describe, expect, it } from 'vitest';
import { somarAnos } from './datas';
import { analiseIdade } from './dossie';
import { analisarPublicacao } from './intimacoes';
import { compromissoDoEmailInss, lerEmailInss, oportunidades } from './automacoes';

describe('correções', () => {
  it('29/02: idade completa em 01/03; janelas continuam em 28/02', () => {
    expect(somarAnos('2024-02-29', 1)).toBe('2025-02-28');
    expect(somarAnos('2024-02-29', 1, 'depois')).toBe('2025-03-01');
    const a = analiseIdade({ nascimento: '1964-02-29', sexo: 'F', beneficio: 'aposentadoria_urbana' } as any, '2026-02-28')!;
    expect(a.situacao).not.toBe('atingiu');
  });

  it('e-mail do INSS recebido às 22h30 de Brasília conta do próprio dia', () => {
    const l = lerEmailInss({ de: 'Meu INSS <naoresponda@inss.gov.br>', assunto: 'Seu requerimento possui exigência', texto: 'Protocolo 123456789. Cumpra a exigência pelo Meu INSS.' });
    // 2026-03-09 22:30 em Brasília = 2026-03-10 01:30 UTC
    const c = compromissoDoEmailInss({ id: 'e1', recebidoEm: '2026-03-10T01:30:00Z', clienteId: 'c1' }, l, { responsavelId: 'u1', hoje: '2026-03-10' })!;
    expect(c.data).toBe('2026-04-08');
  });

  it('intimação dirigida ao INSS não vira prazo do escritório', () => {
    const r = analisarPublicacao('Intime-se o INSS para implantar o benefício da parte autora no prazo de 30 dias.');
    expect(r.certeza === 'alta' && r.dias === 30).toBe(false);
    // e a da parte autora continua sendo nossa
    expect(analisarPublicacao('Intime-se a parte autora para se manifestar sobre o laudo do perito no prazo de 15 dias.').dias).toBe(15);
  });

  it('aposentadoria híbrida segue a idade urbana', () => {
    const r = oportunidades([{ id: 'c', nome: 'Ana', nascimento: '1971-03-01', sexo: 'F', beneficio: 'aposentadoria_hibrida' } as any], new Set(), '2026-03-10');
    expect(r.some((o) => o.motivo.startsWith('55 anos'))).toBe(false);
  });
});
