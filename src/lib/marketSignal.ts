import type { PrivateAuthSession } from "@/lib/privateAuth";
import { getTradingFunctionTicket } from "@/lib/binanceSync";

export const SPOT_SYMBOL = "BTCUSDT";
export type SignalStatus = "candidate" | "watch" | "none";
export type LockedReason = "ok" | "flat" | "warmup";
export interface LockedMoms { d14: number | null; d30: number | null; d60: number | null }
export interface LockedDecision {
  targetPos: number;
  executeWeight: number;
  gateOn: boolean;
  h1Pos: number;
  s: number | null;
  volf: number | null;
  moms: LockedMoms;
  ret60: number | null;
  aboveMa200: boolean;
  asOfDay: string | null;
  fillAt: string | null;
  reason: LockedReason;
  catchUp: boolean;
}
export interface MarketSignalResult {
  requestId: string;
  analysisId: string;
  codeVersion: string;
  schemaVersion: 5;
  symbol: typeof SPOT_SYMBOL;
  venue: "binance-spot";
  status: SignalStatus;
  lockedDecision: LockedDecision;
  decision: {
    modelStatus: SignalStatus;
    modelDirection: "long" | null;
    modelSummary: string;
    reasons: { code: string; message: string }[];
  };
  opportunity: {
    direction: "long" | null;
    status: SignalStatus;
    title: string;
    summary: string;
    entry: null;
    stopLoss: null;
    targets: [];
    triggerConditions: string[];
    invalidationConditions: string[];
    evidence: { metric: string; reason: string }[];
    counterarguments: string[];
    rewardRisk: [];
    triggerVerified: false;
    priceReference: "spotLast";
    expiredReasons: string[];
  };
  market: {
    asOf: number;
    asOfDay: string | null;
    lastClose: number | null;
    latestPrice: number;
    source: "rest";
  };
  timing: { requestedAt: number; completedAt: number; totalMs: number; validUntil: number };
  model: { name: "locked-tight-gate"; promptVersion: string; inputTokens: null; outputTokens: null };
  notes: string[];
}

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FILL_AT = /^\d{4}-\d{2}-\d{2}T00:01:00\.000Z$/;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max = 1000): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const time = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 9_999_999_999_999;
const price = (v: unknown): v is number => finite(v) && v > 0;
const day = (v: unknown): v is string | null => v === null || typeof v === "string" && DAY.test(v);
const sign = (v: unknown): v is number | null => v === null || v === -1 || v === 0 || v === 1;
const texts = (v: unknown, max = 20): v is string[] => Array.isArray(v) && v.length <= max && v.every(item => text(item));
const weight = (targetPos: number) => targetPos > 0 ? Math.min(targetPos, 1) : 0;

export function validLockedDecision(value: unknown): value is LockedDecision {
  if (!record(value) || !finite(value.targetPos) || value.targetPos < 0 || !finite(value.executeWeight) ||
    Math.abs(value.executeWeight - weight(value.targetPos)) > 1e-8 || typeof value.gateOn !== "boolean" ||
    !finite(value.h1Pos) || value.h1Pos < 0 || !(value.s === null || finite(value.s) && value.s >= 0) ||
    !(value.volf === null || finite(value.volf) && value.volf >= 0) || !record(value.moms) ||
    !sign(value.moms.d14) || !sign(value.moms.d30) || !sign(value.moms.d60) ||
    !(value.ret60 === null || finite(value.ret60)) || typeof value.aboveMa200 !== "boolean" ||
    !day(value.asOfDay) || !(value.fillAt === null || typeof value.fillAt === "string" && FILL_AT.test(value.fillAt)) ||
    !["ok", "flat", "warmup"].includes(String(value.reason)) || typeof value.catchUp !== "boolean") return false;
  if (value.reason === "warmup") {
    return value.targetPos === 0 && value.gateOn === false && value.s === null && value.volf === null &&
      value.ret60 === null && value.aboveMa200 === false && value.catchUp === false &&
      value.moms.d14 === null && value.moms.d30 === null && value.moms.d60 === null;
  }
  if (value.reason === "ok") return value.targetPos > 0 && value.gateOn === true;
  return value.reason === "flat" && value.targetPos === 0;
}

export function validResult(value: unknown): value is MarketSignalResult {
  if (!record(value) || value.schemaVersion !== 5 || !text(value.requestId, 100) || typeof value.analysisId !== "string" ||
    !UUID.test(value.analysisId) || !text(value.codeVersion, 100) || value.symbol !== SPOT_SYMBOL || value.venue !== "binance-spot" ||
    !["candidate", "watch", "none"].includes(String(value.status)) || "style" in value || "orderPermit" in value ||
    !validLockedDecision(value.lockedDecision)) return false;
  const { opportunity: p, market, timing, model, decision, lockedDecision } = value;
  const status = value.status;
  if (!record(decision) || decision.modelStatus !== status || !text(decision.modelSummary) ||
    !texts(value.notes, 8) || !Array.isArray(decision.reasons) || decision.reasons.length < 1 || decision.reasons.length > 5 ||
    !decision.reasons.every(reason => record(reason) && text(reason.code, 80) && text(reason.message))) return false;
  if (!record(p) || p.status !== status || !text(p.title) || !text(p.summary) || p.triggerVerified !== false ||
    p.priceReference !== "spotLast" || p.entry !== null || p.stopLoss !== null ||
    !Array.isArray(p.targets) || p.targets.length !== 0 || !Array.isArray(p.rewardRisk) || p.rewardRisk.length !== 0 ||
    !texts(p.triggerConditions) || !texts(p.invalidationConditions) || !texts(p.counterarguments) || !texts(p.expiredReasons) ||
    !Array.isArray(p.evidence) || p.evidence.length > 8 || !p.evidence.every(item => record(item) && text(item.metric, 80) && text(item.reason))) return false;
  const direction = lockedDecision.reason === "ok" ? "long" : null;
  if (p.direction !== direction || decision.modelDirection !== direction) return false;
  if (status === "candidate" && lockedDecision.reason !== "ok") return false;
  if (status === "watch" && lockedDecision.reason !== "warmup") return false;
  if (status === "none" && lockedDecision.reason !== "flat") return false;
  return record(market) && !("chart" in market) && !("latestQuote" in market) && time(market.asOf) && day(market.asOfDay) &&
    (market.lastClose === null || price(market.lastClose)) && price(market.latestPrice) && market.source === "rest" &&
    record(timing) && time(timing.requestedAt) && time(timing.completedAt) && timing.completedAt >= timing.requestedAt &&
    finite(timing.totalMs) && timing.totalMs >= 0 && finite(timing.validUntil) &&
    record(model) && model.name === "locked-tight-gate" && text(model.promptVersion, 120) &&
    model.inputTokens === null && model.outputTokens === null;
}

export async function analyzeMarketOpportunity(session: PrivateAuthSession, signal?: AbortSignal): Promise<MarketSignalResult> {
  const ticket = await getTradingFunctionTicket(session, signal);
  const url = new URL("/trade/api/signal/analyze", ticket.url.origin);
  let response: Response;
  try {
    response = await fetch(url.href, {
      method: "POST", credentials: "omit", cache: "no-store", redirect: "error",
      headers: { "X-JWT-Token": `Bearer ${ticket.token}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ symbol: SPOT_SYMBOL }),
      signal: AbortSignal.any([AbortSignal.timeout(115_000), ...(signal ? [signal] : [])]),
    });
  } catch {
    if (signal?.aborted) throw new DOMException("分析已取消", "AbortError");
    throw new Error("分析连接中断或超时，请检查交易信号函数及 CDN 回源超时设置。本次没有自动重试。");
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const body = record(payload) ? payload : {};
    const error = record(body.error) ? body.error : body;
    const message = error.message ?? body.Message;
    const code = error.code ?? body.Code;
    const requestId = body.requestId ?? body.RequestId;
    throw new Error(`${text(message) ? message : "分析请求失败"}${text(code) ? `（${code}）` : `（HTTP ${response.status}）`}${text(requestId) ? `；请求编号：${requestId}` : ""}`);
  }
  if (!record(payload)) throw new Error("交易信号响应无法读取为分析 JSON，请检查 CDN 路由及函数日志。");
  if (!validResult(payload)) {
    const requestId = text(payload.requestId) ? `，请求编号 ${payload.requestId}` : "";
    throw new Error(`交易信号响应已返回，但未通过网页的分析结果校验。请核对返回结构与网页版本${requestId}。`);
  }
  return payload;
}
