# Spartacus

Software jurídico **SaaS e white label** para escritórios de advocacia. Cada escritório tem o próprio endereço (`escritorio.spartacusadv.com.br` ou domínio próprio), logo e cores, e os dados ficam isolados no banco.

*Spartacus: onde processos são batalhas e a vitória é lei.* Cores do produto: Vermelho Espartano `#A80F17`, Ferro `#120D0D`, Mármore `#F6F2EC` e Bronze `#C6A064`; Montserrat + Inter. Detalhes em [docs/DESIGN.md](docs/DESIGN.md).

- Colocar a plataforma no ar (Vercel agora; VPS depois): [docs/PASSO-A-PASSO.md](docs/PASSO-A-PASSO.md)
- Implantar um escritório (até 3h): [docs/IMPLANTACAO.md](docs/IMPLANTACAO.md)
- Serviços pagos opcionais: [docs/SERVICOS-A-CONTRATAR.md](docs/SERVICOS-A-CONTRATAR.md)

## Como funciona

| Parte | O que faz |
|---|---|
| **Plataforma** (`/plataforma`) | Equipe Spartacus cria escritórios, acompanha a implantação (9 passos, cronômetro contra a meta de 3h, tempo médio), define plano, situação (implantação, ativo, suspenso, cancelado), domínios próprios, módulos ligados e WhatsApp de cada um |
| **Multi-escritório** | Toda tabela tem `escritorio_id`; as regras do banco (RLS) só deixam cada pessoa ler e gravar o próprio escritório. Escritório suspenso perde o acesso na hora. Testado em Postgres real com `npm run test:banco` |
| **White label** | Nome, nome curto, logo e duas cores por escritório. As cores viram o tema inteiro (claro e escuro), com contraste corrigido automaticamente. Login, página inicial, documentos (cabeçalho, marca d'água) e resumo do WhatsApp saem com a marca do escritório |
| **Planos** | Recruta, Gladiador, General e Imperador (`src/lib/planos.ts`). O plano fica no cadastro do escritório e só a plataforma muda; a tela, a API e o banco conferem o que cada um libera e o limite de usuários (3, 10, 25, sem limite) |
| **Acesso** | Em Configurações → Equipe e acessos, o administrador cria a conta com senha provisória (troca no primeiro acesso) ou só libera o e-mail para a pessoa criar a senha em "Primeiro acesso". Login de um escritório não entra no endereço de outro |
| **CRM** | Cada escritório conecta a própria instância do Evo CRM em Integrações; o token fica só no servidor |
| **Financeiro** | Lançamentos e RPVs em todos os planos; a partir do General: contratos de honorários com parcelas, fluxo de caixa, DRE, contas com conciliação e repasses de alvarás ao cliente |
| **Área de trabalho** | Barra do topo com busca global (cliente, CPF, nº do processo; atalho `/`) e botão **Novo**; indicadores do dia; **Meu dia / Equipe** (atrasados, hoje, próximos 7 dias: prazos, atividades, audiências); publicações novas; clientes recentes; ferramentas em cartões |
| **Monitor** | DJEN (7h e 13h) e DataJud (6h, 12h e 18h) rodam para os escritórios ativos com o monitor no plano (Gladiador ou acima), cada um com as próprias OABs, avisos no sino e resumo no WhatsApp do escritório |

Módulos: Clientes e dossiê, Processos (DataJud, fases, resumo por IA), Publicações (DJEN), Prazos e agenda, Atividades (quadro), Documentos (procuração, contrato, declarações), E-mails dos clientes, Painel, Produção, Financeiro, Normas (234 mil normas federais), Consulta por CPF, Ferramentas de PDF, Ditado, CRM, Diretório de senhas.

## Rodar no computador

```bash
npm install
npm run dev          # http://localhost:5173 — sem Supabase abre em modo de testes, com dados de exemplo
npm test             # regras (prazos, CPF, CNJ, marca, implantação, busca…)
npm run test:banco   # schema.sql num Postgres em memória: isolamento entre escritórios
```

Com Supabase local ou de testes, use `?escritorio=slug` na URL para abrir a marca de um escritório sem DNS.

## Estrutura

```
supabase/schema.sql          banco multi-escritório, regras de acesso e funções da plataforma
scripts/testar-banco.mjs     teste de isolamento (PGlite)
src/marca.ts                 white label: cores, contraste, marca do endereço
src/nuvem.ts                 Supabase: login, carga e gravação por escritório, tempo real, plataforma
src/menu.ts                  menu em seções = módulos que a plataforma liga/desliga
src/pages/Plataforma.tsx     console da plataforma
src/pages/AreaTrabalho.tsx   área de trabalho
src/lib/implantacao.ts       roteiro de implantação (meta 3h)
server/monitor/              DJEN + DataJud por escritório
server/segredos.ts           senhas do Diretório e token do CRM cifrados (AES-256-GCM, chave SPARTACUS_CHAVE_SEGREDOS)
server/sigilo.ts             dados pessoais (CPF, e-mail, telefone…) viram marcadores antes de ir para a IA
server/servidor.ts           servidor próprio; /interno/dominio-permitido para o HTTPS sob demanda
infra/spartacus/             docker compose, Caddy (HTTPS por subdomínio e domínio próprio), publicar.sh
```

## Limitações conhecidas

- Feriados estaduais embutidos só de MA e PA; os demais estados entram como feriados cadastrados na implantação.
- Cada login pertence a um escritório só.
- O app carrega todos os dados do escritório no navegador: ótimo até alguns milhares de processos por escritório; acima disso, paginar no servidor.
- Os textos dos modelos de procuração e contrato são os do previdenciário; escritórios de outras áreas precisam de modelos próprios.
