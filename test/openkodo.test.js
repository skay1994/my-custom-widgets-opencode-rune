const test = require("node:test");
const assert = require("node:assert/strict");
const OK = require("../openkodo-prices");

function sig() {
  let v = 0;
  return { Version: () => v, Fire: () => { v++; } };
}

function ctxWith(http) {
  return {
    GetService: (name) => (name === "Http" ? http : null),
    CreateSignal: () => sig(),
  };
}

const PAYLOAD = {
  models: [
    {
      code: "deepseek-v4.1-flash-1214",
      is_active: true,
      kind: "chat",
      input_price_micros_per_mtok: 300000,
      output_price_micros_per_mtok: 1200000,
      cached_input_price_micros_per_mtok: 6000,
      cache_write_price_micros_per_mtok: 0,
    },
    {
      code: "gpt-6.2-sol",
      is_active: true,
      kind: "chat",
      input_price_micros_per_mtok: 2000000,
      output_price_micros_per_mtok: 10000000,
      cached_input_price_micros_per_mtok: 100000,
      cache_write_price_micros_per_mtok: 2500000,
      high_rate_threshold_tokens: 272000,
      high_input_price_micros_per_mtok: 4000000,
      high_output_price_micros_per_mtok: 15000000,
      high_cached_input_price_micros_per_mtok: 200000,
      high_cache_write_price_micros_per_mtok: 5000000,
    },
    { code: "old-model", is_active: false, kind: "chat", input_price_micros_per_mtok: 1 },
    { code: "video-model", is_active: true, kind: "video", input_price_micros_per_mtok: 1 },
  ],
};

test("parseOpenKodoModels converts micros per million and context tiers", () => {
  const map = OK.parseOpenKodoModels(PAYLOAD);
  assert.deepEqual(map["openkodo/deepseek-v4.1-flash-1214"], [
    { input: 0.3, output: 1.2, cache: { read: 0.006, write: 0 } },
  ]);
  const gpt = map["openkodo/gpt-6.2-sol"];
  assert.equal(gpt.length, 2);
  assert.equal(gpt[0].input, 2);
  assert.deepEqual(gpt[1].tier, { type: "context", size: 272000 });
  assert.equal(gpt[1].input, 4);
  assert.equal(gpt[1].output, 15);
  assert.equal(gpt[1].cache.read, 0.2);
  assert.equal(gpt[1].cache.write, 5);
  assert.equal(map["openkodo/old-model"], undefined);
  assert.equal(map["openkodo/video-model"], undefined);
  assert.deepEqual(OK.parseOpenKodoModels(null), {});
});

test("online prices are fetched once, cached and force-refreshable", async () => {
  let calls = 0;
  const http = {
    FetchAsync: async (req) => {
      calls += 1;
      assert.equal(req.url, OK.OPENKODO_URL);
      return { ok: true, status: 200, json: PAYLOAD };
    },
  };
  const store = OK.create(ctxWith(http), { get: () => ({ openkodoOnline: true }) });
  const a = await store.prices();
  assert.equal(a["openkodo/deepseek-v4.1-flash-1214"][0].input, 0.3);
  assert.equal(calls, 1);
  const b = await store.prices();
  assert.equal(b["openkodo/deepseek-v4.1-flash-1214"][0].input, 0.3);
  assert.equal(calls, 1, "cache dentro do TTL");
  await store.refresh();
  assert.equal(calls, 2);
  const st = store.status();
  assert.equal(st.enabled, true);
  assert.equal(st.error, null);
  assert.equal(st.count, 2);
  assert.ok(st.at > 0);
});

test("disabled OpenKodo prices do not fetch; failures are reported and retried later", async () => {
  let calls = 0;
  const http = {
    FetchAsync: async () => {
      calls += 1;
      return { ok: false, status: 503, error: "offline" };
    },
  };
  const off = OK.create(ctxWith(http), { get: () => ({ openkodoOnline: false }) });
  assert.deepEqual(await off.prices(), {});
  assert.equal(calls, 0);
  assert.equal(off.status().enabled, false);

  const on = OK.create(ctxWith(http), { get: () => ({ openkodoOnline: true }) });
  assert.deepEqual(await on.prices(), {});
  assert.equal(calls, 1);
  assert.equal(on.status().error, "offline");
  assert.deepEqual(await on.prices(), {});
  assert.equal(calls, 1, "não insiste antes do intervalo de retry");
  on.clear();
  assert.equal(on.status().at, 0);
  assert.equal(on.status().error, null);
});
