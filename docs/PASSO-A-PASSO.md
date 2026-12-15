# Colocar a plataforma Spartacus no ar (uma vez só)

## Agora: Vercel

1. Banco: siga o passo **1. Banco (Supabase)** abaixo (um projeto só para o Spartacus).
2. vercel.com → **Add New → Project** → importe o repositório do Spartacus. A Vercel detecta Vite; não mude o build.
3. Em **Environment Variables**:
   - `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (chave **pública**: `sb_publishable_…` ou anon)
   - `SUPABASE_SECRET_KEY` (chave **secreta**, `sb_secret_…`): só com esse nome, **nunca** com `VITE_` na frente. Fica só no servidor e permite ao administrador criar contas da equipe com senha provisória e conectar o CRM de cada escritório. Tudo que começa com `VITE_` vai para o navegador.
   - `SPARTACUS_CHAVE_SEGREDOS` (gere com `openssl rand -base64 32`): cifra as senhas do Diretório de senhas e o token do CRM. Sem ela, o servidor não salva senha nova. **Guarde uma cópia fora da Vercel**: se ela se perder, as senhas guardadas não abrem mais. Use o mesmo valor na VPS.
   - `VITE_DOMINIO_PLATAFORMA` só quando tiver o domínio (ex.: `spartacusadv.com.br`)
   - opcionais: `GEMINI_API_KEY`, `DEEPSEEK_API_KEY`, `DATAJUD_API_KEY`
4. Deploy. Daí em diante, todo push na `main` publica.

Sem as variáveis do Supabase o site abre em **modo de testes** (dados de exemplo no navegador).

**Endereço dos escritórios na Vercel**
- Sem domínio: `https://SEU-PROJETO.vercel.app/?escritorio=slug`. A plataforma já mostra esse link.
- Com domínio: em Project → Settings → Domains, adicione `spartacusadv.com.br` e `*.spartacusadv.com.br`. Subdomínio coringa na Vercel exige que o domínio use os nameservers da Vercel. Depois preencha `VITE_DOMINIO_PLATAFORMA` e faça um novo deploy.
- Domínio próprio de um escritório: cadastre na ficha do escritório (Plataforma) **e** em Settings → Domains da Vercel; o escritório cria o CNAME para `cname.vercel-dns.com`.

**O que a Vercel não faz:** o monitor automático (DJEN às 7h/13h e DataJud). Ele roda em lotes longos, por escritório, e só existe no servidor próprio (seção abaixo). Na Vercel, as publicações entram pela busca manual por OAB em Publicações.

---

## Depois: servidor próprio (VPS)

Tudo roda no servidor próprio (VPS), com o banco no Supabase. Depois disso, cada escritório novo é criado pela tela da Plataforma (veja [IMPLANTACAO.md](IMPLANTACAO.md)).

## 1. Banco (Supabase)

1. Crie um projeto no Supabase (região São Paulo). Para ~100 escritórios, o plano Pro dá folga.
2. SQL Editor → cole todo o [supabase/schema.sql](../supabase/schema.sql) → Run. Pode rodar de novo a qualquer momento (não apaga dados). **Toda vez que o schema.sql mudar no repositório, rode de novo** e, em seguida, `notify pgrst, 'reload schema';`. O GitHub e a VPS não atualizam o banco sozinhos; banco atrasado dá erros como `Could not find the table … in the schema cache`.
3. Authentication → Sign In / Providers → Email: deixe o cadastro por e-mail ligado (o "Primeiro acesso" usa isso; só entra no escritório quem foi liberado antes).
4. Authentication → **URL Configuration** (links de recuperação de senha e de convite):
   - **Site URL**: `https://app.spartacusadv.com.br`
   - **Redirect URLs** (Add URL, uma por vez):
     - `https://spartacusadv.com.br/**`
     - `https://app.spartacusadv.com.br/**`
     - `https://*.spartacusadv.com.br/**` (todos os escritórios: `silva.spartacusadv.com.br` etc.)
     - domínio próprio de escritório, quando houver: `https://sistema.escritorio.com.br/**`

   O link de "Esqueci minha senha" volta para o mesmo endereço em que a pessoa pediu (o do escritório), e lá ela cria a senha nova. Endereço fora dessa lista é trocado pelo Site URL e a pessoa cai na tela errada.
5. Authentication → **Emails → SMTP Settings**: ligue um SMTP próprio. Sem isso o Supabase só envia para os e-mails da equipe do projeto e poucas mensagens por hora: o "Esqueci minha senha" dos clientes não chega. Usamos o **Resend**:
   - resend.com → **Domains → Add domain** → `spartacusadv.com.br` → crie os registros que ele mostrar no DNS do Cloudflare (ou use o botão de configuração automática do Cloudflare) → **Verify**;
   - **API Keys → Create API key**, permissão **Sending access**, só para esse domínio;
   - no Supabase: Host `smtp.resend.com`, Port `465`, Username `resend`, Password = a API key, Sender email `nao-responda@spartacusadv.com.br`, Sender name `Spartacus`;
   - Authentication → **Rate Limits**: suba o limite de e-mails por hora (ex.: 100).
6. Crie o seu login (Authentication → Users → Add user) e torne-se administrador da plataforma:

   ```sql
   insert into plataforma_admins (auth_id, email, nome)
   select id, email, 'Equipe Spartacus' from auth.users where email = 'SEU@EMAIL';
   ```

7. Anote em Project Settings → API: a URL, a chave pública (anon/publishable) e a chave secreta (sb_secret_…).

## 1c. Contratação pelo site (Asaas)

Quem contrata escolhe o plano em `spartacusadv.com.br/contratar`, paga a fatura do Asaas (Pix, boleto ou cartão) e, quando o pagamento entra, o escritório é criado sozinho (situação **ativo**) com o e-mail do responsável liberado como administrador. Ele entra em `slug.spartacusadv.com.br` → **Primeiro acesso? Criar senha**.

1. Rode o `schema.sql` de novo (cria a tabela `contratacoes` e a função de ativação).
2. Asaas → **Integrações → Chave de API**: gere a chave. Comece pelo **sandbox** (conta em sandbox.asaas.com) para testar sem dinheiro de verdade.
3. Asaas → **Integrações → Webhooks → Adicionar**:
   - URL: `https://app.spartacusadv.com.br/api/asaas/webhook`
   - Token de autenticação: um segredo de 16+ caracteres (ex.: `openssl rand -hex 20` no console da VPS)
   - Versão da API: v3 · Tipo de envio: sequencial · Eventos: **Cobranças** (todos)
4. No `spartacus.env` da VPS: `ASAAS_API_KEY`, `ASAAS_AMBIENTE=sandbox`, `ASAAS_WEBHOOK_TOKEN` (o mesmo do passo 3) e os preços `PRECO_RECRUTA`… `PRECO_IMPERADOR` (ex.: `199,90`; vazio = “Sob consulta”). Depois `docker compose up -d --force-recreate`.
5. Teste no sandbox: contrate um plano, pague a fatura pelo painel do sandbox (“Confirmar pagamento”) e confira em **Plataforma → Contratações pelo site** e na lista de escritórios.
6. Para valer: troque a chave pela de produção, `ASAAS_AMBIENTE=producao`, e cadastre o webhook também na conta de produção.

Atraso: o Asaas avisa e a contratação fica **Pagamento atrasado** na Plataforma; a suspensão do escritório é feita pela equipe, na ficha dele (para não bloquear ninguém por um aviso perdido). Quando o pagamento entra, o escritório volta a **ativo** sozinho.

## 1a. Modelos Word do robô gerador

Os modelos .docx de cada escritório ficam no **Supabase Storage**, balde privado `modelos` (uma pasta por escritório). O `schema.sql` cria o balde e as regras de acesso: basta rodá-lo de novo. Confira em Storage que o balde `modelos` aparece como **Private**.

O PDF é feito pelo LibreOffice que vai dentro da imagem Docker da VPS (nada a configurar). Na Vercel não há LibreOffice: lá o robô entrega só o Word.

Para o escritório: em **Documentos → Modelos do escritório**, a tela explica como marcar as lacunas no Word (`{{nome}}`, `{{cpf}}`, `{{der}}`…).

## 1b. E-mails dos clientes no Cloudflare (uma vez, para todos os escritórios)

Cada cliente ganha um endereço como `maria.souza.k3f9.silva@clientes.spartacusadv.com.br` (o final, `silva`, é o endereço do escritório). Os códigos do gov.br e os avisos do Meu INSS chegam em **E-mails dos clientes**. Configura-se uma vez; escritório novo não precisa fazer nada.

1. Escolha o domínio dos e-mails (ex.: `clientes.spartacusadv.com.br`). O domínio principal precisa estar no Cloudflare.
2. Cloudflare → **Email → Email Routing** → ative para esse domínio (o Cloudflare cria os registros MX).
3. Gere um segredo longo (32+ caracteres), por exemplo no PowerShell: `-join ((48..57)+(97..122) | Get-Random -Count 40 | % {[char]$_})`.
4. Cloudflare → **Workers & Pages → Create → Worker**, nome `spartacus-emails`; cole o código de [infra/cloudflare/worker-emails.js](../infra/cloudflare/worker-emails.js) e clique em **Deploy**.
5. No Worker → **Settings → Variables and Secrets**: `SPARTACUS_URL` = `https://app.spartacusadv.com.br/api/email/entrada` (texto) e `SPARTACUS_CHAVE` = o segredo do passo 3 (**Secret**). Use a seção do Worker, não as variáveis de **Build** (a tela com "Production / Previews"), que não valem quando o Worker roda. Para trocar o Secret depois: **Rotate**, e confira em **Deployments** que a versão ativa mudou.
6. Email Routing → **Routing rules → Catch-all address** → ação **Send to a Worker** → `spartacus-emails` → ative.
7. No servidor (Vercel → Environment Variables, ou `spartacus.env` na VPS):
   - `DOMINIO_EMAILS` = o domínio do passo 1 e `EMAIL_ENTRADA_CHAVE` = o segredo do passo 3;
   - `SUPABASE_SECRET_KEY` (já usada para contas e CRM);
   - na Vercel, também `VITE_DOMINIO_EMAILS` = o mesmo domínio (a tela usa para gerar os endereços). Faça um novo deploy.
8. Teste: no dossiê de um cliente de um escritório Gladiador ou acima, **Gerar e-mail**, mande uma mensagem para o endereço e veja em E-mails dos clientes.

Endereço de escritório que não existe é devolvido ao remetente. Escritório no Recruta, suspenso ou com o módulo desligado não recebe.

**Se o e-mail não chegar**, veja Email Routing → Activity log e o log do Worker (**Observability**):

| Erro no log do Worker | Causa | Solução |
|---|---|---|
| `401 Chave de e-mails inválida` | `SPARTACUS_CHAVE` do Worker diferente de `EMAIL_ENTRADA_CHAVE` da VPS (espaço, aspas, versão do Worker não publicada) | Na VPS: `docker compose exec spartacus sh -c 'echo ${#EMAIL_ENTRADA_CHAVE}'` deve dar o tamanho da chave; faça **Rotate** no Worker com a mesma chave |
| `503 … faltam DOMINIO_EMAILS…` | A VPS não carregou as variáveis | `docker compose up -d --force-recreate` |
| `502` | Banco atrasado em relação ao código (veja `docker compose logs spartacus`) | Rodar de novo o schema.sql (passo 1.2) |

Teste rápido da chave na VPS, sem o Cloudflare (a resposta certa é "Endereço não pertence a nenhum escritório"):

```bash
cd /opt/spartacus/infra/spartacus
K=$(grep '^EMAIL_ENTRADA_CHAVE=' spartacus.env | cut -d= -f2)
curl -s -X POST https://app.spartacusadv.com.br/api/email/entrada -H 'Content-Type: application/json' -d "{\"chave\":\"$K\",\"para\":\"teste@outro.com\",\"raw\":\"dGVzdGU=\"}"
```

## 2. DNS do domínio da plataforma

No domínio escolhido (ex.: `spartacusadv.com.br`), aponte para o IP da VPS:

- `A  @  → IP`
- `A  app  → IP` (a plataforma: `app.spartacusadv.com.br`)
- `A  *  → IP` (todos os subdomínios dos escritórios)

No Cloudflare, deixe esses registros como **DNS only** (nuvem cinza). Com a nuvem laranja o Caddy não consegue emitir os certificados dos escritórios.

## 3. Servidor (VPS com Docker)

```bash
VPS=root@IP bash infra/spartacus/publicar.sh      # no computador: envia o código
ssh root@IP
cd /opt/spartacus/infra/spartacus
cp .env.example .env                    # DOMINIO_PLATAFORMA, EMAIL_SSL, EVOLUTION_API_KEY
cp spartacus.env.example spartacus.env  # SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SECRET_KEY, SPARTACUS_CHAVE_SEGREDOS…
docker compose up -d --build
```

O Caddy emite o HTTPS sozinho: o do domínio principal na hora, e o de cada subdomínio ou domínio próprio de escritório no primeiro acesso (só para endereços que existem no cadastro).

## 4. Conferir

- `https://SEU_DOMINIO` abre a página do Spartacus; entre com o seu login → aparece a **Plataforma**.
- Crie um escritório de teste e abra `https://teste.SEU_DOMINIO`: a tela de entrada já vem com a marca dele.
- No computador, `npm run test:banco` confere as regras de isolamento do banco a cada mudança no schema.

## Atualizar

Cada nova versão: commit e `VPS=root@IP bash infra/spartacus/publicar.sh`. Mudou o `schema.sql`? Rode de novo no SQL Editor.
