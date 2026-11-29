import { analisarPublicacao, intimacaoDaComunicacao, numeroPorExtenso, poloDosIntimados, sugerirDias } from './intimacoes';

const CABECALHO = 'PODER JUDICIÁRIO JUSTIÇA FEDERAL PROCESSO: 1006213-90.2026.4.01.3310 POLO ATIVO: MARIA DA SILVA POLO PASSIVO: INSTITUTO NACIONAL DO SEGURO SOCIAL - INSS. ';

describe('Motor de publicações', () => {
  it('números por extenso, com e sem acento', () => {
    expect(numeroPorExtenso('quinze')).toBe(15);
    expect(numeroPorExtenso('setenta e duas')).toBe(72);
    expect(numeroPorExtenso('cento e vinte')).toBe(120);
    expect(numeroPorExtenso('banana')).toBeNull();
  });

  it('prazo escrito para a parte autora: certeza alta', () => {
    const a = analisarPublicacao(CABECALHO + 'Intime-se a parte autora para, no prazo de 15 (quinze) dias, apresentar réplica.');
    expect(a).toMatchObject({ dias: 15, contagem: 'uteis', certeza: 'alta' });
    expect(a.trecho).toContain('prazo de 15 (quinze) dias');
  });

  it('"três" com acento não vira 15', () => {
    expect(analisarPublicacao('Manifeste-se a parte autora no prazo de 3 (três) dias.').dias).toBe(3);
    expect(analisarPublicacao('Intime-se a parte autora para, no prazo de três dias, juntar o CNIS.').dias).toBe(3);
  });

  it('só por extenso e com dias úteis/corridos escritos', () => {
    expect(analisarPublicacao('Prazo de quinze dias para a parte autora.').dias).toBe(15);
    expect(analisarPublicacao('Intime-se a parte autora, prazo de 05 (cinco) dias úteis.')).toMatchObject({ dias: 5, contagem: 'uteis' });
    expect(analisarPublicacao('Intime-se a parte autora, prazo de 10 dias corridos.')).toMatchObject({ dias: 10, contagem: 'corridos' });
  });

  it('prazo em horas vira dias corridos e avisa', () => {
    const a = analisarPublicacao('Intime-se a parte autora para comprovar o cumprimento no prazo de 72 (setenta e duas) horas.');
    expect(a).toMatchObject({ horas: 72, dias: 3, contagem: 'corridos', certeza: 'media' });
    expect(a.motivo).toContain('horas');
  });

  it('prazo do INSS não é prazo do escritório', () => {
    const a = analisarPublicacao(CABECALHO + 'Intime-se o INSS para implantar o benefício em 30 dias. Ciência à parte autora.');
    expect(a.semPrazo).toBe(true);
    expect(a.prazoDeOutro).toContain('30 dias');
  });

  it('com prazo do INSS e da parte autora no mesmo texto, escolhe o da parte autora', () => {
    const a = analisarPublicacao('Oficie-se ao INSS para cumprir em 30 (trinta) dias. Após, intime-se a parte autora para se manifestar no prazo de 10 (dez) dias.');
    expect(a.dias).toBe(10);
    expect(a.prazoDeOutro).toContain('30');
  });

  it('o cabeçalho com "INSS" no polo passivo não confunde o destinatário', () => {
    expect(analisarPublicacao(CABECALHO + 'Intimem-se as partes para se manifestarem sobre o laudo no prazo de 15 (quinze) dias.')).toMatchObject({ dias: 15, certeza: 'alta' });
  });

  it('escritório no polo passivo: prazo da parte ré é o nosso', () => {
    const texto = 'Intime-se a parte autora para emendar a inicial em 15 dias. Intime-se a parte ré para contestar no prazo de 30 dias.';
    expect(analisarPublicacao(texto, { polo: 'A' }).dias).toBe(15);
    expect(analisarPublicacao(texto, { polo: 'P' }).dias).toBe(30);
  });

  it('sentença sem prazo escrito: recurso inominado no Juizado, apelação na vara comum', () => {
    expect(analisarPublicacao('Juizado Especial Federal. Ante o exposto, JULGO PROCEDENTE o pedido.')).toMatchObject({ dias: 10, certeza: 'media' });
    expect(analisarPublicacao('Vara Federal Cível. Ante o exposto, julgo improcedente o pedido.')).toMatchObject({ dias: 15, certeza: 'media' });
  });

  it('audiência e perícia marcadas viram evento', () => {
    const a = analisarPublicacao('Designo audiência de instrução para o dia 10/12/2026, às 14h30, na sede deste Juízo.');
    expect(a.evento).toEqual({ tipo: 'audiencia', data: '2026-12-10', hora: '14:30' });
    expect(analisarPublicacao('Perícia médica agendada para 05/01/2027 às 9h.').evento).toEqual({ tipo: 'pericia', data: '2027-01-05', hora: '09:00' });
  });

  it('só ciência ou arquivamento: sem prazo', () => {
    expect(analisarPublicacao('Arquivem-se os autos.').semPrazo).toBe(true);
    expect(analisarPublicacao('Certifico o trânsito em julgado.').semPrazo).toBe(true);
  });

  it('sem nada reconhecível: 5 dias úteis (CPC 218 §3º) com certeza baixa', () => {
    expect(analisarPublicacao('Manifeste-se a parte autora sobre a petição retro.')).toMatchObject({ dias: 5, certeza: 'baixa' });
    expect(sugerirDias('Manifeste-se a parte autora sobre a petição retro.')).toBe(5);
  });

  it('intimação do DJEN guarda dias, contagem e o lado do escritório', () => {
    expect(poloDosIntimados([{ polo: 'P' }])).toBe('P');
    expect(poloDosIntimados([{ polo: 'A' }, { polo: 'P' }])).toBe('A');
    expect(poloDosIntimados([])).toBe('A');
    const i = intimacaoDaComunicacao({
      id: '9', disponibilizacao: '2026-11-27', tribunal: 'TRF1', processo: '1006213-90.2026.4.01.3310', tipo: 'Intimação',
      texto: 'Intime-se a parte ré para contestar no prazo de 30 (trinta) dias.', partes: [{ nome: 'INSS', polo: 'P' }],
    });
    expect(i).toMatchObject({ id: 'djen-9', dias: 30, contagem: 'uteis', polo: 'P', status: 'nova' });
  });
});
