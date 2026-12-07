import { Activity, Clock3, History, LoaderCircle, Sparkles, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type JSX, type KeyboardEvent } from "react";
import type { PrivateAuthSession } from "@/lib/privateAuth";
import { analyzeMarketOpportunity, type MarketSignalResult } from "@/lib/marketSignal";
import { executionNote, saveMarketSignal, viewFromResult } from "@/lib/marketSignalHistory";
import MarketOpportunityResult from "./market-opportunity-result";
import MarketSignalHistory from "./market-signal-history";

const tabs = [
  { id: "analysis", label: "当日权重", icon: Activity },
  { id: "history", label: "决策记录", icon: History },
] as const;

export default function MarketOpportunityPanel({ session, onClose }: { session: PrivateAuthSession; onClose: () => void }): JSX.Element {
  const [busy, setBusy] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [result, setResult] = useState<MarketSignalResult | null>(null);
  const [archiveState, setArchiveState] = useState<"saving" | "saved" | "failed" | null>(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [view, setView] = useState<typeof tabs[number]["id"]>("analysis");
  const tabGroup = useId();
  const archiveId = useRef<string | null>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); }, [session]);
  useEffect(() => {
    if (!busy && !result) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [busy, result]);
  async function archive(next: MarketSignalResult) {
    archiveId.current = next.analysisId;
    setArchiveState("saving");
    try {
      await saveMarketSignal(session, next);
      if (archiveId.current === next.analysisId) setArchiveState("saved");
      setHistoryRevision(value => value + 1);
    } catch {
      if (archiveId.current === next.analysisId) setArchiveState("failed");
    }
  }
  async function analyze() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    archiveId.current = null;
    setArchiveState(null);
    setError(""); setMessage(""); setResult(null); setBusy(true); setStartedAt(Date.now()); setNow(Date.now());
    try {
      const next = await analyzeMarketOpportunity(session, controller.signal);
      if (!controller.signal.aborted) {
        setResult(next);
        setNow(Date.now());
        void archive(next);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "读取失败，请查看函数日志。");
    } finally {
      if (request.current === controller) { request.current = null; setBusy(false); }
    }
  }
  function cancel() {
    const controller = request.current;
    request.current = null; controller?.abort(); setBusy(false); setMessage("已取消等待，可重新读取当日权重。");
  }
  const expired = !!result && now >= result.timing.validUntil;
  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = tabs.findIndex(tab => tab.id === view);
    const next = event.key === "Home" ? tabs[0] : event.key === "End" ? tabs.at(-1) :
      tabs[(index + (event.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    if (next) {
      setView(next.id);
      document.getElementById(`${tabGroup}-${next.id}-tab`)?.focus();
    }
  }

  return <section id="market-opportunity" aria-labelledby="market-opportunity-heading"
    className="mt-7 rounded-2xl border border-slate-700/60 bg-slate-900/70">
    <div className="flex items-start justify-between gap-3 px-3 pb-3 pt-4 sm:px-5 sm:pt-5">
      <div className="min-w-0">
        <h2 id="market-opportunity-heading" className="flex items-center gap-2 text-base font-semibold text-white sm:text-lg">
          <Sparkles className="size-4 shrink-0 text-violet-300" aria-hidden="true" />BTC 现货权重
        </h2>
        <p className="ml-6 mt-1 text-xs leading-6 text-slate-400">锁定规则 Tight AND gate + H1_lo_25。每个 UTC 日约 00:02:30 用前一日收盘做一次无杠杆再平衡。</p>
      </div>
      <button type="button" onClick={onClose} aria-label="关闭现货权重"
        className="shrink-0 rounded-md p-2 text-slate-400 hover:bg-white/5 hover:text-white"><X className="size-4" /></button>
    </div>
    <div className="flex flex-wrap gap-x-1 border-b border-white/10 px-2 sm:gap-x-3 sm:px-5" role="tablist" aria-label="现货权重视图" onKeyDown={navigate}>
      {tabs.map(({ id, label, icon: Icon }) => <button key={id} id={`${tabGroup}-${id}-tab`}
        type="button" role="tab" aria-selected={view === id} aria-controls={`${tabGroup}-${id}`}
        tabIndex={view === id ? 0 : -1} onClick={() => setView(id)}
        className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap border-b-2 border-transparent px-1.5 text-xs font-medium text-slate-400 hover:text-slate-100 focus-visible:outline focus-visible:outline-violet-300 aria-selected:border-violet-300 aria-selected:text-violet-100 sm:px-3 sm:text-sm">
        <Icon className="hidden size-4 sm:block" aria-hidden="true" />{label}
      </button>)}
    </div>
    <div className="p-3 sm:p-5">
      <div id={`${tabGroup}-analysis`} role="tabpanel" aria-labelledby={`${tabGroup}-analysis-tab`} hidden={view !== "analysis"}>
        <div aria-busy={busy} className="space-y-3">
          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-xs text-slate-400">交易对</dt><dd className="mt-1 font-medium text-white">BTCUSDT</dd></div>
            <div><dt className="text-xs text-slate-400">场馆</dt><dd className="mt-1 font-medium text-white">Binance 现货 · binance-spot</dd></div>
            <div><dt className="text-xs text-slate-400">价格</dt><dd className="mt-1 font-medium text-white">只用前一个 UTC 收盘</dd></div>
          </dl>
          <p className="text-xs leading-6 text-slate-500">{executionNote}</p>
          <form className="flex flex-wrap items-center gap-3" onSubmit={event => { event.preventDefault(); void analyze(); }}>
            <button type="submit" disabled={busy} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-violet-300 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-violet-200 disabled:cursor-wait disabled:opacity-60">
              {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Activity className="size-4" />}{busy ? "正在读取…" : "读取当日权重"}
            </button>
            {busy && <button type="button" onClick={cancel} className="min-h-10 rounded-lg border border-white/15 px-3 py-2 text-sm text-slate-300 hover:bg-white/5">取消等待</button>}
          </form>
          {busy && <p role="status" className="flex items-center gap-2 text-sm text-violet-200"><Clock3 className="size-4" />正在读取现货日线并计算锁定规则，已等待 {Math.max(0, Math.floor((now - startedAt) / 1000))} 秒。</p>}
          {message && <p role="status" className="text-sm text-slate-400">{message}</p>}
          {error && <p role="alert" className="break-words border-l-2 border-rose-400/55 pl-3 text-sm leading-6 text-rose-200">{error}</p>}
        </div>
        {result && <div className="mt-4 border-t border-white/10 pt-4">
          <MarketOpportunityResult view={viewFromResult(result, null, expired)} />
          {archiveState === "saving" && <p role="status" className="mt-3 text-xs text-slate-400">正在保存本次决策…</p>}
          {archiveState === "saved" && <p role="status" className="mt-3 text-xs text-emerald-300">已保存到决策记录。若信号函数写归档成功，同一条也会出现在每日决策里。</p>}
          {archiveState === "failed" && <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm text-amber-200">
            <span>本次决策尚未保存到本站。</span><button type="button" className="rounded-md px-2 py-1 underline hover:bg-white/5" onClick={() => void archive(result)}>重试保存</button>
          </div>}
        </div>}
      </div>
      <div id={`${tabGroup}-history`} role="tabpanel" aria-labelledby={`${tabGroup}-history-tab`} hidden={view !== "history"}>
        {view === "history" && <MarketSignalHistory session={session} revision={historyRevision} />}
      </div>
    </div>
  </section>;
}
