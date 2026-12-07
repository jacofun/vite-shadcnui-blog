import { useEffect, useRef, useState } from "react";
import { describeMarketSignalReadError, formatSignalDate, getMarketSignal, legacyStatusText, listMarketSignals, listSpotDecisions, statusText, viewFromResult, type SavedSignalSummary, type SignalArchive, type SpotDecisionArchive } from "@/lib/marketSignalHistory";
import type { PrivateAuthSession } from "@/lib/privateAuth";
import MarketOpportunityResult from "./market-opportunity-result";
import type { LockedDecision } from "@/lib/marketSignal";

const actionClass = "rounded-lg border border-white/15 px-3 py-2 text-xs text-slate-300 hover:bg-white/5 disabled:opacity-60";
const weightText = (value: number) => new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 }).format(value);

function decisionLine(entry: { status: string; lockedDecision?: LockedDecision; targetPos?: number; executeWeight?: number; reason?: string }) {
  const target = entry.lockedDecision?.targetPos ?? entry.targetPos;
  const execute = entry.lockedDecision?.executeWeight ?? entry.executeWeight;
  const reason = entry.lockedDecision?.reason ?? entry.reason;
  const weights = target !== undefined && execute !== undefined ? ` · 权重 ${weightText(target)} / 实盘 ${weightText(execute)}` : "";
  return `${statusText[entry.status as keyof typeof statusText] ?? entry.status}${reason ? ` · ${reason}` : ""}${weights}`;
}

export default function MarketSignalHistory({ session, revision }: { session: PrivateAuthSession; revision: number }) {
  const [decisions, setDecisions] = useState<SpotDecisionArchive[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [saved, setSaved] = useState<SavedSignalSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [listBusy, setListBusy] = useState(true);
  const [selection, setSelection] = useState<{ id: string; revision: number }>();
  const [detail, setDetail] = useState<SignalArchive | null>(null);
  const [detailError, setDetailError] = useState("");
  const [listError, setListError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const listRequest = useRef<AbortController | null>(null);
  const detailId = selection?.id;
  const selectionRevision = selection?.revision ?? 0;
  const selectedDecision = decisions.find(entry => entry.analysisId === detailId);

  useEffect(() => {
    listRequest.current?.abort();
    const controller = new AbortController();
    listRequest.current = controller;
    setListBusy(true);
    setListError("");
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
    let pending = 2;
    const finish = () => { pending -= 1; if (pending === 0 && !controller.signal.aborted) setListBusy(false); };
    const fail = (message: string) => {
      if (!controller.signal.aborted) setListError(previous => previous ? `${previous} ${message}` : message);
    };
    void listSpotDecisions(session, signal)
      .then(timeline => { if (!controller.signal.aborted) { setDecisions(timeline.entries); setTruncated(timeline.truncated); } })
      .catch(() => fail("每日决策归档暂不可读。"))
      .finally(finish);
    void listMarketSignals(session, undefined, signal)
      .then(page => { if (!controller.signal.aborted) { setSaved(page.entries); setCursor(page.nextCursor); } })
      .catch(() => fail("本站决策记录暂不可读。"))
      .finally(finish);
    return () => { listRequest.current?.abort(); };
  }, [session, revision, refresh]);

  useEffect(() => {
    if (!detailId || selectedDecision) { setDetail(null); setDetailError(""); return; }
    const controller = new AbortController();
    setDetail(null);
    setDetailError("");
    void getMarketSignal(session, detailId, AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]))
      .then(result => { if (!controller.signal.aborted) setDetail(result); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setDetailError(describeMarketSignalReadError(error)); });
    return () => controller.abort();
  }, [session, detailId, selectedDecision, selectionRevision]);

  async function loadMore() {
    if (!cursor || listBusy) return;
    const controller = new AbortController();
    listRequest.current = controller;
    setListBusy(true);
    setListError("");
    try {
      const page = await listMarketSignals(session, cursor, AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]));
      if (!controller.signal.aborted) {
        setSaved(previous => [...previous, ...page.entries.filter(item => !previous.some(existing => existing.analysisId === item.analysisId))]);
        setCursor(page.nextCursor);
      }
    } catch {
      if (!controller.signal.aborted) setListError("加载更多记录失败。");
    } finally {
      if (!controller.signal.aborted) setListBusy(false);
    }
  }

  const decisionIds = new Set(decisions.map(entry => entry.analysisId));
  const siteCopies = saved.filter(entry => entry.schemaVersion === 5 && !decisionIds.has(entry.analysisId));
  const legacy = saved.filter(entry => entry.schemaVersion !== 5);
  const choose = (id: string) => {
    setDetail(null);
    setDetailError("");
    setSelection(previous => ({ id, revision: (previous?.revision ?? 0) + 1 }));
  };

  return <section id="market-signal-history" aria-label="每日决策"
    className={detailId ? "grid gap-5 lg:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]" : "space-y-4"}>
    <div className={detailId ? "min-w-0 space-y-4 lg:border-r lg:border-white/10 lg:pr-4" : "space-y-4"}>
      <div>
        <h3 className="text-base font-semibold text-white">每日决策</h3>
        <p className="mt-1 text-xs leading-6 text-slate-500">来自信号函数写在同一私有归档里的 decisions 与 rebalance.json。旧的合约扫描记录只保留查阅。</p>
      </div>
      {listBusy && <p role="status" className="text-sm text-slate-400">正在加载记录…</p>}
      {listError && <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-amber-200">
        {listError}<button type="button" className={actionClass} onClick={() => setRefresh(value => value + 1)}>重新加载</button>
      </div>}
      {!listBusy && !decisions.length && !siteCopies.length && !legacy.length && !listError && <p className="text-sm text-slate-400">暂无已保存的决策。</p>}
      {truncated && <p className="text-xs leading-6 text-slate-500">决策归档超过本次读取上限，列表可能不完整。</p>}
      <ul className="divide-y divide-white/10">
        {decisions.map(entry => <li key={entry.analysisId}>
          <button type="button" onClick={() => choose(entry.analysisId)} aria-pressed={detailId === entry.analysisId}
            className="flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-md px-2 py-2.5 text-left text-sm hover:bg-white/5 aria-pressed:bg-violet-300/10">
            <span className="min-w-0 break-words text-slate-100">BTCUSDT · {entry.source === "automatic" ? "定时" : "手动"} · {decisionLine(entry)}</span>
            <span className="text-xs text-slate-400">{formatSignalDate(entry.recordedAt)}{entry.outcome ? ` · 调仓 ${entry.outcome.status}` : ""}</span>
          </button>
        </li>)}
      </ul>
      {siteCopies.length > 0 && <div className="space-y-2">
        <h4 className="text-sm font-medium text-slate-200">本站保存的决策</h4>
        <ul className="divide-y divide-white/10">
          {siteCopies.map(entry => <li key={entry.analysisId}>
            <button type="button" onClick={() => choose(entry.analysisId)} aria-pressed={detailId === entry.analysisId}
              className="flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-md px-2 py-2.5 text-left text-sm hover:bg-white/5 aria-pressed:bg-violet-300/10">
              <span className="min-w-0 break-words text-slate-100">{entry.symbol} · {entry.title}</span>
              <span className="text-xs text-slate-400">{formatSignalDate(entry.completedAt)} · {decisionLine(entry)}</span>
            </button>
          </li>)}
        </ul>
      </div>}
      {legacy.length > 0 && <div className="space-y-2">
        <h4 className="text-sm font-medium text-slate-200">旧合约扫描记录</h4>
        <p className="text-xs leading-6 text-slate-500">只读。这些记录来自已停用的合约机会模型，不能再据此开仓、挂止损或止盈。</p>
        <ul className="divide-y divide-white/10">
          {legacy.map(entry => <li key={entry.analysisId}>
            <button type="button" onClick={() => choose(entry.analysisId)} aria-pressed={detailId === entry.analysisId}
              className="flex w-full flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-md px-2 py-2.5 text-left text-sm hover:bg-white/5 aria-pressed:bg-violet-300/10">
              <span className="min-w-0 break-words text-slate-100">{entry.symbol} · {entry.title}</span>
              <span className="text-xs text-slate-400">{formatSignalDate(entry.completedAt)} · {legacyStatusText[entry.status] ?? "旧记录"}{entry.source === "auto_scan" ? " · 自动扫描" : ""}</span>
            </button>
          </li>)}
        </ul>
      </div>}
      {cursor && <button type="button" disabled={listBusy} onClick={() => void loadMore()} className={actionClass}>加载更多旧记录</button>}
    </div>
    {detailId && <div className="order-first min-w-0 space-y-4 lg:order-none">
      <h3 className="scroll-mt-24 text-base font-semibold text-white">决策详情</h3>
      {selectedDecision && <MarketOpportunityResult view={{
        status: selectedDecision.status, title: selectedDecision.summary, summary: selectedDecision.summary,
        reasons: selectedDecision.reasons, lockedDecision: selectedDecision.lockedDecision,
        latestPrice: selectedDecision.market.latestPrice, lastClose: selectedDecision.market.lastClose,
        asOfDay: selectedDecision.market.asOfDay, recordedAt: selectedDecision.recordedAt, source: selectedDecision.source,
        modelName: selectedDecision.modelName, promptVersion: selectedDecision.promptVersion,
        codeVersion: selectedDecision.codeVersion, analysisId: selectedDecision.analysisId, outcome: selectedDecision.outcome,
      }} />}
      {!selectedDecision && !detail && !detailError && <p role="status" className="text-sm text-slate-400">正在读取决策详情…</p>}
      {detailError && <div role="alert" className="flex flex-wrap items-center gap-2 break-words text-sm text-amber-200">
        <span>{detailError}</span>
        <button type="button" className={actionClass} onClick={() => setSelection(previous => previous ? { ...previous, revision: previous.revision + 1 } : previous)}>重新读取</button>
      </div>}
      {detail?.kind === "spot" && <MarketOpportunityResult view={{ ...viewFromResult(detail.result), source: "website" }} />}
      {detail?.kind === "legacy" && <div className="space-y-3 border-t border-white/10 pt-4">
        <p className="text-sm font-medium text-amber-100">只读旧记录</p>
        <p className="text-sm leading-7 text-slate-300">这是已停用的合约机会归档。信号服务已改为 BTCUSDT 现货日频再平衡，这条记录不能再用来开仓、设置止损或止盈。</p>
        <h4 className="text-lg font-semibold text-white">{detail.title}</h4>
        {detail.summary && <p className="text-sm leading-7 text-slate-400">{detail.summary}</p>}
        <p className="text-xs text-slate-500">{detail.symbol} · {legacyStatusText[detail.status] ?? detail.status} · {formatSignalDate(detail.completedAt)} · schema {detail.schemaVersion}</p>
      </div>}
    </div>}
  </section>;
}
