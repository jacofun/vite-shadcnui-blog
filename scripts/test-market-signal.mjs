import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const compile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const data = source => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const ticketSource = compile(await readFile(new URL("../src/lib/binanceSync.ts", import.meta.url), "utf8"))
  .replace('"@/lib/privateAuthApi"', JSON.stringify(data('export const PRIVATE_AUTH_API_BASE = "https://www.yanxiao.me/api/private-auth"')))
  .replace('"@/lib/privateAuthEvents"', JSON.stringify(data('export function notifyPrivateAuthInvalidated() {globalThis.invalidations++}')));
const source = compile(await readFile(new URL("../src/lib/marketSignal.ts", import.meta.url), "utf8"))
  .replace('"@/lib/binanceSync"', JSON.stringify(data(ticketSource)));
const { analyzeMarketOpportunity, validResult } = await import(data(source));
const tradingSource = compile(await readFile(new URL("../src/lib/trading.ts", import.meta.url), "utf8"))
  .replace('"@/lib/privateAuthApi"', JSON.stringify(data('export const PRIVATE_AUTH_API_BASE = "https://www.yanxiao.me/api/private-auth"')))
  .replace('"@/lib/privateAuthEvents"', JSON.stringify(data('export function notifyPrivateAuthInvalidated() {globalThis.invalidations++}')));
const archiveSource = compile(await readFile(new URL("../src/lib/marketSignalHistory.ts", import.meta.url), "utf8"))
  .replace('"@/lib/marketSignal"', JSON.stringify(data(source)))
  .replace('"@/lib/trading"', JSON.stringify(data(tradingSource)));
const { getMarketSignal, describeMarketSignalReadError, listSpotDecisions } = await import(data(archiveSource));
const session = { csrfToken: "csrf-for-beijing-only" };
const analysisId = "bea1cf13-c725-4786-a06c-ec6d42ea890c";
const ticket = () => ({ token: "shared-sync-ticket", syncUrl: "https://yanxiao.me/trade/api/sync", expiresAt: Math.floor(Date.now() / 1000) + 120 });

function spot(status = "candidate") {
  const now = Date.now();
  const locked = {
    targetPos: 0.785, executeWeight: 0.785, gateOn: true, h1Pos: 0.8, s: 1, volf: 0.318,
    moms: { d14: 1, d30: 1, d60: 1 }, ret60: 0.2, aboveMa200: true, asOfDay: "2026-12-06",
    fillAt: "2026-12-07T00:01:00.000Z", reason: "ok", catchUp: false,
  };
  const payload = {
    schemaVersion: 5, requestId: "request-id", analysisId, codeVersion: "commit", symbol: "BTCUSDT", venue: "binance-spot", status: "candidate",
    lockedDecision: locked,
    decision: { modelStatus: "candidate", modelDirection: "long", modelSummary: "紧门控打开，按 H1_lo_25 目标权重持有 BTC 现货。",
      reasons: [{ code: "target", message: "紧门控打开，按 H1_lo_25 目标权重持有 BTC 现货。" }] },
    opportunity: { direction: "long", status: "candidate", title: "BTC 现货目标权重", summary: "紧门控打开，按 H1_lo_25 目标权重持有 BTC 现货。",
      entry: null, stopLoss: null, targets: [], triggerConditions: [], invalidationConditions: [],
      evidence: [{ metric: "locked-tight-gate", reason: "规则" }], counterarguments: ["样本外统计不是实盘收益承诺。"],
      rewardRisk: [], triggerVerified: false, priceReference: "spotLast", expiredReasons: [] },
    market: { asOf: now, asOfDay: "2026-12-06", lastClose: 100000, latestPrice: 100100, source: "rest" },
    timing: { requestedAt: now - 500, completedAt: now, totalMs: 500, validUntil: Date.parse("2026-12-08T00:01:00.000Z") },
    model: { name: "locked-tight-gate", promptVersion: "tight-and-gate-h1-lo-25", inputTokens: null, outputTokens: null },
    notes: ["自动策略是锁定的纯价格日频规则 Tight AND gate + H1_lo_25，交易 Binance BTCUSDT 现货。"],
  };
  if (status === "watch") {
    payload.status = "watch";
    payload.lockedDecision = { ...locked, targetPos: 0, executeWeight: 0, gateOn: false, h1Pos: 0, s: null, volf: null,
      moms: { d14: null, d30: null, d60: null }, ret60: null, aboveMa200: false, reason: "warmup" };
    payload.decision = { modelStatus: "watch", modelDirection: null, modelSummary: "日线或波动还不够。",
      reasons: [{ code: "warmup", message: "日线或 1 分钟已实现波动还不够 200 个完整 UTC 日，目标仓位保持为 0。" }] };
    Object.assign(payload.opportunity, { status: "watch", direction: null, title: "等待完整日线", summary: payload.decision.modelSummary });
  }
  if (status === "none") {
    payload.status = "none";
    payload.lockedDecision = { ...locked, targetPos: 0, executeWeight: 0, gateOn: false, reason: "flat" };
    payload.decision = { modelStatus: "none", modelDirection: null, modelSummary: "目标权重为 0。",
      reasons: [{ code: "flat", message: "紧门控关闭或趋势分数为 0，目标权重为 0。" }] };
    Object.assign(payload.opportunity, { status: "none", direction: null, title: "空仓", summary: payload.decision.modelSummary });
  }
  return payload;
}

const response = (body, status = 200) => new Response(JSON.stringify(body), { status });
function setup(t, responder) {
  const calls = []; globalThis.invalidations = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => { calls.push({ url: String(url), options }); return responder(calls.length, options); });
  return calls;
}

test("analysis reuses the sync ticket route and asks only for BTCUSDT spot", async t => {
  const payload = spot();
  const calls = setup(t, n => response(n === 1 ? ticket() : payload));
  assert.deepEqual(await analyzeMarketOpportunity(session), payload);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://www.yanxiao.me/api/private-auth/trading/binance/token");
  assert.equal(calls[0].options.credentials, "include");
  assert.equal(calls[0].options.headers["X-CSRF-Token"], session.csrfToken);
  assert.equal(calls[1].url, "https://yanxiao.me/trade/api/signal/analyze");
  assert.equal(calls[1].options.headers["X-JWT-Token"], "Bearer shared-sync-ticket");
  assert.equal(calls[1].options.headers.Authorization, undefined);
  assert.equal(calls[1].options.headers["X-CSRF-Token"], undefined);
  assert.equal(calls[1].options.credentials, "omit");
  assert.equal(calls[1].options.redirect, "error");
  assert.equal(calls[1].options.cache, "no-store");
  assert.deepEqual(JSON.parse(calls[1].options.body), { symbol: "BTCUSDT" });
  assert.equal("style" in JSON.parse(calls[1].options.body), false);
});

test("untrusted ticket destinations, expired tickets and logged-out sessions never reach analysis", async t => {
  let payload = ticket(), status = 200;
  const calls = setup(t, () => response(payload, status));
  for (const delta of [{ syncUrl: "https://evil.test/trade/api/sync" }, { expiresAt: 1 }, { token: null }]) {
    payload = { ...ticket(), ...delta }; const count = calls.length;
    await assert.rejects(analyzeMarketOpportunity(session)); assert.equal(calls.length, count + 1);
  }
  status = 401; payload = { message: "登录已过期" };
  await assert.rejects(analyzeMarketOpportunity(session), /登录已过期/);
  assert.equal(globalThis.invalidations, 1);
});

test("native FC errors preserve code and request ID without invalidating the website session or retrying", async t => {
  const calls = setup(t, n => response(n === 1 ? ticket() : { Code: "JWTTokenIsInvalid", Message: "invalid or expired jwt", RequestId: "fc-id" }, n === 1 ? 200 : 400));
  await assert.rejects(analyzeMarketOpportunity(session), /JWTTokenIsInvalid.*fc-id/);
  assert.equal(calls.length, 2); assert.equal(globalThis.invalidations, 0);
});

test("old futures payloads and incomplete spot responses cannot be rendered", async t => {
  let payload;
  const calls = setup(t, n => n % 2 === 1 ? response(ticket()) : payload);
  for (const delta of [{ market: null }, { symbol: "ETHUSDT" }, { venue: "binance-usdm" }, { opportunity: {} }, { timing: {} }, { status: "expired" }]) {
    payload = response({ ...spot(), ...delta });
    await assert.rejects(analyzeMarketOpportunity(session), /未通过网页的分析结果校验.*请求编号 request-id/);
  }
  payload = new Response("<html>upstream</html>", { headers: { "Content-Type": "text/html" } });
  await assert.rejects(analyzeMarketOpportunity(session), /无法读取为分析 JSON.*CDN/);
  assert.equal(calls.length, 14);
  const futures = spot();
  futures.opportunity = { ...futures.opportunity, priceReference: "markPrice", entry: { min: 1, max: 2 }, stopLoss: 1, targets: [{ price: 3, reason: "目标" }] };
  assert.equal(validResult(futures), false);
  assert.equal(validResult({ ...spot(), style: "trend" }), false);
  assert.equal(validResult({ ...spot(), schemaVersion: 4 }), false);
  const capped = spot();
  capped.lockedDecision = { ...capped.lockedDecision, targetPos: 1.2, executeWeight: 1, h1Pos: 1.2 };
  assert.equal(validResult(capped), true);
  capped.lockedDecision = { ...capped.lockedDecision, executeWeight: 1.2 };
  assert.equal(validResult(capped), false);
});

test("connection failures and cancellation do not retry", async t => {
  const calls = setup(t, n => { if (n === 1) return response(ticket()); throw new TypeError("failed to fetch"); });
  await assert.rejects(analyzeMarketOpportunity(session), /没有自动重试/);
  assert.equal(calls.length, 2);
});

test("caller cancellation is propagated to both the ticket request and analysis request", async t => {
  const controller = new AbortController();
  const calls = setup(t, (n, options) => {
    if (n === 1) return response(ticket());
    controller.abort(); assert.equal(options.signal.aborted, true); throw new DOMException("aborted", "AbortError");
  });
  await assert.rejects(analyzeMarketOpportunity(session, controller.signal), { name: "AbortError" });
  assert.equal(calls.length, 2);
});

test("candidate, flat and warmup decisions keep the locked spot fields", async t => {
  let payload;
  setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  for (const status of ["candidate", "watch", "none"]) {
    payload = spot(status);
    assert.equal(validResult(payload), true);
    const actual = await analyzeMarketOpportunity(session);
    assert.equal(actual.status, status);
    assert.equal(actual.venue, "binance-spot");
    assert.equal(actual.opportunity.priceReference, "spotLast");
    assert.equal(actual.opportunity.stopLoss, null);
    assert.deepEqual(actual.opportunity.targets, []);
    assert.equal(actual.lockedDecision.executeWeight <= 1, true);
  }
});

test("saved spot decisions are read from the site archive and legacy scans are not requested", async t => {
  const record = spot();
  let reply = () => response({ result: record });
  const calls = setup(t, () => reply());
  assert.equal((await getMarketSignal(session, analysisId)).kind, "spot");
  const legacy = { schemaVersion: 4, analysisId, symbol: "BTCUSDT", status: "candidate",
    opportunity: { title: "旧候选", summary: "当时的合约机会" }, timing: { completedAt: Date.now() } };
  reply = () => response({ result: legacy, reviews: [{ hours: 4 }] });
  assert.deepEqual(await getMarketSignal(session, analysisId), {
    kind: "legacy", analysisId, symbol: "BTCUSDT", title: "旧候选", summary: "当时的合约机会",
    status: "candidate", completedAt: legacy.timing.completedAt, schemaVersion: 4,
  });
  reply = () => response({ code: "MISSING_PERMISSION", requestId: "access-123" }, 403);
  await assert.rejects(getMarketSignal(session, analysisId), error =>
    /没有读取.*MISSING_PERMISSION.*access-123/.test(describeMarketSignalReadError(error)));
  reply = () => response({ code: "SIGNAL_NOT_FOUND", requestId: "missing-123" }, 404);
  await assert.rejects(getMarketSignal(session, analysisId), error =>
    /未找到.*SIGNAL_NOT_FOUND.*missing-123/.test(describeMarketSignalReadError(error)));
  reply = () => response({ result: { schemaVersion: 5, analysisId, requestId: "request-id" }, requestId: "format-123" });
  await assert.rejects(getMarketSignal(session, analysisId), error =>
    /数据不完整.*SIGNAL_ARCHIVE_INVALID.*format-123/.test(describeMarketSignalReadError(error)));
  assert.ok(calls.every(call => call.url.endsWith("/trading/signals/get")));
  assert.equal(calls.length, 5);
});

test("daily decision archive shows spot rebalance side and amount", async t => {
  const buy = { status: "submitted", code: "SUBMITTED", executeWeight: 0.785, side: "BUY", amount: "7850.00",
    clientId: `ltg${"a".repeat(32)}`, asOfDay: "2026-12-06", order: { status: "FILLED", executedQty: "0.0785", quoteQty: "7850.00" } };
  const entry = {
    analysisId, recordedAt: Date.now(), source: "automatic", symbol: "BTCUSDT", venue: "binance-spot", status: "candidate",
    lockedDecision: spot().lockedDecision, summary: "紧门控打开。", reasons: spot().decision.reasons,
    market: spot().market, codeVersion: "commit", modelName: "locked-tight-gate", promptVersion: "tight-and-gate-h1-lo-25", outcome: buy,
  };
  let payload = { entries: [entry], truncated: false };
  const calls = setup(t, () => response(payload));
  assert.equal((await listSpotDecisions(session)).entries[0].outcome.side, "BUY");
  assert.equal(calls[0].url, "https://www.yanxiao.me/api/private-auth/trading/signals/decisions");
  assert.deepEqual(JSON.parse(calls[0].options.body), {});
  payload = { entries: [{ ...entry, outcome: { status: "submitted", code: "SUBMITTED", side: "SELL", amount: "0.05000", executeWeight: 0 } }], truncated: false };
  assert.equal((await listSpotDecisions(session)).entries[0].outcome.amount, "0.05000");
  payload = { entries: [{ ...entry, outcome: { status: "submitted", code: "SUBMITTED", side: "BUY" } }], truncated: false };
  await assert.rejects(listSpotDecisions(session), /每日决策归档格式无效/);
  payload = { entries: [entry] };
  await assert.rejects(listSpotDecisions(session), /每日决策归档格式无效/);
});
