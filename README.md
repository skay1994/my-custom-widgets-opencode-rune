# My Custom Widgets — OpenCode Rune

Widgets nativos para **OpenCode Rune** (contrato de plugin `1.22`), em português:

1. **Limites do OpenCode Go** no rodapé da barra lateral (`sidebar.footer`)
2. **Custo total estimado + total de tokens da sessão** no cabeçalho da sessão (`session.header`)

Plugin: `sidebar-stats` · versão **0.5.0** · id `sidebar-stats`.

---

## Widgets

### 1. Limites do OpenCode Go — `sidebar.footer`

Um bloco compacto no rodapé da barra lateral, no estilo do print de referência:

- **Cabeçalho:** `Go` à esquerda e `Mês reseta em 3d 8h` à direita. A janela escolhida para o reset é a mais apertada: primeiro uma janela `limited`, depois o menor percentual restante, depois o reset mais próximo.
- **Linhas:** `5h`, `Semana` e `Mês` (janelas `rolling`, `weekly`, `monthly`), cada uma com barra de progresso e **percentual restante** (`100 - percent` da API).
- **Cores:** neutra acima de 50% restante; âmbar entre 20% e 50%; vermelha abaixo de 20%. Janela `limited` aparece como 0% em vermelho.
- **Hover:** o bloco inteiro mostra um tooltip com os três resets (`5h: Reseta em 1h`, `Semana: Reseta em 2d`, `Mês: Reseta em 3d 8h`); cada linha/barra mostra apenas o seu (`Reseta em 3d 8h` ou `Reseta em breve` quando falta menos de 1 minuto).
- **Atualização:** lê `GET /api/experimental/usage/limits` ao montar e a cada 30 s enquanto o bloco está visível; o countdown é atualizado periodicamente.
- **Estados:** sem conta Go / `data: null` → bloco oculto; falha depois de uma leitura válida → mantém o último valor esmaecido.
### 3. Cota do OpenKodo — `sidebar.footer`

Bloco `Kodo` no rodapé da sidebar, com o mesmo desenho do bloco Go:

- consulta `GET https://api.openkodo.ai/api/plugin/usage` com `Authorization: Bearer <chave>`;
- mostra `5h`, `Semana` e `Mês` com percentual **restante** (`100 - *_used_pct`), barras e cores de risco; o cabeçalho traz o reset da janela mais apertada (`Mês reseta em …`);
- resets: `resets_5h_at`, `resets_7d_at` e `period_end`; tooltips iguais aos do bloco Go;
- a chave fica no keychain do sistema via serviço `Secrets` do Rune (capability `secrets`), salva pela página de Settings; nunca vai para o Store nem para arquivos do plugin;
- cache de 60 s; se a chave não existir, o widget fica oculto; em erro mantém o último valor esmaecido.

> A barra lateral **não** mostra mais custo/tokens da sessão (essa informação fica somente no chip do cabeçalho).

### 2. Custo total e tokens da sessão — `session.header`

Chip no fim do cabeçalho da sessão, ao lado do contador de tokens do contexto:

- **Chip:** `≈ $0,68 · 91,8M tok` (custo total estimado da API · total de tokens da sessão **+ subagentes**). No modo compacto: `≈ $0,68 · 91,8M`.
- **Custo:** como a assinatura OpenCode Go informa `cost: 0` em todas as mensagens, o valor exibido é o **custo estimado pela tabela do catálogo** (`GET /api/model`): entrada, saída (+ raciocínio), cache lido e cache escrito por milhão de tokens, respeitando os tiers de contexto de cada resposta da sessão principal.
- **Tokens:** soma de `input + output + reasoning + cache.read + cache.write`.
- **Subagentes:** lista recursivamente as sessões filhas (`GET /api/session?parentID=…`, com paginação por cursor), incluindo netos, e soma os totais de tokens e a estimativa de custo pelo modelo/preço base de cada sessão filha. Limite: 300 sessões filhas e 10 páginas de 200 por listagem; se truncar, o tooltip marca `(parcial)`.
- **Tooltip:**
  - custo de API estimado (`sessão` ou `sessão + subagentes`);
  - custo real informado pelo OpenCode (`$0,00` no Go);
  - tokens totais e quebra por tipo (entrada, saída, raciocínio, cache lido, cache escrito);
  - linha de subagentes (`N sessões · X tokens · ≈ $Y`);
  - média por resposta da sessão principal;
  - total de respostas na principal e número de subagentes.
- **Atualização:** recalcula quando a sessão fica ociosa (não busca durante streaming); escuta mudanças das sessões e mantém o último valor esmaecido em falha.

### Compatibilidade com OpenKodo (`providerID: openkodo`)

Provedores customizados definidos no `opencode.jsonc` (como `openkodo`) aparecem em `/api/model` com `cost: []`, então o OpenCode registra `cost: 0`. Para o custo estimado continuar funcionando:

- `openkodo-prices.js` busca **online** o catálogo público `GET https://api.openkodo.dev/api/public/models` via serviço `Http` (capability `network`), converte os preços de micros USD/1M tokens e monta o mapa `openkodo/<modelo>` (incluindo tiers de contexto quando o modelo os publica). Nada fica fixo no código.
- Cache em memória de 6 h por sucesso; em falha, tenta de novo em 5 min e mostra o erro em Settings. A busca pode ser desligada em **Settings → Estatísticas da barra**; o botão **Atualizar preços agora** força uma nova busca.
- O catálogo local do OpenCode (`/api/model`) tem prioridade quando o modelo traz `cost` configurado no `opencode.jsonc`.
- É uma estimativa baseada nos preços do catálogo do OpenKodo; promoções, picos ou mudanças de preço podem variar.

### Tela de configuração — Settings → Estatísticas da barra

A página de Settings permite ligar/desligar individualmente o que fica ativo (as preferências ficam no Store global `prefs` do Rune):

- **Limites do OpenCode Go — barra lateral** (`sidebarGo`)
- **Cota do OpenKodo — barra lateral** (`sidebarKodo`)
- **Chip de custo/tokens — cabeçalho da sessão** (`headerCost`)
- **Buscar preços do OpenKodo online** (`openkodoOnline`)

A página também tem o campo **Chave da API OpenKodo** (salva no keychain via Secrets), botões **Salvar chave/Remover chave**, o status da cota (plano, última atualização ou erro) e o status dos preços online (modelos carregados, data/hora ou erro) com **Atualizar preços agora**.

---

## Dependências

### Ambiente

- **OpenCode Rune (Desktop)** com suporte ao contrato de plugin **`1.22`**.
  - Testado em **opencode-rune 2.6.6 (stable)** no Linux x86_64 (CachyOS).
- **Servidor local do OpenCode** conectado (a janela fala com o servidor local do Rune).
- **Assinatura OpenCode Go** conectada para o widget de limites (senão o bloco fica oculto).
- Nenhum Node.js/npm, bundler ou passo de build é necessário no Rune: o plugin é JavaScript CommonJS simples (`require("@opencode/plugin")`, `require("@opencode/ui")`).
- Capabilities declaradas em `plugin.toml`: `network` (busca online de preços/cota do OpenKodo) e `secrets` (guardar a chave do OpenKodo no keychain do sistema). Sem `process`, `workspace-write`, etc.
- Nenhuma gravação de dados de sessão em disco; preferências ficam no Store do Rune (`prefs`, global).
- Requisições externas opcionais, só para OpenKodo: `GET https://api.openkodo.dev/api/public/models` (preços, a cada 6 h) e `GET https://api.openkodo.ai/api/plugin/usage` (cota, a cada 60 s, com a chave salva via Secrets). Nenhum dado seu é enviado além da chave de autenticação da própria OpenKodo; demais provedores usam o catálogo local `/api/model`. Nenhuma telemetria.

### Endpoints locais usados

| Uso | Endpoint |
| --- | --- |
| Limites Go | `GET /api/experimental/usage/limits` (com `?location[directory]=…` quando o slot fornece diretório) |
| Catálogo de preços dos modelos | `GET /api/model` |
| Mensagens de assistente da sessão principal | `GET /api/session/:id/message?type=assistant&limit=200&order=desc` (paginação por `cursor`) |
| Sessões filhas (subagentes) | `GET /api/session?parentID=:id&limit=200` (paginação por `cursor`) |

Requer as rotas do servidor OpenCode 2.x instalado com o Rune; endpoints marcados como `experimental` podem mudar em versões futuras do app.

### Opcional (não é dependência)

Para montar o conjunto completo do print de referência, outros plugins podem ser usados em paralelo — este plugin não depende deles:

- **rune-signal** — painel central de atividade/gráficos na Home e New session
- **rune-bots** — seção de bots na sidebar
- **betterui** — cards interativos nas respostas

---

## Instalação

### Linux (canal stable)

```sh
PLUGINS="$HOME/.local/share/rune-opencode.stable/plugins"
mkdir -p "$PLUGINS"
# se já existir, faça backup antes:
# mv "$PLUGINS/sidebar-stats" "$PLUGINS/sidebar-stats.bak"
git clone https://github.com/skay1994/my-custom-widgets-opencode-rune.git "$PLUGINS/sidebar-stats"
```

Se o seu Rune usar outro canal/diretório, a pasta correta é a que contém `opencode.sqlite` em `plugins/sidebar-stats` (em instalações padrão Linux costuma ser `~/.local/share/rune-opencode/plugins/sidebar-stats`; macOS `~/Library/Application Support/rune-opencode/plugins/sidebar-stats`; Windows `%APPDATA%\rune-opencode\plugins\sidebar-stats`).

Depois:

1. Reinicie o OpenCode Rune.
2. Abra **Settings → Extensions → Plugins**.
3. Habilite/confie em **Estatísticas da barra** quando solicitado (o Rune pede confiança a cada mudança no hash dos arquivos).
4. Opcional: em **Settings → Extensions → Plugins**, use **Reload** depois de atualizar os arquivos.

Para atualizar:

```sh
git -C "$HOME/.local/share/rune-opencode.stable/plugins/sidebar-stats" pull --ff-only
```

E recarregue o plugin (ou reinicie o Rune), aceitando o novo prompt de confiança.

---

## Estrutura

```text
plugin.toml         manifesto Rune (id, versão, contrato 1.22, capabilities network+secrets, store prefs)
init.js             registra os slots sidebar.footer e session.header e desenha os widgets
limits.js           cache/leitura de /api/experimental/usage/limits (30 s)
format.js           normalização dos limites Go, tons, formatação de resets em pt-BR
session-cost.js     coleta assíncrona de mensagens + subagentes e cache por sessão
cost.js             cálculo de custo estimado (tabela /api/model + extras), agregados e formatação
openkodo-prices.js  busca online/cache dos preços do provedor OpenKodo (sem valores fixos)
openkodo-quota.js   cota do OpenKodo via /api/plugin/usage + chave no keychain (Secrets)
prefs.js            preferências globais no Store do Rune (quais widgets ativos, busca online)
test/               testes offline (node --test)
README.md
```

## Testes

Requer apenas Node.js (sem dependências npm):

```sh
node --test test/*.test.js
```

Suíte atual: **28 testes** cobrindo normalização dos limites Go, tons e thresholds, formatação de tempo, render do slot `sidebar.footer` (Go e cota OpenKodo, hover), cota OpenKodo (parse/reset/cache/erro), paginação de mensagens e subagentes recursivos no `session.header`, cálculo de custo/tiers, busca/cache/erro dos preços online do OpenKodo, página de Settings com toggles/chave e estados de erro/ocioso.

## Privacidade

- Lê dados locais do Rune/servidor local: limites Go, catálogo de modelos, tokens/custo das mensagens de assistente da sessão e metadados das sessões filhas.
- Busca online opcional e somente leitura em `https://api.openkodo.dev/api/public/models` (catálogo público de preços do OpenKodo), controlada pelo switch nas configurações; nenhum dado seu é enviado nessa requisição.
- Não lê conteúdo de prompts, arquivos do projeto nem credenciais.
- Não grava em disco; estado em memória reinicia com o plugin.
- Não faz requisições externas.

## Limitações conhecidas

- O custo é uma **estimativa pela tabela do catálogo**; a assinatura OpenCode Go não cobra por token e retorna `cost: 0`. Use o valor do tooltip “Custo real informado pelo OpenCode” para o custo cobrado de fato.
- Subagentes entram com o total de tokens/custo da sessão filha e preço base do modelo dela; se uma sessão filha trocou de modelo ou usa tier de contexto diferente, a estimativa é aproximada.
- Se houver mais de 300 sessões filhas ou mais de 10 páginas de 200 mensagens, o resultado é marcado como `(parcial)` no tooltip.
- Textos fixos em pt-BR (não usa o catálogo de locales do Rune).
- O widget de limites só cobre OpenCode Go (não há leitura de Claude/GPT).
