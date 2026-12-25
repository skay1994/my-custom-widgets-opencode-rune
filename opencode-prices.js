// Fonte de preços do OpenCode: catálogo local /api/model (todos os provedores com `cost`).
// Fonte padronizada para o price-book.

const C = require("./cost");

const TTL = 5 * 60_000;
const FAIL_RETRY = 60_000;

function create(ctx) {
  const Server = ctx.GetService("Server");
  const changed = ctx.CreateSignal();
  let map = {};
  let at = 0;
  let attemptedAt = 0;
  let error = null;
  let loading = null;
  let disposed = false;

  function now() {
    return Date.now();
  }

  async function load(force) {
    if (disposed) return map;
    if (loading) return loading;
    if (!force && attemptedAt) {
      const wait = error ? FAIL_RETRY : TTL;
      if (now() - attemptedAt < wait) return map;
    }
    loading = (async () => {
      try {
        if (!Server || typeof Server.RequestAsync !== "function") {
          error = "servidor local indisponível";
        } else {
          const res = await Server.RequestAsync("GET", "/api/model");
          if (res && res.ok === true && res.json) {
            const list = Array.isArray(res.json) ? res.json : Array.isArray(res.json.data) ? res.json.data : null;
            if (list) {
              map = C.buildPriceMap(list);
              at = now();
              error = null;
            } else {
              error = "resposta de modelos inválida";
            }
          } else {
            error = res && res.error ? res.error : "HTTP " + (res && res.status ? res.status : "?");
          }
        }
      } catch (e) {
        error = e && e.message ? e.message : String(e);
      }
      attemptedAt = now();
      loading = null;
      try { changed.Fire(); } catch (e) { /* ignore */ }
      return map;
    })();
    return loading;
  }

  function prices() {
    if (attemptedAt) {
      const wait = error ? FAIL_RETRY : TTL;
      if (now() - attemptedAt < wait) return Promise.resolve(map);
    }
    return load(false);
  }

  function refresh() {
    return load(true);
  }

  function status() {
    return {
      enabled: true,
      loading: !!loading,
      count: Object.keys(map).length,
      at: at,
      error: error,
    };
  }

  if (ctx.Disposing && typeof ctx.Disposing.Connect === "function") {
    try {
      ctx.Disposing.Connect(() => { disposed = true; });
    } catch (e) { /* ignore */ }
  }

  return {
    id: "opencode",
    label: "OpenCode (catálogo local)",
    priority: 100,
    changed,
    enabled: () => true,
    prices,
    refresh,
    status,
  };
}

module.exports = { TTL, create };
