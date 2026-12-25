// Cálculo puro do custo médio estimado por resposta (tabela do catálogo de modelos).
const OPENKODO_PRICES = require("./openkodo-prices");

function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function buildPriceMap(models) {
  const map = {};
  // Preços OpenKodo embutidos como fallback (o provedor customizado não traz `cost` no catálogo).
  for (const id of Object.keys(OPENKODO_PRICES)) map["openkodo/" + id] = OPENKODO_PRICES[id];
  if (!Array.isArray(models)) return map;
  for (const m of models) {
    if (!isObject(m)) continue;
    const provider = m.providerID;
    const id = m.id || m.modelID;
    if (!provider || !id || !Array.isArray(m.cost) || m.cost.length === 0) continue;
    map[provider + "/" + id] = m.cost;
  }
  return map;
}

function totalTokens(tokens) {
  if (!isObject(tokens)) return 0;
  const cache = isObject(tokens.cache) ? tokens.cache : {};
  return num(tokens.input) + num(tokens.output) + num(tokens.reasoning) + num(cache.read) + num(cache.write);
}

// Mesma regra de packages/core/src/session/usage.ts: preço por milhão de tokens.
function estimateCost(tokens, costs) {
  if (!isObject(tokens) || !Array.isArray(costs) || costs.length === 0) return null;
  const cache = isObject(tokens.cache) ? tokens.cache : {};
  const input = num(tokens.input);
  const output = num(tokens.output);
  const reasoning = num(tokens.reasoning);
  const read = num(cache.read);
  const write = num(cache.write);
  const context = input + read + write;
  let tier = null;
  for (const c of costs) {
    if (!isObject(c) || !isObject(c.tier) || c.tier.type !== "context" || typeof c.tier.size !== "number") continue;
    if (context > c.tier.size && (!tier || c.tier.size > tier.tier.size)) tier = c;
  }
  const c = tier || costs.find((x) => isObject(x) && x.tier === undefined) || null;
  if (!c) return null;
  const cc = isObject(c.cache) ? c.cache : {};
  return (
    (input * num(c.input) +
      (output + reasoning) * num(c.output) +
      read * num(cc.read) +
      write * num(cc.write)) /
    1_000_000
  );
}

// Custo de uma sessão inteira (tokens agregados): usa o preço base, sem escolher tier pelo contexto acumulado.
function estimateSessionCost(tokens, costs) {
  if (!isObject(tokens) || !Array.isArray(costs) || costs.length === 0) return null;
  const c = costs.find((x) => isObject(x) && x.tier === undefined) || costs.find((x) => isObject(x)) || null;
  if (!c) return null;
  const cache = isObject(tokens.cache) ? tokens.cache : {};
  const cc = isObject(c.cache) ? c.cache : {};
  return (
    (num(tokens.input) * num(c.input) +
      (num(tokens.output) + num(tokens.reasoning)) * num(c.output) +
      num(cache.read) * num(cc.read) +
      num(cache.write) * num(cc.write)) /
    1_000_000
  );
}

// Soma tokens/custo de sessões filhas (subagentes). Usa o modelo de cada sessão e o preço base.
function subagentSummary(sessions, priceMap) {
  const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
  let totalTokens = 0;
  let totalReal = 0;
  let estimate = 0;
  let priced = 0;
  let known = true;
  let count = 0;
  for (const s of Array.isArray(sessions) ? sessions : []) {
    if (!isObject(s)) continue;
    count += 1;
    totalReal += num(s.cost);
    const tk = s.tokens;
    if (isObject(tk)) {
      const cache = isObject(tk.cache) ? tk.cache : {};
      totalsAdd(tokens, tk);
      totalTokens += totalTokensOf(tk);
      const model = isObject(s.model) ? s.model : {};
      const costs = priceMap ? priceMap[String(model.providerID) + "/" + String(model.id)] : null;
      const est = estimateSessionCost(tk, costs);
      if (est !== null) {
        priced += 1;
        estimate += est;
      } else {
        known = false;
      }
    }
  }
  return {
    sessions: count,
    tokens,
    totalTokens,
    totalReal,
    totalEstimate: count === 0 ? 0 : known && priced === count ? estimate : null,
  };
}

function totalsAdd(dest, tk) {
  const cache = isObject(tk.cache) ? tk.cache : {};
  dest.input += num(tk.input);
  dest.output += num(tk.output);
  dest.reasoning += num(tk.reasoning);
  dest.cache.read += num(cache.read);
  dest.cache.write += num(cache.write);
}

const totalTokensOf = totalTokens;

function aggregate(messages, priceMap) {
  let count = 0;
  let pricedCount = 0;
  let sumReal = 0;
  let sumEstimate = 0;
  let sumTokens = 0;
  const totals = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!isObject(m) || m.type !== "assistant" || !isObject(m.tokens)) continue;
    count += 1;
    sumReal += num(m.cost);
    sumTokens += totalTokens(m.tokens);
    const tk = m.tokens;
    const cache = isObject(tk.cache) ? tk.cache : {};
    totals.input += num(tk.input);
    totals.output += num(tk.output);
    totals.reasoning += num(tk.reasoning);
    totals.cache.read += num(cache.read);
    totals.cache.write += num(cache.write);
    const model = isObject(m.model) ? m.model : {};
    const costs = priceMap ? priceMap[String(model.providerID) + "/" + String(model.id)] : null;
    const est = estimateCost(m.tokens, costs);
    if (est !== null) {
      pricedCount += 1;
      sumEstimate += est;
    }
  }
  if (count === 0) return null;
  return {
    count,
    pricedCount,
    avgReal: sumReal / count,
    avgEstimate: pricedCount > 0 ? sumEstimate / pricedCount : null,
    avgTokens: sumTokens / count,
    totalReal: sumReal,
    totalEstimate: pricedCount > 0 ? sumEstimate : null,
    totalTokens: sumTokens,
    tokens: totals,
  };
}

function fmtUsd(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs === 0) return "$0,00";
  if (abs < 0.0001) return (value < 0 ? "-" : "") + "<$0,0001";
  if (abs < 0.01) return (value < 0 ? "-" : "") + "$" + abs.toFixed(4).replace(".", ",");
  return (value < 0 ? "-" : "") + "$" + abs.toFixed(2).replace(".", ",");
}

function fmtTokens(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return (value / 1_000_000_000).toFixed(2).replace(".", ",") + "B";
  if (abs >= 1_000_000) return (value / 1_000_000).toFixed(2).replace(".", ",") + "M";
  if (abs >= 1_000) return (value / 1_000).toFixed(1).replace(".", ",") + "k";
  return String(Math.round(value));
}

module.exports = {
  buildPriceMap,
  totalTokens,
  estimateCost,
  estimateSessionCost,
  subagentSummary,
  aggregate,
  fmtUsd,
  fmtTokens,
};
