import { limiteDeUsuarios, nomeDoPlano, planoValido, recursoLiberado, rotasBloqueadas, rotasForaDoPlano, temRecurso } from './planos';
import { exigirRecurso, Sessao } from '../../server/auth';

describe('planos', () => {
  it('converte os nomes antigos e usa Recruta quando não há plano', () => {
    expect(planoValido('essencial')).toBe('recruta');
    expect(planoValido('profissional')).toBe('gladiador');
    expect(planoValido('diamante')).toBe('general');
    expect(planoValido('IMPERADOR')).toBe('imperador');
    expect(planoValido(undefined)).toBe('recruta');
    expect(nomeDoPlano('general')).toBe('General');
  });

  it('cada plano inclui o anterior', () => {
    expect(temRecurso('recruta', 'monitor')).toBe(false);
    expect(temRecurso('gladiador', 'monitor')).toBe(true);
    expect(temRecurso('gladiador', 'cpf')).toBe(false);
    expect(temRecurso('general', 'cpf')).toBe(true);
    expect(temRecurso('imperador', 'financeiroCompleto')).toBe(true);
  });

  it('páginas fora do plano somem do menu junto com os módulos desligados', () => {
    expect(rotasForaDoPlano('recruta')).toEqual(expect.arrayContaining(['/emails', '/ditado', '/cpf', '/crm']));
    expect(rotasForaDoPlano('imperador')).toEqual([]);
    expect(rotasBloqueadas({ plano: 'general', modulos_desligados: ['/normas'] })).toEqual(['/normas', '/bases']);
    expect(rotasForaDoPlano('gladiador')).toEqual(expect.arrayContaining(['/gestao', '/bases']));
    expect(rotasForaDoPlano('gladiador')).not.toContain('/agentes');
    expect(rotasBloqueadas(null)).toEqual([]);
  });

  it('recurso liberado: plano, módulo e situação', () => {
    expect(recursoLiberado({ plano: 'general', situacao: 'ativo' }, 'cpf').ok).toBe(true);
    expect(recursoLiberado({ plano: 'gladiador', situacao: 'ativo' }, 'cpf')).toMatchObject({ ok: false, motivo: expect.stringContaining('General') });
    expect(recursoLiberado({ plano: 'general', situacao: 'ativo', modulos_desligados: ['/cpf'] }, 'cpf').ok).toBe(false);
    expect(recursoLiberado({ plano: 'imperador', situacao: 'suspenso' }, 'ia')).toMatchObject({ ok: false, motivo: expect.stringContaining('suspenso') });
  });

  it('limite de usuários', () => {
    expect(limiteDeUsuarios('recruta', 2)).toEqual({ atingido: false, limite: 3 });
    expect(limiteDeUsuarios('recruta', 3)).toEqual({ atingido: true, limite: 3 });
    expect(limiteDeUsuarios('imperador', 500)).toEqual({ atingido: false, limite: null });
  });

  it('a API recusa recurso fora do plano', () => {
    const s = (plano: string): Sessao => ({ id: '1', nome: 'x', papel: 'equipe', token: 't', escritorio: { plano, situacao: 'ativo' } });
    expect(() => exigirRecurso(s('recruta'), 'ia')).toThrow(/Gladiador/);
    expect(() => exigirRecurso(s('gladiador'), 'ia')).not.toThrow();
    expect(() => exigirRecurso(null, 'cpf')).not.toThrow(); // modo de testes, sem login
  });
});
