const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../cost");

const PRICES = {
  "opencode-go/deepseek-v4.1-flash": [
    { input: 0.15, output: 0.6, cache: { read: 0.003, write: 0 } },
  ],
};

test("buildPriceMap indexes models by provider/id and keeps cost arrays", () => {
  const map = C.buildPriceMap([
    { id: "deepseek-v4.1-flash", providerID: "opencode-go", cost: PRICES["opencode-go/deepseek-v4.1-flash"] },
    { modelID: "gpt-x", providerID: "opencode", cost: [{ input: 1, output: 2, cache: { read: 0.1, write: 0 } }] },
  ]);
  assert.deepEqual(map["opencode-go/deepseek-v4.1-flash"], PRICES["opencode-go/deepseek-v4.1-flash"]);
  assert.equal(map["opencode/gpt-x"][0].input, 1);
  // Preços embutidos do OpenKodo entram quando o catálogo não traz custo.
  assert.ok(C.buildPriceMap(null)["openkodo/deepseek-v4.1-flash-1214"]);
});

test("OpenKodo fallback prices apply when catalog cost is empty and explicit catalog cost wins", () => {
  const catalog = [
    { providerID: "openkodo", id: "deepseek-v4.1-flash-1214", cost: [] },
    { providerID: "openkodo", id: "gpt-6.2-sol", cost: [] },
    { providerID: "openkodo", id: "MiniMax-M4", cost: [{ input: 99, output: 99, cache: { read: 0, write: 0 } }] },
  ];
  const map = C.buildPriceMap(catalog);
  assert.equal(map["openkodo/deepseek-v4.1-flash-1214"][0].input, 0.3);
  assert.equal(map["openkodo/deepseek-v4.1-flash-1214"][0].output, 1.2);
  assert.equal(map["openkodo/deepseek-v4.1-flash-1214"][0].cache.read, 0.006);
  assert.equal(map["openkodo/gpt-6.2-sol"][1].tier.size, 272000);
  assert.equal(map["openkodo/MiniMax-M4"][0].input, 99);
});

test("estimateCost matches OpenCode's per-million formula", () => {
  const tokens = { input: 1000, output: 100, reasoning: 50, cache: { read: 10000, write: 0 } };
  const est = C.estimateCost(tokens, PRICES["opencode-go/deepseek-v4.1-flash"]);
  assert.ok(Math.abs(est - 0.00027) < 1e-12, String(est));
  assert.equal(C.estimateCost(tokens, null), null);
  assert.equal(C.estimateCost(null, PRICES["opencode-go/deepseek-v4.1-flash"]), null);
});

test("estimateCost picks the context tier above its size", () => {
  const costs = [
    { input: 1, output: 1, cache: { read: 0, write: 0 } },
    { tier: { type: "context", size: 200000 }, input: 2, output: 2, cache: { read: 0, write: 0 } },
  ];
  const small = { input: 1000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
  const big = { input: 300000, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
  assert.ok(Math.abs(C.estimateCost(small, costs) - 0.001) < 1e-12);
  assert.ok(Math.abs(C.estimateCost(big, costs) - 0.6) < 1e-12);
});

test("aggregate averages estimated and real cost per assistant reply", () => {
  const msgs = [
    { type: "user", tokens: null },
    { type: "assistant", model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" }, cost: 0, tokens: { input: 1000, output: 100, reasoning: 0, cache: { read: 10000, write: 0 } } },
    { type: "assistant", model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" }, cost: 0, tokens: { input: 2000, output: 200, reasoning: 50, cache: { read: 20000, write: 0 } } },
    { type: "assistant", model: { providerID: "unknown", id: "x" }, cost: 0, tokens: { input: 10, output: 10, reasoning: 0, cache: { read: 0, write: 0 } } },
  ];
  const info = C.aggregate(msgs, PRICES);
  assert.equal(info.count, 3);
  assert.equal(info.pricedCount, 2);
  assert.equal(info.avgReal, 0);
  const e1 = (1000 * 0.15 + 100 * 0.6 + 10000 * 0.003) / 1e6;
  const e2 = (2000 * 0.15 + 250 * 0.6 + 20000 * 0.003) / 1e6;
  assert.ok(Math.abs(info.avgEstimate - (e1 + e2) / 2) < 1e-12);
  assert.ok(Math.abs(info.totalEstimate - (e1 + e2)) < 1e-12);
  assert.equal(info.avgTokens, (11100 + 22250 + 20) / 3);
  assert.equal(info.totalTokens, 11100 + 22250 + 20);
  assert.deepEqual(info.tokens, { input: 3010, output: 310, reasoning: 50, cache: { read: 30000, write: 0 } });
});

test("estimateSessionCost uses the base tier and subagentSummary adds child sessions", () => {
  const costs = [
    { input: 1, output: 1, cache: { read: 0, write: 0 } },
    { tier: { type: "context", size: 200000 }, input: 2, output: 2, cache: { read: 0, write: 0 } },
  ];
  const tokens = { input: 500000, output: 1000, reasoning: 0, cache: { read: 0, write: 0 } };
  assert.ok(Math.abs(C.estimateSessionCost(tokens, costs) - 0.501) < 1e-12);
  const summary = C.subagentSummary(
    [
      { cost: 0, model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" }, tokens: { input: 2000, output: 100, reasoning: 0, cache: { read: 10000, write: 0 } } },
      { cost: 0, model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" }, tokens: { input: 500, output: 50, reasoning: 0, cache: { read: 0, write: 0 } } },
    ],
    PRICES,
  );
  assert.equal(summary.sessions, 2);
  assert.equal(summary.totalTokens, 12100 + 550);
  assert.equal(summary.tokens.input, 2500);
  assert.equal(summary.tokens.output, 150);
  assert.equal(summary.tokens.cache.read, 10000);
  const eChild = (2000 * 0.15 + 100 * 0.6 + 10000 * 0.003) / 1e6;
  const eGrand = (500 * 0.15 + 50 * 0.6) / 1e6;
  assert.ok(Math.abs(summary.totalEstimate - (eChild + eGrand)) < 1e-12);
  assert.deepEqual(C.subagentSummary([], PRICES), { sessions: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, totalTokens: 0, totalReal: 0, totalEstimate: 0 });
});

test("formatting helpers use pt-BR separators", () => {
  assert.equal(C.fmtUsd(0), "$0,00");
  assert.equal(C.fmtUsd(0.0020466), "$0,0020");
  assert.equal(C.fmtUsd(0.00001), "<$0,0001");
  assert.equal(C.fmtUsd(1.235), "$1,24");
  assert.equal(C.fmtTokens(564902), "564,9k");
  assert.equal(C.fmtTokens(1234567), "1,23M");
  assert.equal(C.fmtTokens(45), "45");
});
