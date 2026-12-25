// Catálogo de preços padronizado: fontes registráveis (OpenCode local, OpenKodo online, futuras).
// Interface de uma fonte:
//   { id, label, priority, enabled(), prices() -> Promise<Record<"provider/model", costs[]>>,
//     refresh() -> Promise, status() -> {loading, count, at, error, ...}, changed? }
// Fontes com prioridade maior vencem quando o mesmo modelo aparece em mais de uma.

function create(ctx) {
  const sources = new Map();
  const changed = ctx.CreateSignal();

  function register(source) {
    if (!source || typeof source.id !== "string") return;
    sources.set(source.id, source);
    if (source.changed && typeof source.changed.Connect === "function") {
      try {
        source.changed.Connect(() => {
          try { changed.Fire(); } catch (e) { /* ignore */ }
        });
      } catch (e) { /* ignore */ }
    }
  }

  function enabledOf(source) {
    try {
      return !source.enabled || !!source.enabled();
    } catch (e) {
      return true;
    }
  }

  async function getPrices() {
    const list = Array.from(sources.values())
      .filter(enabledOf)
      .sort((a, b) => (b.priority || 0) - (a.priority || 0));
    const merged = {};
    for (const source of list) {
      let map = {};
      try {
        map = await source.prices();
      } catch (e) {
        map = {};
      }
      if (!map || typeof map !== "object") continue;
      for (const key of Object.keys(map)) {
        if (!(key in merged) && Array.isArray(map[key]) && map[key].length > 0) merged[key] = map[key];
      }
    }
    return merged;
  }

  function status(id) {
    const source = sources.get(id);
    if (!source) return null;
    let st = {};
    try {
      st = source.status ? source.status() : {};
    } catch (e) {
      st = {};
    }
    return Object.assign(
      { id: source.id, label: source.label || source.id, priority: source.priority || 0, enabled: enabledOf(source) },
      st || {},
    );
  }

  function allStatus() {
    return Array.from(sources.keys()).map(status);
  }

  function refresh(id) {
    const source = sources.get(id);
    if (source && typeof source.refresh === "function") return source.refresh();
    return Promise.resolve();
  }

  return { changed, register, getPrices, status, allStatus, refresh, ids: () => Array.from(sources.keys()) };
}

module.exports = { create };
