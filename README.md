# My Custom Widgets — OpenCode Rune

Widgets nativos para **OpenCode Rune** (contrato de plugin `1.22`), em português:

1. **Limites do OpenCode Go** no rodapé da barra lateral (`sidebar.footer`)
2. **Custo total estimado + total de tokens da sessão** no cabeçalho da sessão (`session.header`)

Plugin: `sidebar-stats` · versão **0.3.0** · id `sidebar-stats`.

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
- **Sessão ativa:** quando há uma sessão roteada na janela (`Sessions.Routed()`), o mesmo bloco mostra também `Sessão` com o custo total (`≈ $…`) e `Tokens` com o total (`… tok`), com o mesmo tooltip detalhado do chip do cabeçalho. Se não houver limites Go, só a seção da sessão aparece.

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

- `openkodo-prices.js` embute a tabela de preços do catálogo público do OpenKodo (USD por 1M de tokens de entrada/saída/cache, incluindo tiers de contexto para GPT e Claude Haiku), capturada em 25/12/2026.
- O fallback só é usado quando o catálogo não traz `cost` para o modelo; se você configurar `cost` no modelo do `opencode.jsonc`, o catálogo tem prioridade.
- A tabela cobre os modelos OpenKodo ativos: DeepSeek V4.1 Flash 1017/1214/Economy/Economy 1214, DeepSeek V4 Pro 0813, GLM-5.3/Flash, MiniMax M4, Hunyuan hy4/hy4-flash/hy4.1-flash, Claude Fable 5.2/Sonnet 5.6/5.5/Opus 5.6/5.5/Haiku 5.5, GPT 6.2 Sol/Astra 6.2/6.3/Astra, GPT 6.1 Terra/6 Luna, Muse Ember 1.1/Glimmer 1.5, Beam 1.0 Contributor, SubQ Savant 1.4/1.5, Ergo 1.0, Mistral 5 Nano/Flash.
- É uma estimativa: o OpenKodo pode aplicar preço de pico (ex.: DeepSeek 2x em janelas de pico); os valores embutidos são os preços base do catálogo.

---

## Dependências

### Ambiente

- **OpenCode Rune (Desktop)** com suporte ao contrato de plugin **`1.22`**.
  - Testado em **opencode-rune 2.6.6 (stable)** no Linux x86_64 (CachyOS).
- **Servidor local do OpenCode** conectado (a janela fala com o servidor local do Rune).
- **Assinatura OpenCode Go** conectada para o widget de limites (senão o bloco fica oculto).
- Nenhum Node.js/npm, bundler ou passo de build é necessário no Rune: o plugin é JavaScript CommonJS simples (`require("@opencode/plugin")`, `require("@opencode/ui")`).
- Nenhuma capability declarada em `plugin.toml` (sem `network`, `process`, `workspace-write`, etc.).
- Nenhuma gravação em disco, nenhuma telemetria e nenhuma chamada à internet externa — apenas `GET` no servidor local do Rune.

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
plugin.toml         manifesto Rune (id, versão, contrato 1.22, sem capabilities)
init.js             registra os slots sidebar.footer e session.header e desenha os widgets
limits.js           cache/leitura de /api/experimental/usage/limits (30 s)
format.js           normalização dos limites Go, tons, formatação de resets em pt-BR
session-cost.js     coleta assíncrona de mensagens + subagentes e cache por sessão
cost.js             cálculo de custo estimado (tabela /api/model), agregados e formatação
openkodo-prices.js  fallback de preços por modelo do provedor OpenKodo (USD/1M tokens)
test/               testes offline (node --test)
README.md
```

## Testes

Requer apenas Node.js (sem dependências npm):

```sh
node --test test/*.test.js
```

Suíte atual: **21 testes** cobrindo normalização dos limites Go, tons e thresholds, formatação de tempo, render do slot `sidebar.footer` (incluindo hover e seção de sessão), paginação de mensagens e subagentes recursivos no `session.header`, cálculo de custo/tiers, fallback OpenKodo e estados de erro/ocioso.

## Privacidade

- Lê dados locais do Rune/servidor local: limites Go, catálogo de modelos, tokens/custo das mensagens de assistente da sessão e metadados das sessões filhas.
- Não lê conteúdo de prompts, arquivos do projeto nem credenciais.
- Não grava em disco; estado em memória reinicia com o plugin.
- Não faz requisições externas.

## Limitações conhecidas

- O custo é uma **estimativa pela tabela do catálogo**; a assinatura OpenCode Go não cobra por token e retorna `cost: 0`. Use o valor do tooltip “Custo real informado pelo OpenCode” para o custo cobrado de fato.
- Subagentes entram com o total de tokens/custo da sessão filha e preço base do modelo dela; se uma sessão filha trocou de modelo ou usa tier de contexto diferente, a estimativa é aproximada.
- Se houver mais de 300 sessões filhas ou mais de 10 páginas de 200 mensagens, o resultado é marcado como `(parcial)` no tooltip.
- Textos fixos em pt-BR (não usa o catálogo de locales do Rune).
- O widget de limites só cobre OpenCode Go (não há leitura de Claude/GPT).
