# Sistema visual do Spartacus

**Spartacus: onde processos são batalhas e a vitória é lei.**

A interface é sóbria e firme: fundo de mármore, cartões brancos com fio fino, lateral em ferro, uma cor de ação (vermelho) e o bronze como assinatura. Adaptado para um sistema de trabalho denso e white label.

## Cores

| Nome | Código | Uso |
|---|---|---|
| Vermelho Espartano | `#A80F17` | cor de ação padrão (`--primario`): botão principal, item ativo do menu, links, números de vitória, painel do login, abertura do site |
| Ferro | `#120D0D` | barra lateral (nos dois temas), texto, faixas escuras, rodapé do site |
| Mármore | `#F6F2EC` | fundo do tema claro, lado do formulário no login |
| Bronze | `#C6A064` | filete (traço curto sob a assinatura e no login), numeração da faixa escura; nunca ação |

- **Uma cor de ação só**: `--primario`, a cor do escritório (white label). Sem cor própria, é o Vermelho Espartano. `src/marca.ts` ajusta o contraste para o tema claro e o escuro.
- **Bronze é assinatura**, não ação.
- **Lateral sempre ferro**; o item ativo é um bloco cheio na cor de ação, de ponta a ponta.
- **Sem sombra na interface.** A única sombra (`--sombra-objeto`) fica na folha do editor de documentos e na prévia do produto na página inicial.
- **Sem gradientes decorativos.**

Tema escuro: base ferro (`#0D0909`, superfícies `#171111`/`#1F1818`); a cor de ação é clareada até 4,5:1.

## Tipografia

**Montserrat** nos títulos, números e botões; **Inter** no texto.

| Uso | Fonte | Tamanho | Peso |
|---|---|---|---|
| Nome SPARTACUS | Montserrat | — | 800, espaçamento 0,14em, caixa alta |
| SOFTWARE JURÍDICO | Inter | 0,4× o nome | 400, espaçamento 0,62em |
| Chamada (login, site) | Montserrat | 34–58px | 800 |
| Título de página (h1) | Montserrat | 30px | 700 |
| Título de seção (h2) | Montserrat | 19px | 700 |
| Número de indicador | Montserrat | 42px | 800 |
| Botão principal | Montserrat | 12,5–13px | 700, caixa alta, espaçamento 0,12em |
| Texto | Inter | 15px / 1,5 | 400 |
| Rótulo de campo | Inter | 13–14px | 500 |

## Formas

Cantos retos em tudo (os tokens `--raio-*` existem e valem 0; use sempre o token, nunca um valor em px). Campos com fio `--borda-campo`; cartões com fio `--borda`.

Única exceção, o círculo de propósito: pontos de situação e de aviso, marcadores da linha do tempo, avatares, amostras de cor das etiquetas, o botão de gravar do Ditado e o ✕ das áreas no editor de PDF.

## Componentes

- **Botão principal**: bloco na cor de ação, texto branco em caixa alta (ex.: `+ NOVO PROCESSO`, `ENTRAR`). **Secundário**: retângulo claro com fio. **Fantasma**: texto na cor de link.
- **Abas**: texto com traço inferior na cor de ação na aba ativa.
- **Indicadores** ("Campo de batalha"): cartão branco, rótulo em cinza, número grande em Montserrat; vitórias e alertas na cor de ação.
- **Tabelas**: cabeçalho em caixa alta pequena; linhas com fio; situação em negrito ("Vitória" na cor de ação, "Em curso" em ferro).
- **Login**: tela dividida. À esquerda, painel na cor de ação com o capacete, a chamada "Forjado para a guerra. Feito para vencer." e o filete bronze. À direita, sobre mármore, a assinatura, "Acesse sua conta", os campos, `ENTRAR` e "Esqueci minha senha" sublinhado.
- **Foco**: contorno de 2px na cor de ação. Toque mínimo de 44px no celular.

## Identidade Spartacus

Vale só onde não há escritório (site do produto, demonstração, login sem escritório, console da Plataforma). Dentro do endereço de um escritório, a marca é a dele (white label): o painel do login usa a cor dele e o nome dele no lugar da chamada.

| Peça | Arquivo | Uso |
|---|---|---|
| Capacete (vetor) | `Capacete` em `src/components/icones.tsx` | lateral, login, cabeçalho do site, logo padrão de escritório sem logo |
| Assinatura | `LogoSpartacus` em `src/components/icones.tsx` (formas `horizontal`, `nome`, `empilhada`) | lateral, login, abertura e rodapé do site, Plataforma |
| Ícone | `public/logo.svg`, `logo.png`, `favicon-*.png`, `apple-touch-icon.png`, `icone-192.png` | favicon, atalho no celular, documentos |
| Compartilhamento | `public/marca/compartilhar.jpg` (1200×630) | prévia de link (WhatsApp, redes) |

A assinatura é desenhada em SVG + texto (Montserrat/Inter), sem imagem: herda a cor do lugar (branca no ferro e no vermelho, ferro no mármore).
