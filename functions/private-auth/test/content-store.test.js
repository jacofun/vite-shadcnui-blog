import assert from "node:assert/strict";
import test from "node:test";

import { createPrivateResourceContentStore } from "../index.js";
import { handleMarketSignalHistory } from "../market-signal-history.js";

function fakeOssClient() {
  const objects = new Map();
  return {
    objects,
    async put(name, content, options = {}) {
      if (options.headers?.["x-oss-forbid-overwrite"] === "true" && objects.has(name)) {
        throw Object.assign(new Error("exists"), { code: "FileAlreadyExists", status: 409 });
      }
      objects.set(name, Buffer.from(content));
      return {};
    },
    async get(name) {
      const content = objects.get(name);
      if (!content) {
        throw Object.assign(new Error("missing"), { code: "NoSuchKey", status: 404 });
      }
      return { content };
    },
    async delete(name) {
      objects.delete(name);
      return {};
    },
    signatureUrl(name) {
      return `https://upload.example/${name}`;
    },
  };
}

function contentEnv() {
  return {
    OSS_CONTENT_BUCKET: "private-test",
    OSS_CONTENT_REGION: "cn-beijing",
    OSS_CONTENT_ENDPOINT: "https://oss-internal.example.com",
    OSS_CONTENT_PUBLIC_ENDPOINT: "https://oss-public.example.com",
  };
}

test("private content metadata publication is idempotent and rejects conflicting rewrites", async () => {
  const client = fakeOssClient();
  const store = await createPrivateResourceContentStore({
    env: contentEnv(),
    credentials: { accessKeyId: "test-id", accessKeySecret: "test-secret" },
    client,
    publicClient: client,
  });

  const path = "/private/items/example/metadata.json";
  await store.putJsonOnce(path, { schemaVersion: 1, value: "same" });
  await store.putJsonOnce(path, { schemaVersion: 1, value: "same" });
  await assert.rejects(
    store.putJsonOnce(path, { schemaVersion: 1, value: "different" }),
    /Resource metadata already exists/,
  );
});

test("signal history stores one immutable snapshot and paginates summaries without reading charts", async () => {
  const client = fakeOssClient();
  let failIndex = true;
  const put = client.put;
  client.put = async (name, content, options) => {
    if (name.includes("/index/") && failIndex) { failIndex = false; throw new Error("write interrupted"); }
    return put(name, content, options);
  };
  client.listV2 = async ({ prefix, "max-keys": limit, continuationToken }) => {
    assert.equal(prefix, "private/.trading/owner/market-signals/index/");
    assert.equal(limit, 12);
    const keys = [...client.objects.keys()].filter(key => key.startsWith(prefix) && (!continuationToken || key > continuationToken)).sort();
    return { objects: keys.slice(0, 1).map(name => ({ name })), isTruncated: keys.length > 1, nextContinuationToken: keys[0] };
  };
  const contentStore = await createPrivateResourceContentStore({ env: contentEnv(), credentials: { accessKeyId: "test", accessKeySecret: "test" }, client, publicClient: client });
  const call = (route, body = {}) => handleMarketSignalHistory({ route: `trading/signals/${route}`, body,
    user: { role: "owner" }, config: { privateRoot: "/private" }, contentStore });
  const at = Date.UTC(2026, 10, 19);
  const result = {
    schemaVersion: 1, analysisId: "bea1cf13-c725-4786-a06c-ec6d42ea890c", requestId: "request", codeVersion: "commit",
    symbol: "BTCUSDT", status: "none", style: "neutral", model: { name: "kimi-k3.1-pro", promptVersion: "market-research-v3" },
    opportunity: { status: "none", title: "暂无机会", summary: "量能不足", direction: null, entry: null, stopLoss: null, targets: [],
      rewardRisk: [], evidence: [], triggerConditions: [], invalidationConditions: [], counterarguments: [], expiredReasons: [], triggerVerified: false, priceReference: "markPrice" },
    market: { asOf: at, latestQuote: { price: 9980, time: at + 500 }, warnings: [], chart: Object.entries({ "4h": 14_400_000, "1h": 3_600_000, "15m": 900_000 }).map(([interval, period]) => ({
      interval, candles: Array.from({ length: 200 }, (_, i) => [at - period * (200 - i), 9990, 10000, 9950, 9980, 50, 20]),
    })) },
    timing: { completedAt: at + 500, validUntil: at + 30_000, totalMs: 500, marketMs: 200, modelMs: 200, verificationMs: 100 },
  };
  const bad = structuredClone(result);
  bad.market.chart[0].candles[199][0] = at;
  await assert.rejects(call("save", { result: bad }), { code: "INVALID_SIGNAL_HISTORY" });
  await assert.rejects(call("save", { result }), /write interrupted/);
  assert.equal(client.objects.size, 1);
  assert.deepEqual(await call("save", { result }), { analysisId: result.analysisId });
  await call("save", { result });
  await assert.rejects(call("save", { result: { ...result, symbol: "ETHUSDT" } }), { code: "RESOURCE_EXISTS" });
  assert.equal(client.objects.size, 2);
  const newer = { ...result, analysisId: "9dfd9c18-050e-4923-b58f-60b8421bb08c", timing: { ...result.timing, completedAt: at + 1000 } };
  await call("save", { result: newer });
  const first = await call("list");
  assert.deepEqual(first.entries.map(e => e.analysisId), [newer.analysisId]);
  assert.equal(first.entries[0].market, undefined);
  const second = await call("list", { cursor: first.nextCursor });
  assert.deepEqual(second.entries.map(e => e.analysisId), [result.analysisId]);
  assert.equal(second.nextCursor, null);
  assert.deepEqual((await call("get", { analysisId: result.analysisId })).result, result);
});

function memoryContent() {
  const objects = new Map();
  return {
    objects,
    async putJsonOnce(path, value) {
      if (objects.has(path) && JSON.stringify(objects.get(path)) !== JSON.stringify(value)) {
        throw Object.assign(new Error("exists"), { statusCode: 409, code: "RESOURCE_EXISTS" });
      }
      objects.set(path, structuredClone(value));
    },
    async readJson(path, { missing } = {}) {
      return structuredClone(objects.has(path) ? objects.get(path) : missing);
    },
    async listJsonPaths(prefix, { cursor, limit }) {
      const paths = [...objects.keys()].filter(path => path.startsWith(prefix) && (!cursor || path > cursor)).sort();
      return { paths: paths.slice(0, limit), nextCursor: paths.length > limit ? paths[limit - 1] : null };
    },
  };
}

function spotDecision(id = "bea1cf13-c725-4786-a06c-ec6d42ea890c") {
  const at = Date.UTC(2026, 11, 7, 0, 3, 30);
  return {
    schemaVersion: 5, analysisId: id, requestId: "request", codeVersion: "commit", symbol: "BTCUSDT", venue: "binance-spot", status: "candidate",
    lockedDecision: { targetPos: 0.785, executeWeight: 0.785, gateOn: true, h1Pos: 0.8, s: 1, volf: 0.318,
      moms: { d14: 1, d30: 1, d60: 1 }, ret60: 0.2, aboveMa200: true, asOfDay: "2026-12-06",
      fillAt: "2026-12-07T00:01:00.000Z", reason: "ok", catchUp: false },
    decision: { modelStatus: "candidate", modelDirection: "long", modelSummary: "紧门控打开，按 H1_lo_25 目标权重持有 BTC 现货。",
      reasons: [{ code: "target", message: "紧门控打开，按 H1_lo_25 目标权重持有 BTC 现货。" }] },
    opportunity: { direction: "long", status: "candidate", title: "BTC 现货目标权重", summary: "紧门控打开，按 H1_lo_25 目标权重持有 BTC 现货。",
      entry: null, stopLoss: null, targets: [], rewardRisk: [], triggerConditions: [], invalidationConditions: [],
      evidence: [{ metric: "locked-tight-gate", reason: "规则" }], counterarguments: ["样本外统计不是实盘收益承诺。"],
      expiredReasons: [], triggerVerified: false, priceReference: "spotLast" },
    market: { asOf: at, asOfDay: "2026-12-06", lastClose: 100000, latestPrice: 100100, source: "rest" },
    timing: { requestedAt: at - 500, completedAt: at, totalMs: 500, validUntil: Date.UTC(2026, 11, 8, 0, 1) },
    model: { name: "locked-tight-gate", promptVersion: "tight-and-gate-h1-lo-25", inputTokens: null, outputTokens: null },
    notes: ["自动策略是锁定的纯价格日频规则。"],
  };
}

test("schema 5 spot decisions can be saved and the signal archive supplies rebalance outcomes", async () => {
  const contentStore = memoryContent();
  const call = (route, body = {}, now = Date.UTC(2026, 11, 7, 0, 4)) => handleMarketSignalHistory({
    route: `trading/signals/${route}`, body, user: { role: "owner" }, config: { privateRoot: "/private" }, contentStore, now,
  });
  const result = spotDecision();
  const futures = structuredClone(result);
  futures.opportunity.priceReference = "markPrice";
  futures.market.latestQuote = { price: 1, time: result.timing.completedAt };
  await assert.rejects(call("save", { result: futures }), { code: "INVALID_SIGNAL_HISTORY" });
  futures.opportunity.priceReference = "spotLast";
  delete futures.market.latestQuote;
  futures.market.chart = [];
  await assert.rejects(call("save", { result: futures }), { code: "INVALID_SIGNAL_HISTORY" });
  assert.deepEqual(await call("save", { result }), { analysisId: result.analysisId });
  const saved = await call("get", { analysisId: result.analysisId });
  assert.equal(saved.result.schemaVersion, 5);
  assert.equal(saved.result.lockedDecision.executeWeight, 0.785);
  assert.equal(saved.reviews, undefined);
  const listed = await call("list");
  assert.equal(listed.entries[0].schemaVersion, 5);
  assert.equal(listed.entries[0].targetPos, 0.785);
  assert.equal(listed.entries[0].style, undefined);
  const root = "/private/.trading/owner/market-signals/records/trade-results/v1";
  const archived = {
    schemaVersion: 1, recordType: "decision", analysisId: result.analysisId, requestId: "fc", recordedAt: result.timing.completedAt,
    source: "automatic", symbol: "BTCUSDT", venue: "binance-spot", status: "candidate", lockedDecision: result.lockedDecision,
    decision: result.decision, market: result.market, codeVersion: "commit",
    model: { name: "locked-tight-gate", promptVersion: "tight-and-gate-h1-lo-25" },
  };
  await contentStore.putJsonOnce(`${root}/decisions/${result.analysisId}.json`, archived);
  await contentStore.putJsonOnce(`${root}/outcomes/${result.analysisId}/rebalance.json`, {
    schemaVersion: 1, recordType: "outcome", analysisId: result.analysisId, asOfDay: "2026-12-06", status: "submitted",
    code: "SUBMITTED", executeWeight: 0.785, side: "BUY", amount: "7850.00", clientId: `ltg${"ab".repeat(16)}`,
    order: { status: "FILLED", clientId: "ignored", executedQty: "0.0785", quoteQty: "7850.00" },
  });
  const timeline = await call("decisions");
  assert.equal(timeline.truncated, false);
  assert.equal(timeline.entries.length, 1);
  assert.equal(timeline.entries[0].source, "automatic");
  assert.equal(timeline.entries[0].outcome.side, "BUY");
  assert.equal(timeline.entries[0].outcome.amount, "7850.00");
  assert.equal(timeline.entries[0].outcome.order.quoteQty, "7850.00");
  assert.equal(timeline.entries[0].lockedDecision.reason, "ok");
  await assert.rejects(call("decisions", { cursor: "x" }), { code: "INVALID_SIGNAL_HISTORY" });
});

test("configured signal archive is the decisions source and website saves stay on the content store", async () => {
  const contentStore = memoryContent();
  const archiveStore = memoryContent();
  const now = Date.UTC(2026, 11, 7, 0, 4);
  const call = (route, body = {}, stores = { contentStore, archiveStore }) => handleMarketSignalHistory({
    route: `trading/signals/${route}`, body, user: { role: "owner" }, config: { privateRoot: "/private" }, now, ...stores,
  });
  const result = spotDecision();
  assert.deepEqual(await call("save", { result }), { analysisId: result.analysisId });
  assert.equal(archiveStore.objects.size, 0);
  assert.ok([...contentStore.objects.keys()].some((path) => path.endsWith(`/records/${result.analysisId}.json`)));
  assert.deepEqual(await call("decisions"), { entries: [], truncated: false });
  const root = "/private/.trading/owner/market-signals/records/trade-results/v1";
  const contentId = "11111111-1111-4111-8111-111111111111";
  const archiveId = "22222222-2222-4222-8222-222222222222";
  const archived = (analysisId) => ({
    schemaVersion: 1, recordType: "decision", analysisId, requestId: "fc", recordedAt: result.timing.completedAt,
    source: "automatic", symbol: "BTCUSDT", venue: "binance-spot", status: "candidate", lockedDecision: result.lockedDecision,
    decision: result.decision, market: result.market, codeVersion: "commit",
    model: { name: "locked-tight-gate", promptVersion: "tight-and-gate-h1-lo-25" },
  });
  await contentStore.putJsonOnce(`${root}/decisions/${contentId}.json`, archived(contentId));
  assert.deepEqual(await call("decisions"), { entries: [], truncated: false });
  await archiveStore.putJsonOnce(`${root}/decisions/${archiveId}.json`, archived(archiveId));
  await archiveStore.putJsonOnce(`${root}/outcomes/${archiveId}/rebalance.json`, {
    status: "submitted", code: "SUBMITTED", executeWeight: 0.785, side: "BUY", amount: "7850.00",
    order: { status: "FILLED", executedQty: "0.0785", quoteQty: "7850.00" },
  });
  const timeline = await call("decisions");
  assert.equal(timeline.entries.length, 1);
  assert.equal(timeline.entries[0].analysisId, archiveId);
  assert.equal(timeline.entries[0].outcome.side, "BUY");
  const listed = await call("list");
  assert.equal(listed.entries[0].analysisId, result.analysisId);
  assert.equal(listed.entries[0].source, "website");
  const fallback = await call("decisions", {}, { contentStore, archiveStore: null });
  assert.equal(fallback.entries.length, 1);
  assert.equal(fallback.entries[0].analysisId, contentId);
  assert.equal(fallback.entries[0].outcome, null);
});

test("private content store can overwrite server-owned assessment results", async () => {
  const client = fakeOssClient();
  const store = await createPrivateResourceContentStore({
    env: contentEnv(),
    credentials: { accessKeyId: "test-id", accessKeySecret: "test-secret" },
    client,
    publicClient: client,
  });

  const path = "fc/english-assessment/user/episode/latest.json";
  await store.putJson(path, { status: "grading" });
  await store.putJson(path, { status: "completed", score: 32 });
  assert.deepEqual(await store.readJson(path), { status: "completed", score: 32 });
});

test("private index updates serialize concurrent publishers without losing changes", async () => {
  const client = fakeOssClient();
  const store = await createPrivateResourceContentStore({
    env: contentEnv(),
    credentials: { accessKeyId: "test-id", accessKeySecret: "test-secret" },
    client,
    publicClient: client,
  });

  const path = "/private/collections/example/index.json";
  const options = {
    missing: { schemaVersion: 1, items: [] },
    validate: (value) => value?.schemaVersion === 1 && Array.isArray(value.items),
  };

  await Promise.all([
    store.updateJson(path, options, (index) => {
      index.items.push({ itemId: "a" });
      return index;
    }),
    store.updateJson(path, options, (index) => {
      index.items.push({ itemId: "b" });
      return index;
    }),
  ]);

  const saved = await store.readJson(path);
  assert.deepEqual(saved.items.map((item) => item.itemId).sort(), ["a", "b"]);
  assert.equal(client.objects.has("private/collections/example/index.json.upload-lock"), false);
});
