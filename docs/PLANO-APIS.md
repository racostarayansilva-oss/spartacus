# Plano de implementação das APIs

Ordem: da mais simples para a mais complexa. Cada etapa só começa quando a anterior está no ar e testada, porque as de cima dependem das regras criadas nas de baixo.

## Como está hoje

Todas as rotas passam por `server/rotas.ts` (Vercel: `api/router.ts`; servidor próprio: `server/servidor.ts`). Cada rota tem um nível de acesso: `aberta`, `logado`, `equipe` ou `administrador`. O login é validado no Supabase (`server/auth.ts`) e as tabelas são protegidas por RLS (`supabase/schema.sql`).

| Rota | Acesso hoje | Custo externo |
|---|---|---|
| `GET status` | administrador | — |
| `POST email/entrada` | aberta (chave do escritório) | — |
| `GET processo/:numero` (DataJud) | equipe | gratuito, com limite |
| `GET publicacoes`, `publicacoes/pagina` (DJEN) | equipe | gratuito, com limite |
| `GET normas/*`, `norma/*`, `senado/norma` | equipe | — |
| `GET tst`, `tcu`, `carf`, `camara`, `stj` | equipe | — |
| `POST ia/resumo-processo`, `ia/resumir-fala` | equipe | **pago por uso** |
| `POST cpf` | logado (cliente só o próprio CPF) | **pago por consulta**, LGPD |
| `POST crm/sessao` | equipe | — |
| `GET monitor/estado`, `POST monitor/executar` | equipe / administrador (só servidor próprio) | — |

### Falhas de regra de negócio encontradas

1. **Plano em dois lugares.** A plataforma grava `escritorios.plano` (essencial, profissional, diamante), mas os recursos Diamante leem `config.plano` (essencial, diamante). Esse campo é editável em Configurações, e a tabela `config` aceita gravação de qualquer pessoa da equipe. **Qualquer pessoa da equipe pode se dar o plano Diamante.**
2. **Módulos desligados só somem da tela.** `modulos_desligados` é conferido no navegador (`src/menu.ts`), não na API nem no banco. Quem chama a API direto usa módulo não contratado.
3. **Escritório suspenso ainda usa a API.** `autenticar()` não confere `escritorios.situacao`; o RLS bloqueia as tabelas, mas DJEN, DataJud, IA e CPF continuam respondendo.
4. **DJEN aceita qualquer OAB.** `publicacoes?oab=` não confere se a OAB é do escritório.
5. **Sem cota nem registro de uso** para IA e CPF, que custam por chamada.
6. **Convite por e-mail não existe.** O schema diz que o servidor envia o convite, mas não há rota.

## Papéis e planos

### Papéis (já existem)

| Papel | Quem é | Pode |
|---|---|---|
| Plataforma | equipe Spartacus (`plataforma_admins`) | criar escritórios, mudar plano, situação, módulos e domínios |
| Administrador (`advogado`) | dono do escritório | tudo do escritório + equipe, marca, integrações, senhas |
| Equipe | colaboradores | trabalho do dia a dia; não mexe em equipe, integrações e senhas |
| Cliente | cliente do escritório | só o que é dele (hoje: consulta do próprio CPF) |
| Pendente / bloqueado | sem acesso | nada |

### Planos (em vigor, `src/lib/planos.ts`)

| Recurso | Recruta | Gladiador | General | Imperador |
|---|---|---|---|---|
| Clientes, processos, prazos, atividades, documentos, normas, publicações | ✓ | ✓ | ✓ | ✓ |
| Lançamentos financeiros e RPVs | ✓ | ✓ | ✓ | ✓ |
| Monitor automático DJEN + DataJud | — | ✓ | ✓ | ✓ |
| E-mails dos clientes | — | ✓ | ✓ | ✓ |
| Resumo por IA e ditado | — | ✓ | ✓ | ✓ |
| Consulta por CPF | — | — | ✓ | ✓ |
| CRM (instância própria) | — | — | ✓ | ✓ |
| Painel avançado (carga da equipe, placar, calculadora de RPV) | — | — | ✓ | ✓ |
| Financeiro completo (contratos, fluxo, DRE, contas, repasses) | — | — | ✓ | ✓ |
| Usuários (equipe + administradores) | até 3 | até 10 | até 25 | sem limite |
| Cota mensal de IA (resumo, ditado e agentes somados) | — | 100 | 300 | 1.000 |
| Cota mensal de consultas de CPF | — | — | 50 | 200 |

As cotas são por escritório, bloqueiam ao atingir e renovam no dia 1º (horário de Brasília). Ficam em `COTAS`, em `src/lib/planos.ts`.

### Andamento

- **Etapa 0 feita:** plano único no banco, seletor removido de Configurações, sessão da API com plano e situação, recurso por rota (IA, ditado, CPF, CRM, monitor), limite de usuários e financeiro completo conferidos também no banco.
- **Etapa 6 em parte:** criação de contas pelo administrador (`POST /api/equipe/contas`), com senha provisória.
- **Etapa 5 em parte:** CRM por escritório, com o token só no servidor.
- Falhas 1, 2, 3 e 6 da lista acima resolvidas; 4 e 5 resolvidas abaixo.
- **DJEN por OAB travado** (`server/oab.ts`): as rotas `publicacoes` e `publicacoes/pagina` só aceitam as OABs de `config.oabs` do escritório (403 para as outras).
- **Cotas de IA e CPF feitas** (`server/cotas.ts`, tabela `uso_api`): a unidade é reservada antes da chamada e volta se ela falhar (CPF não encontrado conta). 429 ao atingir. `GET /api/uso` mostra o uso do mês. Precisa de `SUPABASE_SECRET_KEY` no servidor e do `supabase/schema.sql` atual no banco. Ainda faltam: custo estimado, cota extra por escritório e, no CPF, finalidade e retenção dos registros.

Regra geral: **o plano define o máximo; a plataforma ainda pode desligar módulos** (`modulos_desligados`) por escritório. Um recurso está liberado quando o plano inclui **e** o módulo não está desligado **e** o escritório está em implantação ou ativo.

## Etapas

### Etapa 0 — Base: uma regra só, conferida no servidor

Sem isto, nenhuma API nova respeita plano nem privilégio. **Primeira coisa a fazer.**

- **Catálogo único de planos** em `src/lib/planos.ts`, usado pela tela e pelo servidor: recursos de cada plano, módulo (rota) de cada recurso, cotas e limite de usuários.
- **`config.plano` deixa de existir.** `ehDiamante()` passa a ler `escritorios.plano` (vem em `useMarca().escritorio.plano`). Tirar o seletor de plano de Configurações. Migração: ignorar o campo antigo.
- **Sessão com o escritório.** `autenticar()` passa a trazer `situacao`, `plano` e `modulos_desligados` do escritório (uma consulta a mais, no mesmo cache de 60 s). Escritório suspenso ou cancelado → 403.
- **Cada rota declara o recurso que usa**, além do papel: `['GET', /^publicacoes$/, h, 'equipe', 'djen']`. Um `exigirRecurso(sessao, recurso)` confere plano + módulo e responde 403 com "Recurso disponível no plano X".
- **No banco:** função `recurso_liberado(recurso text)` para as políticas das tabelas de módulos pagos (ex.: `emails_recebidos`, `senhas`), para a regra valer também fora da API.
- **Teste:** casos em `server/auth.test.ts` e `scripts/testar-banco.mjs` (plano, módulo, suspenso, papel).

### Etapa 1 — Consultas abertas, sem custo (simples)

Normas, Senado, TST, TCU, STJ, CARF, Câmara e DataJud por número.

- Já funcionam; só ganham o recurso da etapa 0 (`normas`, `jurisprudencia`, `datajud`).
- **Cache no servidor** (as respostas mudam pouco): normas 7 dias, jurisprudência 1 dia, DataJud 6 horas.
- **Limite por escritório** contra abuso (ex.: 300 chamadas por hora), mesmo sem custo, para não estourar o limite das fontes públicas.

### Etapa 2 — Dados do próprio escritório (DJEN e monitor)

- **DJEN só nas OABs do escritório.** A rota lê `config.oabs` do escritório e recusa OAB de fora (403). Sem o parâmetro, busca em todas as do escritório.
- **Monitor** (`monitor/estado`, `monitor/executar`): recurso `monitor` (Profissional+). O agendador também pula escritórios sem o recurso.
- **Registro de uso** começa aqui: tabela `uso_api (escritorio_id, recurso, auth_id, em, unidades, custo_estimado)`, gravada pelo servidor, lida pelo administrador e pela plataforma.

### Etapa 3 — Recursos pagos por uso: IA

`ia/resumo-processo` e `ia/resumir-fala`.

- Recurso `ia`, com **cota mensal por plano**. Antes de chamar a IA, o servidor soma o `uso_api` do mês; se passou da cota, responde 429 com "Cota de resumos do mês atingida (100 de 100)".
- Grava tokens e custo estimado em `uso_api`.
- Tela: mostrar "X de Y resumos usados este mês" no Resumo Inteligente e no Ditado.
- A plataforma pode dar cota extra por escritório (`escritorios.cotas jsonb`), que soma à do plano.

### Etapa 4 — Dado sensível: consulta por CPF (LGPD)

`POST cpf` já confere papel e responsável e grava `logs_cpf`. Falta:

- Recurso `cpf` (Diamante) + cota mensal + registro em `uso_api`.
- **Finalidade obrigatória** no pedido (ex.: "análise de benefício"), gravada no log.
- **Retenção**: apagar `logs_cpf` com mais de 5 anos (rotina do monitor).
- Cliente: continua só o próprio CPF; contar na cota do escritório.

### Etapa 5 — Integrações com conta externa do escritório

E-mails (Cloudflare), WhatsApp (Evolution API) e CRM.

- Recursos `emails`, `whatsapp` (Profissional+) e `crm` (Diamante).
- **Segredos só no servidor.** Os dados de acesso de cada escritório (instância do WhatsApp, chave dos e-mails) ficam em tabelas que ninguém lê pelo app, como `email_entrada_chave`. O administrador **grava**, mas nunca **lê** de volta.
- Rotas novas, todas `administrador`: `POST integracoes/whatsapp` (conectar e testar), `POST integracoes/email/chave` (gerar), `DELETE integracoes/:tipo` (desligar).
- `email/entrada` continua aberta (o Cloudflare chama), mas recusa escritório sem o recurso `emails`.

### Etapa 6 — Rotas da plataforma e da administração (com a chave secreta)

Hoje a plataforma altera `escritorios` direto do navegador. Ações que mexem em dinheiro, acesso ou e-mail passam para o servidor, que usa a chave secreta (`SUPABASE_SECRET_KEY`) **só no servidor**.

- `POST plataforma/escritorios`: cria o escritório **e envia o convite** ao administrador (Supabase Auth `inviteUserByEmail`). Resolve a falha 6.
- `PATCH plataforma/escritorios/:id`: plano, situação, módulos, cotas. Grava **histórico** (`escritorios_historico`: quem, quando, de → para).
- `POST equipe/convites` (administrador do escritório): libera o e-mail e envia o convite. Confere o **limite de usuários do plano**.
- Depois, a política `esc_plataforma` no banco fica só de leitura para o navegador.

### Etapa 7 — API do escritório e cobrança (mais complexa)

- **API própria do escritório** (Diamante): chaves por escritório (`api_chaves`, guardadas só como hash), com escopo (leitura de processos, prazos), limite por minuto e registro em `uso_api`. Rotas em `/api/v1/...`, separadas das internas.
- **Webhooks de saída**: avisar o sistema do escritório quando chega publicação ou vence prazo (assinados com HMAC, com novas tentativas).
- **Cobrança**: webhook do provedor de pagamento (`POST cobranca/webhook`, aberta, assinatura conferida) muda plano e situação sozinho: pagou → ativo; atrasou X dias → suspenso. Tudo com histórico.

## Ordem resumida

| Etapa | O que entrega | Por que nesta ordem |
|---|---|---|
| 0 | Plano único, recurso por rota, suspenso bloqueado | corrige o furo do Diamante; base de todas as outras |
| 1 | Consultas abertas com cache e limite | só aplica a regra nova, sem dado sensível |
| 2 | DJEN só nas OABs do escritório; monitor por plano; `uso_api` | primeiro dado do escritório; cria o registro de uso |
| 3 | IA com cota mensal | primeiro custo por chamada; usa `uso_api` |
| 4 | CPF com cota, finalidade e retenção | dado sensível; precisa de log e cota prontos |
| 5 | Integrações com segredos só no servidor | segredos de terceiros por escritório |
| 6 | Plataforma e convites pelo servidor | precisa da chave secreta e mexe em acesso |
| 7 | API pública, webhooks e cobrança | depende de tudo acima |

## Decisões que são suas

- **A divisão dos planos** (tabela acima): o que entra em cada um e as cotas.
- **O que acontece ao estourar a cota**: bloquear até o mês seguinte (proposta) ou cobrar o excedente.
- **Prazo de retenção** dos logs de CPF.
- **Provedor de pagamento** da etapa 7.
