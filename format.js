// Funções puras do Sidebar Stats: normalização do endpoint de limites e formatação em pt-BR.

const WINDOWS = ["rolling", "weekly", "monthly"];
const LABELS = { rolling: "5h", weekly: "Semana", monthly: "Mês" };

function isObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function toNumber(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

// Aceita { go: {...} } ou o envelope { data: { go: {...} } } / { data: null }.
function extractGo(payload) {
  let root = payload;
  if (isObject(root) && root.go === undefined && root.data !== undefined) root = root.data;
  if (!isObject(root)) return null;
  const go = root.go;
  if (!isObject(go)) return null;
  const out = {};
  for (const key of WINDOWS) {
    const m = go[key];
    if (!isObject(m)) continue;
    const percent = toNumber(m.percent);
    const resetsAt = toNumber(m.resetsAt);
    if (percent === undefined || resetsAt === undefined) continue;
    out[key] = { used: clamp(percent, 0, 100), limited: m.limited === true, resetsAt };
  }
  return Object.keys(out).length ? out : null;
}

function toneFor(remaining) {
  const left = clamp(Number(remaining), 0, 100);
  if (left > 50) return { tone: "neutral", textColor: "text-strong" };
  if (left >= 20) return { tone: "warning", textColor: "status-warning" };
  return { tone: "danger", textColor: "status-danger" };
}

function tightestOf(windows) {
  let best = null;
  for (const w of windows) {
    if (!best) {
      best = w;
      continue;
    }
    if (w.limited !== best.limited) {
      if (w.limited) best = w;
      continue;
    }
    if (w.remaining !== best.remaining) {
      if (w.remaining < best.remaining) best = w;
      continue;
    }
    if (w.resetsAt < best.resetsAt) best = w;
  }
  return best;
}

// "3d 8h", "2h 29m", "45min", "<1min".
function duration(ms) {
  if (!Number.isFinite(ms) || ms < 60_000) return "<1min";
  const minutes = Math.floor(ms / 60_000 + 0.5);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${mins}min`;
}

// go: saída de extractGo; now em ms.
function buildView(go, now) {
  if (!isObject(go)) return null;
  const windows = [];
  for (const key of WINDOWS) {
    const m = go[key];
    if (!isObject(m) || typeof m.used !== "number" || !Number.isFinite(m.used)) continue;
    const limited = m.limited === true;
    const remaining = limited ? 0 : clamp(100 - m.used, 0, 100);
    const color = toneFor(remaining);
    const resetsAt = typeof m.resetsAt === "number" && Number.isFinite(m.resetsAt) ? m.resetsAt : now;
    const left = resetsAt - now;
    windows.push({
      key,
      label: LABELS[key],
      used: m.used,
      remaining,
      pct: Math.round(remaining),
      limited,
      resetsAt,
      resetHint: left < 60_000 ? "Reseta em breve" : "Reseta em " + duration(left),
      tone: color.tone,
      textColor: color.textColor,
    });
  }
  if (!windows.length) return null;
  const top = tightestOf(windows);
  const left = top.resetsAt - now;
  const resetText = left < 60_000 ? `${top.label} reseta em breve` : `${top.label} reseta em ${duration(left)}`;
  return { windows, tightestKey: top.key, resetText };
}

module.exports = { WINDOWS, LABELS, extractGo, buildView, duration, toneFor, tightestOf };
