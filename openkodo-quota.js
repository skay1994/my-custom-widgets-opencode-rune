// Cota do OpenKodo: GET https://api.openkodo.ai/api/plugin/usage com a chave do usuário.
// A chave fica no keychain do sistema via serviço Secrets do Rune (capability "secrets").

const F = require("./format");

const USAGE_URL = "https://api.openkodo.ai/api/plugin/usage";
const KEY_NAME = "openkodoApiKey";
const TTL = 60_000;

function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function pct(v) {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? clamp(n, 0, 100) : null;
}

function parseTime(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim() !== "") {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? ms : null;
  }
  return null;
}

// Converte a resposta de /api/plugin/usage; aceita também envelope { data: ... }.
function parseUsage(raw) {
  if (!isObject(raw)) return null;
  let body = raw;
  if (raw.data && isObject(raw.data) && raw.plan_used_pct === undefined && raw.window_5h_used_pct === undefined) body = raw.data;
  const used5h = pct(body.window_5h_used_pct);
  const used7d = pct(body.window_7d_used_pct);
  const usedPlan = pct(body.plan_used_pct);
  if (used5h === null && used7d === null && usedPlan === null) return null;
  return {
    plan: typeof body.plan === "string" && body.plan ? body.plan : typeof body.plan_code === "string" ? body.plan_code : "",
    used5h,
    used7d,
    usedPlan,
    reset5h: parseTime(body.resets_5h_at),
    reset7d: parseTime(body.resets_7d_at),
    periodEnd: parseTime(body.period_end),
  };
}

function resetHint(resetsAt, now) {
  if (typeof resetsAt !== "number") return "Reset desconhecido";
  const left = resetsAt - now;
  return left < 60_000 ? "Reseta em breve" : "Reseta em " + F.duration(left);
}

function tightestOf(windows) {
  let best = null;
  for (const w of windows) {
    if (!best) {
      best = w;
      continue;
    }
    if (w.remaining !== best.remaining) {
      if (w.remaining < best.remaining) best = w;
      continue;
    }
    if (typeof w.resetsAt === "number" && typeof best.resetsAt === "number" && w.resetsAt < best.resetsAt) best = w;
    else if (typeof w.resetsAt === "number" && typeof best.resetsAt !== "number") best = w;
  }
  return best;
}

// usage: saída de parseUsage; now em ms.
function buildView(usage, now) {
  if (!isObject(usage)) return null;
  const defs = [
    { key: "5h", label: "5h", used: usage.used5h, resetsAt: usage.reset5h },
    { key: "weekly", label: "Semana", used: usage.used7d, resetsAt: usage.reset7d },
    { key: "monthly", label: "Mês", used: usage.usedPlan, resetsAt: usage.periodEnd },
  ];
  const windows = [];
  for (const d of defs) {
    if (typeof d.used !== "number") continue;
    const remaining = clamp(100 - d.used, 0, 100);
    const color = F.toneFor(remaining);
    windows.push({
      key: d.key,
      label: d.label,
      used: d.used,
      remaining,
      pct: Math.round(remaining),
      resetsAt: typeof d.resetsAt === "number" ? d.resetsAt : null,
      resetHint: resetHint(d.resetsAt, now),
      tone: color.tone,
      textColor: color.textColor,
    });
  }
  if (!windows.length) return null;
  const top = tightestOf(windows);
  let resetText;
  if (typeof top.resetsAt === "number") {
    const left = top.resetsAt - now;
    resetText = left < 60_000 ? top.label + " reseta em breve" : top.label + " reseta em " + F.duration(left);
  } else {
    resetText = top.label + " · " + top.pct + "% restante";
  }
  return { windows, tightestKey: top.key, resetText, plan: usage.plan || "" };
}

function create(ctx, prefs) {
  const Http = ctx.GetService("Http");
  const Secrets = ctx.GetService("Secrets");
  const System = ctx.GetService("System");
  const changed = ctx.CreateSignal();
  let info = null;
  let error = null;
  let stale = false;
  let updatedAt = 0;
  let loading = null;
  let scheduled = false;
  let wantedAt = 0;
  let disposed = false;
  let key = null;
  let keyLoaded = false;

  function now() {
    try {
      if (System && typeof System.Now === "function") return System.Now();
    } catch (e) { /* relógio local */ }
    return Date.now();
  }

  function enabled() {
    try {
      return !prefs || prefs.get().sidebarKodo !== false;
    } catch (e) {
      return true;
    }
  }

  function fire() {
    try { changed.Fire(); } catch (e) { /* ignore */ }
  }

  function secretsAvailable() {
    if (!Secrets || typeof Secrets.GetAsync !== "function" || typeof Secrets.SetAsync !== "function") return false;
    try {
      return typeof Secrets.Available === "function" ? Secrets.Available() !== false : true;
    } catch (e) {
      return false;
    }
  }

  async function getKey(force) {
    if (keyLoaded && !force) return key;
    keyLoaded = true;
    key = null;
    if (Secrets && typeof Secrets.GetAsync === "function") {
      try {
        const v = await Secrets.GetAsync(KEY_NAME);
        key = typeof v === "string" && v ? v : null;
      } catch (e) {
        key = null;
      }
    }
    return key;
  }

  async function refresh(force) {
    if (disposed) return;
    if (!enabled()) {
      info = null;
      error = null;
      stale = false;
      fire();
      return;
    }
    if (loading) return loading;
    const t0 = now();
    if (!force && updatedAt && t0 - updatedAt < TTL) return;
    loading = (async () => {
      const k = await getKey(false);
      if (!k) {
        info = null;
        stale = false;
        error = secretsAvailable() ? null : "keychain do sistema indisponível";
        updatedAt = now();
        loading = null;
        fire();
        return;
      }
      if (!Http || typeof Http.FetchAsync !== "function") {
        error = "serviço Http indisponível";
        updatedAt = now();
        loading = null;
        fire();
        return;
      }
      try {
        const res = await Http.FetchAsync({
          url: USAGE_URL,
          method: "GET",
          headers: { Authorization: "Bearer " + k, Accept: "application/json" },
          timeout: 15,
        });
        if (res && res.ok) {
          let json = res.json;
          if (!json && typeof res.text === "string" && res.text) {
            try { json = JSON.parse(res.text); } catch (e) { json = null; }
          }
          const parsed = parseUsage(json);
          if (parsed) {
            info = parsed;
            error = null;
            stale = false;
          } else {
            error = "resposta de cota inválida";
          }
        } else if (res && res.status === 401) {
          error = "chave OpenKodo inválida (401)";
          keyLoaded = false;
          key = null;
        } else {
          error = res && res.error ? res.error : "HTTP " + (res && res.status ? res.status : "?");
        }
      } catch (e) {
        error = e && e.message ? e.message : String(e);
      }
      if (info && error) stale = true;
      updatedAt = now();
      loading = null;
      fire();
    })();
    return loading;
  }

  function want() {
    wantedAt = now();
    if (!enabled()) return { info: null, stale: false, error: null };
    if (!updatedAt && !loading && !scheduled) {
      scheduled = true;
      const run = async () => {
        scheduled = false;
        await refresh(true);
      };
      if (typeof task !== "undefined" && task && typeof task.defer === "function") task.defer(run);
      else Promise.resolve().then(run);
    }
    return { info, stale, error };
  }

  function keyUpdated() {
    keyLoaded = false;
    key = null;
    updatedAt = 0;
    error = null;
    stale = false;
    fire();
  }

  function clear() {
    info = null;
    error = null;
    stale = false;
    updatedAt = 0;
    fire();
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
        const recent = wantedAt && t - wantedAt < 120_000;
        if (enabled() && recent && !loading && (!updatedAt || t - updatedAt >= TTL)) {
          await refresh(false);
        }
        fire();
      }
    });
  }

  return {
    changed,
    want,
    refresh: () => refresh(true),
    keyUpdated,
    clear,
    status: () => ({ info, error, stale, updatedAt, loading: !!loading, secretsAvailable: secretsAvailable() }),
    KEY_NAME,
  };
}

module.exports = { USAGE_URL, KEY_NAME, TTL, parseUsage, buildView, create };
