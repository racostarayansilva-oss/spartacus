// Bases governamentais (Versão Prime): atalhos para os portais oficiais que a equipe consulta todo dia.
// Só links: cada consulta é feita no portal do governo, com o login de quem consulta. Nada é raspado ou guardado.

export type GrupoBase = 'Previdência e assistência' | 'Cadastro e documentos' | 'Rural e agricultura familiar' | 'Justiça' | 'Transparência';

export interface BaseGov {
  id: string; nome: string; url: string; grupo: GrupoBase;
  /** Para que serve no escritório */
  uso: string;
  /** Pede login gov.br */
  govbr?: boolean;
}

export const GRUPOS_BASES: GrupoBase[] = ['Previdência e assistência', 'Rural e agricultura familiar', 'Cadastro e documentos', 'Transparência', 'Justiça'];

export const BASES: BaseGov[] = [
  { id: 'meuinss', nome: 'Meu INSS', url: 'https://meu.inss.gov.br/', grupo: 'Previdência e assistência', govbr: true, uso: 'Extrato do CNIS (vida contributiva), carta de concessão, andamento de requerimento e agendamento de perícia.' },
  { id: 'cadunico', nome: 'Consulta Cidadão — CadÚnico', url: 'https://cadunico.dataprev.gov.br/', grupo: 'Previdência e assistência', uso: 'Confere se a família está no CadÚnico e a data da última atualização (exigência do BPC/LOAS).' },
  { id: 'transp-beneficios', nome: 'Benefícios ao cidadão — Portal da Transparência', url: 'https://portaldatransparencia.gov.br/beneficios', grupo: 'Transparência', uso: 'Bolsa Família, BPC, seguro-defeso e Garantia-Safra pagos à pessoa: ajuda a provar renda e qualidade de segurado especial.' },
  { id: 'transp', nome: 'Portal da Transparência', url: 'https://portaldatransparencia.gov.br/', grupo: 'Transparência', uso: 'Servidores, vínculos com o governo federal, sanções e despesas públicas.' },
  { id: 'caf', nome: 'CAF — Cadastro Nacional da Agricultura Familiar', url: 'https://caf.mda.gov.br/', grupo: 'Rural e agricultura familiar', uso: 'Substituto da DAP: comprova a condição de agricultor familiar (aposentadoria rural, salário-maternidade rural).' },
  { id: 'car', nome: 'CAR — Cadastro Ambiental Rural', url: 'https://www.car.gov.br/', grupo: 'Rural e agricultura familiar', uso: 'Localização e área do imóvel rural declarado pelo cliente.' },
  { id: 'sigef', nome: 'SIGEF — INCRA', url: 'https://sigef.incra.gov.br/', grupo: 'Rural e agricultura familiar', uso: 'Parcelas certificadas de imóveis rurais (prova de posse e atividade rural).' },
  { id: 'cpf', nome: 'Situação cadastral do CPF — Receita Federal', url: 'https://servicos.receita.fazenda.gov.br/servicos/cpf/consultasituacao/consultapublica.asp', grupo: 'Cadastro e documentos', uso: 'Confere se o CPF está regular e o nome exato (pede a data de nascimento).' },
  { id: 'cnpj', nome: 'Comprovante de CNPJ — Receita Federal', url: 'https://solucoes.receita.fazenda.gov.br/servicos/cnpjreva/cnpjreva_solicitacao.asp', grupo: 'Cadastro e documentos', uso: 'Dados do empregador (vínculo na CTPS, ação trabalhista, réu em ação cível).' },
  { id: 'ctps', nome: 'Carteira de Trabalho Digital', url: 'https://servicos.mte.gov.br/', grupo: 'Cadastro e documentos', govbr: true, uso: 'Vínculos de emprego e salários informados pelo empregador.' },
  { id: 'tse', nome: 'Autoatendimento eleitoral — TSE', url: 'https://www.tse.jus.br/servicos-eleitorais/autoatendimento-eleitoral', grupo: 'Cadastro e documentos', uso: 'Certidão de quitação eleitoral e local de votação (endereço declarado).' },
  { id: 'djen', nome: 'Comunica PJe — DJEN', url: 'https://comunica.pje.jus.br/', grupo: 'Justiça', uso: 'Publicações e intimações por OAB, nome da parte ou número do processo.' },
  { id: 'bnmp', nome: 'BNMP — Banco Nacional de Medidas Penais e Prisões', url: 'https://portalbnmp.cnj.jus.br/', grupo: 'Justiça', uso: 'Mandados de prisão em aberto (área criminal).' },
  { id: 'antecedentes', nome: 'Certidão de antecedentes criminais — Polícia Federal', url: 'https://servicos.pf.gov.br/epol-sinic-publico/', grupo: 'Justiça', uso: 'Certidão para a defesa criminal e para concursos, posse e porte.' },
];
