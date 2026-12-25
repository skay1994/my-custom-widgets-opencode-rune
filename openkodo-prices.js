// Preços do OpenKodo obtidos online do catálogo público (sem tabela fixa), com cache em memória.
// Fonte: GET https://api.openkodo.dev/api/public/models (preços em micros USD por 1M de tokens).

const OPENKODO_URL = "https://api.openkodo.dev/api/public/models";
const TTL = 6 * 60 * 60 * 1000;
const FAIL_RETRY = 5 * 60 * 1000;

function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function micro(v) {
  return typeof v === "number" && Number.isFinite(v) ? v / 1_000_000 : 0;
}

function modelPrice(m) {
  if (!isObject(m) || typeof m.code !== "string" || m.is_active === false) return null;
  if (m.kind && m.kind !== "chat") return null;
  const inP = micro(m.input_price_micros_per_mtok);
  const outP = micro(m.output_price_micros_per_mtok);
  const cacheRead = micro(m.cached_input_price_micros_per_mtok);
  const cacheWrite = micro(m.cache_write_price_micros_per_mtok);
  const base = { input: inP, output: outP, cache: { read: cacheRead, write: cacheWrite } };
  const costs = [base];
  const threshold = typeof m.high_rate_threshold_tokens === "number" ? m.high_rate_threshold_tokens : 0;
  const hiIn = micro(m.high_input_price_micros_per_mtok);
  const hiOut = micro(m.high_output_price_micros_per_mtok);
  const hiRead = micro(m.high_cached_input_price_micros_per_mtok);
  const hiWrite = micro(m.high_cache_write_price_micros_per_mtok);
  if (threshold > 0 && (hiIn > 0 || hiOut > 0 || hiRead > 0 || hiWrite > 0)) {
    costs.push({
      tier: { type: "context", size: threshold },
      input: hiIn > 0 ? hiIn : inP,
      output: hiOut > 0 ? hiOut : outP,
      cache: { read: hiRead > 0 ? hiRead : cacheRead, write: hiWrite > 0 ? hiWrite : cacheWrite },
    });
  }
  return costs;
}

function parseOpenKodoModels(payload) {
  const map = {};
  const list = isObject(payload) && Array.isArray(payload.models) ? payload.models : [];
  for (const m of list) {
    const price = modelPrice(m);
    if (!price) continue;
    map["openkodo/" + m.code] = price;
  }
  return map;
}

function create(ctx, prefs) {
  const Http = ctx.GetService("Http");
  const changed = ctx.CreateSignal();
  let map = {};
  let at = 0;
  let attemptedAt = 0;
  let error = null;
  let loading = null;
  let disposed = false;

  function enabled() {
    try {
      return !prefs || prefs.get().openkodoOnline !== false;
    } catch (e) {
      return true;
    }
  }

  function status() {
    return {
      enabled: enabled(),
      loading: !!loading,
      count: Object.keys(map).length,
      at: at,
      error: error,
    };
  }

  function clear() {
    map = {};
    at = 0;
    attemptedAt = 0;
    error = null;
    try { changed.Fire(); } catch (e) { /* ignore */ }
  }

  async function fetchNow(force) {
    if (disposed || !enabled()) return {};
    if (!force && attemptedAt) {
      const wait = error ? FAIL_RETRY : TTL;
      if (Date.now() - attemptedAt < wait) return map;
    }
    if (loading) return loading;
    if (!Http || typeof Http.FetchAsync !== "function") {
      error = "serviço Http indisponível";
      attemptedAt = Date.now();
      try { changed.Fire(); } catch (e) { /* ignore */ }
      return map;
    }
    loading = (async () => {
      try {
        const res = await Http.FetchAsync({ url: OPENKODO_URL, method: "GET", timeout: 15 });
        if (res && res.ok) {
          let json = res.json;
          if (!json && typeof res.text === "string" && res.text) {
            try { json = JSON.parse(res.text); } catch (e) { json = null; }
          }
          if (json) {
            map = parseOpenKodoModels(json);
            at = Date.now();
            error = null;
          } else {
            error = "resposta vazia";
          }
        } else {
          error = res && res.error ? res.error : "HTTP " + (res && res.status ? res.status : "?");
        }
      } catch (e) {
        error = e && e.message ? e.message : String(e);
      }
      attemptedAt = Date.now();
      loading = null;
      try { changed.Fire(); } catch (e) { /* ignore */ }
      return map;
    })();
    return loading;
  }

  async function prices() {
    if (!enabled()) return {};
    const wait = error ? FAIL_RETRY : TTL;
    if (attemptedAt && Date.now() - attemptedAt < wait) return map;
    return fetchNow(false);
  }

  function refresh() {
    return fetchNow(true);
  }

  if (ctx.Disposing && typeof ctx.Disposing.Connect === "function") {
    try {
      ctx.Disposing.Connect(() => { disposed = true; });
    } catch (e) { /* ignore */ }
  }

  return {
    id: "openkodo",
    label: "OpenKodo (online)",
    priority: 50,
    changed,
    enabled,
    prices,
    refresh,
    clear,
    status,
  };
}

module.exports = { OPENKODO_URL, TTL, modelPrice, parseOpenKodoModels, create };
