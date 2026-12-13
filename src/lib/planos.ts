// Catálogo dos planos do Spartacus: o que cada plano libera. Usado pela tela (menu, cartões, avisos)
// e pelo servidor (server/auth.ts confere antes de cada rota). O plano de cada escritório fica em
// escritorios.plano, no banco, e só a equipe da plataforma muda.
// Se mudar o que um plano libera aqui, confira também supabase/schema.sql (funções plano_tem_*).

export type PlanoId = 'recruta' | 'gladiador' | 'general' | 'imperador';

export interface Plano {
  id: PlanoId;
  nome: string;
  resumo: string;
  /** Logins de equipe e administradores (clientes não contam). null = sem limite. */
  usuarios: number | null;
}

export const PLANOS: Plano[] = [
  { id: 'recruta', nome: 'Recruta', resumo: 'O essencial: clientes, processos, prazos, atividades, documentos, publicações e financeiro básico.', usuarios: 3 },
  { id: 'gladiador', nome: 'Gladiador', resumo: 'Recruta + monitor automático do DJEN, e-mails dos clientes, resumo por IA, agentes de IA por área e ditado.', usuarios: 10 },
  { id: 'general', nome: 'General', resumo: 'Gladiador + consulta por CPF, CRM, painel avançado, relatório de gestão e financeiro completo.', usuarios: 25 },
  { id: 'imperador', nome: 'Imperador', resumo: 'Versão Prime: tudo do General, bases governamentais em um lugar só e usuários sem limite.', usuarios: null },
];

const ORDEM: PlanoId[] = PLANOS.map((p) => p.id);

/** Recursos que dependem do plano. O que não está aqui vale para todos os planos. */
export type Recurso =
  | 'monitor' | 'emails' | 'ia' | 'ditado'
  | 'cpf' | 'crm' | 'painelAvancado' | 'financeiroCompleto' | 'agentes' | 'gestao' | 'basesGov';

export const RECURSOS: Record<Recurso, { nome: string; minimo: PlanoId; /** módulo do menu, quando o recurso é uma página inteira */ rota?: string }> = {
  monitor: { nome: 'Monitor automático (DJEN e DataJud)', minimo: 'gladiador' },
  emails: { nome: 'E-mails dos clientes', minimo: 'gladiador', rota: '/emails' },
  ia: { nome: 'Resumo por IA', minimo: 'gladiador' },
  ditado: { nome: 'Ditado', minimo: 'gladiador', rota: '/ditado' },
  cpf: { nome: 'Consulta por CPF', minimo: 'general', rota: '/cpf' },
  crm: { nome: 'CRM', minimo: 'general', rota: '/crm' },
  painelAvancado: { nome: 'Painel avançado (carga da equipe, placar, honorários sobre RPV)', minimo: 'general' },
  financeiroCompleto: { nome: 'Financeiro completo (contratos, fluxo de caixa, DRE, contas e repasses)', minimo: 'general' },
  agentes: { nome: 'Agentes de IA por área', minimo: 'gladiador', rota: '/agentes' },
  gestao: { nome: 'Gestão (relatório para o gestor, corretores e panorama da equipe)', minimo: 'general', rota: '/gestao' },
  basesGov: { nome: 'Bases governamentais (Versão Prime)', minimo: 'imperador', rota: '/bases' },
};

/** Plano válido; nomes antigos (essencial, profissional, diamante) são convertidos. */
export function planoValido(p?: string | null): PlanoId {
  const antigo: Record<string, PlanoId> = { essencial: 'recruta', profissional: 'gladiador', diamante: 'general' };
  const v = String(p || '').toLowerCase();
  return (ORDEM as string[]).includes(v) ? (v as PlanoId) : antigo[v] || 'recruta';
}

export const dadosDoPlano = (p?: string | null): Plano => PLANOS.find((x) => x.id === planoValido(p))!;
export const nomeDoPlano = (p?: string | null) => dadosDoPlano(p).nome;

export function temRecurso(plano: string | null | undefined, recurso: Recurso): boolean {
  return ORDEM.indexOf(planoValido(plano)) >= ORDEM.indexOf(RECURSOS[recurso].minimo);
}

/** Recursos que o plano libera. */
export const recursosDoPlano = (plano?: string | null) => (Object.keys(RECURSOS) as Recurso[]).filter((r) => temRecurso(plano, r));

/** Páginas do menu que o plano não inclui (somam-se aos módulos desligados pela plataforma). */
export function rotasForaDoPlano(plano?: string | null): string[] {
  return (Object.entries(RECURSOS) as [Recurso, (typeof RECURSOS)[Recurso]][])
    .filter(([r, d]) => d.rota && !temRecurso(plano, r))
    .map(([, d]) => d.rota!);
}

export interface EscritorioComPlano { plano?: string | null; situacao?: string | null; modulos_desligados?: string[] | null }

/** Módulos que não aparecem para o escritório: desligados pela plataforma + fora do plano. */
export function rotasBloqueadas(e?: EscritorioComPlano | null): string[] {
  if (!e) return [];
  return [...new Set([...(e.modulos_desligados || []), ...rotasForaDoPlano(e.plano)])];
}

/** Recurso liberado para o escritório: está no plano, o módulo não foi desligado e o escritório está ativo. */
export function recursoLiberado(e: EscritorioComPlano, recurso: Recurso): { ok: true } | { ok: false; motivo: string } {
  if (e.situacao && !['implantacao', 'ativo'].includes(e.situacao)) return { ok: false, motivo: 'O acesso do escritório está suspenso. Fale com a equipe Spartacus.' };
  const d = RECURSOS[recurso];
  if (!temRecurso(e.plano, recurso)) return { ok: false, motivo: `${d.nome} faz parte do plano ${nomeDoPlano(d.minimo)}. O seu plano é ${nomeDoPlano(e.plano)}.` };
  if (d.rota && (e.modulos_desligados || []).includes(d.rota)) return { ok: false, motivo: `${d.nome} está desligado para o seu escritório.` };
  return { ok: true };
}

/** O que custa por chamada e tem cota mensal por escritório. Resumo, ditado e agentes contam juntos em "ia". */
export type RecursoCota = 'ia' | 'cpf';
export type UsoDoMes = Record<RecursoCota, { usado: number; limite: number }>;
export const NOMES_COTA: Record<RecursoCota, string> = { ia: 'usos de IA', cpf: 'consultas de CPF' };

/** Cotas do mês (renovam no dia 1º, horário de Brasília). 0 = o plano não inclui. O servidor bloqueia ao atingir. */
export const COTAS: Record<RecursoCota, Record<PlanoId, number>> = {
  ia: { recruta: 0, gladiador: 100, general: 300, imperador: 1000 },
  cpf: { recruta: 0, gladiador: 0, general: 50, imperador: 200 },
};
export const cotaDoPlano = (plano: string | null | undefined, recurso: RecursoCota) => COTAS[recurso][planoValido(plano)];

/** Limite de usuários (equipe + administradores) atingido? */
export function limiteDeUsuarios(plano: string | null | undefined, usuariosAtuais: number): { atingido: boolean; limite: number | null } {
  const limite = dadosDoPlano(plano).usuarios;
  return { atingido: limite !== null && usuariosAtuais >= limite, limite };
}
