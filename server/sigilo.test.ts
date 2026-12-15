import { afterEach, vi } from 'vitest';
import { novoMapa, ocultar, protegerChamada, revelar } from './sigilo';
import { resumirFala } from './integracoes/deepseek';
import { resumirProcesso } from './integracoes/gemini';

// Dados FICTÍCIOS (CPF/CNPJ de exemplo com dígito verificador válido)
const TEXTO = 'Cliente Maria Exemplo, CPF 529.982.247-25 (também 52998224725), CNPJ 11.222.333/0001-81, e-mail maria@exemplo.test, '
  + 'tel (11) 98765-4321 e +5511987654321, CEP 01310-100, OAB/SP 123.456, RG nº 12.345.678-9, agência 1234 conta 56789-0, '
  + 'cartão 4111 1111 1111 1111, Pix 123e4567-e89b-12d3-a456-426614174000. '
  + 'Processo 0000832-35.2018.4.01.3202, valor R$ 15.000,00 em 04/12/2026, art. 523 do CPC. Número 12345678901 não é CPF.';

afterEach(() => { vi.unstubAllGlobals(); delete process.env.DEEPSEEK_API_KEY; delete process.env.GEMINI_API_KEY; });

describe('Sigilo antes da IA', () => {
  it('documentos, contatos e contas viram marcadores; processo, valores, datas e artigos ficam', () => {
    const mapa = novoMapa();
    const o = ocultar(TEXTO, mapa, { nomes: ['Maria Exemplo'] });
    for (const dado of ['529.982.247-25', '52998224725', '11.222.333', 'maria@exemplo.test', '98765-4321', '+5511987654321', '01310-100',
      '123.456', '12.345.678-9', '56789-0', '4111 1111', '123e4567', 'Maria Exemplo']) {
      expect(o, `não pode sair: ${dado}`).not.toContain(dado);
    }
    for (const fica of ['0000832-35.2018.4.01.3202', 'R$ 15.000,00', '04/12/2026', 'art. 523', '12345678901']) expect(o).toContain(fica);
    // o mesmo CPF (com e sem pontuação) vira o mesmo marcador
    expect(o.match(/\[CPF_1\]/g)).toHaveLength(2);
    expect(o).not.toContain('[CPF_2]');
    const resp = 'O cliente [NOME_1] (CPF_1) mora no CEP [CEP_1]; contato [EMAIL_1]. Marcador inexistente [CPF_9] fica.';
    expect(revelar(resp, mapa)).toBe('O cliente Maria Exemplo (529.982.247-25) mora no CEP 01310-100; contato maria@exemplo.test. Marcador inexistente [CPF_9] fica.');
  });

  it('protegerChamada só acrescenta o aviso quando algo foi ocultado', () => {
    expect(protegerChamada('Instruções', ['sem dado pessoal']).instrucoes).toBe('Instruções');
    const p = protegerChamada('Instruções', ['CPF 529.982.247-25']);
    expect(p.instrucoes).toMatch(/marcadores/);
    expect(p.textos[0]).toBe('CPF [CPF_1]');
  });

  it('DeepSeek não recebe o CPF e a resposta volta com ele', async () => {
    process.env.DEEPSEEK_API_KEY = 'sk-teste';
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      const corpo = String(init.body);
      expect(corpo).not.toContain('529.982.247-25');
      expect(corpo).not.toContain('98765-4321');
      return new Response(JSON.stringify({ model: 'deepseek-chat', choices: [{ message: { content: JSON.stringify({ resumo: 'Cliente de CPF [CPF_1] ligou do [TELEFONE_1].', pontos: [] }) } }] }));
    });
    vi.stubGlobal('fetch', f);
    const r = await resumirFala('O cliente do CPF 529.982.247-25 ligou do (11) 98765-4321 pedindo o andamento.');
    expect(r.texto).toBe('Cliente de CPF 529.982.247-25 ligou do (11) 98765-4321.');
    expect(f).toHaveBeenCalledOnce();
  });

  it('Gemini não recebe o e-mail do cliente', async () => {
    process.env.GEMINI_API_KEY = 'AIza-teste';
    const f = vi.fn(async (_u: string, init: RequestInit) => {
      expect(String(init.body)).not.toContain('maria@exemplo.test');
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify({ resumo: 'Contato: [EMAIL_1].', pontos: [] }) }] } }] }));
    });
    vi.stubGlobal('fetch', f);
    const r = await resumirProcesso({ numero: '0000832-35.2018.4.01.3202', obs: 'e-mail maria@exemplo.test' });
    expect(r.texto).toBe('Contato: maria@exemplo.test.');
  });
});
