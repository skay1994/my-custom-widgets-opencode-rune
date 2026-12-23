// Cache e leitura de GET /api/experimental/usage/limits (OpenCode Go) por diretório.

const INTERVAL = 30_000;
const WANT_TTL = 60_000;

function create(ctx) {
  const server = ctx.GetService("Server");
  const system = ctx.GetService("System");
  const changed = ctx.CreateSignal();
  const entries = new Map();
  let disposed = false;

  function now() {
    try {
      if (system && typeof system.Now === "function") return system.Now();
    } catch (e) { /* usa o relógio local */ }
    return Date.now();
  }

  function entryFor(dir) {
    const key = dir || "";
    let e = entries.get(key);
    if (!e) {
      e = { info: undefined, stale: false, updatedAt: undefined, wantedAt: 0, loading: false, scheduled: false };
      entries.set(key, e);
    }
    return e;
  }

  async function refresh(dir) {
    const key = dir || "";
    const e = entryFor(key);
    if (e.loading || disposed) return;
    e.loading = true;
    let path = "/api/experimental/usage/limits";
    if (key !== "") {
      const encoded = server && typeof server.EncodeUri === "function" ? server.EncodeUri(key) : encodeURIComponent(key);
      path += "?location%5Bdirectory%5D=" + encoded;
    }
    let ok = true;
    let res;
    try {
      res = await server.RequestAsync("GET", path);
    } catch (err) {
      ok = false;
    }
    e.loading = false;
    if (disposed) return;
    if (ok && res && res.ok === true) {
      const raw = res.json;
      let data = raw;
      if (raw && typeof raw === "object" && !Array.isArray(raw) && "data" in raw) data = raw.data;
      e.info = data === undefined ? null : data;
      e.stale = false;
      e.updatedAt = now();
    } else {
      // Mantém a última leitura boa e marca como esmaecida; o loop tenta de novo no próximo ciclo.
      if (e.info !== undefined) e.stale = true;
      if (e.updatedAt === undefined) e.updatedAt = now();
    }
    try { changed.Fire(); } catch (err) { /* sem janela para redesenhar */ }
    return e;
  }

  // Chamado no render: registra que o bloco está visível e dispara a primeira leitura.
  function want(dir) {
    const key = dir || "";
    const e = entryFor(key);
    e.wantedAt = now();
    if (e.updatedAt === undefined && !e.loading && !e.scheduled) {
      e.scheduled = true;
      const run = async () => {
        e.scheduled = false;
        await refresh(key);
      };
      if (typeof task !== "undefined" && task && typeof task.defer === "function") task.defer(run);
      else Promise.resolve().then(run);
    }
    return e;
  }

  if (ctx.Disposing && typeof ctx.Disposing.Connect === "function") {
    try {
      ctx.Disposing.Connect(() => { disposed = true; });
    } catch (e) { /* ignore */ }
  }

  if (typeof task !== "undefined" && task && typeof task.spawn === "function") {
    task.spawn(async () => {
      while (!disposed) {
        await task.wait(10);
        if (disposed) break;
        const t = now();
        for (const [dir, e] of Array.from(entries.entries())) {
          const recent = t - e.wantedAt < WANT_TTL;
          const stale = e.updatedAt === undefined || t - e.updatedAt >= INTERVAL;
          if (recent && stale && !e.loading) await refresh(dir);
        }
        try { changed.Fire(); } catch (e) { /* ignore */ }
      }
    });
  }

  return { changed, want, refresh };
}

module.exports = { create };
