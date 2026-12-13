import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cnpjValido } from './cpf';
import { EMPRESA } from './empresa';

describe('empresa dona do Spartacus', () => {
  it('CNPJ válido e o mesmo nos dados para o Google (index.html)', () => {
    expect(cnpjValido(EMPRESA.cnpj)).toBe(true);
    const html = readFileSync('index.html', 'utf8');
    const dados = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)![1]);
    expect(dados.publisher).toMatchObject({ taxID: EMPRESA.cnpj, legalName: EMPRESA.razaoSocial });
  });
});
