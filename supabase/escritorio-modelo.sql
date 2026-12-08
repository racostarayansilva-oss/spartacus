-- Escritório fictício para testes: "Escritório Modelo Advocacia" (modelo.spartacusadv.com.br).
-- Rodar no SQL Editor do Supabase DEPOIS do schema.sql. Pode rodar de novo: recria os dados de exemplo.
--
-- O QUE FAZ:
--   1. Cria (ou reaproveita) o escritório "modelo", plano Imperador, ativo.
--   2. Coloca a equipe da plataforma (plataforma_admins) como administradora do escritório modelo.
--   3. APAGA TODOS OS OUTROS ESCRITÓRIOS e tudo o que é deles (clientes, processos, agenda, e-mails...).
--      Os logins das pessoas desses escritórios não são apagados: ficam "pendentes", sem escritório.
--   4. Cria clientes, processos, prazos, tarefas e uma intimação TODOS FICTÍCIOS.
--      CPFs começam com 000 (não pertencem a ninguém). NÃO use a Consulta por CPF neles.
--
-- Os arquivos guardados no armazenamento (modelos Word, pasta dos clientes) dos escritórios apagados
-- não somem com este script; se houver, apague em Storage → modelos / documentos.

do $$
declare
  eid uuid;
  adv uuid;     -- responsável pelos dados de exemplo (primeiro admin da plataforma)
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  apagados int;
  d text;
begin
  -- 1. Escritório modelo
  insert into escritorios (slug, nome, plano, situacao, marca)
  values ('modelo', 'Escritório Modelo Advocacia', 'imperador', 'ativo', '{"nomeCurto": "Modelo Advocacia"}'::jsonb)
  on conflict (slug) do update set nome = excluded.nome, plano = 'imperador', situacao = 'ativo'
  returning id into eid;

  insert into config (escritorio_id, id, dados)
  values (eid, 'escritorio', jsonb_build_object(
    'nomeEscritorio', 'Escritório Modelo Advocacia',
    'oabs', '[]'::jsonb, 'feriadosExtras', '[]'::jsonb))
  on conflict (escritorio_id, id) do nothing;

  -- 2. Equipe da plataforma vira administradora do escritório modelo
  insert into acessos_autorizados (escritorio_id, email, nome, papel)
  select eid, lower(a.email), coalesce(nullif(a.nome, ''), split_part(a.email, '@', 1)), 'advogado'
  from plataforma_admins a where a.email is not null
  on conflict (escritorio_id, email) do update set papel = 'advogado';

  update perfis set escritorio_id = eid, papel = 'advogado'
  where auth_id in (select auth_id from plataforma_admins);

  -- 3. Os demais logins ficam sem escritório (não são apagados) e os outros escritórios saem
  update perfis set escritorio_id = null, papel = 'pendente'
  where escritorio_id is not null and escritorio_id <> eid;

  delete from escritorios where id <> eid;
  get diagnostics apagados = row_count;
  raise notice 'Escritórios apagados: %', apagados;

  select auth_id into adv from perfis where escritorio_id = eid and papel = 'advogado' order by criado_em limit 1;
  if adv is null then
    raise notice 'Nenhum administrador da plataforma encontrado: os dados de exemplo ficam sem responsável.';
  end if;

  -- 4. Dados fictícios (ids começam com "demo-"; rodar de novo substitui)
  delete from clientes     where escritorio_id = eid and id like 'demo-%';
  delete from processos    where escritorio_id = eid and id like 'demo-%';
  delete from compromissos where escritorio_id = eid and id like 'demo-%';
  delete from tarefas      where escritorio_id = eid and id like 'demo-%';
  delete from intimacoes   where escritorio_id = eid and id like 'demo-%';
  delete from audiencias   where escritorio_id = eid and id like 'demo-%';

  insert into clientes (escritorio_id, id, dados) values
  (eid, 'demo-cli-1', jsonb_build_object(
    'id', 'demo-cli-1', 'nome', 'Maria das Dores Fictícia', 'cpf', '000.000.011-63', 'telefone', '(98) 90000-0001',
    'email', 'maria.ficticia@example.com', 'origem', 'indicacao', 'responsavelId', adv, 'criadoEm', hoje - 40,
    'nascimento', '1959-03-15', 'sexo', 'F', 'beneficio', 'aposentadoria_rural',
    'endereco', 'Povoado Exemplo', 'numero', 's/n', 'bairro', 'Zona Rural', 'cidade', 'Imperatriz', 'uf', 'MA', 'cep', '65900-000',
    'documentos', jsonb_build_array(
      jsonb_build_object('id', 'demo-d11', 'nome', 'RG e CPF', 'entregue', true),
      jsonb_build_object('id', 'demo-d12', 'nome', 'Certidão de nascimento ou casamento', 'entregue', true),
      jsonb_build_object('id', 'demo-d13', 'nome', 'Comprovante de residência', 'entregue', false),
      jsonb_build_object('id', 'demo-d14', 'nome', 'CNIS atualizado', 'entregue', false),
      jsonb_build_object('id', 'demo-d15', 'nome', 'Documentos que comprovem atividade rural', 'entregue', false),
      jsonb_build_object('id', 'demo-d16', 'nome', 'Autodeclaração do segurado especial (rural)', 'entregue', false)))),
  (eid, 'demo-cli-2', jsonb_build_object(
    'id', 'demo-cli-2', 'nome', 'José Ribamar Exemplo', 'cpf', '000.000.022-16', 'telefone', '(99) 90000-0002',
    'email', 'jose.exemplo@example.com', 'origem', 'trafego', 'responsavelId', adv, 'criadoEm', hoje - 120,
    'nascimento', '1960-07-02', 'sexo', 'M', 'beneficio', 'bpc_idoso',
    'endereco', 'Rua Fictícia', 'numero', '100', 'bairro', 'Centro', 'cidade', 'Açailândia', 'uf', 'MA', 'cep', '65930-000',
    'documentos', jsonb_build_array(
      jsonb_build_object('id', 'demo-d21', 'nome', 'RG e CPF', 'entregue', true),
      jsonb_build_object('id', 'demo-d22', 'nome', 'Comprovante de residência', 'entregue', true),
      jsonb_build_object('id', 'demo-d23', 'nome', 'CadÚnico atualizado', 'entregue', true),
      jsonb_build_object('id', 'demo-d24', 'nome', 'Documentos de todos do grupo familiar', 'entregue', false),
      jsonb_build_object('id', 'demo-d25', 'nome', 'Comprovantes de renda da família', 'entregue', false)))),
  (eid, 'demo-cli-3', jsonb_build_object(
    'id', 'demo-cli-3', 'nome', 'Ana Paula Teste', 'cpf', '000.000.033-79', 'telefone', '(91) 90000-0003',
    'email', 'ana.teste@example.com', 'origem', 'corretor', 'responsavelId', adv, 'criadoEm', hoje - 200,
    'nascimento', '1985-11-20', 'sexo', 'F', 'beneficio', 'incapacidade',
    'endereco', 'Travessa Modelo', 'numero', '25', 'bairro', 'Marco', 'cidade', 'Belém', 'uf', 'PA', 'cep', '66000-000',
    'documentos', jsonb_build_array(
      jsonb_build_object('id', 'demo-d31', 'nome', 'RG e CPF', 'entregue', true),
      jsonb_build_object('id', 'demo-d32', 'nome', 'Comprovante de residência', 'entregue', true),
      jsonb_build_object('id', 'demo-d33', 'nome', 'Laudos, exames e receitas médicas (com CID)', 'entregue', true),
      jsonb_build_object('id', 'demo-d34', 'nome', 'Atestado de afastamento', 'entregue', true)))),
  (eid, 'demo-cli-4', jsonb_build_object(
    'id', 'demo-cli-4', 'nome', 'Francisca Silva Modelo', 'cpf', '000.000.044-21', 'telefone', '(98) 90000-0004',
    'email', 'francisca.modelo@example.com', 'origem', 'indicacao', 'responsavelId', adv, 'criadoEm', hoje - 15,
    'nascimento', '1996-02-10', 'sexo', 'F', 'beneficio', 'maternidade',
    'cidade', 'São Luís', 'uf', 'MA',
    'documentos', jsonb_build_array(
      jsonb_build_object('id', 'demo-d41', 'nome', 'RG e CPF', 'entregue', false),
      jsonb_build_object('id', 'demo-d42', 'nome', 'Certidão de nascimento da criança', 'entregue', false),
      jsonb_build_object('id', 'demo-d43', 'nome', 'Comprovante de residência', 'entregue', false)))),
  -- Faz 65 anos daqui a 2 meses e não tem processo: aparece em "Oportunidades" (A18)
  (eid, 'demo-cli-5', jsonb_build_object(
    'id', 'demo-cli-5', 'nome', 'Raimundo Nonato Fictício', 'cpf', '000.000.055-84', 'telefone', '(99) 90000-0005',
    'origem', 'nao_informada', 'responsavelId', adv, 'criadoEm', hoje - 300,
    'nascimento', (hoje - interval '65 years' + interval '2 months')::date, 'sexo', 'M', 'cidade', 'Imperatriz', 'uf', 'MA'));

  insert into processos (escritorio_id, id, dados) values
  (eid, 'demo-pro-1', jsonb_build_object(
    'id', 'demo-pro-1', 'numero', '', 'tipo', 'ADM_INSS', 'clienteId', 'demo-cli-1', 'assunto', 'Aposentadoria por idade rural',
    'responsavelId', adv, 'valor', 0, 'regiao', 'Imperatriz', 'grupoFamiliar', '[]'::jsonb,
    'etapas', jsonb_build_array(jsonb_build_object('etapa', 'Entrada', 'data', hoje - 40), jsonb_build_object('etapa', 'Documentação', 'data', hoje - 30)))),
  (eid, 'demo-pro-2', jsonb_build_object(
    'id', 'demo-pro-2', 'numero', '0000001-11.2026.4.01.3701', 'tipo', 'JEF', 'clienteId', 'demo-cli-2', 'assunto', 'BPC/LOAS — idoso',
    'responsavelId', adv, 'valor', 0, 'regiao', 'Açailândia', 'grupoFamiliar', '[]'::jsonb,
    'etapas', jsonb_build_array(
      jsonb_build_object('etapa', 'Entrada', 'data', hoje - 120), jsonb_build_object('etapa', 'DER no INSS', 'data', hoje - 110),
      jsonb_build_object('etapa', 'Decisão INSS', 'data', hoje - 80, 'obs', 'Indeferido: renda per capita'),
      jsonb_build_object('etapa', 'Ajuizamento', 'data', hoje - 60)))),
  (eid, 'demo-pro-3', jsonb_build_object(
    'id', 'demo-pro-3', 'numero', '0000002-22.2026.4.01.3900', 'tipo', 'JEF', 'clienteId', 'demo-cli-3', 'assunto', 'Benefício por incapacidade',
    'responsavelId', adv, 'valor', 0, 'regiao', 'Belém', 'grupoFamiliar', '[]'::jsonb,
    'etapas', jsonb_build_array(
      jsonb_build_object('etapa', 'Entrada', 'data', hoje - 200), jsonb_build_object('etapa', 'Ajuizamento', 'data', hoje - 150),
      jsonb_build_object('etapa', 'Audiência/perícia', 'data', hoje - 90),
      jsonb_build_object('etapa', 'Sentença', 'data', hoje - 45, 'resultado', 'procedente'),
      jsonb_build_object('etapa', 'RPV/pagamento', 'data', hoje - 20)),
    'rpv', jsonb_build_object('valor', 18500, 'situacao', 'expedida', 'percentual', 30, 'ultimaMovimentacao', hoje - 20,
                              'proximoPasso', 'Aguardar pagamento no TRF1', 'atualizadoEm', now()))),
  (eid, 'demo-pro-4', jsonb_build_object(
    'id', 'demo-pro-4', 'numero', '', 'tipo', 'ADM_INSS', 'clienteId', 'demo-cli-4', 'assunto', 'Salário-maternidade',
    'responsavelId', adv, 'valor', 0, 'regiao', 'São Luís', 'grupoFamiliar', '[]'::jsonb,
    'etapas', jsonb_build_array(jsonb_build_object('etapa', 'Entrada', 'data', hoje - 15))));

  -- Perícia do processo de BPC daqui a 6 dias e prazos em D-2 e D-5 (testam os alertas A2)
  insert into audiencias (escritorio_id, id, dados) values
  (eid, 'demo-aud-1', jsonb_build_object(
    'id', 'demo-aud-1', 'processoId', 'demo-pro-2', 'data', hoje + 6, 'hora', '09:00',
    'local', 'Perícia social — Agência do INSS de Açailândia (endereço fictício)',
    'testemunhas', '[]'::jsonb, 'clienteContatado', false, 'testemunhasConfirmadas', false));

  insert into compromissos (escritorio_id, id, dados) values
  (eid, 'demo-cmp-1', jsonb_build_object('id', 'demo-cmp-1', 'titulo', 'Réplica à contestação do INSS (BPC)', 'data', hoje + 2,
    'origem', 'judicial', 'responsavelId', adv, 'status', 'pendente', 'processoId', 'demo-pro-2')),
  (eid, 'demo-cmp-2', jsonb_build_object('id', 'demo-cmp-2', 'titulo', 'Cumprir exigência do INSS (salário-maternidade)', 'data', hoje + 5,
    'origem', 'inss', 'responsavelId', adv, 'status', 'pendente', 'processoId', 'demo-pro-4')),
  (eid, 'demo-cmp-3', jsonb_build_object('id', 'demo-cmp-3', 'titulo', 'Protocolar requerimento de aposentadoria rural', 'data', hoje + 12,
    'origem', 'interno', 'responsavelId', adv, 'status', 'pendente', 'processoId', 'demo-pro-1'));

  insert into tarefas (escritorio_id, id, dados) values
  (eid, 'demo-tar-1', jsonb_build_object('id', 'demo-tar-1', 'titulo', 'Pedir CNIS e documentos rurais da Maria', 'responsavelId', adv,
    'pontos', 2, 'coluna', 'afazer', 'processoId', 'demo-pro-1', 'prazo', hoje + 3)),
  (eid, 'demo-tar-2', jsonb_build_object('id', 'demo-tar-2', 'titulo', 'Redigir réplica (BPC José Ribamar)', 'responsavelId', adv,
    'pontos', 5, 'coluna', 'fazendo', 'processoId', 'demo-pro-2', 'prazo', hoje + 2)),
  (eid, 'demo-tar-3', jsonb_build_object('id', 'demo-tar-3', 'titulo', 'Avisar Ana Paula sobre a RPV expedida', 'responsavelId', adv,
    'pontos', 1, 'coluna', 'afazer', 'processoId', 'demo-pro-3', 'prazo', hoje - 1)),
  (eid, 'demo-tar-4', jsonb_build_object('id', 'demo-tar-4', 'titulo', 'Conferir documentos da Francisca', 'responsavelId', adv,
    'pontos', 1, 'coluna', 'afazer', 'processoId', 'demo-pro-4', 'prazo', hoje + 1));

  -- Intimação fictícia ainda não tratada (aparece em Controladoria → Publicações)
  insert into intimacoes (escritorio_id, id, dados) values
  (eid, 'demo-int-1', jsonb_build_object(
    'id', 'demo-int-1', 'disponibilizacao', hoje - 1, 'tribunal', 'TRF1', 'processoNumero', '0000002-22.2026.4.01.3900',
    'texto', 'INTIMAÇÃO (FICTÍCIA, PARA TESTE). Fica a parte autora intimada para, no prazo de 5 (cinco) dias, manifestar-se sobre os cálculos apresentados pelo INSS.',
    'dias', 5, 'contagem', 'uteis', 'polo', 'A', 'responsavelId', adv, 'status', 'nova', 'origem', 'manual'));

  raise notice 'Escritório modelo pronto: % (5 clientes, 4 processos, 1 perícia, 3 prazos, 4 tarefas, 1 intimação).', eid;
end $$;

notify pgrst, 'reload schema';
