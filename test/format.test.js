const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../format");

const NOW = 1_800_000_000_000;
const meters = {
  rolling: { percent: 22, limited: false, resetsAt: NOW + 3_600_000 },
  weekly: { percent: 11, limited: false, resetsAt: NOW + 2 * 86_400_000 },
  monthly: { percent: 93, limited: false, resetsAt: NOW + (3 * 86_400_000 + 8 * 3_600_000) },
};

test("extractGo reads go meters and clamps percent", () => {
  const go = F.extractGo({ go: meters });
  assert.deepEqual(go.rolling, { used: 22, limited: false, resetsAt: NOW + 3_600_000 });
  assert.deepEqual(go.monthly, { used: 93, limited: false, resetsAt: meters.monthly.resetsAt });
  assert.equal(F.extractGo({ data: { go: meters } }).weekly.used, 11);
  assert.equal(F.extractGo({ go: { rolling: { percent: 150, limited: true, resetsAt: NOW } } }).rolling.used, 100);
  assert.equal(F.extractGo({ go: { rolling: { percent: -5, limited: false, resetsAt: NOW } } }).rolling.used, 0);
});

test("extractGo ignores malformed meters, signed out and non-objects", () => {
  assert.equal(F.extractGo(null), null);
  assert.equal(F.extractGo({ data: null }), null);
  assert.equal(F.extractGo({ go: {} }), null);
  assert.equal(F.extractGo({ go: { rolling: { percent: "x", resetsAt: NOW } } }), null);
  assert.equal(F.extractGo({ go: { rolling: { percent: 10 } } }), null);
  assert.deepEqual(Object.keys(F.extractGo({ go: { weekly: meters.weekly, rolling: { percent: 5, resetsAt: NOW } } })), ["rolling", "weekly"]);
});

test("buildView shows remaining percentages in pt-BR order and the tightest reset", () => {
  const view = F.buildView(F.extractGo({ go: meters }), NOW);
  assert.equal(view.windows.length, 3);
  assert.deepEqual(view.windows.map((w) => [w.label, w.pct, w.tone]), [
    ["5h", 78, "neutral"],
    ["Semana", 89, "neutral"],
    ["Mês", 7, "danger"],
  ]);
  assert.equal(view.tightestKey, "monthly");
  assert.equal(view.resetText, "Mês reseta em 3d 8h");
  assert.equal(view.windows[2].textColor, "status-danger");
  assert.deepEqual(view.windows.map((w) => w.resetHint), [
    "Reseta em 1h",
    "Reseta em 2d",
    "Reseta em 3d 8h",
  ]);
});

test("tone thresholds: 50 and 20 are amber, 51 and 19 are neutral/red", () => {
  assert.deepEqual(F.toneFor(51), { tone: "neutral", textColor: "text-strong" });
  assert.deepEqual(F.toneFor(50), { tone: "warning", textColor: "status-warning" });
  assert.deepEqual(F.toneFor(20), { tone: "warning", textColor: "status-warning" });
  assert.deepEqual(F.toneFor(19), { tone: "danger", textColor: "status-danger" });
  assert.deepEqual(F.toneFor(0), { tone: "danger", textColor: "status-danger" });
});

test("limited meters are 0% remaining and win as tightest", () => {
  const go = F.extractGo({
    go: {
      rolling: { percent: 10, limited: false, resetsAt: NOW + 1000 },
      weekly: { percent: 50, limited: true, resetsAt: NOW + 2_000 },
      monthly: { percent: 1, limited: false, resetsAt: NOW + 3_000 },
    },
  });
  const view = F.buildView(go, NOW);
  const weekly = view.windows.find((w) => w.key === "weekly");
  assert.equal(weekly.pct, 0);
  assert.equal(weekly.tone, "danger");
  assert.equal(view.tightestKey, "weekly");
  assert.equal(view.resetText, "Semana reseta em breve");
});

test("buildView handles missing windows and NULL input", () => {
  assert.equal(F.buildView(null, NOW), null);
  assert.equal(F.buildView({}, NOW), null);
  const view = F.buildView(F.extractGo({ go: { rolling: meters.rolling } }), NOW);
  assert.equal(view.windows.length, 1);
  assert.equal(view.resetText, "5h reseta em 1h");
});

test("duration formats compact pt-BR spans", () => {
  assert.equal(F.duration(45_000), "<1min");
  assert.equal(F.duration(45 * 60_000), "45min");
  assert.equal(F.duration((2 * 60 + 29) * 60_000), "2h 29m");
  assert.equal(F.duration((3 * 24 * 60 + 8 * 60) * 60_000), "3d 8h");
  assert.equal(F.duration(2 * 86_400_000), "2d");
});
