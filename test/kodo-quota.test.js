const test = require("node:test");
const assert = require("node:assert/strict");
const Q = require("../openkodo-quota");

const NOW = 1_800_000_000_000;

function sig() {
  let v = 0;
  return { Version: () => v, Fire: () => { v++; } };
}

test("parseUsage reads plan/window percentages and ISO resets", () => {
  const u = Q.parseUsage({
    plan: "Go",
    plan_code: "go",
    plan_used_pct: 93,
    window_5h_used_pct: 22,
    window_7d_used_pct: 11,
    resets_5h_at: new Date(NOW + 3_600_000).toISOString(),
    resets_7d_at: new Date(NOW + 2 * 86_400_000).toISOString(),
    period_end: new Date(NOW + 10 * 86_400_000).toISOString(),
  });
  assert.equal(u.plan, "Go");
  assert.equal(u.used5h, 22);
  assert.equal(u.used7d, 11);
  assert.equal(u.usedPlan, 93);
  assert.equal(u.reset5h, NOW + 3_600_000);
  assert.equal(u.periodEnd, NOW + 10 * 86_400_000);
  assert.equal(Q.parseUsage({ data: u }), null, "envelope em array não é confundido");
  assert.equal(Q.parseUsage({ data: { plan_used_pct: 150 } }).usedPlan, 100);
  assert.equal(Q.parseUsage(null), null);
  assert.equal(Q.parseUsage({ foo: 1 }), null);
});

test("buildView shows remaining percentages and tightest reset in pt-BR", () => {
  const usage = {
    plan: "Go",
    used5h: 22,
    used7d: 11,
    usedPlan: 93,
    reset5h: NOW + 3_600_000,
    reset7d: NOW + 2 * 86_400_000,
    periodEnd: NOW + 10 * 86_400_000,
  };
  const view = Q.buildView(usage, NOW);
  assert.deepEqual(view.windows.map((w) => [w.label, w.pct, w.tone]), [
    ["5h", 78, "neutral"],
    ["Semana", 89, "neutral"],
    ["Mês", 7, "danger"],
  ]);
  assert.equal(view.tightestKey, "monthly");
  assert.equal(view.resetText, "Mês reseta em 10d");
  assert.deepEqual(view.windows.map((w) => w.resetHint), ["Reseta em 1h", "Reseta em 2d", "Reseta em 10d"]);
  assert.equal(view.windows[2].textColor, "status-danger");
});

test("quota store fetches with Bearer key and reports auth/errors/no-key", async () => {
  let calls = 0;
  let lastReq = null;
  let response = {
    ok: true,
    json: {
      plan: "Go",
      plan_used_pct: 20,
      window_5h_used_pct: 10,
      window_7d_used_pct: 5,
      resets_5h_at: new Date(NOW + 3_600_000).toISOString(),
      resets_7d_at: new Date(NOW + 2 * 86_400_000).toISOString(),
      period_end: new Date(NOW + 10 * 86_400_000).toISOString(),
    },
  };
  let key = "ok_live_test";
  const ctx = {
    GetService: (n) => (n === "Http" ? { FetchAsync: async (req) => { calls += 1; lastReq = req; return response; } } : n === "Secrets" ? { Available: () => true, GetAsync: async () => key, SetAsync: async () => true, DeleteAsync: async () => true } : n === "System" ? { Now: () => NOW } : null),
    CreateSignal: () => sig(),
  };
  const prefs = { get: () => ({ sidebarKodo: true }) };
  const store = Q.create(ctx, prefs);

  await store.refresh();
  assert.equal(calls, 1);
  assert.equal(lastReq.url, Q.USAGE_URL);
  assert.equal(lastReq.headers.Authorization, "Bearer ok_live_test");
  assert.equal(store.status().info.plan, "Go");
  assert.equal(store.status().error, null);
  assert.equal(store.status().secretsAvailable, true);

  response = { ok: false, status: 401 };
  await store.refresh();
  assert.match(store.status().error, /inválida \(401\)/);

  key = null;
  store.keyUpdated();
  await store.refresh();
  assert.equal(store.status().info, null);
  assert.equal(store.status().error, null);
  const before = calls;
  const offCtx = Q.create({ GetService: ctx.GetService, CreateSignal: () => sig() }, { get: () => ({ sidebarKodo: false }) });
  assert.deepEqual(offCtx.want().info, null);
  assert.equal(calls, before, "widget desligado não busca a cota");
});
