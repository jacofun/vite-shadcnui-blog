import { randomUUID } from "node:crypto";
import { TradeError } from "./trading.js";

import { SYMBOL, UUID, validResearchV4 } from "./market-research-contract.js";
import { enqueueSignalReviews, readReviewWindows, signalHistoryRoot } from "./market-signal-review.js";
const STATUSES = ["candidate", "watch", "none", "expired"];
const PERIOD_MS = { "4h": 14_400_000, "1h": 3_600_000, "15m": 900_000 };
const MAX_TIMESTAMP = 9_999_999_999_999;
const isTime = (value) => Number.isSafeInteger(value) && value > 0 && value <= MAX_TIMESTAMP;
const isText = (value) => typeof value === "string" && value.length > 0 && value.length <= 1000;
const positive = (value) => Number.isFinite(value) && value > 0;
const invalid = () => { throw new TradeError(400, "INVALID_SIGNAL_HISTORY", "分析结果或行情快照不完整。"); };

function reportArchiveRead(error, { analysisId, requestId, stage }) {
  const upstreamCode = typeof error?.code === "string" && /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(error.code) ? error.code : undefined;
  const status = error?.statusCode ?? error?.status;
  console.warn(JSON.stringify({ event: "market_signal_archive_read_failed", analysisId, requestId, stage,
    upstreamCode, upstreamStatus: Number.isInteger(status) && status >= 400 && status <= 599 ? status : undefined }));
}

function validChart(frames, asOf) {
  return Array.isArray(frames) && frames.length === 3 && Object.keys(PERIOD_MS).every(interval => {
    const candles = frames.find(frame => frame?.interval === interval)?.candles;
    const period = PERIOD_MS[interval];
    if (!Array.isArray(candles) || candles.length < 60 || candles.length > 200) return false;
    const lastOpen = Math.floor(asOf / period) * period - period;
    return candles.every((row, index) => {
      if (!Array.isArray(row) || row.length !== 7) return false;
      const [time, open, high, low, close, volume, takerBuy] = row;
      return time === lastOpen - (candles.length - 1 - index) * period && isTime(time) &&
        [open, high, low, close].every(positive) && low <= Math.min(open, close) && high >= Math.max(open, close) &&
        Number.isFinite(volume) && Number.isFinite(takerBuy) && volume >= 0 && takerBuy >= 0 && takerBuy <= volume + 1e-8;
    });
  });
}

const strings = (values) => Array.isArray(values) && values.length <= 20 && values.every(isText);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILL_AT = /^\d{4}-\d{2}-\d{2}T00:01:00\.000Z$/;
const dayOrNull = (value) => value === null || typeof value === "string" && DAY.test(value);
const signOrNull = (value) => value === null || value === -1 || value === 0 || value === 1;
const finite = (value) => Number.isFinite(value);
const boundedText = (value, max = 1000) => typeof value === "string" && value.length > 0 && value.length <= max;
const DECIMAL = /^\d+(\.\d+)?$/;
const decisionPrefix = (root) => `${root}/records/trade-results/v1/decisions/`;
const outcomePath = (root, analysisId) => `${root}/records/trade-results/v1/outcomes/${analysisId}/rebalance.json`;

function assertLockedDecision(lockedDecision) {
  if (!lockedDecision || !finite(lockedDecision.targetPos) || lockedDecision.targetPos < 0 ||
      !finite(lockedDecision.executeWeight) || !finite(lockedDecision.h1Pos) || lockedDecision.h1Pos < 0 ||
      typeof lockedDecision.gateOn !== "boolean" || typeof lockedDecision.aboveMa200 !== "boolean" ||
      typeof lockedDecision.catchUp !== "boolean" || !["ok", "flat", "warmup"].includes(lockedDecision.reason) ||
      !dayOrNull(lockedDecision.asOfDay) ||
      !(lockedDecision.fillAt === null || typeof lockedDecision.fillAt === "string" && FILL_AT.test(lockedDecision.fillAt)) ||
      !(lockedDecision.s === null || finite(lockedDecision.s) && lockedDecision.s >= 0) ||
      !(lockedDecision.volf === null || finite(lockedDecision.volf) && lockedDecision.volf >= 0) ||
      !(lockedDecision.ret60 === null || finite(lockedDecision.ret60)) ||
      !signOrNull(lockedDecision.moms?.d14) || !signOrNull(lockedDecision.moms?.d30) || !signOrNull(lockedDecision.moms?.d60)) invalid();
  const expectedWeight = lockedDecision.targetPos > 0 ? Math.min(lockedDecision.targetPos, 1) : 0;
  if (Math.abs(lockedDecision.executeWeight - expectedWeight) > 1e-8) invalid();
  if (lockedDecision.reason === "warmup" && !(lockedDecision.targetPos === 0 && lockedDecision.gateOn === false &&
      lockedDecision.s === null && lockedDecision.volf === null && lockedDecision.ret60 === null &&
      lockedDecision.aboveMa200 === false && lockedDecision.catchUp === false &&
      lockedDecision.moms.d14 === null && lockedDecision.moms.d30 === null && lockedDecision.moms.d60 === null)) invalid();
  if (lockedDecision.reason === "ok" && !(lockedDecision.targetPos > 0 && lockedDecision.gateOn === true)) invalid();
  if (lockedDecision.reason === "flat" && lockedDecision.targetPos !== 0) invalid();
  return {
    targetPos: lockedDecision.targetPos, executeWeight: lockedDecision.executeWeight, gateOn: lockedDecision.gateOn,
    h1Pos: lockedDecision.h1Pos, s: lockedDecision.s, volf: lockedDecision.volf,
    moms: { d14: lockedDecision.moms.d14, d30: lockedDecision.moms.d30, d60: lockedDecision.moms.d60 },
    ret60: lockedDecision.ret60, aboveMa200: lockedDecision.aboveMa200, asOfDay: lockedDecision.asOfDay,
    fillAt: lockedDecision.fillAt, reason: lockedDecision.reason, catchUp: lockedDecision.catchUp,
  };
}

function validateSpotResult(result) {
  const { analysisId, symbol, status, market, opportunity, timing, model, decision, lockedDecision, notes } = result || {};
  if (result?.schemaVersion !== 5 || typeof analysisId !== "string" || !UUID.test(analysisId) ||
      symbol !== "BTCUSDT" || result.venue !== "binance-spot" || !["candidate", "watch", "none"].includes(status) ||
      !boundedText(result.requestId, 100) || !boundedText(result.codeVersion, 100) ||
      Object.hasOwn(result, "style") || Object.hasOwn(result, "orderPermit")) invalid();
  assertLockedDecision(lockedDecision);
  const direction = lockedDecision.reason === "ok" ? "long" : null;
  if ((status === "candidate") !== (lockedDecision.reason === "ok") ||
      (status === "watch") !== (lockedDecision.reason === "warmup") ||
      (status === "none") !== (lockedDecision.reason === "flat")) invalid();
  if (!decision || decision.modelStatus !== status || decision.modelDirection !== direction || !isText(decision.modelSummary) ||
      !Array.isArray(decision.reasons) || decision.reasons.length < 1 || decision.reasons.length > 5 ||
      !decision.reasons.every(reason => boundedText(reason?.code, 80) && isText(reason?.message)) ||
      !strings(notes) || notes.length > 8) invalid();
  if (!opportunity || opportunity.status !== status || opportunity.direction !== direction || !isText(opportunity.title) ||
      !isText(opportunity.summary) || opportunity.triggerVerified !== false || opportunity.priceReference !== "spotLast" ||
      opportunity.entry !== null || opportunity.stopLoss !== null ||
      !Array.isArray(opportunity.targets) || opportunity.targets.length !== 0 ||
      !Array.isArray(opportunity.rewardRisk) || opportunity.rewardRisk.length !== 0 ||
      ![opportunity.triggerConditions, opportunity.invalidationConditions, opportunity.counterarguments, opportunity.expiredReasons].every(strings) ||
      !Array.isArray(opportunity.evidence) || opportunity.evidence.length > 8 ||
      !opportunity.evidence.every(item => boundedText(item?.metric, 80) && isText(item?.reason))) invalid();
  if (!market || Object.hasOwn(market, "chart") || Object.hasOwn(market, "latestQuote") || !isTime(market.asOf) ||
      !dayOrNull(market.asOfDay) || !(market.lastClose === null || positive(market.lastClose)) || !positive(market.latestPrice) ||
      market.source !== "rest" || !timing || !isTime(timing.requestedAt) || !isTime(timing.completedAt) ||
      timing.completedAt < timing.requestedAt || !finite(timing.totalMs) || timing.totalMs < 0 || !finite(timing.validUntil) ||
      model?.name !== "locked-tight-gate" || !boundedText(model.promptVersion, 120) ||
      model.inputTokens !== null || model.outputTokens !== null) invalid();
}

function validateResult(result) {
  if (result?.schemaVersion === 5) return validateSpotResult(result);
  const { analysisId, symbol, status, style, market, opportunity, timing, model } = result || {};
  if (![1, 4].includes(result?.schemaVersion) || typeof analysisId !== "string" || !UUID.test(analysisId) ||
      typeof symbol !== "string" || !SYMBOL.test(symbol) || !STATUSES.includes(status) ||
      !["trend", "reversal", "neutral"].includes(style) || !isText(result.requestId) || !isText(result.codeVersion) ||
      !isText(model?.name) || !isText(model?.promptVersion) || !isTime(market?.asOf) || !positive(market?.latestQuote?.price) ||
      !isTime(market?.latestQuote?.time) || !strings(market.warnings) || !isTime(timing?.completedAt) || !isTime(timing?.validUntil) ||
      ![timing.totalMs, timing.marketMs, timing.modelMs, timing.verificationMs].every(value => Number.isFinite(value) && value >= 0) ||
      !isText(opportunity?.title) || !isText(opportunity?.summary) || opportunity.status !== status ||
      !["long", "short", null].includes(opportunity.direction) || opportunity.triggerVerified !== false || opportunity.priceReference !== "markPrice" ||
      ![opportunity.triggerConditions, opportunity.invalidationConditions, opportunity.counterarguments, opportunity.expiredReasons].every(strings) ||
      !Array.isArray(opportunity.evidence) || opportunity.evidence.length > 8 || !opportunity.evidence.every(e => isText(e?.metric) && isText(e?.reason)) ||
      !Array.isArray(opportunity.targets) || opportunity.targets.length > 3 || !opportunity.targets.every(t => positive(t?.price) && isText(t?.reason)) ||
      !Array.isArray(opportunity.rewardRisk) || opportunity.rewardRisk.length !== opportunity.targets.length ||
      !opportunity.rewardRisk.every(r => positive(r?.target) && (r.ratio === null || Number.isFinite(r.ratio) && r.ratio >= 0)) ||
      !validChart(market.chart, market.asOf)) invalid();
  const { direction, entry, stopLoss, targets } = opportunity;
  if (direction === null) {
    if (entry !== null || stopLoss !== null || targets.length || !["none", "expired", ...(result.schemaVersion === 4 ? ["watch"] : [])].includes(status)) invalid();
  } else if (!positive(entry?.min) || !positive(entry?.max) || entry.min > entry.max || !positive(stopLoss) || !targets.length || status === "none") invalid();
  if (result.schemaVersion === 4 && !validResearchV4(result)) invalid();
}

function publicOutcome(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  if (raw.finalStatus === "not_executed") return boundedText(raw.reason, 80) ? { status: "failed", code: raw.reason } : null;
  if (!["submitted", "aligned", "skipped", "failed"].includes(raw.status) || !boundedText(raw.code, 80)) return null;
  const outcome = { status: raw.status, code: raw.code };
  if (raw.executeWeight !== undefined) {
    if (!finite(raw.executeWeight) || raw.executeWeight < 0 || raw.executeWeight > 1) return null;
    outcome.executeWeight = raw.executeWeight;
  }
  if (raw.side !== undefined) {
    if ((raw.side !== "BUY" && raw.side !== "SELL") || typeof raw.amount !== "string" || !DECIMAL.test(raw.amount) || raw.amount.length > 40) return null;
    outcome.side = raw.side;
    outcome.amount = raw.amount;
  }
  if (typeof raw.clientId === "string") {
    if (!boundedText(raw.clientId, 40)) return null;
    outcome.clientId = raw.clientId;
  }
  if (raw.asOfDay !== undefined) {
    if (typeof raw.asOfDay !== "string" || !DAY.test(raw.asOfDay)) return null;
    outcome.asOfDay = raw.asOfDay;
  }
  if (raw.order !== undefined) {
    const order = raw.order;
    if (!order || !boundedText(order.status, 40) || typeof order.executedQty !== "string" || typeof order.quoteQty !== "string" ||
        !DECIMAL.test(order.executedQty) || !DECIMAL.test(order.quoteQty)) return null;
    outcome.order = { status: order.status, executedQty: order.executedQty, quoteQty: order.quoteQty };
  }
  return outcome;
}

function publicDecision(raw, analysisId) {
  try {
    if (!raw || raw.recordType !== "decision" || raw.analysisId !== analysisId || !isTime(raw.recordedAt) ||
        (raw.source !== "manual" && raw.source !== "automatic") || raw.symbol !== "BTCUSDT" || raw.venue !== "binance-spot" ||
        !["candidate", "watch", "none"].includes(raw.status) || !boundedText(raw.codeVersion, 100) ||
        raw.model?.name !== "locked-tight-gate" || !boundedText(raw.model?.promptVersion, 120) ||
        !isText(raw.decision?.modelSummary) || !Array.isArray(raw.decision?.reasons) || raw.decision.reasons.length < 1 ||
        raw.decision.reasons.length > 5 || !raw.decision.reasons.every(reason => boundedText(reason?.code, 80) && isText(reason?.message)) ||
        !isTime(raw.market?.asOf) || !dayOrNull(raw.market?.asOfDay) ||
        !(raw.market?.lastClose === null || positive(raw.market?.lastClose)) || !positive(raw.market?.latestPrice)) return null;
    const lockedDecision = assertLockedDecision(raw.lockedDecision);
    const reason = raw.status === "candidate" ? "ok" : raw.status === "watch" ? "warmup" : "flat";
    if (lockedDecision.reason !== reason) return null;
    return {
      analysisId, recordedAt: raw.recordedAt, source: raw.source, symbol: "BTCUSDT", venue: "binance-spot", status: raw.status,
      lockedDecision, summary: raw.decision.modelSummary,
      reasons: raw.decision.reasons.map(reason => ({ code: reason.code, message: reason.message })),
      market: { asOf: raw.market.asOf, asOfDay: raw.market.asOfDay, lastClose: raw.market.lastClose, latestPrice: raw.market.latestPrice },
      codeVersion: raw.codeVersion, modelName: raw.model.name, promptVersion: raw.model.promptVersion,
    };
  } catch (error) {
    if (error?.code === "INVALID_SIGNAL_HISTORY") return null;
    throw error;
  }
}

async function listSpotDecisions(contentStore, root) {
  const paths = [];
  let cursor;
  let truncated = false;
  for (let page = 0; page < 4 && paths.length < 100; page += 1) {
    const listed = await contentStore.listJsonPaths(decisionPrefix(root), { cursor, limit: 50 });
    paths.push(...listed.paths);
    cursor = listed.nextCursor;
    if (!cursor) break;
    if (page === 3) truncated = true;
  }
  const entries = [];
  for (const path of paths.slice(0, 100)) {
    const analysisId = path.split("/").pop()?.replace(/\.json$/, "");
    if (!UUID.test(analysisId || "")) continue;
    let raw;
    try {
      raw = await contentStore.readJson(path, { missing: null });
    } catch (error) {
      reportArchiveRead(error, { analysisId, stage: "decision" });
      continue;
    }
    const entry = publicDecision(raw, analysisId);
    if (!entry) continue;
    let outcome = null;
    try {
      outcome = publicOutcome(await contentStore.readJson(outcomePath(root, analysisId), { missing: null }));
    } catch (error) {
      reportArchiveRead(error, { analysisId, stage: "rebalance" });
    }
    entries.push({ ...entry, outcome });
  }
  entries.sort((left, right) => right.recordedAt - left.recordedAt || left.analysisId.localeCompare(right.analysisId));
  return { entries, truncated: truncated || paths.length > 100 };
}

export async function handleMarketSignalHistory({ route, body, user, config, contentStore, archiveStore = null, now = Date.now() }) {
  if (user.role !== "owner") throw new TradeError(403, "MISSING_PERMISSION", "分析历史仅限站点所有者。");
  const root = signalHistoryRoot(config.privateRoot);
  if (route === "trading/signals/decisions") {
    if (Object.keys(body || {}).length) invalid();
    const store = archiveStore || contentStore;
    if (!store) throw new TradeError(503, "CONTENT_STORE_UNAVAILABLE", "分析历史存储暂不可用。");
    return listSpotDecisions(store, root);
  }
  if (!contentStore) throw new TradeError(503, "CONTENT_STORE_UNAVAILABLE", "分析历史存储暂不可用。");
  if (route === "trading/signals/save") {
    validateResult(body.result);
    const result = { ...body.result };
    delete result.orderPermit;
    const { analysisId, symbol, status, style, opportunity, timing } = result;
    const completedAt = timing.completedAt;
    if ((result.schemaVersion === 4 || result.schemaVersion === 5) && completedAt > now + 30_000) invalid();
    const inverseTime = String(MAX_TIMESTAMP - completedAt).padStart(13, "0");
    // Both objects are immutable. Retrying after a partial write completes the listing entry.
    await contentStore.putJsonOnce(`${root}/records/${analysisId}.json`, result);
    if (result.schemaVersion === 4) await enqueueSignalReviews(contentStore, root, result);
    const spot = result.schemaVersion === 5 ? {
      schemaVersion: 5, venue: result.venue, direction: opportunity.direction,
      targetPos: result.lockedDecision.targetPos, executeWeight: result.lockedDecision.executeWeight,
      gateOn: result.lockedDecision.gateOn, reason: result.lockedDecision.reason, fillAt: result.lockedDecision.fillAt,
      source: "website",
    } : result.schemaVersion === 4 ? { schemaVersion: 4, direction: opportunity.direction } : {};
    await contentStore.putJsonOnce(`${root}/index/${inverseTime}-${analysisId}.json`, {
      analysisId, symbol, status, ...(result.schemaVersion === 5 ? {} : { style }), completedAt, title: opportunity.title, ...spot,
    });
    return { analysisId };
  }
  if (route === "trading/signals/get") {
    const { analysisId } = body;
    if (typeof analysisId !== "string" || !UUID.test(analysisId)) invalid();
    const requestId = randomUUID();
    const readError = (status, code, message) => Object.assign(new TradeError(status, code, message), { requestId });
    let result;
    try {
      result = await contentStore.readJson(`${root}/records/${analysisId}.json`, { missing: null });
    } catch (error) {
      reportArchiveRead(error, { analysisId, requestId, stage: "record" });
      throw readError(503, "SIGNAL_ARCHIVE_UNAVAILABLE", "分析归档暂不可读。");
    }
    if (result === null) {
      reportArchiveRead({ code: "SIGNAL_NOT_FOUND" }, { analysisId, requestId, stage: "record" });
      throw readError(404, "SIGNAL_NOT_FOUND", "分析记录不存在。");
    }
    if (result?.schemaVersion === 5) {
      try { validateSpotResult(result); } catch (error) {
        reportArchiveRead({ code: "SIGNAL_ARCHIVE_INVALID" }, { analysisId, requestId, stage: "record" });
        if (error?.code === "INVALID_SIGNAL_HISTORY") throw readError(502, "SIGNAL_ARCHIVE_INVALID", "分析归档格式无效。");
        throw error;
      }
      if (result.analysisId !== analysisId) {
        reportArchiveRead({ code: "SIGNAL_ARCHIVE_INVALID" }, { analysisId, requestId, stage: "record" });
        throw readError(502, "SIGNAL_ARCHIVE_INVALID", "分析归档格式无效。");
      }
      return { result, requestId };
    }
    if (result?.analysisId !== analysisId || ![1, 4].includes(result.schemaVersion) ||
        (result.schemaVersion === 4 && !isTime(result.timing?.completedAt))) {
      reportArchiveRead({ code: "SIGNAL_ARCHIVE_INVALID" }, { analysisId, requestId, stage: "record" });
      throw readError(502, "SIGNAL_ARCHIVE_INVALID", "分析归档格式无效。");
    }
    if (result.schemaVersion === 1) return { result, requestId };
    try {
      return { result, requestId, reviews: await readReviewWindows(contentStore, root, analysisId, result.timing.completedAt, true) };
    } catch (error) {
      reportArchiveRead(error, { analysisId, requestId, stage: "reviews" });
      return { result, requestId, reviewUnavailable: true };
    }
  }
  if (route === "trading/signals/list") {
    const { cursor } = body;
    if (cursor !== undefined && (typeof cursor !== "string" || !cursor.length || cursor.length > 2048)) invalid();
    const { paths, nextCursor } = await contentStore.listJsonPaths(`${root}/index/`, { cursor, limit: 12 });
    const entries = await Promise.all(paths.map(async path => {
      const entry = await contentStore.readJson(path);
      if (entry.schemaVersion !== 4) return entry;
      try {
        return { ...entry, reviews: await readReviewWindows(contentStore, root, entry.analysisId, entry.completedAt) };
      } catch (error) {
        reportArchiveRead(error, { analysisId: entry.analysisId, stage: "review_index" });
        return entry;
      }
    }));
    return { entries, nextCursor };
  }
  throw new TradeError(404, "NOT_FOUND", "分析历史接口不存在。");
}
