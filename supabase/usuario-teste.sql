-- Spartacus — escritório e usuário de TESTE
-- Cria (ou reaproveita) o escritório "Escritório de Teste" e libera um e-mail como ADMINISTRADOR dele.
-- Como usar: troque o e-mail na linha marcada, cole no Supabase → SQL Editor → Run.
-- Pode rodar antes ou depois de criar a conta:
--   * antes: depois é só fazer "Primeiro acesso? Criar senha" com este e-mail;
--   * depois (a conta ficou "pendente"): o login é ligado ao escritório na hora.
-- Também coloca o e-mail na equipe da plataforma (console /plataforma) se a conta já existir.

do $$
declare
  v_email text := lower(trim('SEU@EMAIL.com'));   -- <<< troque pelo e-mail de teste
  v_nome  text := 'Usuário de Teste';
  eid uuid;
begin
  insert into escritorios (slug, nome, situacao, plano)
  values ('teste', 'Escritório de Teste', 'ativo', 'imperador')
  on conflict (slug) do update set situacao = 'ativo', plano = 'imperador'
  returning id into eid;

  insert into config (escritorio_id, id, dados)
  values (eid, 'escritorio', jsonb_build_object(
    'nomeEscritorio', 'Escritório de Teste', 'oabs', '[]'::jsonb, 'feriadosExtras', '[]'::jsonb))
  on conflict (escritorio_id, id) do nothing;

  insert into acessos_autorizados (escritorio_id, email, nome, papel)
  values (eid, v_email, v_nome, 'advogado')
  on conflict (escritorio_id, email) do update set nome = excluded.nome, papel = 'advogado';

  -- Conta que já existia como "pendente": liga ao escritório agora.
  update perfis set escritorio_id = eid, nome = v_nome, papel = 'advogado'
  where lower(email) = v_email and (escritorio_id is null or escritorio_id = eid);

  insert into plataforma_admins (auth_id, email, nome)
  select id, email, v_nome from auth.users where lower(email) = v_email
  on conflict (auth_id) do nothing;

  raise notice 'Pronto: % é administrador do Escritório de Teste (%).', v_email, eid;
end $$;
