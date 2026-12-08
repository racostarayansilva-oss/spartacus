// Menu do app, em seções. As rotas aqui também são os "módulos" que a plataforma liga ou desliga por escritório.

/** [rota, rótulo, ícone, seção] */
export type ItemMenu = [string, string, string, Secao];
export type Secao = 'inicio' | 'atendimento' | 'juridico' | 'gestao' | 'sistema';

export const SECOES: Record<Secao, string> = {
  inicio: '',
  atendimento: 'Atendimento',
  juridico: 'Jurídico',
  gestao: 'Gestão',
  sistema: 'Escritório',
};

export const MENU: ItemMenu[] = [
  ['/', 'Área de trabalho', 'inicio', 'inicio'],
  ['/clientes', 'Clientes', 'clientes', 'atendimento'],
  ['/emails', 'E-mails dos clientes', 'email', 'atendimento'],
  ['/crm', 'CRM', 'crm', 'atendimento'],
  ['/processos', 'Processos', 'processos', 'juridico'],
  ['/controladoria', 'Publicações', 'controladoria', 'juridico'],
  ['/agenda', 'Prazos e agenda', 'agenda', 'juridico'],
  ['/tarefas', 'Atividades', 'tarefas', 'juridico'],
  ['/audiencias', 'Audiências', 'martelo', 'juridico'],
  ['/pericias', 'Perícias', 'estetoscopio', 'juridico'],
  ['/fluxos', 'Fluxos', 'fluxo', 'juridico'],
  ['/repositorio', 'Repositório', 'caixa', 'juridico'],
  ['/conferencia-cnis', 'Conferência do CNIS', 'cnis', 'juridico'],
  ['/documentos', 'Documentos', 'documentos', 'juridico'],
  ['/normas', 'Normas', 'normas', 'juridico'],
  ['/cpf', 'Consulta por CPF', 'cpf', 'juridico'],
  ['/ditado', 'Ditado', 'speak', 'juridico'],
  ['/agentes', 'Agentes de IA', 'olho', 'juridico'],
  ['/bases', 'Bases governamentais', 'integracoes', 'juridico'],
  ['/painel', 'Painel', 'painel', 'gestao'],
  ['/producao', 'Produção', 'producao', 'gestao'],
  ['/gestao', 'Gestão', 'alvo', 'gestao'],
  ['/financeiro', 'Financeiro', 'financeiro', 'gestao'],
  ['/automacoes', 'Automações', 'automacoes', 'sistema'],
  ['/integracoes', 'Integrações', 'integracoes', 'sistema'],
  ['/senhas', 'Diretório de senhas', 'chave', 'sistema'],
  ['/config', 'Configurações', 'config', 'sistema'],
];

/** Só administradores do escritório. */
export const SO_ADMIN = new Set(['/integracoes', '/senhas']);

/** No celular a barra de baixo mostra só os mais usados; o restante fica na Área de trabalho. */
export const MENU_MOVEL = ['/', '/processos', '/tarefas', '/agenda', '/clientes', '/controladoria'];

/** Páginas que fazem parte de outro módulo: desligar o módulo pai também as desliga. */
const MODULO_PAI: Record<string, string> = { '/audiencias': '/tarefas', '/pericias': '/tarefas', '/fluxos': '/tarefas', '/repositorio': '/tarefas', '/conferencia-cnis': '/tarefas' };
const comFilhos = (desligados: string[]) => [...desligados, ...Object.keys(MODULO_PAI).filter((r) => desligados.includes(MODULO_PAI[r]))];

/** Itens que a pessoa vê: tira os módulos desligados pela plataforma e os de administrador. */
export function menuVisivel(desligados: string[] = [], administrador: boolean): ItemMenu[] {
  const off = new Set(comFilhos(desligados));
  return MENU.filter(([to]) => !off.has(to) && (!SO_ADMIN.has(to) || administrador));
}

/** Rota liberada para este escritório (rotas internas como /processos/123 seguem o módulo pai). */
export function rotaLiberada(caminho: string, desligados: string[] = []): boolean {
  return !comFilhos(desligados).some((d) => d !== '/' && (caminho === d || caminho.startsWith(d + '/')));
}
