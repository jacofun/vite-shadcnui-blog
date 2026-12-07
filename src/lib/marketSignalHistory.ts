import { validLockedDecision, validResult, type LockedDecision, type MarketSignalResult, type SignalStatus } from "@/lib/marketSignal";
import type { PrivateAuthSession } from "@/lib/privateAuth";
import { TradingApiError, tradingRequest } from "@/lib/trading";

const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max = 1000): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const time = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v > 0 && v <= 9_999_999_999_999;
const decimal = (v: unknown): v is string => typeof v === "string" && /^\d+(\.\d+)?$/.test(v) && v.length <= 40;

export interface SavedSignalSummary {
  analysisId: string;
  symbol: string;
  status: SignalStatus | "expired";
  completedAt: number;
  title: string;
  schemaVersion?: 4 | 5;
  source?: "auto_scan" | "website" | "manual" | "automatic";
  direction?: "long" | "short" | null;
  venue?: "binance-spot";
  targetPos?: number;
  executeWeight?: number;
  gateOn?: boolean;
  reason?: LockedDecision["reason"];
  fillAt?: string | null;
}

export interface LegacySignalArchive {
  kind: "legacy";
  analysisId: string;
  symbol: string;
  title: string;
  summary: string;
  status: string;
  completedAt: number;
  schemaVersion: 1 | 4;
}

export interface SpotRebalanceOrder {
  status: string;
  executedQty: string;
  quoteQty: string;
}

export interface SpotRebalanceOutcome {
  status: "submitted" | "aligned" | "skipped" | "failed";
  code: string;
  executeWeight?: number;
  side?: "BUY" | "SELL";
  amount?: string;
  clientId?: string;
  asOfDay?: string;
  order?: SpotRebalanceOrder;
}

export interface SpotDecisionArchive {
  analysisId: string;
  recordedAt: number;
  source: "manual" | "automatic";
  symbol: "BTCUSDT";
  venue: "binance-spot";
  status: SignalStatus;
  lockedDecision: LockedDecision;
  summary: string;
  reasons: { code: string; message: string }[];
  market: { asOf: number; asOfDay: string | null; lastClose: number | null; latestPrice: number };
  codeVersion: string;
  modelName: string;
  promptVersion: string;
  outcome: SpotRebalanceOutcome | null;
}

export type SignalArchive =
  | { kind: "spot"; result: MarketSignalResult }
  | LegacySignalArchive;

export async function saveMarketSignal(session: PrivateAuthSession, result: MarketSignalResult) {
  const saved = await tradingRequest<{ analysisId: string }>(session, "signals/save", { result }, AbortSignal.timeout(20_000));
  if (saved.analysisId !== result.analysisId) throw new Error("未收到本次分析的保存确认。");
}

function validSummary(value: unknown): value is SavedSignalSummary {
  if (!record(value) || typeof value.analysisId !== "string" || !UUID.test(value.analysisId) || !text(value.symbol, 32) ||
    !text(value.title) || !time(value.completedAt) || !["candidate", "watch", "none", "expired"].includes(String(value.status))) return false;
  return value.schemaVersion === undefined || value.schemaVersion === 4 || value.schemaVersion === 5;
}

export async function listMarketSignals(session: PrivateAuthSession, cursor?: string, signal?: AbortSignal) {
  const page = await tradingRequest<{ entries: unknown; nextCursor: string | null }>(session, "signals/list", cursor ? { cursor } : {}, signal);
  if (!Array.isArray(page.entries) || page.entries.some(entry => !validSummary(entry)) ||
    !(page.nextCursor === null || typeof page.nextCursor === "string")) {
    throw new TradingApiError(502, "SIGNAL_ARCHIVE_INVALID", "分析记录列表格式无效。");
  }
  return { entries: page.entries, nextCursor: page.nextCursor };
}

function legacyArchive(value: unknown, analysisId: string): LegacySignalArchive | null {
  if (!record(value) || (value.schemaVersion !== 1 && value.schemaVersion !== 4) || value.analysisId !== analysisId) return null;
  const opportunity = record(value.opportunity) ? value.opportunity : null;
  const timing = record(value.timing) ? value.timing : null;
  if (!opportunity || !text(opportunity.title) || !text(value.symbol, 32) || !time(timing?.completedAt) ||
    !["candidate", "watch", "none", "expired"].includes(String(value.status))) return null;
  return {
    kind: "legacy", analysisId, symbol: value.symbol, title: opportunity.title,
    summary: text(opportunity.summary) ? opportunity.summary : "", status: String(value.status),
    completedAt: timing.completedAt, schemaVersion: value.schemaVersion,
  };
}

export async function getMarketSignal(session: PrivateAuthSession, analysisId: string, signal?: AbortSignal): Promise<SignalArchive> {
  const primarySignal = AbortSignal.any([AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]);
  const archive = await tradingRequest<{ result: unknown; requestId?: string }>(session, "signals/get", { analysisId }, primarySignal);
  if (validResult(archive.result) && archive.result.analysisId === analysisId) return { kind: "spot", result: archive.result };
  const legacy = legacyArchive(archive.result, analysisId);
  if (legacy) return legacy;
  throw new TradingApiError(502, "SIGNAL_ARCHIVE_INVALID", "分析归档格式无效。", archive.requestId);
}

function validOutcome(value: unknown): value is SpotRebalanceOutcome {
  if (!record(value) || !["submitted", "aligned", "skipped", "failed"].includes(String(value.status)) || !text(value.code, 80)) return false;
  if (value.executeWeight !== undefined && (typeof value.executeWeight !== "number" || !Number.isFinite(value.executeWeight) || value.executeWeight < 0 || value.executeWeight > 1)) return false;
  if (value.side !== undefined && value.side !== "BUY" && value.side !== "SELL") return false;
  if (value.amount !== undefined && !decimal(value.amount)) return false;
  if (value.clientId !== undefined && !text(value.clientId, 40)) return false;
  if (value.asOfDay !== undefined && (typeof value.asOfDay !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.asOfDay))) return false;
  if (value.side === "BUY" && value.amount === undefined) return false;
  if (value.side === "SELL" && value.amount === undefined) return false;
  if (value.order !== undefined) {
    const order = value.order;
    if (!record(order) || !text(order.status, 40) || !decimal(order.executedQty) || !decimal(order.quoteQty)) return false;
  }
  return true;
}

function validDecision(value: unknown): value is SpotDecisionArchive {
  if (!record(value) || typeof value.analysisId !== "string" || !UUID.test(value.analysisId) || !time(value.recordedAt) ||
    (value.source !== "manual" && value.source !== "automatic") || value.symbol !== "BTCUSDT" || value.venue !== "binance-spot" ||
    !["candidate", "watch", "none"].includes(String(value.status)) || !text(value.summary) || !text(value.codeVersion, 100) ||
    value.modelName !== "locked-tight-gate" || !text(value.promptVersion, 120)) return false;
  if (!Array.isArray(value.reasons) || value.reasons.length < 1 || value.reasons.length > 5 ||
    !value.reasons.every(reason => record(reason) && text(reason.code, 80) && text(reason.message))) return false;
  const market = value.market;
  if (!record(market) || !time(market.asOf) || !(market.asOfDay === null || typeof market.asOfDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(market.asOfDay)) ||
    !(market.lastClose === null || typeof market.lastClose === "number" && market.lastClose > 0) ||
    typeof market.latestPrice !== "number" || !(market.latestPrice > 0)) return false;
  if (value.outcome !== null && !validOutcome(value.outcome)) return false;
  return validLockedDecision(value.lockedDecision) && value.lockedDecision.reason ===
    (value.status === "candidate" ? "ok" : value.status === "watch" ? "warmup" : "flat");
}

export async function listSpotDecisions(session: PrivateAuthSession, signal?: AbortSignal) {
  const page = await tradingRequest<{ entries: unknown; truncated?: unknown }>(session, "signals/decisions", {}, signal);
  if (!Array.isArray(page.entries) || page.entries.some(entry => !validDecision(entry)) || typeof page.truncated !== "boolean") {
    throw new TradingApiError(502, "SIGNAL_ARCHIVE_INVALID", "每日决策归档格式无效。");
  }
  return { entries: page.entries, truncated: page.truncated };
}

export function describeMarketSignalReadError(error: unknown) {
  if (error instanceof TradingApiError) {
    const message = error.code === "SIGNAL_NOT_FOUND" ? "未找到这条分析归档。" :
      error.code === "SIGNAL_ARCHIVE_INVALID" || error.code === "INVALID_RESPONSE" ? "这条分析记录的数据不完整或格式无效。" :
      error.status === 401 ? "登录已过期或凭证无效，请重新登录后重试。" :
      error.status === 403 ? "当前会话没有读取该分析记录的权限。" : "分析归档暂不可读，请重试。";
    const code = typeof error.code === "string" && /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/.test(error.code) ? error.code : `HTTP ${error.status}`;
    const id = typeof error.requestId === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(error.requestId) ? ` · 请求编号 ${error.requestId}` : "";
    return `${message}（${code}${id}）`;
  }
  if (error instanceof DOMException && error.name === "TimeoutError") return "读取分析记录超时，请重试。";
  if (error instanceof TypeError) return "读取分析记录时连接中断，请重试。";
  return "分析归档暂不可读，请重试。";
}

export const statusText: Record<SignalStatus | "expired", string> = {
  candidate: "目标权重大于 0",
  watch: "等待完整日线",
  none: "目标权重为 0",
  expired: "决策日已过",
};

export const legacyStatusText: Record<string, string> = {
  candidate: "旧记录 · 候选",
  watch: "旧记录 · 观察",
  none: "旧记录 · 无机会",
  expired: "旧记录 · 已过期",
};

export const formatSignalDate = (time: number) => new Date(time).toLocaleString("zh-CN", { hour12: false });

export const executionNote = "实盘再平衡只由信号函数的每日定时任务提交。需要 SIGNAL_ORDER_EXECUTE 与 SIGNAL_AUTO_ORDER_EXECUTE 同时为 true，并且 SIGNAL_ORDER_MODE=live、BINANCE_BASE_URL=https://api.binance.com。买入使用 quoteOrderQty，卖出使用 quantity。名义额低于交易所最小名义金额时记为已对齐，不发送尘埃单。";

export interface SpotDecisionView {
  status: SignalStatus;
  title: string;
  summary: string;
  reasons: { code: string; message: string }[];
  lockedDecision: LockedDecision;
  latestPrice: number;
  lastClose: number | null;
  asOfDay: string | null;
  recordedAt: number;
  source?: string;
  modelName?: string;
  promptVersion?: string;
  codeVersion?: string;
  analysisId?: string;
  notes?: string[];
  timing?: MarketSignalResult["timing"];
  outcome?: SpotRebalanceOutcome | null;
  expired?: boolean;
}

export function viewFromResult(result: MarketSignalResult, outcome?: SpotRebalanceOutcome | null, expired = false): SpotDecisionView {
  return {
    status: result.status, title: result.opportunity.title, summary: result.opportunity.summary,
    reasons: result.decision.reasons, lockedDecision: result.lockedDecision,
    latestPrice: result.market.latestPrice, lastClose: result.market.lastClose, asOfDay: result.market.asOfDay,
    recordedAt: result.timing.completedAt, modelName: result.model.name, promptVersion: result.model.promptVersion,
    codeVersion: result.codeVersion, analysisId: result.analysisId, notes: result.notes, timing: result.timing, outcome, expired,
  };
}

export const outcomeText: Record<SpotRebalanceOutcome["status"], string> = {
  submitted: "已提交",
  aligned: "已对齐",
  skipped: "已跳过",
  failed: "未完成",
};

export function outcomeAmountLabel(outcome: SpotRebalanceOutcome) {
  if (outcome.side === "BUY") return `买入 · quoteOrderQty ${outcome.amount} USDT`;
  if (outcome.side === "SELL") return `卖出 · quantity ${outcome.amount} BTC`;
  return "";
}
