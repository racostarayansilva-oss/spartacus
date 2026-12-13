-- Spartacus — banco de dados multi-escritório (Supabase / PostgreSQL)
-- Como usar: Supabase → SQL Editor → New query → cole TODO este arquivo → Run.
-- Pode rodar de novo sem problema (não apaga dados).
--
-- Modelo
--   * escritorios: cada escritório contratante (marca, domínios, plano, situação, implantação).
--   * perfis: um por login, ligado a UM escritório. Papéis: advogado (administrador do escritório),
--     equipe, cliente, pendente, bloqueado.
--   * plataforma_admins: equipe Spartacus (cria escritórios e acompanha a implantação).
--   * Cada coleção do app é uma tabela (escritorio_id, id, dados jsonb). As regras de acesso (RLS)
--     garantem que ninguém lê nem grava dados de outro escritório.
--
-- Primeiro acesso da plataforma: depois de rodar este arquivo, crie o seu login no Supabase Auth e rode
--   insert into plataforma_admins (auth_id, email, nome) select id, email, 'Equipe Spartacus' from auth.users where email = 'SEU@EMAIL';


-- 1. Plataforma e escritórios -------------------------------------------------------------
create table if not exists public.plataforma_admins (
  auth_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  nome text not null default '',
  criado_em timestamptz not null default now()
);
alter table plataforma_admins enable row level security;

create table if not exists public.escritorios (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]([a-z0-9-]{1,38}[a-z0-9])$'
    and slug not in ('www', 'app', 'api', 'admin', 'painel', 'plataforma', 'suporte', 'mail', 'status')),
  nome text not null,
  -- nomeCurto, subtitulo, logo (data:image/… até ~250 KB), corPrimaria, corDestaque, rodape
  marca jsonb not null default '{}'::jsonb,
  -- domínios próprios do escritório (ex.: sistema.silvaadvocacia.com.br)
  dominios text[] not null default '{}',
  -- recruta, gladiador, general ou imperador (o que cada um libera: src/lib/planos.ts)
  plano text not null default 'recruta',
  situacao text not null default 'implantacao' check (situacao in ('implantacao', 'ativo', 'suspenso', 'cancelado')),
  -- módulos desligados para este escritório (rotas do menu); vazio = tudo ligado
  modulos_desligados text[] not null default '{}',
  -- checklist da implantação: { "inicio": "...", "<passo>": { "feitoEm": "...", "por": "..." } }
  implantacao jsonb not null default '{}'::jsonb,
  -- WhatsApp do escritório na Evolution API: { "instancia": "...", "destino": "55..." }
  whatsapp jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now()
);
create index if not exists escritorios_dominios on escritorios using gin (dominios);
alter table escritorios enable row level security;

-- Planos: Recruta, Gladiador, General e Imperador. Converte os nomes antigos e troca a regra do campo.
alter table escritorios drop constraint if exists escritorios_plano_check;
update escritorios set plano = case plano
  when 'essencial' then 'recruta' when 'profissional' then 'gladiador' when 'diamante' then 'general' else plano end
  where plano in ('essencial', 'profissional', 'diamante');
alter table escritorios alter column plano set default 'recruta';
alter table escritorios add constraint escritorios_plano_check check (plano in ('recruta', 'gladiador', 'general', 'imperador'));

-- Ordem dos planos e o que dependem deles (mesmas regras de src/lib/planos.ts).
create or replace function public.ordem_plano(p_plano text) returns int
language sql immutable as $$
  select case p_plano when 'recruta' then 1 when 'gladiador' then 2 when 'general' then 3 when 'imperador' then 4 else 0 end;
$$;
-- Logins de equipe e administradores por plano (null = sem limite).
create or replace function public.limite_usuarios(p_plano text) returns int
language sql immutable as $$
  select case p_plano when 'recruta' then 3 when 'gladiador' then 10 when 'general' then 25 else null end;
$$;

-- Um domínio próprio pertence a um escritório só (e é guardado em minúsculas).
create or replace function public.conferir_dominios() returns trigger
language plpgsql as $$
begin
  new.dominios := array(select distinct lower(trim(d)) from unnest(new.dominios) d where trim(d) <> '');
  if exists (select 1 from escritorios e where e.id <> new.id and e.dominios && new.dominios) then
    raise exception 'Domínio já usado por outro escritório.' using errcode = '23505';
  end if;
  return new;
end $$;
drop trigger if exists dominios_unicos on escritorios;
create trigger dominios_unicos before insert or update of dominios on escritorios
  for each row execute function public.conferir_dominios();

-- 2. Perfis --------------------------------------------------------------------------------
create table if not exists public.perfis (
  auth_id uuid primary key references auth.users(id) on delete cascade,
  escritorio_id uuid references escritorios(id) on delete cascade,
  email text,
  nome text not null default '',
  papel text not null default 'pendente'
    check (papel in ('pendente', 'advogado', 'equipe', 'cliente', 'bloqueado')),
  cpf text,
  criado_em timestamptz not null default now()
);
create index if not exists perfis_escritorio on perfis (escritorio_id);

create or replace function public.eh_plataforma() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from plataforma_admins where auth_id = auth.uid());
$$;

-- Escritório de quem está logado (só se o escritório não estiver suspenso/cancelado).
create or replace function public.meu_escritorio() returns uuid
language sql stable security definer set search_path = public as $$
  select p.escritorio_id from perfis p join escritorios e on e.id = p.escritorio_id
  where p.auth_id = auth.uid() and e.situacao in ('implantacao', 'ativo');
$$;

create or replace function public.eh_equipe() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from perfis p join escritorios e on e.id = p.escritorio_id
    where p.auth_id = auth.uid() and p.papel in ('advogado', 'equipe') and e.situacao in ('implantacao', 'ativo')
  );
$$;

create or replace function public.eh_advogado() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from perfis p join escritorios e on e.id = p.escritorio_id
    where p.auth_id = auth.uid() and p.papel = 'advogado' and e.situacao in ('implantacao', 'ativo')
  );
$$;

drop policy if exists plat_ler on plataforma_admins;
create policy plat_ler on plataforma_admins for select to authenticated using (auth_id = auth.uid());

-- Escritórios: a plataforma vê e altera todos; cada pessoa lê o próprio; o administrador do
-- escritório altera a marca (white label) pelo app. Plano, situação e domínios só pela plataforma.
drop policy if exists esc_plataforma on escritorios;
create policy esc_plataforma on escritorios for all to authenticated using (eh_plataforma()) with check (eh_plataforma());
drop policy if exists esc_ler on escritorios;
-- Só equipe e administradores leem o cadastro (WhatsApp, fatura, domínios, implantação). Cliente, pendente e
-- bloqueado não; a marca para a tela de login sai de marca_publica().
create policy esc_ler on escritorios for select to authenticated using (id = meu_escritorio() and eh_equipe());

create or replace function public.alterar_marca(p_marca jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not eh_advogado() then raise exception 'Só o administrador do escritório altera a marca.'; end if;
  if length(p_marca::text) > 400000 then raise exception 'Logo grande demais (use uma imagem de até 250 KB).'; end if;
  update escritorios set marca = p_marca, nome = coalesce(nullif(trim(p_marca->>'nome'), ''), nome) where id = meu_escritorio();
end $$;
revoke execute on function public.alterar_marca(jsonb) from public, anon;
grant execute on function public.alterar_marca(jsonb) to authenticated;

-- Marca pública (tela de login antes de entrar): pelo domínio próprio ou pelo subdomínio (slug.dominio-da-plataforma).
create or replace function public.marca_publica(p_host text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', e.id, 'slug', e.slug, 'nome', e.nome, 'marca', e.marca, 'situacao', e.situacao)
  from escritorios e
  where e.situacao <> 'cancelado'
    and (lower(p_host) = any (e.dominios) or e.slug = split_part(lower(p_host), '.', 1))
  order by (lower(p_host) = any (e.dominios)) desc
  limit 1;
$$;
grant execute on function public.marca_publica(text) to anon, authenticated;

-- Domínio próprio liberado para certificado (o Caddy pergunta antes de emitir).
create or replace function public.dominio_permitido(p_host text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from escritorios where situacao <> 'cancelado' and lower(p_host) = any (dominios));
$$;
grant execute on function public.dominio_permitido(text) to anon, authenticated;

-- E-mails já liberados: ao criar o login, a pessoa entra direto no escritório, com este nome e papel.
create table if not exists public.acessos_autorizados (
  escritorio_id uuid not null references escritorios(id) on delete cascade,
  email text not null,
  nome text not null,
  papel text not null default 'equipe' check (papel in ('advogado', 'equipe', 'cliente')),
  criado_em timestamptz not null default now(),
  primary key (escritorio_id, email)
);
alter table acessos_autorizados enable row level security;
drop policy if exists acessos_advogado on acessos_autorizados;
create policy acessos_advogado on acessos_autorizados for all to authenticated
  using (eh_plataforma() or (eh_advogado() and escritorio_id = meu_escritorio()))
  with check (eh_plataforma() or (eh_advogado() and escritorio_id = meu_escritorio()));

-- Cria o perfil quando um login é criado no Supabase Auth. Sem autorização prévia a pessoa fica
-- "pendente" e sem escritório (nunca vira administradora sozinha).
--
-- Segurança entre escritórios:
-- * Conta criada pelo administrador (server/contas.ts) leva o escritório em app_metadata (só a chave secreta
--   grava app_metadata): liga apenas a autorização DAQUELE escritório. Antes valia a autorização mais recente
--   do e-mail em qualquer escritório, e o administrador de A podia criar um login que entrava em B.
-- * Cadastro feito pela própria pessoa ("Primeiro acesso"): só liga depois de o e-mail estar confirmado
--   (ligar_perfil_confirmado, abaixo). Com a confirmação desligada no Supabase o e-mail já nasce confirmado.
create or replace function public.novo_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a acessos_autorizados;
  v_esc uuid := nullif(new.raw_app_meta_data->>'escritorio_id', '')::uuid;
begin
  if v_esc is not null then
    select * into a from acessos_autorizados where email = lower(new.email) and escritorio_id = v_esc;
  elsif new.email_confirmed_at is not null then
    select * into a from acessos_autorizados where email = lower(new.email) order by criado_em desc limit 1;
  end if;
  insert into perfis (auth_id, escritorio_id, email, nome, papel)
  values (
    new.id, a.escritorio_id, new.email,
    coalesce(a.nome, new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)),
    coalesce(a.papel, 'pendente')
  )
  on conflict (auth_id) do nothing;
  return new;
end $$;
drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users
  for each row execute function public.novo_perfil();

-- E-mail confirmado depois do cadastro: liga o perfil pendente à autorização (a mais recente do e-mail).
create or replace function public.ligar_perfil_confirmado() returns trigger
language plpgsql security definer set search_path = public as $$
declare a acessos_autorizados;
begin
  if old.email_confirmed_at is not null or new.email_confirmed_at is null then return new; end if;
  select * into a from acessos_autorizados where email = lower(new.email) order by criado_em desc limit 1;
  if a.escritorio_id is null then return new; end if;
  update perfis set escritorio_id = a.escritorio_id, nome = coalesce(nullif(a.nome, ''), nome), papel = a.papel
  where auth_id = new.id and escritorio_id is null and papel = 'pendente';
  return new;
end $$;
drop trigger if exists ao_confirmar_email on auth.users;
create trigger ao_confirmar_email after update of email_confirmed_at on auth.users
  for each row execute function public.ligar_perfil_confirmado();

-- Autorização feita depois de o login já existir: liga o perfil na hora.
create or replace function public.aplicar_acesso() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update perfis set escritorio_id = new.escritorio_id, nome = new.nome, papel = new.papel
  where lower(email) = new.email and (escritorio_id is null or escritorio_id = new.escritorio_id) and papel <> 'bloqueado';
  return new;
end $$;
drop trigger if exists ao_autorizar on acessos_autorizados;
create trigger ao_autorizar after insert or update on acessos_autorizados
  for each row execute function public.aplicar_acesso();

-- Limite de usuários do plano: conta equipe e administradores (com login ou só liberados), sem repetir e-mail.
create or replace function public.usuarios_em_uso(p_esc uuid) returns setof text
language sql stable security definer set search_path = public as $$
  select lower(email) from perfis where escritorio_id = p_esc and papel in ('advogado', 'equipe') and email is not null
  union
  select lower(email) from acessos_autorizados where escritorio_id = p_esc and papel in ('advogado', 'equipe');
$$;

create or replace function public.conferir_limite_usuarios(p_esc uuid, p_email text) returns void
language plpgsql volatile security definer set search_path = public as $$
declare
  v_plano text;
  v_limite int;
  v_em_uso int;
begin
  if p_esc is null then return; end if;
  -- Trava o escritório: dois convites ao mesmo tempo não passam juntos do limite do plano
  select plano into v_plano from escritorios where id = p_esc for update;
  v_limite := limite_usuarios(v_plano);
  if v_limite is null then return; end if;
  -- Quem já conta (mudança de papel, novo convite do mesmo e-mail) não ocupa vaga nova.
  if lower(p_email) in (select usuarios_em_uso(p_esc)) then return; end if;
  select count(*) into v_em_uso from usuarios_em_uso(p_esc);
  if v_em_uso >= v_limite then
    raise exception 'O plano % permite até % usuários. Fale com a equipe Spartacus para mudar de plano.', initcap(v_plano), v_limite
      using errcode = 'P0001';
  end if;
end $$;

create or replace function public.limite_no_acesso() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.papel in ('advogado', 'equipe') then perform conferir_limite_usuarios(new.escritorio_id, new.email); end if;
  return new;
end $$;
drop trigger if exists limite_usuarios_acesso on acessos_autorizados;
create trigger limite_usuarios_acesso before insert or update on acessos_autorizados
  for each row execute function public.limite_no_acesso();

create or replace function public.limite_no_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.papel in ('advogado', 'equipe') and (old.papel not in ('advogado', 'equipe') or old.escritorio_id is distinct from new.escritorio_id) then
    perform conferir_limite_usuarios(new.escritorio_id, new.email);
  end if;
  return new;
end $$;
drop trigger if exists limite_usuarios_perfil on perfis;
create trigger limite_usuarios_perfil before update on perfis
  for each row execute function public.limite_no_perfil();

alter table perfis enable row level security;
drop policy if exists perfis_ler on perfis;
create policy perfis_ler on perfis for select to authenticated
  using (auth_id = auth.uid() or eh_plataforma() or (eh_equipe() and escritorio_id = meu_escritorio()));
drop policy if exists perfis_advogado_altera on perfis;
create policy perfis_advogado_altera on perfis for update to authenticated
  using (eh_plataforma() or (eh_advogado() and escritorio_id = meu_escritorio()))
  with check (eh_plataforma() or (eh_advogado() and escritorio_id = meu_escritorio()));

-- 3. Coleções do escritório ---------------------------------------------------------------
create or replace function public.criar_colecao(t text) returns void
language plpgsql as $$
begin
  execute format($f$
    create table if not exists public.%1$I (
      escritorio_id uuid not null default meu_escritorio() references escritorios(id) on delete cascade,
      id text not null,
      dados jsonb not null,
      atualizado_em timestamptz not null default now(),
      atualizado_por uuid default auth.uid(),
      primary key (escritorio_id, id)
    )$f$, t);
  execute format('alter table public.%I enable row level security', t);
  -- Tempo real: a equipe vê na hora o que o colega alterou (o Supabase aplica as mesmas regras de acesso)
  begin
    execute format('alter publication supabase_realtime add table public.%I', t);
  exception when duplicate_object then null;
  end;
end $$;

do $$
declare t text;
begin
  foreach t in array array[
    'config', 'corretores', 'clientes', 'processos', 'registros', 'audiencias', 'intimacoes',
    'compromissos', 'tarefas', 'mensagens', 'pedidos_protocolo', 'lancamentos',
    'atividades', 'relatorios_diarios', 'senhas', 'emails_recebidos', 'notificacoes',
    'contas_financeiras', 'contratos_honorarios', 'repasses'
  ]
  loop
    perform criar_colecao(t);
  end loop;
  foreach t in array array[
    'config', 'corretores', 'clientes', 'processos', 'registros', 'audiencias', 'intimacoes',
    'compromissos', 'tarefas', 'mensagens', 'pedidos_protocolo', 'lancamentos', 'atividades', 'emails_recebidos',
    'contas_financeiras', 'contratos_honorarios', 'repasses'
  ]
  loop
    execute format('drop policy if exists equipe_acessa on public.%I', t);
    execute format('create policy equipe_acessa on public.%I for all to authenticated
      using (escritorio_id = meu_escritorio() and eh_equipe())
      with check (escritorio_id = meu_escritorio() and eh_equipe())', t);
  end loop;
end $$;

-- Financeiro completo (contas, contratos de honorários e repasses): plano General ou acima.
-- Regra "restritiva": soma-se à regra da equipe (precisa das duas).
create or replace function public.meu_plano() returns text
language sql stable security definer set search_path = public as $$
  select e.plano from escritorios e where e.id = meu_escritorio();
$$;
grant execute on function public.meu_plano() to authenticated;
do $$
declare t text;
begin
  foreach t in array array['contas_financeiras', 'contratos_honorarios', 'repasses'] loop
    execute format('drop policy if exists plano_financeiro on public.%I', t);
    execute format('create policy plano_financeiro on public.%I as restrictive for all to authenticated
      using (ordem_plano(meu_plano()) >= ordem_plano(''general''))
      with check (ordem_plano(meu_plano()) >= ordem_plano(''general''))', t);
  end loop;
end $$;

-- Relatórios diários: cada pessoa vê e grava só o próprio; o administrador vê os de toda a equipe.
drop policy if exists relatorio_ler on relatorios_diarios;
create policy relatorio_ler on relatorios_diarios for select to authenticated
  using (escritorio_id = meu_escritorio() and (eh_advogado() or (eh_equipe() and dados->>'usuarioId' = auth.uid()::text)));
drop policy if exists relatorio_gravar on relatorios_diarios;
create policy relatorio_gravar on relatorios_diarios for insert to authenticated
  with check (escritorio_id = meu_escritorio() and eh_equipe() and dados->>'usuarioId' = auth.uid()::text);
drop policy if exists relatorio_alterar on relatorios_diarios;
create policy relatorio_alterar on relatorios_diarios for update to authenticated
  using (escritorio_id = meu_escritorio() and eh_equipe() and dados->>'usuarioId' = auth.uid()::text)
  with check (escritorio_id = meu_escritorio() and eh_equipe() and dados->>'usuarioId' = auth.uid()::text);
drop policy if exists relatorio_apagar on relatorios_diarios;
create policy relatorio_apagar on relatorios_diarios for delete to authenticated
  using (escritorio_id = meu_escritorio() and (eh_advogado() or (eh_equipe() and dados->>'usuarioId' = auth.uid()::text)));

-- Diretório de senhas: só o administrador do escritório.
drop policy if exists so_administrador on senhas;
create policy so_administrador on senhas for all to authenticated
  using (escritorio_id = meu_escritorio() and eh_advogado())
  with check (escritorio_id = meu_escritorio() and eh_advogado());

-- Notificações: cada pessoa lê, marca como lida e apaga só as suas; qualquer pessoa da equipe
-- pode criar um aviso para um colega do mesmo escritório.
drop policy if exists notif_ler on notificacoes;
create policy notif_ler on notificacoes for select to authenticated
  using (escritorio_id = meu_escritorio() and eh_equipe() and dados->>'paraId' = auth.uid()::text);
drop policy if exists notif_criar on notificacoes;
create policy notif_criar on notificacoes for insert to authenticated
  with check (escritorio_id = meu_escritorio() and eh_equipe() and dados->>'deId' = auth.uid()::text);
drop policy if exists notif_alterar on notificacoes;
create policy notif_alterar on notificacoes for update to authenticated
  using (escritorio_id = meu_escritorio() and eh_equipe() and dados->>'paraId' = auth.uid()::text)
  with check (escritorio_id = meu_escritorio() and eh_equipe() and dados->>'paraId' = auth.uid()::text);
drop policy if exists notif_apagar on notificacoes;
create policy notif_apagar on notificacoes for delete to authenticated
  using (escritorio_id = meu_escritorio() and eh_equipe() and dados->>'paraId' = auth.uid()::text);

-- Índices úteis
create index if not exists clientes_cpf on clientes (escritorio_id, (dados->>'cpf'));
create index if not exists registros_data on registros (escritorio_id, (dados->>'data'));
create index if not exists atividades_data on atividades (escritorio_id, (dados->>'data'));
create index if not exists relatorios_diarios_data on relatorios_diarios (escritorio_id, (dados->>'data'));
create index if not exists notificacoes_para on notificacoes (escritorio_id, (dados->>'paraId'));
create index if not exists emails_recebidos_cliente on emails_recebidos (escritorio_id, (dados->>'clienteId'));
create index if not exists clientes_email_gerado on clientes ((lower(dados->>'emailGerado')));

-- 4. Recepção de e-mails dos clientes (Cloudflare Email Worker) ---------------------------------
-- Uma chave por escritório. Ninguém lê esta tabela pelo app.
create table if not exists public.email_entrada_chave (
  escritorio_id uuid primary key references escritorios(id) on delete cascade,
  chave text not null unique,
  criada_em timestamptz not null default now()
);
alter table email_entrada_chave enable row level security;

create or replace function public.gerar_chave_email() returns text
language plpgsql security definer set search_path = public as $$
declare k text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  if not eh_advogado() then raise exception 'Só o administrador gera a chave dos e-mails.'; end if;
  insert into email_entrada_chave (escritorio_id, chave, criada_em) values (meu_escritorio(), k, now())
  on conflict (escritorio_id) do update set chave = excluded.chave, criada_em = now();
  return k;
end $$;
revoke execute on function public.gerar_chave_email() from public, anon;
grant execute on function public.gerar_chave_email() to authenticated;

-- Grava o e-mail no escritório (comum aos dois caminhos abaixo): confere situação, plano e módulo,
-- liga ao cliente dono do endereço e guarda em emails_recebidos. Interna: ninguém chama direto.
create or replace function public.gravar_email_recebido(
  eid uuid, p_para text, p_de text, p_assunto text, p_texto text, p_html text, p_anexos jsonb, p_recebido_em timestamptz
) returns text
language plpgsql security definer set search_path = public as $$
declare
  cid text;
  novo text := replace(gen_random_uuid()::text, '-', '');
begin
  -- E-mails dos clientes: plano Gladiador ou acima, escritório ativo e módulo ligado.
  if not exists (select 1 from escritorios where id = eid and situacao in ('implantacao', 'ativo')
                 and ordem_plano(plano) >= ordem_plano('gladiador') and not ('/emails' = any (modulos_desligados))) then
    raise exception 'E-mails dos clientes não estão incluídos no plano do escritório' using errcode = '42501';
  end if;
  select id into cid from clientes where escritorio_id = eid and lower(dados->>'emailGerado') = lower(trim(p_para)) limit 1;
  insert into emails_recebidos (escritorio_id, id, dados, atualizado_por) values (eid, novo, jsonb_build_object(
    'id', novo, 'clienteId', cid, 'para', lower(trim(p_para)), 'de', left(coalesce(p_de, ''), 300),
    'assunto', left(coalesce(p_assunto, ''), 500), 'texto', left(coalesce(p_texto, ''), 100000),
    'html', left(coalesce(p_html, ''), 300000), 'anexos', coalesce(p_anexos, '[]'::jsonb),
    'recebidoEm', coalesce(p_recebido_em, now()), 'lido', false
  ), null);
  return novo;
end $$;
revoke execute on function public.gravar_email_recebido(uuid, text, text, text, text, text, jsonb, timestamptz) from public, anon, authenticated;

-- Domínio próprio do escritório: o Worker dele manda a chave do escritório.
create or replace function public.receber_email(
  p_chave text, p_para text, p_de text, p_assunto text, p_texto text, p_html text, p_anexos jsonb, p_recebido_em timestamptz
) returns text
language plpgsql security definer set search_path = public as $$
declare eid uuid;
begin
  select escritorio_id into eid from email_entrada_chave where chave = p_chave;
  if p_chave is null or eid is null then
    raise exception 'Chave inválida' using errcode = '28000';
  end if;
  return gravar_email_recebido(eid, p_para, p_de, p_assunto, p_texto, p_html, p_anexos, p_recebido_em);
end $$;
revoke execute on function public.receber_email(text, text, text, text, text, text, jsonb, timestamptz) from public;
grant execute on function public.receber_email(text, text, text, text, text, text, jsonb, timestamptz) to anon, authenticated;

-- Domínio da plataforma (um Worker para todos): o escritório vem do fim do endereço,
-- maria.souza.k3f9.silva@clientes.spartacusadv.com.br → escritório "silva". Só o servidor chama (chave secreta).
create or replace function public.receber_email_plataforma(
  p_para text, p_de text, p_assunto text, p_texto text, p_html text, p_anexos jsonb, p_recebido_em timestamptz
) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_slug text := substring(split_part(lower(trim(p_para)), '@', 1) from '\.([a-z0-9]([a-z0-9-]*[a-z0-9])?)$');
  eid uuid;
begin
  select id into eid from escritorios where slug = v_slug;
  if v_slug is null or eid is null then
    raise exception 'Destinatário desconhecido' using errcode = 'P0002';
  end if;
  return gravar_email_recebido(eid, p_para, p_de, p_assunto, p_texto, p_html, p_anexos, p_recebido_em);
end $$;
revoke execute on function public.receber_email_plataforma(text, text, text, text, text, jsonb, timestamptz) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.receber_email_plataforma(text, text, text, text, text, jsonb, timestamptz) to service_role;
  end if;
end $$;

-- 5. Auditoria das consultas por CPF (LGPD) ---------------------------------------------
create table if not exists public.logs_cpf (
  id bigserial primary key,
  escritorio_id uuid not null default meu_escritorio() references escritorios(id) on delete cascade,
  em timestamptz not null default now(),
  auth_id uuid default auth.uid(),
  usuario_nome text,
  cpf_mascarado text not null,
  resultado text
);
alter table logs_cpf enable row level security;
drop policy if exists logs_inserir on logs_cpf;
create policy logs_inserir on logs_cpf for insert to authenticated
  with check (auth_id = auth.uid() and escritorio_id = meu_escritorio());
drop policy if exists logs_ler on logs_cpf;
create policy logs_ler on logs_cpf for select to authenticated
  using (escritorio_id = meu_escritorio() and (eh_advogado() or auth_id = auth.uid()));

-- 5b. Uso do que custa por chamada (IA e consulta por CPF): uma linha por uso, para a cota mensal do escritório.
-- Só o servidor (chave secreta) grava; o administrador e a plataforma leem. Não guarda o que foi perguntado nem o CPF.
create table if not exists public.uso_api (
  id uuid primary key default gen_random_uuid(),
  escritorio_id uuid not null references escritorios(id) on delete cascade,
  recurso text not null check (recurso in ('ia', 'cpf')),
  origem text,
  auth_id uuid,
  em timestamptz not null default now()
);
create index if not exists uso_api_mes on uso_api (escritorio_id, recurso, em);
alter table uso_api enable row level security;
drop policy if exists uso_ler on uso_api;
create policy uso_ler on uso_api for select to authenticated
  using (eh_plataforma() or (escritorio_id = meu_escritorio() and eh_advogado()));

-- Início do mês no horário de Brasília (as cotas renovam no dia 1º).
create or replace function public.inicio_do_mes() returns timestamptz
language sql stable as $$
  select date_trunc('month', now() at time zone 'America/Sao_Paulo') at time zone 'America/Sao_Paulo';
$$;

-- Reserva uma unidade se ainda houver cota. O limite do plano vem do servidor (src/lib/planos.ts).
-- Devolve { id, usado }; id nulo = cota atingida. Se a chamada falhar depois, o servidor apaga a linha.
create or replace function public.reservar_uso(p_escritorio uuid, p_recurso text, p_auth uuid, p_origem text, p_limite int) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  v_usado int;
  v_id uuid;
begin
  -- Trava o escritório: dois pedidos ao mesmo tempo não passam juntos do limite
  perform 1 from escritorios where id = p_escritorio for no key update;
  if not found then raise exception 'Escritório não encontrado.'; end if;
  select count(*) into v_usado from uso_api where escritorio_id = p_escritorio and recurso = p_recurso and em >= inicio_do_mes();
  if v_usado >= coalesce(p_limite, 0) then return jsonb_build_object('id', null, 'usado', v_usado); end if;
  insert into uso_api (escritorio_id, recurso, origem, auth_id, em) values (p_escritorio, p_recurso, left(p_origem, 60), p_auth, clock_timestamp()) returning id into v_id;
  return jsonb_build_object('id', v_id, 'usado', v_usado + 1);
end $$;

-- { "ia": 12, "cpf": 3 }: uso do escritório no mês.
create or replace function public.uso_do_mes(p_escritorio uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(recurso, n), '{}'::jsonb) from (
    select recurso, count(*) n from uso_api where escritorio_id = p_escritorio and em >= inicio_do_mes() group by recurso) x;
$$;

-- 5c. Conversas com os agentes de IA: cada pessoa vê, continua e apaga só as próprias (nem o administrador lê as dos outros).
create table if not exists public.conversas_ia (
  id uuid primary key default gen_random_uuid(),
  escritorio_id uuid not null default meu_escritorio() references escritorios(id) on delete cascade,
  auth_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  agente text not null,
  titulo text not null default '',
  processo_id text,
  mensagens jsonb not null default '[]'::jsonb,
  criada_em timestamptz not null default now(),
  atualizada_em timestamptz not null default now()
);
create index if not exists conversas_ia_lista on conversas_ia (auth_id, escritorio_id, atualizada_em desc);
alter table conversas_ia enable row level security;
drop policy if exists conversa_propria on conversas_ia;
create policy conversa_propria on conversas_ia for all to authenticated
  using (auth_id = auth.uid() and escritorio_id = meu_escritorio() and eh_equipe())
  with check (auth_id = auth.uid() and escritorio_id = meu_escritorio() and eh_equipe());

-- 6. Monitor automático (servidor próprio): última execução de cada rotina por escritório.
create table if not exists public.monitor_estado (
  escritorio_id uuid not null references escritorios(id) on delete cascade,
  id text not null,
  dados jsonb not null,
  atualizado_em timestamptz not null default now(),
  primary key (escritorio_id, id)
);
alter table monitor_estado enable row level security;
drop policy if exists monitor_ler on monitor_estado;
create policy monitor_ler on monitor_estado for select to authenticated
  using (escritorio_id = meu_escritorio() and eh_equipe());

-- 7. Console da plataforma ------------------------------------------------------------------
-- Cria o escritório, a configuração inicial e libera o e-mail do administrador (o convite por
-- e-mail é enviado pelo servidor, que tem a chave secreta).
create or replace function public.plataforma_criar_escritorio(
  p_slug text, p_nome text, p_marca jsonb, p_plano text, p_admin_email text, p_admin_nome text, p_oabs jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare eid uuid;
begin
  if not eh_plataforma() then raise exception 'Só a equipe da plataforma cria escritórios.'; end if;
  insert into escritorios (slug, nome, marca, plano, implantacao)
  values (lower(trim(p_slug)), trim(p_nome), coalesce(p_marca, '{}'::jsonb), coalesce(p_plano, 'recruta'),
          jsonb_build_object('inicio', now(), 'cadastro', jsonb_build_object('feitoEm', now(), 'por', auth.uid())))
  returning id into eid;
  insert into config (escritorio_id, id, dados) values (eid, 'escritorio', jsonb_build_object(
    'nomeEscritorio', trim(p_nome), 'oabs', coalesce(p_oabs, '[]'::jsonb),
    'feriadosExtras', '[]'::jsonb
  ));
  if coalesce(trim(p_admin_email), '') <> '' then
    insert into acessos_autorizados (escritorio_id, email, nome, papel)
    values (eid, lower(trim(p_admin_email)), coalesce(nullif(trim(p_admin_nome), ''), split_part(p_admin_email, '@', 1)), 'advogado');
  end if;
  return eid;
end $$;
revoke execute on function public.plataforma_criar_escritorio(text, text, jsonb, text, text, text, jsonb) from public, anon;
grant execute on function public.plataforma_criar_escritorio(text, text, jsonb, text, text, text, jsonb) to authenticated;

-- Números de cada escritório para a lista da plataforma.
create or replace function public.plataforma_resumo() returns table (
  id uuid, usuarios bigint, processos bigint, clientes bigint, tarefas bigint, ultimo_uso timestamptz
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not eh_plataforma() then raise exception 'Só a equipe da plataforma.'; end if;
  return query
  select e.id,
    (select count(*) from perfis p where p.escritorio_id = e.id and p.papel in ('advogado', 'equipe')),
    (select count(*) from processos x where x.escritorio_id = e.id),
    (select count(*) from clientes x where x.escritorio_id = e.id),
    (select count(*) from tarefas x where x.escritorio_id = e.id),
    (select max(x.atualizado_em) from processos x where x.escritorio_id = e.id)
  from escritorios e;
end $$;
revoke execute on function public.plataforma_resumo() from public, anon;
grant execute on function public.plataforma_resumo() to authenticated;

-- 7b. CRM de cada escritório (Evo CRM) -------------------------------------------------------
-- Instância própria de cada escritório. O token de SSO só é lido pelo servidor (chave secreta);
-- ninguém lê nem grava esta tabela pelo app (sem regras de acesso = nada liberado).
create table if not exists public.integracoes_crm (
  escritorio_id uuid primary key references escritorios(id) on delete cascade,
  url text not null,
  api_url text not null,
  caminho_sso text not null default '/api/v1/sso/spartacus',
  token text not null,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
alter table integracoes_crm enable row level security;

-- 7c. Automações ------------------------------------------------------------------------------
-- Mensalidade em atraso (A20): o servidor grava em cobranca { atrasoDesde, fatura, avisos } quando o Asaas
-- avisa o atraso; uma rotina diária avisa nos dias 1, 5 e 9 e liga somente_leitura no 11º dia.
-- Só leitura: a equipe lê e exporta tudo, mas não grava (regra restritiva abaixo). O pagamento desliga.
alter table escritorios add column if not exists cobranca jsonb not null default '{}'::jsonb;
alter table escritorios add column if not exists somente_leitura boolean not null default false;

create or replace function public.escritorio_gravavel() returns boolean
language sql stable security definer set search_path = public as $$
  select not coalesce((select e.somente_leitura from escritorios e where e.id = meu_escritorio()), false);
$$;
grant execute on function public.escritorio_gravavel() to authenticated;

do $$
declare t text;
begin
  foreach t in array array[
    'config', 'corretores', 'clientes', 'processos', 'registros', 'audiencias', 'intimacoes',
    'compromissos', 'tarefas', 'mensagens', 'pedidos_protocolo', 'lancamentos', 'atividades', 'emails_recebidos',
    'contas_financeiras', 'contratos_honorarios', 'repasses', 'relatorios_diarios', 'senhas'
  ] loop
    execute format('drop policy if exists em_dia_inserir on public.%I', t);
    execute format('drop policy if exists em_dia_alterar on public.%I', t);
    execute format('drop policy if exists em_dia_apagar on public.%I', t);
    execute format('create policy em_dia_inserir on public.%I as restrictive for insert to authenticated with check (escritorio_gravavel())', t);
    execute format('create policy em_dia_alterar on public.%I as restrictive for update to authenticated using (escritorio_gravavel())', t);
    execute format('create policy em_dia_apagar on public.%I as restrictive for delete to authenticated using (escritorio_gravavel())', t);
  end loop;
end $$;

-- Agenda em iCalendar (A15): cada pessoa gera o próprio link secreto; o servidor lê pelo token
-- (chave secreta) e devolve só os prazos, audiências e atividades dela.
create table if not exists public.agenda_links (
  token text primary key default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  escritorio_id uuid not null default meu_escritorio() references escritorios(id) on delete cascade,
  auth_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now(),
  unique (escritorio_id, auth_id)
);
alter table agenda_links enable row level security;
drop policy if exists agenda_propria on agenda_links;
create policy agenda_propria on agenda_links for all to authenticated
  using (auth_id = auth.uid() and escritorio_id = meu_escritorio() and eh_equipe())
  with check (auth_id = auth.uid() and escritorio_id = meu_escritorio() and eh_equipe());

-- 7d. Portal do cliente (A10) e pedido de documentos (A11). O cliente não tem login: entra por um link secreto e
-- confirma CPF e data de nascimento no servidor, que lê e grava com a chave secreta. A equipe cria e desativa o link
-- e confere o que chegou. Nenhuma destas tabelas é lida sem login.
create table if not exists public.portal_acessos (
  token text primary key default (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  escritorio_id uuid not null default meu_escritorio() references escritorios(id) on delete cascade,
  cliente_id text not null,
  criado_em timestamptz not null default now(),
  ultimo_acesso timestamptz,
  -- Último pedido de documentos ao cliente e quantos já foram feitos (os lembretes param depois do 4º)
  pedido_em timestamptz,
  pedidos int not null default 0,
  unique (escritorio_id, cliente_id)
);
-- Presenças confirmadas pelo cliente em audiência e perícia (chave do compromisso → quando confirmou)
alter table portal_acessos add column if not exists confirmacoes jsonb not null default '{}'::jsonb;
alter table portal_acessos enable row level security;
drop policy if exists portal_equipe on portal_acessos;
create policy portal_equipe on portal_acessos for all to authenticated
  using (escritorio_id = meu_escritorio() and eh_equipe())
  with check (escritorio_id = meu_escritorio() and eh_equipe());

create table if not exists public.portal_envios (
  id uuid primary key default gen_random_uuid(),
  escritorio_id uuid not null references escritorios(id) on delete cascade,
  cliente_id text not null,
  documento_id text,
  documento_nome text not null default '',
  nome text not null,
  tipo text not null,
  tamanho int not null,
  arquivo text not null,
  situacao text not null default 'conferir' check (situacao in ('conferir', 'aceito', 'recusado')),
  motivo text,
  enviado_em timestamptz not null default now(),
  conferido_em timestamptz,
  conferido_por uuid
);
create index if not exists portal_envios_cliente on portal_envios (escritorio_id, cliente_id, enviado_em desc);
alter table portal_envios enable row level security;
drop policy if exists envios_ler on portal_envios;
create policy envios_ler on portal_envios for select to authenticated
  using (escritorio_id = meu_escritorio() and eh_equipe());
drop policy if exists envios_conferir on portal_envios;
create policy envios_conferir on portal_envios for update to authenticated
  using (escritorio_id = meu_escritorio() and eh_equipe() and escritorio_gravavel())
  with check (escritorio_id = meu_escritorio() and eh_equipe());

-- 8. Permissões da API --------------------------------------------------------------------------
-- 8b. Contratação pelo site (Asaas) ---------------------------------------------------------------
-- Quem contrata preenche o formulário público; o servidor cria o cliente e a assinatura no Asaas e guarda
-- aqui. Quando o Asaas avisa o pagamento (webhook), o servidor chama contratacao_ativar, que cria o
-- escritório (situação ativo) e libera o e-mail do responsável como administrador.
-- Só o servidor (chave secreta) grava; a equipe da plataforma lê.
create table if not exists public.contratacoes (
  id uuid primary key default gen_random_uuid(),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  plano text not null check (plano in ('recruta', 'gladiador', 'general', 'imperador')),
  valor numeric(10, 2) not null check (valor > 0),
  escritorio_nome text not null,
  slug text not null,
  responsavel_nome text not null,
  email text not null,
  cpf_cnpj text not null,
  telefone text,
  aceite_termos_em timestamptz not null,
  aceite_versao text,
  ip text,
  asaas_cliente text,
  asaas_assinatura text unique,
  fatura_url text,
  situacao text not null default 'aguardando' check (situacao in ('aguardando', 'ativa', 'atrasada', 'cancelada')),
  escritorio_id uuid references escritorios(id) on delete set null,
  eventos jsonb not null default '[]'::jsonb
);
alter table contratacoes enable row level security;
drop policy if exists contratacoes_plataforma on contratacoes;
create policy contratacoes_plataforma on contratacoes for select to authenticated using (eh_plataforma());

create or replace function public.contratacao_ativar(p_id uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  c contratacoes%rowtype;
  eid uuid;
  s text;
  n int := 1;
begin
  select * into c from contratacoes where id = p_id for update;
  if not found then raise exception 'Contratação não encontrada.'; end if;
  -- Já tem escritório (pagamento de renovação ou volta depois de atraso): só garante plano e situação
  if c.escritorio_id is not null then
    -- Pagou: sai do atraso e do modo só leitura
    update escritorios set situacao = 'ativo', plano = c.plano, cobranca = '{}'::jsonb, somente_leitura = false
      where id = c.escritorio_id and situacao <> 'cancelado';
    update contratacoes set situacao = 'ativa', atualizado_em = now() where id = p_id;
    return c.escritorio_id;
  end if;
  -- Endereço livre: se alguém pegou o slug entre o formulário e o pagamento, usa slug-2, slug-3…
  s := c.slug;
  while exists (select 1 from escritorios where slug = s) loop
    n := n + 1;
    s := left(c.slug, 36) || '-' || n;
  end loop;
  insert into escritorios (slug, nome, marca, plano, situacao, implantacao)
  values (s, c.escritorio_nome, jsonb_build_object('nome', c.escritorio_nome), c.plano, 'ativo',
          jsonb_build_object('inicio', now(), 'origem', 'contratacao', 'contratacao', p_id))
  returning id into eid;
  insert into config (escritorio_id, id, dados) values (eid, 'escritorio', jsonb_build_object(
    'nomeEscritorio', c.escritorio_nome, 'oabs', '[]'::jsonb, 'feriadosExtras', '[]'::jsonb));
  insert into acessos_autorizados (escritorio_id, email, nome, papel)
  values (eid, lower(trim(c.email)), c.responsavel_nome, 'advogado')
  on conflict (escritorio_id, email) do nothing;
  update contratacoes set escritorio_id = eid, slug = s, situacao = 'ativa', atualizado_em = now() where id = p_id;
  return eid;
end $$;
revoke execute on function public.contratacao_ativar(uuid) from public, anon, authenticated;

-- Projetos novos do Supabase não liberam mais as tabelas do schema public para a API sozinhos
-- (sem isto aparece "permission denied for table perfis"). Quem decide o que cada pessoa vê continua
-- sendo as regras de acesso (RLS), ligadas em TODAS as tabelas acima.
-- Visitante sem login (anon) não lê tabela nenhuma: só usa marca_publica, dominio_permitido e receber_email.
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant execute on function public.eh_plataforma(), public.meu_escritorio(), public.eh_equipe(), public.eh_advogado() to authenticated;
-- Chave SECRETA (service_role), usada só pelo servidor: monitor automático, CRM por escritório,
-- e-mails da plataforma e criação de contas. Ela ignora as regras de acesso, mas projetos novos do
-- Supabase também não lhe dão permissão nas tabelas (sem isto: "permission denied for table escritorios").
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant usage on schema public to service_role;
    grant select, insert, update, delete on all tables in schema public to service_role;
    grant usage, select on all sequences in schema public to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
-- Tabela que nenhuma pessoa acessa pelo app (só as funções acima, com security definer).
revoke all on table public.email_entrada_chave from anon, authenticated;
revoke all on table public.integracoes_crm from anon, authenticated;
-- Funções internas do limite de usuários: listam e-mails, então ninguém chama direto.
revoke execute on function public.usuarios_em_uso(uuid) from public, anon, authenticated;
revoke execute on function public.conferir_limite_usuarios(uuid, text) from public, anon, authenticated;

-- Cotas: só o servidor registra e conta o uso (ninguém zera nem aumenta pelo app).
revoke insert, update, delete on table public.uso_api from anon, authenticated;
revoke execute on function public.reservar_uso(uuid, text, uuid, text, int) from public, anon, authenticated;
revoke execute on function public.uso_do_mes(uuid) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.reservar_uso(uuid, text, uuid, text, int), public.uso_do_mes(uuid) to service_role;
  end if;
end $$;

-- Portal do cliente: só o servidor registra o que o cliente enviou; a equipe só confere (situação e motivo).
revoke insert, update, delete on table public.portal_envios from anon, authenticated;
grant update (situacao, motivo, conferido_em, conferido_por) on table public.portal_envios to authenticated;

-- 9. Arquivos do escritório (Supabase Storage) ---------------------------------------------------
-- Baldes privados, uma pasta por escritório (o 1º nível do caminho é o id do escritório):
--   modelos:    modelos Word do robô gerador     <escritorio>/<id>.docx
--   documentos: pasta de cada cliente no dossiê  <escritorio>/<cliente>/<id>.<ext>
-- A equipe só lê e grava a pasta do próprio escritório. A lista dos arquivos fica nos dados do escritório.
-- (Fora do Supabase, sem o schema storage, este bloco não faz nada.)
do $$
declare
  b record;
  regra text := $r$bucket_id = %L and eh_equipe() and (storage.foldername(name))[1] = meu_escritorio()::text$r$;
begin
  if to_regclass('storage.buckets') is null or to_regclass('storage.objects') is null then return; end if;
  for b in select * from (values
    ('modelos', array['application/vnd.openxmlformats-officedocument.wordprocessingml.document']),
    ('documentos', array['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/pdf', 'image/jpeg', 'image/png'])
  ) as t(id, tipos) loop
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values (b.id, b.id, false, 10485760, b.tipos)
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;
    execute format('drop policy if exists %I on storage.objects', b.id || '_equipe_ler');
    execute format('drop policy if exists %I on storage.objects', b.id || '_equipe_gravar');
    execute format('drop policy if exists %I on storage.objects', b.id || '_equipe_alterar');
    execute format('drop policy if exists %I on storage.objects', b.id || '_equipe_apagar');
    execute format('create policy %I on storage.objects for select to authenticated using (' || regra || ')', b.id || '_equipe_ler', b.id);
    execute format('create policy %I on storage.objects for insert to authenticated with check (' || regra || ')', b.id || '_equipe_gravar', b.id);
    execute format('create policy %I on storage.objects for update to authenticated using (' || regra || ') with check (' || regra || ')', b.id || '_equipe_alterar', b.id, b.id);
    execute format('create policy %I on storage.objects for delete to authenticated using (' || regra || ')', b.id || '_equipe_apagar', b.id);
  end loop;
end $$;
-- Contratação: só o servidor (chave secreta) grava e ativa; a plataforma só lê (regra acima).
revoke insert, update, delete on table public.contratacoes from anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.contratacao_ativar(uuid) to service_role;
  end if;
end $$;
