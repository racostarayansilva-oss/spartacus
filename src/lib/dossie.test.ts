import type { Banco, Cliente } from '../store';
import { analiseIdade, documentosPadrao, dossieHtml, dossieTexto, ehOpcional, obrigatorios, pendentes, tempoAte, trocarBeneficio } from './dossie';

const banco = { corretores: [{ id: 'k1', nome: 'P. Lucas', telefone: '', regioes: [] }] } as unknown as Banco;
const cliente: Cliente = {
  id: 'c1', nome: 'Albertino Silva Conceição', cpf: '52998224725', telefone: '', origem: 'corretor', corretorId: 'k1', criadoEm: '2026-04-15',
  nascimento: '1967-05-30', sexo: 'M', beneficio: 'aposentadoria_rural', cidade: 'Ipixuna', uf: 'PA',
  documentos: [
    { id: 'd1', nome: 'CNIS atualizado', entregue: false },
    { id: 'd2', nome: 'RG e CPF', entregue: true },
  ],
  anotacoes: [{ id: 'a1', data: '2026-04-20', usuarioId: 'u', texto: 'Cliente vai trazer a CTPS.' }],
};

describe('Dossiê do cliente', () => {
  it('aposentadoria rural de homem com 58 anos: ainda não tem idade e diz quando completa', () => {
    const a = analiseIdade(cliente, '2026-04-15')!;
    expect(a.situacao).toBe('falta');
    expect(a.idade).toBe(58);
    expect(a.completaEm).toBe('2027-05-30');
    expect(a.texto).toContain('Possui somente 58 anos');
    expect(a.texto).toContain('faltam 1 ano e 1 mês');
  });

  it('idade atingida, sem sexo e benefício sem idade mínima', () => {
    expect(analiseIdade({ ...cliente, sexo: 'F' }, '2026-04-15')!.situacao).toBe('atingiu'); // mulher rural: 55
    expect(analiseIdade({ ...cliente, sexo: undefined }, '2026-04-15')!.situacao).toBe('sem-sexo');
    expect(analiseIdade({ ...cliente, beneficio: 'maternidade' }, '2026-04-15')!.situacao).toBe('sem-requisito');
    expect(analiseIdade({ ...cliente, nascimento: undefined }, '2026-04-15')).toBeNull();
  });

  it('tempo até uma data', () => {
    expect(tempoAte('2026-04-15', '2026-05-01')).toBe('16 dias');
    expect(tempoAte('2026-01-31', '2026-04-30')).toBe('3 meses'); // fim de mês conta como mês cheio
    expect(tempoAte('2026-01-31', '2026-04-29')).toBe('2 meses');
    expect(tempoAte('2025-03-10', '2027-03-10')).toBe('2 anos');
  });

  it('lista padrão de documentos por benefício', () => {
    let n = 0;
    const docs = documentosPadrao('aposentadoria_rural', () => `x${++n}`);
    expect(docs.map((d) => d.nome)).toContain('Documentos que comprovem atividade rural');
    expect(docs.every((d) => !d.entregue)).toBe(true);
    expect(documentosPadrao(undefined, () => 'x')).toEqual([]);
    expect(pendentes(cliente).map((d) => d.nome)).toEqual(['CNIS atualizado']);
  });

  it('opcionais ("se tiver", "se rural"…) não contam como faltando', () => {
    let n = 0;
    const docs = documentosPadrao('aposentadoria_rural', () => `x${++n}`);
    const obrigatoriosRural = docs.filter((d) => !ehOpcional(d)).map((d) => d.nome);
    expect(obrigatoriosRural).not.toContain('Laudos médicos (se tiver)');
    expect(obrigatoriosRural).toContain('Autodeclaração do segurado especial (rural)');
    // Tudo o que é obrigatório entregue = completo, mesmo com os opcionais em aberto
    const c = { documentos: docs.map((d) => ({ ...d, entregue: !ehOpcional(d) })) };
    expect(pendentes(c)).toEqual([]);
    expect(obrigatorios(c).length).toBe(obrigatoriosRural.length);
    // Vale também para documento adicionado à mão
    expect(pendentes({ documentos: [{ id: 'm', nome: 'Termo de curatela (se houver)', entregue: false }] })).toEqual([]);
  });

  it('listas completadas: híbrida, maternidade rural e pensão', () => {
    const nomes = (b: Parameters<typeof documentosPadrao>[0]) => documentosPadrao(b, () => 'x').map((d) => d.nome);
    expect(nomes('aposentadoria_hibrida')).toContain('Autodeclaração do segurado especial (rural)');
    expect(nomes('maternidade')).toContain('Autodeclaração do segurado especial (se rural)');
    expect(nomes('pensao')).toEqual(expect.arrayContaining(['Comprovante de residência', 'Certidão de nascimento dos filhos dependentes (se houver)']));
    expect(nomes('incapacidade')).toContain('Carta de indeferimento do INSS (se for ação judicial)');
  });

  it('trocar o benefício troca a lista sem perder o que já foi entregue', () => {
    let n = 0;
    const id = () => `n${++n}`;
    const atuais = [
      { id: 'a1', nome: 'RG e CPF', entregue: true },                                   // nas duas listas, entregue
      { id: 'a2', nome: 'Documentos que comprovem atividade rural', entregue: false },  // só da rural, não entregue: sai
      { id: 'a3', nome: 'Carteira de Trabalho (todas as páginas com anotação)', entregue: true }, // só da rural, entregue: fica
      { id: 'a4', nome: 'Foto do imóvel', entregue: false },                             // adicionado à mão: fica
    ];
    const nova = trocarBeneficio(atuais, 'aposentadoria_rural', 'bpc_idoso', id);
    const porNome = new Map(nova.map((d) => [d.nome, d]));
    expect(porNome.get('RG e CPF')).toMatchObject({ id: 'a1', entregue: true });
    expect(porNome.has('CadÚnico atualizado')).toBe(true);
    expect(porNome.has('Documentos que comprovem atividade rural')).toBe(false);
    expect(porNome.get('Carteira de Trabalho (todas as páginas com anotação)')?.entregue).toBe(true);
    expect(porNome.has('Foto do imóvel')).toBe(true);
    expect(new Set(nova.map((d) => d.nome)).size).toBe(nova.length); // sem repetidos
  });

  it('texto no formato do dossiê manual', () => {
    const t = dossieTexto(banco, cliente, '2026-04-15');
    expect(t.split('\n').slice(0, 6)).toEqual([
      'NOME: ALBERTINO SILVA CONCEIÇÃO',
      'CPF: 529.982.247-25',
      'APOSENTADORIA POR IDADE RURAL',
      'CIDADE: IPIXUNA - PA',
      'CORRETOR: P. LUCAS',
      'DATA DE NASCIMENTO: 30/05/1967',
    ]);
    expect(t).toContain('(15/04/2026) OBS: POSSUI SOMENTE 58 ANOS');
    expect(t).toContain('(20/04/2026) OBS: Cliente vai trazer a CTPS.');
    expect(t).toContain('DOCUMENTOS QUE ESTÃO FALTANDO:\nCNIS atualizado;');
    expect(t).not.toContain('RG e CPF;');
  });

  it('HTML do dossiê escapa o que vem do cadastro', () => {
    const html = dossieHtml(banco, { ...cliente, nome: '<script>x</script>' }, '2026-04-15');
    expect(html).not.toContain('<script>x');
    expect(html).toContain('FALTANDO');
  });
});
