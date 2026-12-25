// Cache assíncrono do custo médio por resposta da sessão ativa.
// Lê o catálogo (/api/model) para os preços e as mensagens de assistente em páginas de 200.

const C = require("./cost");

const PRICE_TTL = 5 * 60_000;
const MAX_PAGES = 10;
const RETRY_MS = 15_000;
const MAX_SUBAGENT_SESSIONS = 300;
const CHILD_PAGE_SIZE = 200;

function create(ctx, options) {
  const server = ctx.GetService("Server");
  const sessions = ctx.GetService("Sessions");
  const system = ctx.GetService("System");
  const extraPrices = options && options.openKodoPrices ? options.openKodoPrices : null;
  const changed = ctx.CreateSignal();
  const entries = new Map();
  let catalog = null;
  let catalogAt = 0;
  let catalogLoading = null;
  let disposed = false;

  function now() {
    try {
      if (system && typeof system.Now === "function") return system.Now();
    } catch (e) { /* relógio local */ }
    return Date.now();
  }

  function entryFor(sid) {
    let e = entries.get(sid);
    if (!e) {
      e = {
        info: undefined,
        stale: false,
        loadedAt: undefined,
        requestedVersion: undefined,
        computedFor: undefined,
        busy: false,
        loading: false,
        scheduled: false,
        retryAt: 0,
        retryVersion: undefined,
        retryScheduled: false,
      };
      entries.set(sid, e);
    }
    return e;
  }

  async function loadCatalog() {
    if (catalog && now() - catalogAt < PRICE_TTL) return catalog;
    if (catalogLoading) return catalogLoading;
    catalogLoading = (async () => {
      try {
        const res = await server.RequestAsync("GET", "/api/model");
        if (res && res.ok === true && res.json) {
          const list = Array.isArray(res.json) ? res.json : Array.isArray(res.json.data) ? res.json.data : null;
          if (list) {
            catalog = list;
            catalogAt = now();
          }
        }
      } catch (e) { /* mantém o último catálogo conhecido */ }
      catalogLoading = null;
      return catalog;
    })();
    return catalogLoading;
  }

  async function loadPrices() {
    const [list, extra] = await Promise.all([
      loadCatalog(),
      extraPrices && typeof extraPrices.prices === "function" ? extraPrices.prices() : {},
    ]);
    return C.buildPriceMap(list, extra || {});
  }

  function enc(text) {
    return server && typeof server.EncodeUri === "function" ? server.EncodeUri(String(text)) : encodeURIComponent(String(text));
  }

  // Lista as sessões filhas diretas de uma sessão (subagentes), paginando o cursor.
  async function listChildren(parentId) {
    let path = "/api/session?parentID=" + encodeURIComponent(parentId) + "&limit=" + CHILD_PAGE_SIZE;
    const items = [];
    let pages = 0;
    let partial = false;
    while (path && pages < MAX_PAGES) {
      const res = await server.RequestAsync("GET", path);
      if (!res || res.ok !== true || !res.json) return null;
      const data = Array.isArray(res.json.data) ? res.json.data : [];
      for (const s of data) if (s && s.id) items.push(s);
      pages += 1;
      const next = res.json.cursor && res.json.cursor.next;
      if (next) path = "/api/session?limit=" + CHILD_PAGE_SIZE + "&cursor=" + encodeURIComponent(next);
      else path = null;
    }
    if (path) partial = true;
    return { items, partial };
  }

  // Percorre a árvore de subagentes (filhos, netos…) com um pequeno paralelismo.
  async function collectSubagents(rootId) {
    const seen = new Set([rootId]);
    const sessions = [];
    const queue = [rootId];
    let partial = false;
    while (queue.length && sessions.length < MAX_SUBAGENT_SESSIONS) {
      const batch = queue.splice(0, 4);
      const results = await Promise.all(batch.map((id) => listChildren(id)));
      for (const res of results) {
        if (res === null) {
          partial = true;
          continue;
        }
        if (res.partial) partial = true;
        for (const s of res.items) {
          if (!s || !s.id || seen.has(s.id)) continue;
          seen.add(s.id);
          if (sessions.length >= MAX_SUBAGENT_SESSIONS) {
            partial = true;
            break;
          }
          sessions.push(s);
          queue.push(s.id);
        }
      }
    }
    if (queue.length) partial = true;
    return { sessions, partial };
  }

  function mergeInfo(main, sub, partial) {
    if (!main && sub.sessions === 0) return null;
    const base = main || {
      count: 0,
      pricedCount: 0,
      avgReal: 0,
      avgEstimate: null,
      avgTokens: 0,
      totalReal: 0,
      totalEstimate: 0,
      totalTokens: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    };
    const mainEstimate = main ? base.totalEstimate : 0;
    const subKnown = sub.sessions === 0 || sub.totalEstimate !== null;
    const totalEstimate = mainEstimate === null || !subKnown ? null : mainEstimate + (sub.totalEstimate || 0);
    return {
      ...base,
      totalReal: base.totalReal + sub.totalReal,
      totalEstimate,
      totalTokens: base.totalTokens + sub.totalTokens,
      tokens: {
        input: base.tokens.input + sub.tokens.input,
        output: base.tokens.output + sub.tokens.output,
        reasoning: base.tokens.reasoning + sub.tokens.reasoning,
        cache: {
          read: base.tokens.cache.read + sub.tokens.cache.read,
          write: base.tokens.cache.write + sub.tokens.cache.write,
        },
      },
      subagents: sub,
      partial: !!partial,
    };
  }

  async function load(sid) {
    const e = entryFor(sid);
    if (e.loading || disposed || !server) return;
    e.loading = true;
    const version = e.requestedVersion;
    const priceMap = await loadPrices();
    const base = "/api/session/" + (server.EncodeUri ? server.EncodeUri(sid) : encodeURIComponent(sid)) + "/message";
    let path = base + "?type=assistant&limit=200&order=desc";
    const msgs = [];
    let pages = 0;
    let ok = true;
    let partial = false;
    try {
      while (path && pages < MAX_PAGES) {
        const res = await server.RequestAsync("GET", path);
        if (!res || res.ok !== true || !res.json) {
          ok = false;
          break;
        }
        const data = Array.isArray(res.json.data) ? res.json.data : [];
        for (const m of data) {
          if (!m || m.type !== "assistant" || !m.tokens) continue;
          msgs.push({ type: "assistant", model: m.model, cost: m.cost, tokens: m.tokens });
        }
        pages += 1;
        const next = res.json.cursor && res.json.cursor.next;
        if (next) path = base + "?type=assistant&limit=200&cursor=" + encodeURIComponent(next);
        else path = null;
      }
      if (path && pages >= MAX_PAGES) partial = true;
    } catch (err) {
      ok = false;
    }
    let subResult = { sessions: [], partial: false };
    if (ok) {
      try {
        subResult = await collectSubagents(sid);
      } catch (err) {
        subResult = { sessions: [], partial: true };
      }
    }
    e.loading = false;
    if (disposed) return;
    if (ok) {
      const main = C.aggregate(msgs, priceMap);
      const sub = C.subagentSummary(subResult.sessions, priceMap);
      const info = mergeInfo(main, sub, partial || subResult.partial);
      if (info) info.partial = !!(partial || subResult.partial);
      e.info = info;
      e.stale = false;
      e.computedFor = version;
      e.retryAt = 0;
    } else {
      if (e.info !== undefined) e.stale = true;
      e.computedFor = version;
      e.retryAt = now() + RETRY_MS;
      e.retryVersion = version;
    }
    e.loadedAt = now();
    try { changed.Fire(); } catch (err) { /* sem janela */ }
  }

  function want(sid, session) {
    if (!sid) return null;
    const e = entryFor(sid);
    const busy = !!(session && session.busy);
    e.busy = busy;
    const version = session && typeof session.messagesVersion === "number" ? session.messagesVersion : (e.requestedVersion ?? 0);
    if (busy && e.info === undefined) return e;
    if (busy) return e;
    const needs = e.info === undefined || e.computedFor !== version;
    if (!needs || e.loading || e.scheduled) return e;
    if (e.retryAt && e.retryVersion === version && now() < e.retryAt) {
      if (!e.retryScheduled) {
        e.retryScheduled = true;
        const wait = Math.max(1, Math.ceil((e.retryAt - now()) / 1000));
        const fire = () => {
          e.retryScheduled = false;
          try { changed.Fire(); } catch (err) { /* ignore */ }
        };
        if (typeof task !== "undefined" && task && typeof task.spawn === "function") {
          task.spawn(async () => { await task.wait(wait); fire(); });
        } else {
          setTimeout(fire, wait * 1000);
        }
      }
      return e;
    }
    e.scheduled = true;
    e.requestedVersion = version;
    const run = async () => {
      e.scheduled = false;
      await load(sid);
    };
    if (typeof task !== "undefined" && task && typeof task.defer === "function") task.defer(run);
    else Promise.resolve().then(run);
    return e;
  }

  if (sessions && sessions.Changed && typeof sessions.Changed.Connect === "function") {
    try {
      sessions.Changed.Connect((s) => {
        if (s && s.id && entries.has(s.id)) {
          try { changed.Fire(); } catch (err) { /* ignore */ }
        }
      });
    } catch (e) { /* ignore */ }
  }

  if (ctx.Disposing && typeof ctx.Disposing.Connect === "function") {
    try {
      ctx.Disposing.Connect(() => { disposed = true; });
    } catch (e) { /* ignore */ }
  }

  function invalidate() {
    for (const e of entries.values()) {
      e.computedFor = undefined;
      e.loadedAt = undefined;
      e.retryAt = 0;
      e.retryVersion = undefined;
    }
    try { changed.Fire(); } catch (e) { /* ignore */ }
  }

  return { changed, want, load, invalidate };
}

module.exports = { create };
