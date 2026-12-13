# Automações (sem serviço contratado)

O que o Spartacus faz sozinho usando só o que já existe: banco, servidor próprio, DJEN e o Asaas da contratação. Cada escritório liga ou desliga em **Automações** (menu Escritório). As regras ficam em `src/lib/automacoes.ts` e `src/lib/cobranca.ts`. O que roda no servidor fica em `server/automacoes/`.

| Item do plano | O que faz | Onde roda |
|---|---|---|
| A2 Prazo automático | Uma intimação com prazo escrito para a parte do escritório (certeza **alta**), num processo cadastrado com responsável, gera o prazo na agenda e a tarefa do responsável, e a intimação fica como "prazo automático". Audiência ou perícia com data no texto vira compromisso. Os casos duvidosos continuam em Publicações. | Monitor do DJEN (servidor) e botão "Buscar no DJEN" |
| A2 Alertas | Aviso no sino em D-5, D-2 e D-0 dos prazos judiciais e do INSS. No D-0 também vão para os administradores. Também por e-mail, se houver SMTP. | Servidor, às 7h30 |
| A3 Andamento explicado | Na ficha do processo, em "Avisos ao cliente" (ou pelo botão "Explicar ao cliente" em Publicações), a IA reescreve a publicação em linguagem simples, sem nome, CPF e contatos das partes. A equipe revisa e só então publica no portal ou envia pelo WhatsApp. Nada sai sem aprovação. | Servidor (`ia/explicar-cliente`) |
| A5 Meu INSS | Um e-mail do INSS no endereço gerado do cliente é lido assim: exigência → prazo de 30 dias corridos; indeferimento → recurso ao CRPS em 30 dias; perícia ou avaliação com data → compromisso. O responsável é avisado. Na tela de e-mails aparece o rótulo e o botão "Lançar na agenda". | Ao receber o e-mail (servidor) |
| A6 Roteiros | Atividades-padrão por tipo de caso (BPC idoso e deficiente, aposentadorias, salário-maternidade, incapacidade, pensão e geral). Botão "Aplicar roteiro" na ficha do processo. Opcionalmente, o processo novo já nasce com o roteiro. | Navegador |
| A10 Portal do cliente | Link secreto por cliente (`/portal#<token>`), criado no dossiê. O cliente confirma CPF e data de nascimento (8 tentativas a cada 15 min) e vê a fase do processo em linguagem simples, audiências e perícias marcadas e os documentos. Não vê anotações, resultado de decisão nem prazos internos. | Servidor (`server/portal.ts`) |
| A11 Documentos | O cliente envia foto ou PDF pelo portal; o arquivo fica "a conferir" no dossiê, e a equipe aceita (dá baixa no documento) ou pede de novo. Depois do primeiro pedido, lembrete a cada 5 dias, até 3 vezes: ao responsável (padrão) ou direto ao cliente, por WhatsApp ou e-mail (opção em Automações). | Servidor, dias úteis às 10h |
| A14 RPV | Já existia: `src/lib/honorarios.ts`. | — |
| A15 Agenda no celular | Link pessoal em iCalendar (`/api/agenda/<token>.ics`) com os prazos, audiências e atividades da pessoa. Assina no Google Agenda, Outlook ou iPhone. O link pode ser desativado. | Servidor próprio |
| A16 Relatório da semana | Prazos dos próximos 7 dias, atividades atrasadas por pessoa, processos parados há mais de 60 dias e financeiro. Fica em Automações (só administradores). Às segundas, às 8h, vai para o sino e por e-mail. | Servidor e navegador |
| A17 Audiência e perícia | Lembrete 2 dias antes e no dia, com data, hora, local e o que levar: ao responsável (padrão) ou direto ao cliente (opção em Automações). O cliente confirma a presença pelo portal, e o responsável é avisado. Mudou a data ou a hora, a confirmação anterior deixa de valer. | Servidor, todo dia às 8h |
| A18 Oportunidades | Clientes que completam 65 anos (BPC) ou a idade da aposentadoria rural ou urbana nos próximos 6 meses, ou que já completaram e não têm processo. | Navegador |
| A19 Aplicativo | PWA: instala na tela inicial e abre sem rede com a última versão. Nunca guarda dados do escritório (`/api` e Supabase passam direto). | Navegador |
| A20 Inadimplência | Quando o Asaas avisa o atraso, o servidor grava o vencimento em `escritorios.cobranca`. Há avisos aos administradores nos dias 1, 5 e 9. No 11º dia o escritório fica **só leitura**: lê e exporta tudo, mas não grava. O pagamento libera na hora (`contratacao_ativar`). A Plataforma mostra o estado e tem o botão "Liberar". | Servidor, às 9h |

**Fora deste pacote (precisam de contratação):** A1 (Escavador/JUDIT), A4 (central do WhatsApp), A7 (assinatura), A8/A9 (Asaas/NFS-e por escritório), A13 (IA paga).

**Ainda não feitos:**
- A12, que depende de validação jurídica.

## Ligar no servidor

1. Rodar o `supabase/schema.sql` de novo. Ele cria as colunas `cobranca` e `somente_leitura`, a regra "só leitura" nas coleções e a tabela `agenda_links`.
2. No `spartacus.env`:
   - As automações ligam sozinhas quando há `SUPABASE_SECRET_KEY`. Para desligar, use `AUTOMACOES_ATIVAS=0`.
   - O e-mail é opcional: preencha `SMTP_HOST`, `SMTP_PORTA`, `SMTP_USUARIO`, `SMTP_SENHA` e `SMTP_REMETENTE`. Sem SMTP, os avisos ficam só no sino.
3. No Asaas, o webhook já existente precisa receber também o evento `PAYMENT_OVERDUE`.

O log do servidor mostra `[automacoes] ligadas: …` na partida.

## Garantias

- **Nada é criado em dobro.** Tudo leva id fixo derivado da origem: `auto-pz-<intimação>`, `inss-<e-mail>`, `rot-<processo>-<passo>`, `alerta-<prazo>-d<marco>-<pessoa>`. Rodar de novo, ou reiniciar o servidor, não duplica prazo, tarefa, aviso nem e-mail.
- **Cada escritório só vê o que é dele.** Toda leitura e gravação do servidor filtra por `escritorio_id`. O link da agenda só mostra a agenda do dono, e ninguém vê o link de outra pessoa (testado em `npm run test:banco`).
- **O escritório não sai sozinho do modo só leitura.** Só o servidor (o pagamento) e a equipe da plataforma o tiram.
