// Preços de tabela do provedor OpenKodo (USD por milhão de tokens), capturados do catálogo
// público em https://api.openkodo.dev/api/public/models (2026-12-25).
// Usados como fallback quando o catálogo do OpenCode (/api/model) devolve `cost: []` para o
// provedor customizado `openkodo`. Preços base do catálogo; o OpenKodo pode aplicar preço de pico
// (ex.: DeepSeek 2x em janelas de pico), então a estimativa é aproximada.
// Se o usuário configurar `cost` no opencode.jsonc, o catálogo tem prioridade sobre esta tabela.

module.exports = {
  "claude-fable-5-2": [{ input: 8, output: 40, cache: { read: 0.2, write: 10 } }],
  "claude-sonnet-5-6": [{ input: 2, output: 10, cache: { read: 0.1, write: 2.5 } }],
  "claude-sonnet-5-5": [{ input: 2, output: 10, cache: { read: 0.1, write: 2.5 } }],
  "muse-ember-1.1": [{ input: 0.056, output: 0.28, cache: { read: 0.0016, write: 0 } }],
  "claude-opus-5-6": [{ input: 4, output: 20, cache: { read: 0.2, write: 5 } }],
  "claude-opus-5-5": [{ input: 4, output: 20, cache: { read: 0.2, write: 5 } }],
  "subq-savant-1.4": [{ input: 0.05, output: 0.25, cache: { read: 0.005, write: 0 } }],
  "beam-1.0-contributor": [{ input: 0.125, output: 0.4, cache: { read: 0.015, write: 0 } }],
  "subquadratic/subq-savant-1.5": [{ input: 0.05, output: 0.25, cache: { read: 0.005, write: 0 } }],
  "deepseek-v4.1-flash-1017": [{ input: 0.3, output: 1.2, cache: { read: 0.006, write: 0 } }],
  "deepseek-v4.1-flash-1214": [{ input: 0.3, output: 1.2, cache: { read: 0.006, write: 0 } }],
  "deepseek-v4.1-flash-economy": [{ input: 0.3, output: 1.2, cache: { read: 0.006, write: 0 } }],
  "claude-haiku-5-5": [
    { input: 0.1, output: 0.5, cache: { read: 0.01, write: 0.125 } },
    { tier: { type: "context", size: 100000 }, input: 0.5, output: 2.5, cache: { read: 0.05, write: 0.625 } },
  ],
  "deepseek-v4.1-flash-economy-1214": [{ input: 0.24, output: 0.96, cache: { read: 0.005, write: 0 } }],
  "deepseek-v4-pro-0813": [{ input: 1.32, output: 3.96, cache: { read: 0.044, write: 0 } }],
  "gpt-6.2-sol": [
    { input: 2, output: 10, cache: { read: 0.1, write: 2.5 } },
    { tier: { type: "context", size: 272000 }, input: 4, output: 15, cache: { read: 0.2, write: 5 } },
  ],
  "gpt-6.3-astra": [
    { input: 8, output: 40, cache: { read: 0.4, write: 10 } },
    { tier: { type: "context", size: 272000 }, input: 16, output: 60, cache: { read: 0.8, write: 20 } },
  ],
  "gpt-6.2-astra": [
    { input: 8, output: 40, cache: { read: 0.4, write: 10 } },
    { tier: { type: "context", size: 272000 }, input: 16, output: 60, cache: { read: 0.8, write: 20 } },
  ],
  "glm-5.3": [{ input: 1.4, output: 4.4, cache: { read: 0.26, write: 0 } }],
  "MiniMax-M4": [{ input: 0.8, output: 3.1, cache: { read: 0.05, write: 0 } }],
  "glm-5.3-flash": [{ input: 0.15, output: 0.5, cache: { read: 0.03, write: 0 } }],
  "meta-llama/muse-glimmer-1.5": [{ input: 0.24, output: 0.96, cache: { read: 0.032, write: 0 } }],
  "hy4-flash": [{ input: 0.07, output: 0.281, cache: { read: 0.003, write: 0 } }],
  "hy4": [{ input: 0.834, output: 2.501, cache: { read: 0.042, write: 0 } }],
  "tencent/hy4.1-flash": [{ input: 0.07, output: 0.28, cache: { read: 0.003, write: 0 } }],
  "gpt-6.1-terra": [
    { input: 1, output: 5, cache: { read: 0.05, write: 1.25 } },
    { tier: { type: "context", size: 272000 }, input: 2, output: 7.5, cache: { read: 0.1, write: 2.5 } },
  ],
  "gpt-6-luna": [
    { input: 0.1, output: 0.5, cache: { read: 0.01, write: 0.125 } },
    { tier: { type: "context", size: 272000 }, input: 0.2, output: 0.75, cache: { read: 0.02, write: 0.25 } },
  ],
  "amazon/ergo-1.0": [{ input: 0.78, output: 2.4, cache: { read: 0.02341, write: 0 } }],
  "mistral/mistral-5-nano": [{ input: 0.0336, output: 0.096, cache: { read: 0.004, write: 0 } }],
  "mistral/mistral-5-flash": [{ input: 0.0672, output: 0.192, cache: { read: 0.008, write: 0 } }],
};
