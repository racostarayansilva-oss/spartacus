// Teste do banco: roda supabase/schema.sql num Postgres em memória (PGlite) com um auth do Supabase simulado
// e confere o isolamento entre escritórios. Uso: npm run test:banco
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';

const schema = readFileSync(process.argv[2] || new URL('../supabase/schema.sql', import.meta.url), 'utf8');
const db = new PGlite();
const ok = (c, m) => { if (!c) { console.error('FALHOU:', m); process.exitCode = 1; } else console.log('ok -', m); };

await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  -- email_confirmed_at já preenchido por padrão = Supabase com confirmação de e-mail desligada
  create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}', email_confirmed_at timestamptz default now());
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
  grant usage on schema auth to anon, authenticated;
  grant execute on function auth.uid() to anon, authenticated;
  create publication supabase_realtime;
`);
await db.exec(schema);
await db.exec(schema); // repetível
console.log('ok - schema roda duas vezes');
// As permissões da API vêm só do schema.sql (como num projeto novo do Supabase, que não libera nada sozinho).

const PLAT = '00000000-0000-0000-0000-0000000000aa';
const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const X = '00000000-0000-0000-0000-00000000000c'; // sem autorização
await db.exec(`insert into auth.users (id, email) values ('${PLAT}', 'plat@spartacus'), ('${X}', 'x@x.com');
  insert into plataforma_admins (auth_id, email) values ('${PLAT}', 'plat@spartacus');`);

const como = async (uid, sql, params) => {
  await db.exec(`reset role; select set_config('app.uid', '${uid}', false); set role authenticated;`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role'); }
};

// Plataforma cria dois escritórios
const e1 = (await como(PLAT, `select plataforma_criar_escritorio('silva', 'Silva Adv', '{}', 'gladiador', 'Ana@Silva.com', 'Ana', '[{"numero":"1","uf":"SP"}]') id`)).rows[0].id;
const e2 = (await como(PLAT, `select plataforma_criar_escritorio('souza', 'Souza Adv', '{}', 'recruta', 'beto@souza.com', 'Beto', '[]') id`)).rows[0].id;
ok(e1 && e2, 'plataforma cria escritórios');
let erro = null;
try { await como(A, `select plataforma_criar_escritorio('zzz', 'Z', '{}', 'recruta', '', '', '[]')`); } catch (e) { erro = e.message; }
ok(/plataforma/.test(erro || ''), 'quem não é da plataforma não cria escritório');

// Logins criados depois da autorização entram direto no escritório certo
await db.exec(`insert into auth.users (id, email) values ('${A}', 'ana@silva.com'), ('${B}', 'beto@souza.com')`);
const pa = (await db.query(`select escritorio_id, papel from perfis where auth_id = $1`, [A])).rows[0];
ok(pa.escritorio_id === e1 && pa.papel === 'advogado', 'administrador ligado ao escritório pelo e-mail (sem diferenciar maiúsculas)');
const px = (await db.query(`select escritorio_id, papel from perfis where auth_id = $1`, [X])).rows[0];
ok(px.escritorio_id === null && px.papel === 'pendente', 'login sem autorização fica pendente e sem escritório');

// Dados isolados
await como(A, `insert into processos (escritorio_id, id, dados) values ($1, 'p1', '{"id":"p1"}')`, [e1]);
await como(A, `insert into processos (id, dados) values ('p2', '{"id":"p2"}')`); // padrão = meu escritório
await como(B, `insert into processos (escritorio_id, id, dados) values ($1, 'p1', '{"id":"p1","de":"souza"}')`, [e2]); // mesmo id, outro escritório
const va = (await como(A, `select id, dados->>'de' de from processos order by id`)).rows;
const vb = (await como(B, `select id, dados->>'de' de from processos order by id`)).rows;
ok(va.length === 2 && va.every((r) => r.de === null), 'A vê só os 2 processos dele');
ok(vb.length === 1 && vb[0].de === 'souza', 'B vê só o dele (mesmo id não colide)');
erro = null;
try { await como(B, `insert into processos (escritorio_id, id, dados) values ($1, 'invasao', '{}')`, [e1]); } catch (e) { erro = e.message; }
ok(/row-level security/.test(erro || ''), 'B não grava no escritório de A');
const apagou = await como(B, `delete from processos where escritorio_id = $1 returning id`, [e1]);
ok(apagou.rows.length === 0, 'B não apaga dados de A');
ok((await como(X, `select * from processos`)).rows.length === 0, 'pendente não vê nada');
ok((await como(B, `select auth_id from perfis`)).rows.length === 1, 'B não vê a equipe de A');

// Upsert como o app faz
await como(A, `insert into processos (escritorio_id, id, dados) values ($1, 'p1', '{"id":"p1","v":2}') on conflict (escritorio_id, id) do update set dados = excluded.dados`, [e1]);
ok((await como(A, `select dados->>'v' v from processos where id='p1'`)).rows[0].v === '2', 'upsert por (escritorio_id, id)');

// Marca: pública pelo subdomínio, alterada só pelo administrador
await db.exec('reset role');
const marca = (await db.query(`select marca_publica('silva.spartacus.adv.br') m`)).rows[0].m;
ok(marca && marca.slug === 'silva', 'marca pública pelo subdomínio');
await como(A, `select alterar_marca('{"nome":"Silva & Cia","corPrimaria":"#112233"}')`);
ok((await db.query(`select nome from escritorios where id = $1`, [e1])).rows[0].nome === 'Silva & Cia', 'administrador troca a marca');
erro = null;
try { await como(X, `select alterar_marca('{"nome":"hack"}')`); } catch (e) { erro = e.message; }
ok(/administrador/.test(erro || ''), 'pendente não troca marca');
ok((await como(B, `select id from escritorios`)).rows.length === 1, 'B só lê o próprio escritório');

// Domínio próprio único
await como(PLAT, `update escritorios set dominios = '{Sistema.Silva.com.br}' where id = $1`, [e1]);
erro = null;
try { await como(PLAT, `update escritorios set dominios = '{sistema.silva.com.br}' where id = $1`, [e2]); } catch (e) { erro = e.message; }
ok(/Domínio já usado/.test(erro || ''), 'domínio não pode ir para dois escritórios');
ok((await db.query(`select dominio_permitido('sistema.silva.com.br') d`)).rows[0].d === true, 'domínio próprio liberado para HTTPS');
ok((await db.query(`select marca_publica('sistema.silva.com.br') m`)).rows[0].m.slug === 'silva', 'marca pelo domínio próprio');

// Suspensão corta o acesso
await como(PLAT, `update escritorios set situacao = 'suspenso' where id = $1`, [e1]);
ok((await como(A, `select * from processos`)).rows.length === 0, 'escritório suspenso não acessa os dados');

// E-mails: chave por escritório
await como(PLAT, `update escritorios set situacao = 'ativo' where id = $1`, [e1]);
const chave = (await como(A, `select gerar_chave_email() k`)).rows[0].k;
await db.exec(`set role anon`);
await db.query(`select receber_email($1, 'x@y', 'de', 'assunto', 'texto', '', '[]', now())`, [chave]);
let anonLeu = true;
try { await db.query(`select * from perfis`); } catch { anonLeu = false; }
await db.exec('reset role');
ok(!anonLeu, 'visitante sem login não lê tabelas');
let chaveLida = true;
try { await como(A, `select * from email_entrada_chave`); } catch { chaveLida = false; }
ok(!chaveLida, 'ninguém lê a chave dos e-mails pelo app');
await db.query(`insert into integracoes_crm (escritorio_id, url, api_url, token) values ($1, 'https://crm', 'https://api', 'segredo')`, [e1]);
let crmLido = true;
try { await como(A, `select token from integracoes_crm`); } catch { crmLido = false; }
ok(!crmLido, 'nem o administrador lê o token do CRM pelo app');
ok((await como(A, `select * from emails_recebidos`)).rows.length === 1 && (await como(B, `select * from emails_recebidos`)).rows.length === 0, 'e-mail cai só no escritório da chave');

// E-mails: só a partir do plano Gladiador
await como(PLAT, `update escritorios set plano = 'recruta' where id = $1`, [e1]);
await db.exec(`set role anon`);
let recusou = false;
try { await db.query(`select receber_email($1, 'x@y', 'de', 'assunto', 'texto', '', '[]', now())`, [chave]); } catch { recusou = true; }
await db.exec('reset role');
ok(recusou && (await como(A, `select * from emails_recebidos`)).rows.length === 1, 'plano Recruta não recebe e-mails dos clientes');
await como(PLAT, `update escritorios set plano = 'gladiador' where id = $1`, [e1]);

// E-mails pelo domínio da plataforma: o escritório vem do fim do endereço
await como(A, `insert into clientes (id, dados) values ('cli-m', '{"id":"cli-m","nome":"Maria","emailGerado":"maria.souza.k3f9.silva@clientes.spartacus.adv.br"}')`);
const idPlat = (await db.query(`select receber_email_plataforma('Maria.Souza.K3F9.Silva@clientes.spartacus.adv.br', 'gov.br', 'Código', '123', '', '[]', now()) id`)).rows[0].id;
const recebido = (await como(A, `select dados->>'clienteId' c from emails_recebidos where id = $1`, [idPlat])).rows[0];
ok(recebido?.c === 'cli-m', 'domínio da plataforma: e-mail cai no escritório e no cliente certos');
ok((await como(B, `select id from emails_recebidos where id = $1`, [idPlat])).rows.length === 0, 'domínio da plataforma: outro escritório não vê');
erro = null;
try { await db.query(`select receber_email_plataforma('x.k3f9.naoexiste@clientes.spartacus.adv.br', '', '', '', '', '[]', now())`); } catch (e) { erro = e.message; }
ok(/Destinatário desconhecido/.test(erro || ''), 'domínio da plataforma: escritório inexistente é recusado');
erro = null;
try { await db.query(`select receber_email_plataforma('x.k3f9.souza@clientes.spartacus.adv.br', '', '', '', '', '[]', now())`); } catch (e) { erro = e.message; }
ok(/plano/.test(erro || ''), 'domínio da plataforma: escritório no Recruta é recusado');
let chamou = true;
try { await como(A, `select receber_email_plataforma('a.b.silva@x', '', '', '', '', '[]', now())`); } catch { chamou = false; }
let anonChamou = true;
await db.exec(`set role anon`);
try { await db.query(`select receber_email_plataforma('a.b.silva@x', '', '', '', '', '[]', now())`); } catch { anonChamou = false; }
await db.exec('reset role');
ok(!chamou && !anonChamou, 'só o servidor (chave secreta) grava pelo domínio da plataforma');

// Financeiro completo: só a partir do General (e1 está no Gladiador)
erro = null;
try { await como(A, `insert into contratos_honorarios (id, dados) values ('ct1', '{}')`); } catch (e) { erro = e.message; }
ok(/row-level security/.test(erro || ''), 'plano Gladiador não grava contratos de honorários');
await como(PLAT, `update escritorios set plano = 'general' where id = $1`, [e1]);
await como(A, `insert into contratos_honorarios (id, dados) values ('ct1', '{}')`);
ok((await como(A, `select id from contratos_honorarios`)).rows.length === 1 && (await como(B, `select id from contratos_honorarios`)).rows.length === 0, 'plano General grava contratos, só no próprio escritório');
await como(PLAT, `update escritorios set plano = 'gladiador' where id = $1`, [e1]);
ok((await como(A, `select id from contratos_honorarios`)).rows.length === 0, 'ao voltar para o Gladiador, os contratos ficam guardados mas fora de alcance');

// Limite de usuários do plano (Recruta = 3: Beto + 2)
await como(B, `insert into acessos_autorizados (escritorio_id, email, nome, papel) values ($1, 'c1@souza.com', 'C1', 'equipe'), ($1, 'c2@souza.com', 'C2', 'equipe')`, [e2]);
erro = null;
try { await como(B, `insert into acessos_autorizados (escritorio_id, email, nome, papel) values ($1, 'c3@souza.com', 'C3', 'equipe')`, [e2]); } catch (e) { erro = e.message; }
ok(/permite até 3 usuários/.test(erro || ''), 'plano Recruta recusa o 4º usuário');
await como(B, `insert into acessos_autorizados (escritorio_id, email, nome, papel) values ($1, 'cli@souza.com', 'Cliente', 'cliente')`, [e2]);
ok(true, 'cliente não conta no limite de usuários');
await como(B, `update acessos_autorizados set nome = 'C1 novo' where escritorio_id = $1 and email = 'c1@souza.com'`, [e2]);
ok(true, 'alterar quem já conta não ocupa vaga');
await como(PLAT, `update escritorios set plano = 'imperador' where id = $1`, [e2]);
await como(B, `insert into acessos_autorizados (escritorio_id, email, nome, papel) values ($1, 'c3@souza.com', 'C3', 'equipe')`, [e2]);
ok(true, 'plano Imperador não tem limite');
erro = null;
try { await como(PLAT, `update escritorios set plano = 'diamante' where id = $1`, [e2]); } catch (e) { erro = e.message; }
ok(/check/i.test(erro || ''), 'só aceita os 4 planos');
let listou = true;
try { await como(A, `select * from usuarios_em_uso($1)`, [e2]); } catch { listou = false; }
ok(!listou, 'ninguém lista os e-mails de outro escritório pelo limite');

// Chave secreta (servidor): lê todos os escritórios e grava e-mails da plataforma, como num projeto novo do Supabase
await db.exec('set role service_role');
const nEsc = (await db.query(`select count(*)::int n from escritorios`)).rows[0].n;
const nCrm = (await db.query(`select count(*)::int n from integracoes_crm`)).rows[0].n;
const idServ = (await db.query(`select receber_email_plataforma('maria.souza.k3f9.silva@clientes.spartacus.adv.br', '', 'pelo servidor', '', '', '[]', now()) id`)).rows[0].id;
await db.query(`update processos set dados = dados where escritorio_id = $1`, [e1]);
await db.exec('reset role');
ok(nEsc === 2 && nCrm === 1 && !!idServ, 'chave secreta do servidor lê escritórios, CRM e grava e-mails');

// Resumo da plataforma
ok((await como(PLAT, `select count(*)::int n from plataforma_resumo()`)).rows[0].n >= 2, 'resumo da plataforma');

// Contratação pelo site (Asaas): só o servidor ativa; cria o escritório, libera o responsável e não duplica
await db.exec('set role service_role');
const ct = (await db.query(`insert into contratacoes (plano, valor, escritorio_nome, slug, responsavel_nome, email, cpf_cnpj, aceite_termos_em)
  values ('gladiador', 199.9, 'Costa Advocacia', 'silva', 'Ana Costa', 'Ana@Costa.adv.br', '52998224725', now()) returning id`)).rows[0].id;
const ea = (await db.query(`select contratacao_ativar($1) id`, [ct])).rows[0].id;
const eb = (await db.query(`select contratacao_ativar($1) id`, [ct])).rows[0].id;
const novo = (await db.query(`select slug, plano, situacao from escritorios where id = $1`, [ea])).rows[0];
const lib = (await db.query(`select papel from acessos_autorizados where escritorio_id = $1 and email = 'ana@costa.adv.br'`, [ea])).rows[0];
const sit = (await db.query(`select situacao, slug from contratacoes where id = $1`, [ct])).rows[0];
await db.exec('reset role');
ok(ea === eb && novo.slug === 'silva-2' && novo.plano === 'gladiador' && novo.situacao === 'ativo', 'pagamento cria o escritório uma vez só, com endereço livre (silva-2)');
ok(lib?.papel === 'advogado' && sit.situacao === 'ativa' && sit.slug === 'silva-2', 'responsável liberado como administrador e contratação ativa');
erro = '';
try { await como(A, `select contratacao_ativar($1)`, [ct]); } catch (e) { erro = e.message; }
ok(/permission denied/i.test(erro), 'usuário comum não ativa contratação');
erro = '';
try {
  await como(PLAT, `insert into contratacoes (plano, valor, escritorio_nome, slug, responsavel_nome, email, cpf_cnpj, aceite_termos_em)
    values ('recruta', 1, 'x', 'x', 'x', 'x', 'x', now())`);
} catch (e) { erro = e.message; }
ok(/permission denied|row-level/i.test(erro), 'nem a plataforma grava contratação pelo app (só o servidor)');
ok((await como(PLAT, `select count(*)::int n from contratacoes`)).rows[0].n === 1, 'plataforma lê as contratações');
ok((await como(A, `select count(*)::int n from contratacoes`)).rows[0].n === 0, 'escritório não vê contratações');

// Mensalidade em atraso (A20): só leitura bloqueia gravação, mas não a leitura; o pagamento libera
await db.exec('set role service_role');
await db.query(`update escritorios set somente_leitura = true, cobranca = '{"atrasoDesde":"2026-12-01"}' where id = $1`, [e1]);
await db.exec('reset role');
ok((await como(A, `select count(*)::int n from processos`)).rows[0].n === 2, 'só leitura: a equipe continua lendo');
erro = '';
try { await como(A, `insert into processos (id, dados) values ('p9', '{}')`); } catch (e) { erro = e.message; }
ok(/row-level/i.test(erro), 'só leitura: não grava processo novo');
const alterou = (await como(A, `update processos set dados = '{"x":1}' where id = 'p1' returning id`)).rows.length;
ok(alterou === 0, 'só leitura: não altera');
erro = '';
try { await como(A, `update escritorios set somente_leitura = false where id = $1`, [e1]); } catch (e) { erro = e.message; }
ok((await db.query(`select somente_leitura from escritorios where id = $1`, [e1])).rows[0].somente_leitura === true, 'o escritório não tira o próprio bloqueio');
await como(B, `insert into processos (id, dados) values ('pb2', '{}')`);
ok(true, 'outro escritório em dia grava normalmente');
await db.exec('set role service_role');
const ctB = (await db.query(`insert into contratacoes (plano, valor, escritorio_nome, slug, responsavel_nome, email, cpf_cnpj, aceite_termos_em, escritorio_id)
  values ('gladiador', 199.9, 'Silva', 'silva', 'Ana', 'ana@silva.com', '52998224725', now(), $1) returning id`, [e1])).rows[0].id;
await db.query(`select contratacao_ativar($1)`, [ctB]);
const depois = (await db.query(`select somente_leitura, cobranca from escritorios where id = $1`, [e1])).rows[0];
await db.exec('reset role');
ok(depois.somente_leitura === false && !depois.cobranca.atrasoDesde, 'pagamento tira o modo só leitura e limpa o atraso');
await como(A, `insert into processos (id, dados) values ('p9', '{}')`);
ok(true, 'depois de pagar, grava de novo');

// Agenda em iCalendar (A15): cada um gera e vê só o próprio link
const tokA = (await como(A, `insert into agenda_links default values returning token`)).rows[0].token;
ok(/^[0-9a-f]{64}$/.test(tokA), 'link da agenda com token de 64 caracteres');
ok((await como(B, `select count(*)::int n from agenda_links`)).rows[0].n === 0, 'ninguém vê o link de outra pessoa');
erro = '';
try { await como(B, `insert into agenda_links (escritorio_id, auth_id) values ($1, $2)`, [e1, A]); } catch (e) { erro = e.message; }
ok(/row-level/i.test(erro), 'não cria link em nome de outra pessoa');

// Brecha entre escritórios: o administrador de A não cria um login que entra em B
const esp = (await como(PLAT, `select plataforma_criar_escritorio('espiao', 'Espião', '{}', 'gladiador', 'chefe@espiao.com', 'Chefe', '[]') id`)).rows[0].id;
await db.exec(`insert into acessos_autorizados (escritorio_id, email, nome, papel, criado_em) values ('${esp}', 'vitima@x.com', 'V', 'equipe', now() - interval '1 day')`);
await db.exec(`insert into acessos_autorizados (escritorio_id, email, nome, papel) values ('${e2}', 'vitima@x.com', 'Vítima', 'advogado')`);
const V = '00000000-0000-0000-0000-0000000000d1';
// conta criada pelo administrador do Espião (server/contas.ts grava o escritório em app_metadata)
await db.exec(`insert into auth.users (id, email, raw_app_meta_data) values ('${V}', 'vitima@x.com', '{"escritorio_id":"${esp}"}')`);
const pv = (await db.query(`select escritorio_id, papel from perfis where auth_id = $1`, [V])).rows[0];
ok(pv.escritorio_id === esp && pv.papel === 'equipe', 'conta criada pelo administrador fica só no escritório dele (não pega a autorização de outro)');

// Cadastro próprio com confirmação de e-mail ligada: só entra no escritório depois de confirmar
await db.exec(`insert into acessos_autorizados (escritorio_id, email, nome, papel) values ('${e2}', 'nova@souza.com', 'Nova', 'equipe')`);
const N = '00000000-0000-0000-0000-0000000000d2';
await db.exec(`insert into auth.users (id, email, email_confirmed_at) values ('${N}', 'nova@souza.com', null)`);
ok((await db.query(`select escritorio_id from perfis where auth_id = $1`, [N])).rows[0].escritorio_id === null, 'cadastro sem e-mail confirmado fica pendente');
await db.exec(`update auth.users set email_confirmed_at = now() where id = '${N}'`);
const pn = (await db.query(`select escritorio_id, papel from perfis where auth_id = $1`, [N])).rows[0];
ok(pn.escritorio_id === e2 && pn.papel === 'equipe', 'ao confirmar o e-mail, entra no escritório que autorizou');

// Cliente e bloqueado não leem o cadastro do escritório (WhatsApp, fatura, domínios)
await db.exec(`update perfis set papel = 'cliente' where auth_id = '${N}'`);
ok((await como(N, `select * from escritorios`)).rows.length === 0, 'cliente não lê o cadastro do escritório');
ok((await como(B, `select * from escritorios`)).rows.length === 1, 'equipe continua lendo o próprio escritório');

// Cotas de IA e CPF: só o servidor registra; bloqueia no limite; renova no mês; cada escritório tem a sua
await db.exec('set role service_role');
const reservar = async (e, rec, lim) => (await db.query(`select reservar_uso($1, $2, $3, 'teste', $4) r`, [e, rec, A, lim])).rows[0].r;
const u1 = await reservar(e1, 'ia', 2);
const u2 = await reservar(e1, 'ia', 2);
const u3 = await reservar(e1, 'ia', 2);
ok(u1.id && u1.usado === 1 && u2.id && u2.usado === 2 && u3.id === null && u3.usado === 2, 'cota: libera até o limite e recusa o seguinte');
ok((await reservar(e2, 'ia', 2)).id && (await reservar(e1, 'cpf', 1)).id, 'cota: outro escritório e outro recurso contam à parte');
ok((await reservar(e1, 'cpf', 0)).id === null, 'cota: plano sem o recurso (0) não libera');
await db.query(`delete from uso_api where id = $1`, [u2.id]);
ok((await reservar(e1, 'ia', 2)).id, 'cota: unidade devolvida (chamada que falhou) volta a valer');
await db.query(`update uso_api set em = inicio_do_mes() - interval '1 second' where escritorio_id = $1 and recurso = 'ia'`, [e1]);
ok((await reservar(e1, 'ia', 2)).usado === 1, 'cota: o uso do mês anterior não conta');
const um = (await db.query(`select uso_do_mes($1) u`, [e1])).rows[0].u;
ok(um.ia === 1 && um.cpf === 1, 'cota: uso do mês por recurso');
await db.exec('reset role');
const negado = async (sql, params) => { try { await como(A, sql, params); return false; } catch (e) { return /permission denied/i.test(e.message); } };
ok(await negado(`delete from uso_api`) && await negado(`insert into uso_api (escritorio_id, recurso) values ($1, 'ia')`, [e1]) && await negado(`update uso_api set em = now()`), 'cota: nem o administrador altera o uso pelo app');
ok(await negado(`select reservar_uso($1, 'ia', null, '', 9999)`, [e2]) && await negado(`select uso_do_mes($1)`, [e2]), 'cota: ninguém chama as funções de cota pelo app');
const lidos = (await como(A, `select distinct escritorio_id from uso_api`)).rows;
ok(lidos.length === 1 && lidos[0].escritorio_id === e1, 'cota: o administrador lê só o uso do próprio escritório');

// Conversas com os agentes: cada pessoa só alcança as próprias
const C = '00000000-0000-0000-0000-00000000000d'; // colega de A no mesmo escritório
await como(A, `insert into acessos_autorizados (escritorio_id, email, nome, papel) values ($1, 'caio@silva.com', 'Caio', 'equipe')`, [e1]);
await db.exec(`insert into auth.users (id, email) values ('${C}', 'caio@silva.com')`);
const gravar = (quem, id, msgs) => como(quem, `insert into conversas_ia (id, agente, titulo, mensagens) values ($1, 'atena', 'Tema', $2) on conflict (id) do update set mensagens = excluded.mensagens`, [id, JSON.stringify(msgs)]);
const CONV = '00000000-0000-0000-0000-0000000000c1';
await gravar(C, CONV, [{ papel: 'usuario', texto: 'oi' }]);
await gravar(C, CONV, [{ papel: 'usuario', texto: 'oi' }, { papel: 'agente', texto: 'olá' }]);
const minhas = (await como(C, `select escritorio_id, jsonb_array_length(mensagens) n from conversas_ia`)).rows;
ok(minhas.length === 1 && minhas[0].n === 2 && minhas[0].escritorio_id === e1, 'conversas: a pessoa grava, continua e lê a própria');
ok((await como(A, `select id from conversas_ia`)).rows.length === 0 && (await como(B, `select id from conversas_ia`)).rows.length === 0, 'conversas: nem o administrador nem outro escritório leem');
ok((await como(A, `delete from conversas_ia where id = $1 returning id`, [CONV])).rows.length === 0, 'conversas: ninguém apaga a de outra pessoa');
erro = null;
try { await gravar(A, CONV, []); } catch (e) { erro = e.message; }
ok(/row-level security/.test(erro || ''), 'conversas: ninguém altera a de outra pessoa');
erro = null;
try { await como(A, `insert into conversas_ia (agente, auth_id) values ('atena', $1)`, [C]); } catch (e) { erro = e.message; }
ok(/row-level security/.test(erro || ''), 'conversas: ninguém grava em nome de outra pessoa');
ok((await como(C, `delete from conversas_ia where id = $1 returning id`, [CONV])).rows.length === 1, 'conversas: a pessoa apaga a própria');

// Portal do cliente: a equipe cria o link e confere; só o servidor registra envios; nada cruza escritórios
const tk = (await como(C, `insert into portal_acessos (cliente_id) values ('cli1') returning token, escritorio_id`)).rows[0];
ok(/^[0-9a-f]{64}$/.test(tk.token) && tk.escritorio_id === e1, 'portal: a equipe cria o link do cliente');
ok((await como(B, `select token from portal_acessos`)).rows.length === 0 && (await como(X, `select token from portal_acessos`)).rows.length === 0, 'portal: outro escritório e quem está pendente não veem o link');
ok(await negado(`insert into portal_envios (escritorio_id, cliente_id, nome, tipo, tamanho, arquivo) values ($1, 'cli1', 'a', 'b', 1, 'c')`, [e1]), 'portal: a equipe não registra envio no lugar do cliente');
await db.exec('set role service_role');
const env1 = (await db.query(`insert into portal_envios (escritorio_id, cliente_id, nome, tipo, tamanho, arquivo) values ($1, 'cli1', 'rg.jpg', 'image/jpeg', 10, 'x') returning id`, [e1])).rows[0].id;
await db.exec('reset role');
ok((await como(B, `update portal_envios set situacao = 'aceito' returning id`)).rows.length === 0, 'portal: outro escritório não confere');
ok(await negado(`update portal_envios set arquivo = 'outro'`) && await negado(`delete from portal_envios`), 'portal: a equipe não troca nem apaga o registro do envio');
await db.query(`update escritorios set somente_leitura = true where id = $1`, [e1]);
ok((await como(C, `update portal_envios set situacao = 'aceito' where id = $1 returning id`, [env1])).rows.length === 0, 'portal: em só leitura não confere');
await db.query(`update escritorios set somente_leitura = false where id = $1`, [e1]);
ok((await como(C, `update portal_envios set situacao = 'aceito' where id = $1 returning id`, [env1])).rows.length === 1, 'portal: a equipe confere o envio');
await db.exec('set role anon');
let semLogin = 0;
for (const t of ['portal_acessos', 'portal_envios', 'conversas_ia']) { try { await db.query(`select 1 from ${t}`); } catch (e) { if (/permission denied/.test(e.message)) semLogin++; } }
await db.exec('reset role');
ok(semLogin === 3, 'portal e conversas: ninguém lê sem login');

console.log(process.exitCode ? 'HÁ FALHAS' : 'TUDO OK');
