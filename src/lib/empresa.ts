// Dados da empresa dona do Spartacus, usados nos Termos de Uso, na Política de Privacidade e no Google.
// PREENCHA antes de vender: enquanto um campo estiver vazio, as páginas mostram "[preencher]".
export const EMPRESA = {
  produto: 'Spartacus',
  razaoSocial: 'Saint Germain Comunicação & Serviços Ltda',
  cnpj: '30.952.276/0001-30',
  endereco: 'Av. Coronel Colares Moreira, 07, Sala 604, Edif. Vinicius de Morais, Calhau, São Luís/MA, CEP 65071-322',
  /** E-mail de contato comercial e de suporte */
  emailContato: '',
  /** Encarregado pelo tratamento de dados pessoais (DPO, LGPD art. 41) */
  encarregado: '',
  emailEncarregado: '',
  /** Foro de eleição dos Termos (cidade/UF) */
  foro: 'São Luís/MA',
  /** Dias de atraso no pagamento antes de suspender o acesso */
  diasTolerancia: 10,
  /** Data da versão em vigor dos documentos (AAAA-MM-DD) */
  versao: '2026-12-13',
  site: 'https://spartacusadv.com.br',
};

export const ou = (v: string | number) => (String(v ?? '').trim() ? String(v) : '[preencher]');
