const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const Module = require("node:module");

const ROOT = path.join(__dirname, "..");
const NOW = 1_800_000_000_000;
const METERS = {
  rolling: { percent: 22, limited: false, resetsAt: NOW + 3_600_000 },
  weekly: { percent: 11, limited: false, resetsAt: NOW + 2 * 86_400_000 },
  monthly: { percent: 93, limited: false, resetsAt: NOW + (3 * 86_400_000 + 8 * 3_600_000) },
};

// Host falso mínimo, no formato do teste do BetterUI.
function loadPlugin(response, extraServices) {
  const extras = extraServices || {};
  const origLoad = Module._load;
  const ui = new Proxy({}, {
    get(_, name) {
      if (typeof name !== "string") return undefined;
      return (...args) => ({ __node: name, args });
    },
  });
  Module._load = function (req, parent, isMain) {
    if (req === "@opencode/plugin") return { defineWindow: (fn) => fn };
    if (req === "@opencode/ui") return ui;
    return origLoad.apply(this, arguments);
  };
  const calls = [];
  const server = {
    EncodeUri: (s) => encodeURIComponent(s),
    RequestAsync: async (method, url) => {
      calls.push({ method, url });
      return typeof response === "function" ? response(method, url) : response;
    },
  };
  const system = { Now: () => NOW };
  let version = 0;
  const slots = [];
  const pages = [];
  const ctx = {
    GetService: (name) => (name === "Server" ? server : name === "System" ? system : extras[name] || null),
    CreateSignal: () => ({
      Version: () => version,
      Fire: () => { version++; },
      Connect: () => ({ Disconnect() {} }),
    }),
    AddSlot: (slot) => slots.push(slot),
    AddSettingsPage: (page) => pages.push(page),
    CreateEditor: (initial) => {
      let text = typeof initial === "string" ? initial : "";
      return { Text: () => text, SetText: (v) => { text = String(v); }, Changed: { Connect: () => ({ Disconnect() {} }) } };
    },
  };
  const pending = [];
  const prevTask = global.task;
  global.task = {
    defer: (fn) => { pending.push(Promise.resolve().then(fn)); },
    spawn: () => {},
    wait: async () => {},
  };
  for (const key of Object.keys(require.cache)) if (key.startsWith(ROOT)) delete require.cache[key];
  try {
    require(path.join(ROOT, "init.js"))(ctx);
  } finally {
    Module._load = origLoad;
    if (prevTask === undefined) delete global.task; else global.task = prevTask;
  }
  return {
    slots,
    pages,
    calls,
    async flush() {
      for (let i = 0; i < 8; i++) {
        await Promise.all(pending.splice(0));
        await new Promise((resolve) => setImmediate(resolve));
      }
    },
  };
}

function walk(node, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) { for (const x of node) walk(x, out); return out; }
  if (node.__node) out.push(node);
  if (node.args) for (const x of node.args) walk(x, out);
  return out;
}

test("sidebar slot renders Go block in pt-BR with remaining percentages and tones", async () => {
  const p = loadPlugin({ ok: true, json: { data: { go: METERS } } });
  const slot = p.slots.find((s) => s.at === "sidebar.footer");
  assert.ok(slot, "slot sidebar.footer registrado");

  assert.equal(slot.render({}, { directory: "/tmp/proj" }), undefined, "sem dados ainda: oculto");
  await p.flush();
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].method, "GET");
  assert.equal(p.calls[0].url, "/api/experimental/usage/limits?location%5Bdirectory%5D=%2Ftmp%2Fproj");

  const tree = slot.render({}, { directory: "/tmp/proj" });
  const nodes = walk(tree);
  const texts = nodes.filter((n) => n.__node === "text").map((n) => n.args[0]);
  for (const wanted of ["Go", "Mês reseta em 3d 8h", "5h", "Semana", "Mês", "78%", "89%", "7%"]) {
    assert.ok(texts.includes(wanted), `texto ${wanted} presente (${JSON.stringify(texts)})`);
  }
  const bars = nodes.filter((n) => n.__node === "progressBar").map((n) => n.args[0]);
  assert.deepEqual(bars.map((b) => [b.value, b.tone, b.height]), [
    [78, "neutral", 4],
    [89, "neutral", 4],
    [7, "danger", 4],
  ]);
  const pct = nodes.filter((n) => n.__node === "text" && String(n.args[0]).endsWith("%")).map((n) => n.args[1].color);
  assert.deepEqual(pct, ["text-strong", "text-strong", "status-danger"]);
  const rows = nodes.filter((n) => n.__node === "row").map((n) => n.args[0]).filter((p) => p.key === "rolling" || p.key === "weekly" || p.key === "monthly");
  assert.deepEqual(rows.map((p) => p.help), ["Reseta em 1h", "Reseta em 2d", "Reseta em 3d 8h"]);
  const goSection = nodes.find((n) => n.__node === "col" && n.args[0] && n.args[0].key === "go");
  assert.equal(goSection.args[0].help, "5h: Reseta em 1h\nSemana: Reseta em 2d\nMês: Reseta em 3d 8h");
  const barsWithHelp = nodes.filter((n) => n.__node === "progressBar").every((n) => typeof n.args[0].help === "string");
  assert.equal(barsWithHelp, true);
});

test("signed out (data null) hides the block", async () => {
  const p = loadPlugin({ ok: true, json: { data: null } });
  const slot = p.slots.find((s) => s.at === "sidebar.footer");
  assert.equal(slot.render({}, {}), undefined);
  await p.flush();
  assert.equal(slot.render({}, {}), undefined);
});

test("a request failure after data keeps the last reading and marks it stale", async () => {
  const Limits = require("../limits");  let fail = false;
  let version = 0;
  const server = {
    EncodeUri: encodeURIComponent,
    RequestAsync: async () => (fail ? { ok: false, status: 503 } : { ok: true, json: { data: { go: METERS } } }),
  };
  const ctx = {
    GetService: (name) => (name === "Server" ? server : name === "System" ? { Now: () => NOW } : null),
    CreateSignal: () => ({
      Version: () => version,
      Fire: () => { version++; },
      Connect: () => ({ Disconnect() {} }),
    }),
  };
  const store = Limits.create(ctx);
  const first = await store.refresh("");
  assert.equal(first.info.go.monthly.percent, 93);
  assert.equal(first.stale, false);
  fail = true;
  const second = await store.refresh("");
  assert.equal(second.stale, true);
  assert.equal(second.info.go.monthly.percent, 93, "mantém a última leitura boa");
});

test("session header shows total API cost and total tokens, with pagination and tooltip", async () => {
  const C = require("../cost");
  const prices = {
    ok: true,
    json: {
      data: [
        { id: "deepseek-v4.1-flash", providerID: "opencode-go", cost: [{ input: 0.15, output: 0.6, cache: { read: 0.003, write: 0 } }] },
      ],
    },
  };
  const m1 = {
    type: "assistant",
    model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" },
    cost: 0,
    tokens: { input: 1000, output: 100, reasoning: 0, cache: { read: 10000, write: 0 } },
  };
  const m2 = {
    type: "assistant",
    model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" },
    cost: 0,
    tokens: { input: 2000, output: 200, reasoning: 50, cache: { read: 20000, write: 0 } },
  };
  const page1 = { ok: true, json: { data: [m1], cursor: { next: "cur=1" } } };
  const page2 = { ok: true, json: { data: [m2], cursor: {} } };
  const p = loadPlugin(
    (method, url) => {
      if (url === "/api/model") return prices;
      if (url.includes("/api/session?parentID=")) return { ok: true, json: { data: [], cursor: {} } };
      if (url.includes("cursor=cur%3D1")) return page2;
      if (url.includes("/message")) return page1;
      return { ok: true, json: { data: { go: METERS } } };
    },
    {
      Sessions: {
        Get: (id) => (id === "s1" ? { id: "s1", messagesVersion: 7, busy: false } : null),
        Changed: { Connect: () => ({ Disconnect() {} }) },
      },
    },
  );
  const slot = p.slots.find((s) => s.at === "session.header");
  assert.ok(slot, "slot session.header registrado");
  assert.equal(slot.render({}, { sessionId: "s1", active: true }), undefined, "sem dados ainda: oculto");
  await p.flush();

  const urls = p.calls.map((c) => c.url);
  assert.ok(urls.includes("/api/model"));
  assert.ok(urls.includes("/api/session/s1/message?type=assistant&limit=200&order=desc"), JSON.stringify(urls));
  assert.ok(urls.some((u) => u.includes("cursor=cur%3D1")));
  assert.ok(urls.every((u) => !u.includes("order=desc") || !u.includes("cursor=")), "cursor não combina com order");

  const tree = slot.render({}, { sessionId: "s1", active: true });
  const nodes = walk(tree);
  const textNode = nodes.find((n) => n.__node === "text");
  const e1 = (1000 * 0.15 + 100 * 0.6 + 10000 * 0.003) / 1e6;
  const e2 = (2000 * 0.15 + 250 * 0.6 + 20000 * 0.003) / 1e6;
  const totalEst = e1 + e2;
  const totalTok = 11100 + 22250;
  assert.equal(textNode.args[0], "≈ " + C.fmtUsd(totalEst) + " · " + C.fmtTokens(totalTok) + " tok");
  const chip = nodes.find((n) => n.__node === "row");
  assert.match(chip.args[0].help, /Custo de API estimado \(sessão\)/);
  assert.match(chip.args[0].help, /Custo real informado pelo OpenCode: \$0,00/);
  assert.match(chip.args[0].help, /Tokens totais \(sessão\): 33,4k/);
  assert.match(chip.args[0].help, /Média por resposta \(principal\):/);
  assert.match(chip.args[0].help, /2 respostas na principal/);

  const compact = walk(slot.render({}, { sessionId: "s1", active: true, compact: true }));
  assert.equal(compact.find((n) => n.__node === "text").args[0], "≈ " + C.fmtUsd(totalEst) + " · " + C.fmtTokens(totalTok));
});

test("session header includes subagent sessions (recursively) in totals", async () => {
  const C = require("../cost");
  const prices = {
    ok: true,
    json: { data: [{ id: "deepseek-v4.1-flash", providerID: "opencode-go", cost: [{ input: 0.15, output: 0.6, cache: { read: 0.003, write: 0 } }] }] },
  };
  const mainMsg = {
    type: "assistant",
    model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" },
    cost: 0,
    tokens: { input: 1000, output: 100, reasoning: 0, cache: { read: 10000, write: 0 } },
  };
  const child = {
    id: "s2",
    parentID: "s1",
    cost: 0,
    model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" },
    tokens: { input: 2000, output: 100, reasoning: 0, cache: { read: 10000, write: 0 } },
  };
  const grandchild = {
    id: "s3",
    parentID: "s2",
    cost: 0,
    model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" },
    tokens: { input: 500, output: 50, reasoning: 0, cache: { read: 0, write: 0 } },
  };
  const p = loadPlugin(
    (method, url) => {
      if (url === "/api/model") return prices;
      if (url.includes("parentID=s1")) return { ok: true, json: { data: [child], cursor: {} } };
      if (url.includes("parentID=s2")) return { ok: true, json: { data: [grandchild], cursor: {} } };
      if (url.includes("parentID=s3")) return { ok: true, json: { data: [], cursor: {} } };
      if (url.includes("/message")) return { ok: true, json: { data: [mainMsg], cursor: {} } };
      return { ok: true, json: { data: [], cursor: {} } };
    },
    {
      Sessions: {
        Get: (id) => (id === "s1" ? { id: "s1", messagesVersion: 3, busy: false } : null),
        Changed: { Connect: () => ({ Disconnect() {} }) },
      },
    },
  );
  const slot = p.slots.find((s) => s.at === "session.header");
  slot.render({}, { sessionId: "s1" });
  await p.flush();
  const tree = slot.render({}, { sessionId: "s1" });
  const nodes = walk(tree);
  const eMain = (1000 * 0.15 + 100 * 0.6 + 10000 * 0.003) / 1e6;
  const eChild = (2000 * 0.15 + 100 * 0.6 + 10000 * 0.003) / 1e6;
  const eGrand = (500 * 0.15 + 50 * 0.6) / 1e6;
  const totalEst = eMain + eChild + eGrand;
  const totalTok = 11100 + 12100 + 550;
  assert.equal(nodes.find((n) => n.__node === "text").args[0], "≈ " + C.fmtUsd(totalEst) + " · " + C.fmtTokens(totalTok) + " tok");
  const help = nodes.find((n) => n.__node === "row").args[0].help;
  assert.match(help, /Custo de API estimado \(sessão \+ subagentes\)/);
  assert.match(help, /Tokens totais \(sessão \+ subagentes\): 23,8k/);
  assert.match(help, /Subagentes: 2 sessões · 12,7k tokens/);
  assert.match(help, /2 subagentes/);
  const urls = p.calls.map((c) => c.url);
  assert.ok(urls.some((u) => u.includes("parentID=s1")));
  assert.ok(urls.some((u) => u.includes("parentID=s2")));
});

test("sidebar shows OpenKodo quota with 5h/Semana/Mês and reset, no session cost section", async () => {
  const seen = [];
  const usage = {
    plan: "Go",
    plan_used_pct: 93,
    window_5h_used_pct: 22,
    window_7d_used_pct: 11,
    resets_5h_at: new Date(NOW + 3_600_000).toISOString(),
    resets_7d_at: new Date(NOW + 2 * 86_400_000).toISOString(),
    period_end: new Date(NOW + 10 * 86_400_000).toISOString(),
  };
  const p = loadPlugin(
    (method, url) => {
      if (url.endsWith("/api/experimental/usage/limits")) return { ok: true, json: { data: null } };
      return { ok: true, json: { data: [] } };
    },
    {
      Secrets: {
        Available: () => true,
        GetAsync: async (k) => (k === "openkodoApiKey" ? "ok_live_test" : null),
        SetAsync: async () => true,
        DeleteAsync: async () => true,
      },
      Http: {
        FetchAsync: async (req) => {
          seen.push(req);
          if (req.url.includes("api.openkodo.ai/api/plugin/usage")) return { ok: true, json: usage };
          if (req.url.includes("api.openkodo.dev")) return { ok: true, json: { models: [] } };
          return { ok: false, status: 404 };
        },
      },
    },
  );
  const slot = p.slots.find((s) => s.at === "sidebar.footer");
  assert.equal(slot.render({}, {}), undefined);
  await p.flush();
  const tree = slot.render({}, {});
  const nodes = walk(tree);
  const texts = nodes.filter((n) => n.__node === "text").map((n) => n.args[0]);
  for (const wanted of ["Kodo", "Mês reseta em 10d", "5h", "Semana", "Mês", "78%", "89%", "7%"]) {
    assert.ok(texts.includes(wanted), `esperado ${wanted} em ${JSON.stringify(texts)}`);
  }
  assert.ok(!texts.includes("Sessão"), "seção de sessão não deve aparecer na sidebar");
  const bars = nodes.filter((n) => n.__node === "progressBar").map((n) => n.args[0]);
  assert.deepEqual(bars.map((b) => [b.value, b.tone]), [[78, "neutral"], [89, "neutral"], [7, "danger"]]);
  const req = seen.find((r) => r.url.includes("api/plugin/usage"));
  assert.ok(req, "requisição de cota feita");
  assert.equal(req.headers.Authorization, "Bearer ok_live_test");
});

test("settings page toggles widgets and online OpenKodo prices", async () => {
  let stored = {};
  const listeners = [];
  const Store = {
    Value: () => ({
      Get: () => stored,
      Set: (v) => { stored = v; for (const fn of listeners) fn(v); },
      Changed: { Connect: (fn) => { listeners.push(fn); return { Disconnect() {} }; } },
    }),
  };
  const p = loadPlugin(
    (method, url) => {
      if (url.endsWith("/api/experimental/usage/limits")) return { ok: true, json: { data: { go: METERS } } };
      return { ok: true, json: { data: [] } };
    },
    {
      Store,
      Http: { FetchAsync: async () => ({ ok: true, json: { models: [] } }) },
    },
  );
  const page = p.pages.find((x) => x.id === "sidebar-stats");
  assert.ok(page, "página de Settings registrada");
  const tree = page.render({}, {});
  const nodes = walk(tree);
  const sectionTitles = nodes.filter((n) => n.__node === "collapsible").map((n) => n.args[0].title);
  assert.deepEqual(sectionTitles, ["OpenCode", "OpenKodo"]);
  const titles = nodes.filter((n) => n.__node === "settingsRow").map((n) => n.args[0].title);
  assert.ok(titles.includes("Limites do OpenCode Go — barra lateral"));
  assert.ok(titles.includes("Cota do OpenKodo — barra lateral"));
  assert.ok(titles.includes("Chip de custo/tokens — cabeçalho da sessão"));
  assert.ok(titles.includes("Buscar preços do OpenKodo online"));
  const texts = nodes.filter((n) => n.__node === "text").map((n) => n.args[0]);
  assert.ok(texts.some((t) => typeof t === "string" && t.includes("Por que pede outra chave?")));
  assert.ok(texts.some((t) => typeof t === "string" && t.includes("price-book")));
  const switches = nodes.filter((n) => n.__node === "switch");
  assert.equal(switches.length, 4);
  switches[0].args[0].onChange({ checked: false });
  assert.equal(stored.sidebarGo, false);
  switches[3].args[0].onChange({ checked: false });
  assert.equal(stored.openkodoOnline, false);
  const sidebar = p.slots.find((s) => s.at === "sidebar.footer");
  sidebar.render({}, {});
  await p.flush();
  // Com sidebarGo desligado e sem sessão roteada, a sidebar não mostra o bloco Go.
  assert.equal(sidebar.render({}, {}), undefined);
});

test("price book merges sources by priority, skips disabled ones and reports status", async () => {
  const PB = require("../price-book");
  let ver = 0;
  const ctx = { CreateSignal: () => ({ Version: () => ver, Fire: () => { ver++; }, Connect: () => ({ Disconnect() {} }) }) };
  const book = PB.create(ctx);
  book.register({
    id: "online",
    label: "Online",
    priority: 10,
    enabled: () => true,
    prices: async () => ({
      "p/x": [{ input: 1, output: 2, cache: { read: 0, write: 0 } }],
      "p/y": [{ input: 5, output: 6, cache: { read: 0, write: 0 } }],
    }),
    status: () => ({ count: 2, at: 123, error: null }),
  });
  book.register({
    id: "catalog",
    label: "Catálogo",
    priority: 100,
    enabled: () => true,
    prices: async () => ({ "p/x": [{ input: 9, output: 9, cache: { read: 0, write: 0 } }] }),
    status: () => ({ count: 1, at: 456, error: null }),
  });
  book.register({
    id: "off",
    label: "Desligada",
    priority: 50,
    enabled: () => false,
    prices: async () => ({ "p/z": [{ input: 3, output: 3, cache: { read: 0, write: 0 } }] }),
    status: () => ({ count: 1, at: 789, error: null }),
  });
  const merged = await book.getPrices();
  assert.equal(merged["p/x"][0].input, 9, "maior prioridade vence");
  assert.equal(merged["p/y"][0].input, 5, "fonte secundária preenche o que falta");
  assert.equal(merged["p/z"], undefined, "fonte desligada não entra");
  assert.equal(book.status("online").count, 2);
  assert.equal(book.status("off").enabled, false);
  assert.deepEqual(book.ids(), ["online", "catalog", "off"]);
});

test("session cost does not fetch while the session is busy", async () => {
  const p = loadPlugin(
    () => ({ ok: true, json: { data: [] } }),
    {
      Sessions: {
        Get: (id) => (id === "s1" ? { id: "s1", messagesVersion: 1, busy: true } : null),
        Changed: { Connect: () => ({ Disconnect() {} }) },
      },
    },
  );
  const slot = p.slots.find((s) => s.at === "session.header");
  assert.equal(slot.render({}, { sessionId: "s1" }), undefined);
  await p.flush();
  assert.equal(p.calls.length, 0);
});
