// Preferências do plugin no Store do Rune (global): quais widgets ficam ativos e se os preços
// do OpenKodo devem ser buscados online.

const DEFAULTS = {
  sidebarGo: true,
  sidebarSession: true,
  headerCost: true,
  openkodoOnline: true,
};

const KEYS = Object.keys(DEFAULTS);

function create(ctx) {
  const Store = ctx.GetService("Store");
  const store = Store && typeof Store.Value === "function" ? Store.Value("prefs", DEFAULTS) : null;
  const changed = ctx.CreateSignal();

  function get() {
    let raw = null;
    try {
      raw = store && typeof store.Get === "function" ? store.Get() : null;
    } catch (e) {
      raw = null;
    }
    const out = {};
    for (const k of KEYS) out[k] = !(raw && typeof raw === "object" && raw[k] === false);
    return out;
  }

  function set(key, value) {
    if (!store || KEYS.indexOf(key) < 0) return;
    let cur = {};
    try {
      const raw = store.Get();
      if (raw && typeof raw === "object") cur = Object.assign({}, raw);
    } catch (e) { /* começa do zero */ }
    cur[key] = !!value;
    try {
      store.Set(cur);
    } catch (e) { /* ignore */ }
    try { changed.Fire(); } catch (e) { /* ignore */ }
  }

  if (store && store.Changed && typeof store.Changed.Connect === "function") {
    try {
      store.Changed.Connect(() => {
        try { changed.Fire(); } catch (e) { /* ignore */ }
      });
    } catch (e) { /* ignore */ }
  }

  return { get, set, changed };
}

module.exports = { DEFAULTS, KEYS, create };
