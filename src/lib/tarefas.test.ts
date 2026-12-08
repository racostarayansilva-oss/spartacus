import type { Tarefa } from '../store';
import {
  colunaDoQuadro, contarFiltros, dataCurta, desempenho, envolvidos, filtrarTarefas, moverNoQuadro, ordenarParaQuadro, resumoTarefas, rotuloPrazo, grupoDoPrazo, semanasDoMes, tarefaDaIntimacao, tipoDaTarefa,
} from './tarefas';

const H = '2026-11-09';
const AGORA = '2026-11-09T14:30:00.000Z';
const t = (x: Partial<Tarefa>): Tarefa => ({ id: Math.random().toString(36), titulo: 'T', responsavelId: 'u1', pontos: 2, coluna: 'afazer', ...x });

describe('colunas do quadro', () => {
  it('cada tarefa cai em uma coluna só', () => {
    expect(colunaDoQuadro(t({ prazo: null }), H)).toBe('todas');
    expect(colunaDoQuadro(t({ prazo: '2026-12-01' }), H)).toBe('todas');
    expect(colunaDoQuadro(t({ prazo: H }), H)).toBe('hoje');
    expect(colunaDoQuadro(t({ prazo: '2026-11-02' }), H)).toBe('hoje'); // atrasada
    expect(colunaDoQuadro(t({ prazo: '2026-11-10' }), H)).toBe('proximos');
    expect(colunaDoQuadro(t({ prazo: '2026-11-16' }), H)).toBe('proximos');
    expect(colunaDoQuadro(t({ prazo: '2026-11-17' }), H)).toBe('todas');
    expect(colunaDoQuadro(t({ coluna: 'fazendo', prazo: H }), H)).toBe('fazendo');
    expect(colunaDoQuadro(t({ coluna: 'revisao' }), H)).toBe('fazendo');
    expect(colunaDoQuadro(t({ coluna: 'concluido', concluidaEm: H }), H)).toBe('concluidas');
    expect(colunaDoQuadro(t({ coluna: 'concluido', concluidaEm: '2026-11-08' }), H)).toBeNull();
  });
});

describe('arrastar entre colunas', () => {
  it('Hoje põe prazo hoje; mantém se já estava atrasada', () => {
    const a = t({ prazo: '2026-12-20' });
    moverNoQuadro(a, 'hoje', H, 'u1', AGORA);
    expect(a.prazo).toBe(H);
    const atrasada = t({ prazo: '2026-11-01' });
    moverNoQuadro(atrasada, 'hoje', H, 'u1', AGORA);
    expect(atrasada.prazo).toBe('2026-11-01');
    expect(atrasada.historico).toBeUndefined(); // nada mudou
  });

  it('Próximos dias põe amanhã; Todas tira o prazo próximo', () => {
    const a = t({ prazo: H });
    moverNoQuadro(a, 'proximos', H, 'u1', AGORA);
    expect(a.prazo).toBe('2026-11-10');
    moverNoQuadro(a, 'todas', H, 'u1', AGORA);
    expect(a.prazo).toBeNull();
    expect(colunaDoQuadro(a, H)).toBe('todas');
    const longe = t({ prazo: '2027-01-30' });
    moverNoQuadro(longe, 'todas', H, 'u1', AGORA);
    expect(longe.prazo).toBe('2027-01-30');
  });

  it('Fazendo e Concluídas mudam a situação e registram no histórico', () => {
    const a = t({ prazo: H });
    moverNoQuadro(a, 'fazendo', H, 'u1', AGORA);
    expect(a.coluna).toBe('fazendo');
    moverNoQuadro(a, 'concluidas', H, 'u2', AGORA);
    expect(a.coluna).toBe('concluido');
    expect(a.concluidaEm).toBe(H);
    moverNoQuadro(a, 'hoje', H, 'u1', AGORA);
    expect(a.coluna).toBe('afazer');
    expect(a.concluidaEm).toBeNull();
    expect(a.historico!.map((x) => x.texto)).toEqual(['Mudou para Fazendo', 'Concluiu a tarefa', 'Reabriu a tarefa (A fazer)']);
    expect(a.historico![1].usuarioId).toBe('u2');
  });

  it('revisão continua em revisão ao soltar em Fazendo', () => {
    const a = t({ coluna: 'revisao' });
    moverNoQuadro(a, 'fazendo', H, 'u1', AGORA);
    expect(a.coluna).toBe('revisao');
  });
});

describe('datas', () => {
  it('rótulos do cartão', () => {
    expect(rotuloPrazo(H, null, H)).toBe('Hoje');
    expect(rotuloPrazo(H, '10:00', H)).toBe('Hoje 10:00');
    expect(rotuloPrazo('2026-11-10', null, H)).toBe('Amanhã');
    expect(rotuloPrazo('2026-11-08', null, H)).toBe('Ontem');
    expect(rotuloPrazo('2026-11-05', null, H)).toBe('Há 4 dias');
    expect(rotuloPrazo('2026-08-15', null, H)).toBe('15 ago 2026');
    expect(rotuloPrazo('2026-08-23', '10:00', H)).toBe('23 ago 2026 10:00');
    expect(dataCurta('2026-03-01')).toBe('1 mar 2026');
  });
});

describe('resumo, filtro e desempenho', () => {
  const lista = [
    t({ id: 'a', responsavelId: 'u1', coluna: 'concluido', concluidaEm: '2026-11-03', prazo: '2026-11-05', pontos: 5 }),
    t({ id: 'b', responsavelId: 'u1', coluna: 'concluido', concluidaEm: '2026-11-08', prazo: '2026-11-06', pontos: 3 }),
    t({ id: 'c', responsavelId: 'u2', coluna: 'concluido', concluidaEm: '2026-10-30', pontos: 8 }), // mês passado
    t({ id: 'd', responsavelId: 'u2', participantes: ['u1'], prazo: '2026-11-01', titulo: 'Réplica', descricao: 'contestação do banco' }),
    t({ id: 'e', responsavelId: 'u2', coluna: 'fazendo', prazo: H, etiquetas: ['urg'] }),
  ];

  it('resumo do topo conta só o mês atual', () => {
    expect(resumoTarefas(lista, H)).toEqual({ finalizadas: 2, pendentes: 2, pontos: 8, atrasadas: 1, hoje: 1, fazendo: 1 });
  });

  it('filtro por pessoa inclui quem participa', () => {
    expect(envolvidos(lista[3])).toEqual(['u2', 'u1']);
    expect(filtrarTarefas(lista, { pessoa: 'eu', usuarioAtualId: 'u1' }).map((x) => x.id)).toEqual(['a', 'b', 'd']);
    expect(filtrarTarefas(lista, { busca: 'CONTESTACAO' }).map((x) => x.id)).toEqual(['d']);
    expect(filtrarTarefas(lista, { etiqueta: 'urg' }).map((x) => x.id)).toEqual(['e']);
    expect(filtrarTarefas(lista, { busca: 'maria' }, (x) => (x.id === 'e' ? 'Maria das Graças' : '')).map((x) => x.id)).toEqual(['e']);
  });

  it('placar: pontos do responsável principal e % no prazo', () => {
    const [primeiro, segundo] = desempenho(lista, [{ id: 'u1', nome: 'Ana' }, { id: 'u2', nome: 'Bruno' }], '2026-11-01', H);
    expect(primeiro).toMatchObject({ u: { id: 'u1' }, pontos: 8, concluidas: 2, noPrazo: 50, abertas: 0 });
    expect(segundo).toMatchObject({ u: { id: 'u2' }, pontos: 0, concluidas: 0, noPrazo: null, abertas: 2, atrasadas: 1 });
  });

  it('ordem na coluna: prazo e hora, depois sem prazo', () => {
    const ord = [t({ id: 'x' }), t({ id: 'y', prazo: H, hora: '15:00' }), t({ id: 'z', prazo: H, hora: '09:00' }), t({ id: 'w', prazo: '2026-11-01' })].sort(ordenarParaQuadro);
    expect(ord.map((x) => x.id)).toEqual(['w', 'z', 'y', 'x']);
  });
});

describe('tarefa a partir de intimação', () => {
  it('leva prazo, responsável, processo e etiqueta de prazo', () => {
    const x = tarefaDaIntimacao(
      { id: 'i1', processoNumero: '1001234-56.2025.4.01.3900', tribunal: 'TRF1', texto: 'Intimação para apresentar rol de testemunhas.' },
      { id: 't1', dias: 5, fatal: '2026-11-17', responsavelId: 'u2', processoId: 'p1', nomeCliente: 'Maria das Graças', etiquetaPrazo: 'ett-prazo', usuarioId: 'u1', agora: AGORA },
    );
    expect(x).toMatchObject({ titulo: 'Cumprir prazo de 5 dias — Maria das Graças', prazo: '2026-11-17', responsavelId: 'u2', processoId: 'p1', etiquetas: ['ett-prazo'], origem: 'intimacao', intimacaoId: 'i1' });
    expect(x.historico).toHaveLength(1);
  });
});

describe('tipos de atividade, filtros rápidos e calendário', () => {
  it('tipo gravado ou deduzido da origem', () => {
    expect(tipoDaTarefa(t({}))).toBe('atividade');
    expect(tipoDaTarefa(t({ origem: 'intimacao' }))).toBe('prazo');
    expect(tipoDaTarefa(t({ origem: 'roteiro', roteiro: 'bpc_idoso:1' }))).toBe('fluxo');
    expect(tipoDaTarefa(t({ tipo: 'pericia', origem: 'intimacao' }))).toBe('pericia');
  });

  it('filtra por período e tipo e conta os botões (só pendentes)', () => {
    const lista = [
      t({ id: 'a', prazo: '2026-11-02', origem: 'intimacao' }), // atrasada, prazo
      t({ id: 'b', prazo: H, tipo: 'audiencia', local: 'Fórum de Imperatriz' }),
      t({ id: 'c', prazo: '2026-11-12', tipo: 'pericia' }),
      t({ id: 'd', prazo: null }),
      t({ id: 'e', prazo: '2026-11-02', coluna: 'concluido', concluidaEm: H }),
    ];
    const ids = (f: Parameters<typeof filtrarTarefas>[1]) => filtrarTarefas(lista, { hoje: H, ...f }).map((x) => x.id);
    expect(ids({ periodo: 'atrasadas' })).toEqual(['a']);
    expect(ids({ periodo: 'hoje' })).toEqual(['b']);
    expect(ids({ periodo: 'proximos' })).toEqual(['c']);
    expect(ids({ periodo: 'semprazo' })).toEqual(['d']);
    expect(ids({ tipo: 'prazo' })).toEqual(['a']);
    expect(ids({ busca: 'imperatriz' })).toEqual(['b']);
    const n = contarFiltros(lista, H);
    expect(n.periodo).toEqual({ atrasadas: 1, hoje: 1, proximos: 1, semprazo: 1 });
    expect(n.tipo).toMatchObject({ prazo: 1, audiencia: 1, pericia: 1, atividade: 1, fluxo: 0 });
  });

  it('grade do mês começa no domingo e cobre o mês inteiro', () => {
    const s = semanasDoMes(2026, 12);
    expect(s[0][0]).toBe('2026-11-29');
    expect(s[0]).toContain('2026-12-01');
    expect(s.at(-1)).toContain('2026-12-31');
    expect(s.every((sem) => sem.length === 7)).toBe(true);
  });

  it('prazo da intimação nasce como tipo prazo', () => {
    const x = tarefaDaIntimacao({ id: 'i9', processoNumero: '1', tribunal: 'TRF1', texto: 'x' }, { id: 't9', dias: 5, fatal: H, responsavelId: 'u1', processoId: null, usuarioId: 'u1', agora: AGORA });
    expect(x.tipo).toBe('prazo');
  });
});

describe('lista agrupada por prazo', () => {
  it('separa atrasadas, hoje, amanhã, semana, adiante, sem prazo e concluídas', () => {
    const g = (x: Partial<Tarefa>) => grupoDoPrazo(t(x), H);
    expect(g({ prazo: '2026-11-08' })).toBe('atrasadas');
    expect(g({ prazo: H })).toBe('hoje');
    expect(g({ prazo: '2026-11-10' })).toBe('amanha');
    expect(g({ prazo: '2026-11-16' })).toBe('semana');
    expect(g({ prazo: '2026-11-17' })).toBe('depois');
    expect(g({ prazo: null })).toBe('semprazo');
    expect(g({ prazo: '2026-11-08', coluna: 'concluido' })).toBe('concluidas');
  });
});
