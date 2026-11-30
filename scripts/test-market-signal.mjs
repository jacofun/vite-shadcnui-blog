import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const compile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } }).outputText;
const data = source => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const ticketSource = compile(await readFile(new URL("../src/lib/binanceSync.ts", import.meta.url), "utf8"))
  .replace('"@/lib/privateAuthApi"', JSON.stringify(data('export const PRIVATE_AUTH_API_BASE = "https://www.yanxiao.me/api/private-auth"')))
  .replace('"@/lib/privateAuthEvents"', JSON.stringify(data('export function notifyPrivateAuthInvalidated() {globalThis.invalidations++}')));
const researchContract = await readFile(new URL("../functions/private-auth/market-research-contract.js", import.meta.url), "utf8");
const source = compile(await readFile(new URL("../src/lib/marketSignal.ts", import.meta.url), "utf8"))
  .replace('"@/lib/binanceSync"', JSON.stringify(data(ticketSource)))
  .replace('"../../functions/private-auth/market-research-contract.js"', JSON.stringify(data(researchContract)));
const { analyzeMarketOpportunity, validResult } = await import(data(source));
const tradingSource = compile(await readFile(new URL("../src/lib/trading.ts", import.meta.url), "utf8"))
  .replace('"@/lib/privateAuthApi"', JSON.stringify(data('export const PRIVATE_AUTH_API_BASE = "https://www.yanxiao.me/api/private-auth"')))
  .replace('"@/lib/privateAuthEvents"', JSON.stringify(data('export function notifyPrivateAuthInvalidated() {globalThis.invalidations++}')));
const archiveSource = compile(await readFile(new URL("../src/lib/marketSignalHistory.ts", import.meta.url), "utf8"))
  .replace('"@/lib/marketSignal"', JSON.stringify(data(source)))
  .replace('"@/lib/binanceSync"', JSON.stringify(data(ticketSource)))
  .replace('"@/lib/trading"', JSON.stringify(data(tradingSource)));
const { getMarketSignal, describeMarketSignalReadError } = await import(data(archiveSource));
const settlementSource = data(compile(await readFile(new URL("../src/lib/tradeSettlement.ts", import.meta.url), "utf8")));
const ordersSource = compile(await readFile(new URL("../src/lib/marketSignalOrders.ts", import.meta.url), "utf8"))
  .replace('"@/lib/tradeSettlement"', JSON.stringify(settlementSource))
  .replace('"@/lib/binanceSync"', JSON.stringify(data(ticketSource)));
const { createDemoOrderPlan, previewOrders, fetchOrderStatus } = await import(data(ordersSource));
const session = { csrfToken: "csrf-for-beijing-only" };
const input = { symbol: "BTCUSDT", style: "reversal" };
const ticket = () => ({ token: "shared-sync-ticket", syncUrl: "https://yanxiao.me/trade/api/sync", expiresAt: Math.floor(Date.now() / 1000) + 120 });
const result = () => ({
  schemaVersion: 1, requestId: "request-id", analysisId: "analysis-id", codeVersion: "commit", symbol: "BTCUSDT", style: "reversal", status: "none",
  opportunity: { status: "none", title: "暂无机会", summary: "等待结构确认", direction: null, entry: null, stopLoss: null, targets: [], rewardRisk: [],
    triggerConditions: [], invalidationConditions: [], evidence: [], counterarguments: [], expiredReasons: [], triggerVerified: false, priceReference: "markPrice" },
  market: { latestQuote: { price: 10000, time: Date.now() }, warnings: [] },
  timing: { completedAt: Date.now(), validUntil: Date.now() + 30000, totalMs: 500, marketMs: 100, modelMs: 300, verificationMs: 100 }, model: { name: "configured-model" },
});
const response = (body, status = 200) => new Response(JSON.stringify(body), { status });
function setup(t, responder) {
  const calls = []; globalThis.invalidations = 0;
  t.mock.method(globalThis, "fetch", async (url, options) => { calls.push({ url: String(url), options }); return responder(calls.length, options); });
  return calls;
}

test("analysis reuses the sync ticket route, trusted origin and shared JWT without sending site credentials", async t => {
  const payload = result();
  const calls = setup(t, n => response(n === 1 ? ticket() : payload));
  assert.deepEqual(await analyzeMarketOpportunity(session, input), payload);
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
  assert.deepEqual(JSON.parse(calls[1].options.body), input);
});

test("untrusted ticket destinations, expired tickets and logged-out sessions never reach analysis", async t => {
  let payload = ticket(), status = 200;
  const calls = setup(t, () => response(payload, status));
  for (const delta of [{ syncUrl: "https://evil.test/trade/api/sync" }, { expiresAt: 1 }, { token: null }]) {
    payload = { ...ticket(), ...delta }; const count = calls.length;
    await assert.rejects(analyzeMarketOpportunity(session, input)); assert.equal(calls.length, count + 1);
  }
  status = 401; payload = { message: "登录已过期" };
  await assert.rejects(analyzeMarketOpportunity(session, input), /登录已过期/);
  assert.equal(globalThis.invalidations, 1);
});

test("native FC errors preserve code and request ID without invalidating the website session or retrying", async t => {
  const calls = setup(t, n => response(n === 1 ? ticket() : { Code: "JWTTokenIsInvalid", Message: "invalid or expired jwt", RequestId: "fc-id" }, n === 1 ? 200 : 400));
  await assert.rejects(analyzeMarketOpportunity(session, input), /JWTTokenIsInvalid.*fc-id/);
  assert.equal(calls.length, 2); assert.equal(globalThis.invalidations, 0);
});

test("incomplete, mismatched or HTML-success responses cannot be rendered as an opportunity", async t => {
  let payload;
  const calls = setup(t, n => n % 2 === 1 ? response(ticket()) : payload);
  for (const delta of [{ market: null }, { symbol: "ETHUSDT" }, { style: "trend" }, { opportunity: {} }, { timing: {} }, { status: "success" }]) {
    payload = response({ ...result(), ...delta });
    await assert.rejects(analyzeMarketOpportunity(session, input), /未通过网页的分析结果校验.*请求编号 request-id/);
  }
  payload = new Response("<html>upstream</html>", { headers: { "Content-Type": "text/html" } });
  await assert.rejects(analyzeMarketOpportunity(session, input), /无法读取为分析 JSON.*CDN/);
  assert.equal(calls.length, 14);
});

test("connection failures and cancellation do not retry or save partial results", async t => {
  const calls = setup(t, n => { if (n === 1) return response(ticket()); throw new TypeError("failed to fetch"); });
  await assert.rejects(analyzeMarketOpportunity(session, input), /没有自动重试/);
  assert.equal(calls.length, 2);
});

test("caller cancellation is propagated to both the ticket request and analysis request", async t => {
  const controller = new AbortController();
  const calls = setup(t, (n, options) => {
    if (n === 1) return response(ticket());
    controller.abort(); assert.equal(options.signal.aborted, true); throw new DOMException("aborted", "AbortError");
  });
  await assert.rejects(analyzeMarketOpportunity(session, input, controller.signal), { name: "AbortError" });
  assert.equal(calls.length, 2);
});

test("candidate, watch and expired analyses retain complete price and evidence details", async t => {
  let payload;
  setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  for (const status of ["candidate", "watch", "expired"]) {
    payload = result(); payload.status = status;
    Object.assign(payload.opportunity, { status, direction: "long", entry: { min: 9990, max: 10010 }, stopLoss: 9900,
      targets: [{ price: 10200, reason: "前高" }], rewardRisk: [{ target: 10200, ratio: 1.73 }],
      evidence: [{ metric: "1h.ema20", reason: "趋势" }], triggerConditions: ["回踩确认"], invalidationConditions: ["跌破结构"], counterarguments: ["量能不足"] });
    if (status === "expired") payload.opportunity.expiredReasons = ["分析期间价格偏移超过阈值"];
    const actual = await analyzeMarketOpportunity(session, input);
    assert.equal(actual.status, status); assert.equal(actual.opportunity.triggerVerified, false);
    assert.deepEqual(actual.opportunity.entry, { min: 9990, max: 10010 });
  }
});


function v4Watch() {
  const payload = result();
  const at = Math.floor(Date.now() / 14_400_000) * 14_400_000;
  Object.assign(payload, { schemaVersion: 4, status: "watch" });
  Object.assign(payload.opportunity, { status: "watch", validForSeconds: 30 });
  Object.assign(payload.model, { promptVersion: "market-research-v4" });
  Object.assign(payload.market, { asOf: at, tickSize: 0.1,
    chart: Object.entries({ "4h": 14_400_000, "1h": 3_600_000, "15m": 900_000 }).map(([interval, period]) => ({
      interval, candles: Array.from({ length: 200 }, (_, i) => [at - (200 - i) * period, 100, 102, 98, 100, 10, 4]),
    })),
  });
  payload.research = { marketRegime: "transition", scenario: "none", researchHorizon: 24, entryZoneId: null, stopZoneId: null,
    timeframeAnalysis: { "4h": "背景", "1h": "结构", "15m": "量价" }, priceZones: [], riskFactors: ["周期冲突"], targetAssessment: [],
    ruleAssessment: { trendAlignment: "conflict", structure: { confirmedZones: 0, repeatedZones: 0, activeSupport: 0, activeResistance: 0, clarity: "limited" },
      volumePrice: null, invalidation: null, targetSpace: [], riskReward: [] },
  };
  return payload;
}

test("V4 renders a watch across prompt revisions and still validates schema, charts and research horizons", async t => {
  const payload = v4Watch();
  setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  for (const promptVersion of ["market-research-v4", "market-research-v4-auto-scan-v1", "market-research-v4-volume-timing-v5",
    "market-research-v4-volume-timing-v5-auto-scan", "next-research-prompt"]) {
    payload.model.promptVersion = promptVersion;
    assert.equal(validResult(payload), true);
    assert.deepEqual(await analyzeMarketOpportunity(session, input), payload);
  }
  for (const promptVersion of [undefined, null, 5, "", "   "]) {
    assert.equal(validResult({ ...payload, model: { ...payload.model, promptVersion } }), false);
  }
  payload.decision = { modelStatus: "candidate", modelDirection: "short", modelSummary: "偏空",
    reasons: [{ code: "target_obstacle", message: "目标前有更近的支撑区" }] };
  assert.deepEqual((await analyzeMarketOpportunity(session, input)).decision, payload.decision);
  payload.decision.reasons = [{ code: "entry_out_of_bounds", message: "入场区间超出引用区域" }];
  assert.deepEqual((await analyzeMarketOpportunity(session, input)).decision, payload.decision);
  assert.equal(validResult({ ...payload, decision: { ...payload.decision, modelStatus: "expired" } }), false);
  assert.equal(validResult({ ...payload, decision: { ...payload.decision, reasons: [{ code: "unknown", message: "unknown" }] } }), false);
  assert.equal(validResult({ ...payload, research: { ...payload.research, researchHorizon: 3 } }), false);
  assert.equal(validResult({ ...payload, market: { ...payload.market, chart: [] } }), false);
  assert.equal(validResult({ ...payload, schemaVersion: 5 }), false);
  assert.equal(validResult(result()), true);
});

test("an automatic record missing in the site archive is read from the linked scan archive", async t => {
  const analysisId = "00000000-0000-0000-0000-000000000001";
  const scanId = "00000000-0000-0000-0000-000000000002";
  const record = { ...v4Watch(), analysisId, requestId: scanId };
  const calls = setup(t, n => n === 1 ? response({ code: "SIGNAL_NOT_FOUND", requestId: "primary-123" }, 404) :
    n === 2 ? response(ticket()) : response({ result: record, requestId: "scan-123" }));
  assert.deepEqual(await getMarketSignal(session, analysisId, undefined, scanId), { result: record, reviewUnavailable: true, reviews: undefined });
  assert.deepEqual(calls.map(call => call.url), [
    "https://www.yanxiao.me/api/private-auth/trading/signals/get",
    "https://www.yanxiao.me/api/private-auth/trading/binance/token",
    "https://yanxiao.me/trade/api/signal/scans",
  ]);
  assert.deepEqual(JSON.parse(calls[2].options.body), { action: "analysis", analysisId, scanId });
  assert.equal(calls[2].options.credentials, "omit");
  assert.equal(calls[2].options.headers["X-JWT-Token"], "Bearer shared-sync-ticket");
  assert.equal(calls[2].options.headers["X-CSRF-Token"], undefined);
});

test("deterministic watch and no-trigger records validate for archive detail", () => {
  for (const [status, code] of [["watch", "m2_no_order"], ["none", "m1_not_triggered"]]) {
    const record = v4Watch();
    record.status = record.opportunity.status = status;
    record.model = { name: "m1-m2", promptVersion: "deterministic-m1-m2-v1" };
    record.decision = { modelStatus: status, modelDirection: null, modelSummary: "规则判断",
      reasons: [{ code, message: "规则判断" }] };
    assert.equal(validResult(record), false);
    assert.equal(validResult({ ...record, decisionSource: "deterministic" }), true);
  }
});

function tcnArchive() {
  const record = v4Watch();
  const at = record.market.asOf;
  record.decisionSource = "deterministic";
  record.model = { name: "tcn-swing", promptVersion: "tcn-swing-btcusdt-36h-3r-2026-01-01" };
  record.swingDecision = { signalTime: at, signalPrice: 100, type: "pullback", direction: "long",
    expectedNetR: 0.333, targetProbability: 0.272, threshold: -0.049, triggered: true, reason: "swing_candidate" };
  record.status = "candidate";
  record.decision = { modelStatus: "candidate", modelDirection: "long", modelSummary: "顺势回调通过", reasons: [] };
  Object.assign(record.opportunity, { status: "candidate", direction: "long", validForSeconds: 60, entry: { min: 99, max: 101 },
    stopLoss: 95, targets: [{ zoneId: "atr-target", price: 115, reason: "3R" }], rewardRisk: [{ target: 115, ratio: 14 / 6 }] });
  record.research.scenario = "continuation";
  record.research.targetAssessment = [{ zoneId: "atr-target", price: 115, distance: 14, distancePct: 14 / 101 * 100,
    atr14Multiple: 4, rewardRisk: 14 / 6, obstacles: [], historical: null, comparison: null }];
  Object.assign(record.research.ruleAssessment, { volumePrice: { supportingBars: 2, opposingBars: 0 },
    targetSpace: [{ zoneId: "atr-target", obstacleCount: 0, historicalComparison: null }],
    riskReward: [{ zoneId: "atr-target", rewardRisk: 14 / 6 }] });
  return record;
}

test("TCN archive accepts ATR price targets and distinct quote and score outcomes", async t => {
  const record = tcnArchive();
  const analysisId = "00000000-0000-0000-0000-000000000001";
  const scanId = "00000000-0000-0000-0000-000000000002";
  Object.assign(record, { analysisId, requestId: scanId });
  setup(t, n => n === 1 ? response({ code: "SIGNAL_NOT_FOUND" }, 404) :
    n === 2 ? response(ticket()) : response({ result: record }));
  assert.equal((await getMarketSignal(session, analysisId, undefined, scanId)).result.swingDecision.type, "pullback");
  assert.equal(validResult({ ...record, swingDecision: undefined }), false);
  assert.equal(validResult({ ...record, swingDecision: { ...record.swingDecision, targetProbability: 1.01 } }), false);
  assert.equal(validResult({ ...record, opportunity: { ...record.opportunity, stopLoss: 100 } }), false);
  assert.equal(validResult({ ...record, opportunity: { ...record.opportunity,
    targets: [{ ...record.opportunity.targets[0], zoneId: "missing" }] } }), false);
  assert.equal(validResult({ ...record, model: { ...record.model, name: "m1-m2" } }), false);
  record.opportunity.status = record.status = "watch";
  record.decision.reasons = [{ code: "quote_outside_entry", message: "标记价不在区间内" }];
  assert.equal(validResult(record), true);

  const below = v4Watch();
  Object.assign(below, { status: "none", decisionSource: "deterministic", model: record.model, swingDecision: {
    ...record.swingDecision, expectedNetR: -0.1, triggered: false, reason: "swing_below_threshold",
  }, decision: { modelStatus: "none", modelDirection: null, modelSummary: "低于门槛",
    reasons: [{ code: "swing_below_threshold", message: "预期净 R 低于门槛" }] } });
  below.opportunity.status = "none";
  below.research.scenario = "continuation";
  assert.equal(validResult(below), true);
  below.research.scenario = "none";
  Object.assign(below.swingDecision, { type: null, direction: null, expectedNetR: null, targetProbability: null, reason: "swing_no_pattern" });
  below.decision.reasons = [{ code: "swing_no_pattern", message: "暂无波段形态" }];
  assert.equal(validResult(below), true);
});

test("archive detail preserves diagnostics and makes no fallback after a permission failure or for manual history", async t => {
  const record = v4Watch();
  let reply = () => response({ result: record, reviewUnavailable: true });
  const calls = setup(t, () => reply());
  assert.equal((await getMarketSignal(session, record.analysisId)).reviewUnavailable, true);
  reply = () => response({ code: "MISSING_PERMISSION", requestId: "access-123" }, 403);
  await assert.rejects(getMarketSignal(session, record.analysisId, undefined, record.requestId), error =>
    /没有读取.*MISSING_PERMISSION.*access-123/.test(describeMarketSignalReadError(error)));
  reply = () => response({ code: "SIGNAL_NOT_FOUND", requestId: "missing-123" }, 404);
  await assert.rejects(getMarketSignal(session, record.analysisId), error =>
    /未找到.*SIGNAL_NOT_FOUND.*missing-123/.test(describeMarketSignalReadError(error)));
  reply = () => response({ result: { ...record, market: {} }, requestId: "format-123" });
  await assert.rejects(getMarketSignal(session, record.analysisId, undefined, record.requestId), error =>
    /数据不完整.*SIGNAL_ARCHIVE_INVALID.*format-123/.test(describeMarketSignalReadError(error)));
  assert.ok(calls.every(call => call.url.endsWith("/trading/signals/get")));
  assert.equal(calls.length, 4);
});

test("only read-only order previews with both matching protective prices are rendered", async t => {
  const permit = `preview.${"a".repeat(43)}`;
  const analysisId = "00000000-0000-0000-0000-000000000001";
  const option = { kind: "market", price: "10000", risk: 0.1, notional: 10, stopLossPrice: "9900", takeProfitPrice: "10200" };
  const valid = { mode: "demo", symbol: "BTCUSDT", analysisId, direction: "long", quantity: "0.001",
    stop: 9900, target: 10200, riskCap: 1, markPrice: "10000", expiresAt: Date.now() + 30000,
    options: [option], unavailable: {}, submission: { state: "blocked", reason: "仅可预览。" } };
  let payload = valid;
  const calls = setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  const preview = () => previewOrders(session, analysisId, permit, new AbortController().signal);
  assert.deepEqual(await preview(), valid);
  assert.equal(calls[0].url, "https://www.yanxiao.me/api/private-auth/trading/binance/order-token");
  assert.deepEqual(JSON.parse(calls[0].options.body), { action: "preview" });
  assert.deepEqual(JSON.parse(calls[1].options.body), { action: "preview", permit, includePending: true });
  payload = { ...valid, options: [{ ...option, quantity: "0.001" },
    { ...option, kind: "limit", price: "9950", quantity: "0.02", risk: 1, notional: 199 }] };
  assert.deepEqual(await preview(), payload);
  for (const patch of [{ submission: undefined }, { options: [{ ...option, takeProfitPrice: undefined }] },
    { options: [{ ...option, stopLossPrice: "9000" }] }, { options: [{ ...option, quantity: "0" }] }]) {
    payload = { ...valid, ...patch };
    await assert.rejects(preview(), /订单草稿格式无效/);
  }
});

test("protected confirmation uses its own ticket and accepts distinct stop and target status", async t => {
  const draft = `selected.${"a".repeat(43)}`;
  const analysisId = "00000000-0000-0000-0000-000000000001";
  const outcome = { mode: "demo", analysisId, state: "accepted", kind: "market", clientId: "entry",
    executedQty: "0.001", exchangeStatus: "FILLED", protection: { state: "attention",
      stop: { price: "9900", clientId: "stop", exchangeStatus: "NEW" },
      target: { price: "10200", clientId: "target", exchangeStatus: null } } };
  const calls = setup(t, n => response(n === 1 ? ticket() : outcome));
  assert.deepEqual(await fetchOrderStatus(session, analysisId, draft), outcome);
  assert.deepEqual(JSON.parse(calls[0].options.body), { action: "submit", draft });
  assert.deepEqual(JSON.parse(calls[1].options.body), { action: "submit", draft });
  assert.equal(calls[1].options.credentials, "omit");
  assert.equal(calls.length, 2);
});

test("the test-order entry uses a read ticket and accepts only demo plans and previews", async t => {
  const plan = { analysisId: "00000000-0000-0000-0000-000000000002", orderPermit: `v3.${"a".repeat(43)}`, validUntil: Date.now() + 60000 };
  let payload = { ...plan, mode: "demo" };
  const calls = setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  const signal = new AbortController().signal;
  assert.deepEqual(await createDemoOrderPlan(session, "short", signal), plan);
  assert.deepEqual(JSON.parse(calls[0].options.body), { action: "preview" });
  assert.deepEqual(JSON.parse(calls[1].options.body), { action: "demo-plan", direction: "short" });
  payload = { ...plan, mode: "live" };
  await assert.rejects(createDemoOrderPlan(session, "short", signal), /测试草稿凭据无效/);
  payload = { ...payload, symbol: "BTCUSDT", direction: "short", quantity: "0.001", stop: 10100, target: 9900,
    riskCap: 1, markPrice: "10000", expiresAt: Date.now() + 30000, options: [], unavailable: {},
    submission: { state: "blocked", reason: "仅可预览" } };
  await assert.rejects(previewOrders(session, plan.analysisId, plan.orderPermit, signal, "demo"), /订单草稿格式无效/);
});

test("executable pending drafts support live and demo with a positive order waiting period", async t => {
  const analysisId = "00000000-0000-0000-0000-000000000003";
  const permit = `v3.${"a".repeat(43)}`;
  const option = { kind: "conditional", price: "10001", triggerPrice: "10001", risk: 0.1, notional: 10,
    stopLossPrice: "9900", takeProfitPrice: "10200", draft: `v3.${"b".repeat(43)}`, entryWaitingSeconds: 120 };
  const valid = { mode: "demo", symbol: "BTCUSDT", analysisId, direction: "long", quantity: "0.001", stop: 9900, target: 10200,
    riskCap: 1, markPrice: "10000", expiresAt: Date.now() + 30000, options: [option], unavailable: {}, submission: { state: "enabled" } };
  let payload = valid;
  setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  const preview = () => previewOrders(session, analysisId, permit, new AbortController().signal);
  assert.deepEqual(await preview(), valid);
  payload = { ...valid, mode: "live" };
  assert.deepEqual(await preview(), payload);
  payload = { ...payload, options: [{ ...option, entryWaitingSeconds: 0 }] };
  await assert.rejects(preview(), /订单草稿格式无效/);
});

const scannerSource = compile(await readFile(new URL("../src/lib/marketScanner.ts", import.meta.url), "utf8"))
  .replace('"../../functions/private-auth/market-research-contract.js"', JSON.stringify(data(researchContract)))
  .replace('"@/lib/tradeSettlement"', JSON.stringify(settlementSource))
  .replace('"@/lib/binanceSync"', JSON.stringify(data(ticketSource)));
const { fetchMarketScans, fetchScanExecution, fetchFilteredScanPage, scanTimeRange, exportMarketScans, parseBeijingScanTime } = await import(data(scannerSource));

test("scan filter presets use Beijing midnight and keep the last selected minute inclusive", () => {
  const now = Date.parse("2026-11-29T01:05:32+08:00");
  const midnight = Date.parse("2026-11-29T00:00:00+08:00");
  const day = 86400000;
  assert.deepEqual(scanTimeRange({ kind: "today" }, now), { from: midnight, to: now, before: undefined });
  assert.deepEqual(scanTimeRange({ kind: "yesterday" }, now), { from: midnight - day, to: midnight - 1, before: `${midnight}:` });
  assert.deepEqual(scanTimeRange({ kind: "recent" }, now), { from: now - day, to: now, before: undefined });
  const end = parseBeijingScanTime("2026-11-28T22:50") + 59999;
  assert.equal(scanTimeRange({ kind: "custom", from: end - 60000, to: end }, now).before, `${end + 1}:`);
  assert.throws(() => scanTimeRange({ kind: "custom", from: midnight - 31 * day, to: end }, now), /最近 30 天/);
});

test("scan filtering skips empty windows and preserves ties at the inclusive lower bound", async t => {
  const from = Date.parse("2026-11-28T08:00:00+08:00");
  const to = from + 10 * 3600000;
  const mid = to - 4 * 3600000;
  const item = { id: "scan-b", symbol: "BTCUSDT", time: from, scannedAt: from, candleClosedAt: null,
    rulesVersion: "v1", status: "error", errorCode: "BINANCE_RATE_LIMITED" };
  const batches = [
    { from: mid, to: to + 1, records: [], next: `${mid}:` },
    { from, to: mid, records: [item], next: `${from}:scan-b` },
    { from: from - 1, to: from, records: [{ ...item, id: "scan-a" }, { ...item, id: "scan-old", time: from - 1, scannedAt: from - 1 }], next: `${from - 1}:` },
  ];
  const calls = setup(t, n => response(n % 2 === 1 ? ticket() : batches[n / 2 - 1]));
  const range = { from, to, before: `${to + 1}:` };
  const signal = new AbortController().signal;
  const first = await fetchFilteredScanPage(session, range, undefined, signal);
  assert.deepEqual(first, { records: [item], next: `${from}:scan-b` });
  const second = await fetchFilteredScanPage(session, range, first.next, signal);
  assert.deepEqual(second, { records: [{ ...item, id: "scan-a" }], next: null });
  assert.deepEqual([calls[1], calls[3], calls[5]].map(call => JSON.parse(call.options.body).before),
    [range.before, `${mid}:`, `${from}:scan-b`]);
});

test("scan export uses local Beijing times and accepts only a linked CDN manifest", async t => {
  const exportId = "00000000-0000-0000-0000-000000000002";
  const path = `/private/.trading/owner/market-signals/records/trade-results/v1/exports/${exportId}.json`;
  let payload = { exportId, count: 2, skippedCount: 1, url: `https://static.yanxiao.me${path}` };
  const calls = setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  const signal = new AbortController().signal;
  const from = parseBeijingScanTime("2026-11-27T23:55");
  const to = parseBeijingScanTime("2026-11-28T00:05");
  assert.equal(from, Date.UTC(2026, 10, 27, 15, 55));
  assert.equal(to, Date.UTC(2026, 10, 27, 16, 5));
  assert.deepEqual(await exportMarketScans(session, { from, to }, signal), payload);
  assert.deepEqual(JSON.parse(calls[1].options.body), { action: "export", from, to });
  payload = { ...payload, url: `https://example.com${path}` };
  await assert.rejects(exportMarketScans(session, { analysisIds: [exportId] }, signal), /回执格式无效/);
  assert.deepEqual(JSON.parse(calls[3].options.body), { action: "export", analysisIds: [exportId] });
});

test("scanner reads execution evidence by linked scan and analysis IDs", async t => {
  const signal = new AbortController().signal;
  const analysisId = "00000000-0000-0000-0000-000000000001";
  const scanId = "00000000-0000-0000-0000-000000000002";
  const execution = { state: "unfilled", exchangeStatus: "EXPIRED", executedQty: "0", clientId: "mse" + "a".repeat(30) };
  let payload = { execution };
  let status = 200;
  const calls = setup(t, n => n % 2 === 1 ? response(ticket()) : response(payload, status));
  const read = () => fetchScanExecution(session, analysisId, scanId, signal);
  assert.deepEqual(await read(), execution);
  assert.equal(calls[1].url, "https://yanxiao.me/trade/api/signal/scans");
  assert.deepEqual(JSON.parse(calls[1].options.body), { action: "execution", analysisId, scanId });
  payload = { execution: { ...execution, executedQty: "invalid" } };
  await assert.rejects(read(), /无法读取自动开仓结果/);
  const waitUntil = 1800000000000;
  payload = { execution: { state: "waiting", waitUntil } };
  assert.deepEqual(await read(), payload.execution);
  payload = { execution: { state: "invalidated", waitUntil, reasonCode: "target_touched" } };
  assert.deepEqual(await read(), payload.execution);
  payload = { execution: { state: "waiting" } };
  await assert.rejects(read(), /无法读取自动开仓结果/);
  payload = { execution: { state: "filled", protection: "closed", settlement: { state: "unverified", reason: "ambiguous_exit_fills" } } };
  assert.deepEqual(await read(), payload.execution);
  payload = { execution: { ...payload.execution, protection: "active" } };
  await assert.rejects(read(), /无法读取自动开仓结果/);
  status = 400;
  payload = { error: { code: "INVALID_SCAN_CURSOR" } };
  assert.deepEqual(await read(), { state: "unavailable" });
});

test("scanner reads only its own route and preserves two scans of the same candle", async t => {
  const signal = new AbortController().signal;
  const slot = 1800000000000;
  const row = { id: "run-2", time: slot + 200, scannedAt: slot + 200, candleClosedAt: slot,
    symbol: "BTCUSDT", rulesVersion: "v1", status: "error", errorCode: "BINANCE_RATE_LIMITED" };
  const next = `${slot - 900000}:`;
  let payload = { records: [row, { ...row, id: "run-1", time: slot + 100, scannedAt: slot + 100 }],
    from: slot - 900000, to: slot + 500, next };
  const calls = setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  assert.deepEqual(await fetchMarketScans(session, undefined, signal), payload);
  assert.equal(calls[0].url, "https://www.yanxiao.me/api/private-auth/trading/binance/token");
  assert.equal(calls[1].url, "https://yanxiao.me/trade/api/signal/scans");
  assert.equal(calls[1].options.credentials, "omit");
  assert.deepEqual(JSON.parse(calls[1].options.body), { version: 5 });
  payload = { ...payload, next: null, records: [{ ...row, time: slot + 900000, scannedAt: slot + 900000 }] };
  await assert.rejects(fetchMarketScans(session, next, signal), /扫描记录时段无效/);
  assert.deepEqual(JSON.parse(calls[3].options.body), { version: 5, before: next });
});

test("scanner reads new 5m closes and pre-upgrade 15m slots in the same page", async t => {
  const signal = new AbortController().signal;
  const slot = 1800000300000;
  const row = { kind: "deterministic", id: "01234567-abcd-4abc-8abc-123456789012", time: slot + 5000,
    scannedAt: slot + 5000, candleClosedAt: slot, candleInterval: "5m", symbol: "BTCUSDT", status: "triggered",
    m1: { score: 95, reasons: ["continuation", "near_zone"] }, close: 70000, trend4h: "up", rvol20: 1.8,
    analysisId: "72345678-abcd-4abc-8abc-123456789012", opportunityStatus: "watch", decisionReason: "首个止盈目标的盈亏比 0.70R，低于 1.50R。" };
  const older = slot - 300000;
  const preUpgrade = { kind: "deterministic", id: `m1-slot-${older}`, time: older, scannedAt: null,
    candleClosedAt: older, symbol: "BTCUSDT", status: "no_trigger" };
  let payload = { records: [row, preUpgrade], from: older, to: row.time, next: null };
  setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  assert.deepEqual(await fetchMarketScans(session, undefined, signal), payload);
  const untriggered = { ...row, status: "no_trigger", analysisId: undefined, opportunityStatus: undefined, decisionReason: undefined,
    exportAnalysisId: "11111111-1111-1111-1111-111111111111" };
  payload = { ...payload, records: [untriggered] };
  assert.equal((await fetchMarketScans(session, undefined, signal)).records[0].exportAnalysisId, untriggered.exportAnalysisId);
  payload = { ...payload, records: [{ ...row, candleInterval: "15m" }] };
  await assert.rejects(fetchMarketScans(session, undefined, signal), /扫描记录格式无效/);
  payload = { ...payload, records: [{ ...row, status: "no_trigger" }] };
  await assert.rejects(fetchMarketScans(session, undefined, signal), /扫描记录格式无效/);
});

test("scanner accepts TCN observations without confusing model pass with slot status", async t => {
  const { swingDecision } = tcnArchive();
  const slot = swingDecision.signalTime;
  const closed = { kind: "deterministic", id: "01234567-abcd-4abc-8abc-123456789012", time: slot + 5000,
    scannedAt: slot + 5000, candleClosedAt: slot, candleInterval: "15m", symbol: "BTCUSDT", swingDecision, status: "no_trigger" };
  const previous = { kind: "deterministic", id: `m1-slot-${slot - 300000}`, time: slot - 300000,
    scannedAt: null, candleClosedAt: slot - 300000, candleInterval: "5m", symbol: "BTCUSDT", status: "no_trigger" };
  let payload = { from: previous.time, to: closed.time, next: null, records: [closed, previous] };
  setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  const signal = new AbortController().signal;
  assert.deepEqual(await fetchMarketScans(session, undefined, signal), payload);
  payload = { ...payload, records: [{ ...closed, swingDecision: { ...swingDecision, signalTime: slot - 900000 } }] };
  await assert.rejects(fetchMarketScans(session, undefined, signal), /扫描记录格式无效/);
});

test("scanner falls back to legacy history when the API has not been upgraded", async t => {
  const now = 1800000000000;
  const page = { records: [], from: now, to: now, next: null };
  const calls = setup(t, n => n === 1 ? response(ticket()) : n <= 4 ?
    response({ error: { code: "INVALID_SCAN_CURSOR" } }, 400) : response(page));
  assert.deepEqual(await fetchMarketScans(session, undefined, new AbortController().signal), page);
  assert.deepEqual(calls.slice(1).map(call => JSON.parse(call.options.body)), [{ version: 5 }, { version: 4 }, { version: 3 }, { version: 2 }]);
});

test("scanner accepts completed and failed automatic analysis without requiring it on legacy rows", async t => {
  const signal = new AbortController().signal;
  const slot = 1800000000000;
  const checks = [{ code: "close_cross", passed: true, value: null, expected: null }];
  const row = { id: "run-1", time: slot + 200, scannedAt: slot + 200, candleClosedAt: slot,
    symbol: "BTCUSDT", rulesVersion: "v1", status: "passed", close: 70000, rvol20: 2, trend4h: "up",
    rules: [{ kind: "breakout", status: "passed", direction: "long", zone: null, checks },
      { kind: "reclaim", status: "none", direction: null, zone: null, checks: [] }] };
  let payload = { records: [row], from: slot, to: row.time, next: null };
  setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  assert.deepEqual(await fetchMarketScans(session, undefined, signal), payload);
  for (const autoAnalysis of [
    { status: "completed", analysisId: "01234567-abcd-4abc-8abc-123456789012" },
    { status: "failed", stage: "proposal_validation", errorCode: "INVALID_MODEL_OUTPUT" },
    { status: "daily_limit" },
  ]) {
    payload = { ...payload, records: [{ ...row, autoAnalysis }] };
    assert.deepEqual(await fetchMarketScans(session, undefined, signal), payload);
  }
  payload = { ...payload, records: [{ ...row, autoAnalysis: { status: "completed", analysisId: "invalid" } }] };
  await assert.rejects(fetchMarketScans(session, undefined, signal), /扫描记录格式无效/);
});

test("scanner accepts minute movement records and rejects an inconsistent trigger timestamp", async t => {
  const signal = new AbortController().signal;
  const minute = 1800000060000;
  const window = { baselinePct: 0.2, thresholdPct: 0.6, severeAtPct: 1.2, changePct: -1.31, severity: "severe", volumeRatio: 1.2 };
  const row = { id: "movement", time: minute + 5000, scannedAt: minute + 5000, candleClosedAt: null,
    symbol: "BTCUSDT", rulesVersion: "v2", status: "passed", close: 70000, rvol20: null, trend4h: null, rules: [],
    movement: { closedAt: minute, close: 70000, windows: [{ ...window, minutes: 5 },
      { ...window, minutes: 15, changePct: -1.74, thresholdPct: 1, severeAtPct: 2, severity: "normal" }] },
    trigger: { kind: "movement", eventAt: minute, direction: "short", severe: true } };
  let payload;
  setup(t, n => response(n % 2 === 1 ? ticket() : payload));
  for (const status of ["episode", "reserved_quota"]) {
    payload = { records: [{ ...row, autoAnalysis: { status } }], from: minute, to: row.time, next: null };
    assert.deepEqual(await fetchMarketScans(session, undefined, signal), payload);
  }
  payload.records = [{ ...row, trigger: { ...row.trigger, eventAt: minute + 60000 } }];
  await assert.rejects(fetchMarketScans(session, undefined, signal), /扫描记录格式无效/);
});
