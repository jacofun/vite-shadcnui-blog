import { ArrowLeft, ArrowRight, BookOpenText, Download, Filter, LoaderCircle, Plus, RefreshCw, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState, type JSX } from "react";
import { Helmet } from "react-helmet-async";
import { Link, useSearchParams } from "react-router-dom";
import BinanceTradePicker from "@/components/trading/BinanceTradePicker";
import MarketOpportunityPanel from "@/components/trading/MarketOpportunityPanel";
import MarketSignalHistory from "@/components/trading/market-signal-history";

import PrivateResourceAccessState from "@/components/resources/PrivateResourceAccessState";
import { usePrivateResourceSession } from "@/hooks/usePrivateResourceSession";
import { formatPrice, listTrades, type Trade, type TradeStatus } from "@/lib/trading";
import { syncBinanceRecords } from "@/lib/binanceSync";
import { calculateTradingStatistics } from "@/lib/tradingStatistics";

const statusLabels: Record<TradeStatus, string> = {
  incomplete: "待补全", draft: "草稿", planned: "待入场", open: "持仓中", closed: "已平仓", skipped: "未成交",
};
function Journal({ session }: { session: NonNullable<ReturnType<typeof usePrivateResourceSession>["session"]> }): JSX.Element {
  const [params, setParams] = useSearchParams();
  const requestedView = params.get("view");
  const view = requestedView === "binance" ? "binance" : requestedView === "decisions" || requestedView === "scans" ? "decisions" : "journal";
  const [syncing, setSyncing] = useState(false);
  const [signalOpen, setSignalOpen] = useState(false);
  const [syncMessage, setSyncMessage] = useState("");
  const [syncError, setSyncError] = useState("");
  async function syncRecords() {
    if (syncing) return;
    setSyncing(true);
    setSyncMessage("");
    setSyncError("");
    try {
      const result = await syncBinanceRecords(session);
      setSyncMessage(`同步完成，新增成交 ${result.newRecords.trades} 条、资金流水 ${result.newRecords.income} 条，已保存至私有存储。`);
      setRefresh(v => v + 1);
    } catch (failure) {
      setSyncError(failure instanceof Error ? failure.message : "同步失败");
    } finally {
      setSyncing(false);
    }
  }
  const [entries, setEntries] = useState<Trade[]>([]);
  const [filter, setFilter] = useState<"all" | TradeStatus>("all");
  const [search, setSearch] = useState("");
  const [currency, setCurrency] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    listTrades(session, controller.signal)
      .then((result) => { setEntries(result.entries); setError(""); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "读取失败"); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [session, refresh]);
  const filtered = useMemo(() => entries.filter((entry) =>
    (filter === "all" || entry.status === filter) &&
    [entry.plan.symbol, entry.plan.name, entry.plan.strategy, ...(entry.notes ?? []).map(n => n.summary)].some((v) => v.toLowerCase().includes(search.toLowerCase().trim())),
  ), [entries, filter, search]);
  const currencies = useMemo(() => [...new Set(entries
    .filter(e => e.status === "closed" && e.plan.recordType === "live")
    .map(e => e.plan.currency).filter(Boolean))].sort(), [entries]);
  const activeCurrency = currencies.includes(currency) ? currency : currencies[0] ?? "";
  const stats = useMemo(() => calculateTradingStatistics(entries, activeCurrency), [entries, activeCurrency]);
  const percent = (value: number | null) => value === null ? "—" : `${(value * 100).toFixed(2)}%`;
  const signed = (value: number) => `${value > 0 ? "+" : ""}${formatPrice(value)}`;
  return (
    <main className="min-h-[calc(100svh-var(--site-header-height))] bg-[#070a12] px-5 py-10 text-slate-100 sm:px-8 sm:py-16">
      <Helmet><title>交易日志 · 私人资源</title><meta name="robots" content="noindex,nofollow" /></Helmet>
      <div className="mx-auto max-w-6xl">
        <Link className="inline-flex items-center gap-2 text-sm text-slate-400 hover:text-cyan-200" to="/resources"><ArrowLeft className="size-4" />返回私人资源</Link>
        <header className="mt-9 flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.2em] text-cyan-300">PRIVATE / TRADING JOURNAL</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-white sm:text-5xl">交易日志</h1>
            <p className="mt-4 text-sm leading-7 text-slate-400">只回答三个问题，忠实记录自己的判断与实际执行；成交数据独立保存，用于胜率和收益统计。</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" aria-expanded={signalOpen} aria-controls="market-opportunity" onClick={() => setSignalOpen(value => !value)}
              className="inline-flex items-center gap-2 rounded-xl border border-violet-300/25 bg-violet-300/10 px-4 py-3 text-sm font-semibold text-violet-200 transition hover:bg-violet-300/20"><Sparkles className="size-4" />读取现货权重</button>
            <button type="button" disabled={syncing} onClick={() => void syncRecords()}
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-300/25 bg-emerald-300/10 px-4 py-3 text-sm font-semibold text-emerald-200 transition hover:bg-emerald-300/20 disabled:cursor-wait disabled:opacity-60">
              {syncing ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}
              {syncing ? "正在同步币安记录…" : "同步币安记录"}
            </button>
            <Link className="inline-flex items-center gap-2 rounded-xl bg-cyan-300 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-cyan-200" to="/resources/trading/new"><Plus className="size-4" />新建交易</Link>
          </div>
        </header>
        <div className="mt-5 space-y-2 text-xs leading-6">
          <p className="text-slate-500">同步后切换到“币安实盘”，勾选成交组成一笔交易，再补充计划与复盘。</p>
          {syncing && <p role="status" className="text-emerald-200">正在读取并保存记录，请保持页面打开。</p>}
          {syncMessage && <p role="status" className="text-emerald-200">{syncMessage}</p>}
          {syncError && <p role="alert" className="rounded-xl border border-rose-400/25 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{syncError}</p>}
        </div>
        {signalOpen && <MarketOpportunityPanel session={session} onClose={() => setSignalOpen(false)} />}
        <div className="mt-7 inline-flex flex-wrap gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1" role="tablist" aria-label="交易数据视图">
          {([{ value: "journal", label: "交易日志" }, { value: "binance", label: "币安实盘 · 勾选成交" }, { value: "decisions", label: "每日决策" }] as const)
            .map(item => <button key={item.value} role="tab" aria-selected={view === item.value}
            className={`rounded-lg px-4 py-2.5 text-sm transition ${view === item.value ? "bg-cyan-300/15 text-cyan-200" : "text-slate-400 hover:text-white"}`}
            onClick={() => setParams(item.value === "journal" ? {} : { view: item.value })}>{item.label}</button>)}
        </div>
        {view === "decisions" && <div className="mt-7 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5"><MarketSignalHistory session={session} revision={0} /></div>}
        {view === "binance" && !loading && <BinanceTradePicker session={session} entries={entries} refresh={refresh} initialTarget={params.get("target") || undefined}
          onImported={trade => {
            setEntries(previous => [trade, ...previous.filter(t => t.id !== trade.id)]);
            setFilter("all");
            setSearch("");
            setParams({});
          }} />}
        {view === "binance" && loading && <p className="mt-8 text-sm text-slate-400">正在读取日志关联…</p>}
        {view === "journal" && <>
        <section className="mt-9 space-y-4" aria-label="交易表现统计">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h2 className="text-xl font-semibold">交易表现</h2>
              <p className="mt-2 text-xs leading-6 text-slate-400">只统计手续费已知、全部平仓的实盘交易；不同结算币种不合并。</p></div>
            {currencies.length > 0 && <label className="flex items-center gap-2 text-xs text-slate-300">
              结算币种
              <select aria-label="统计结算币种" className="rounded-lg border border-white/15 bg-slate-950 px-3 py-2 text-white"
                value={activeCurrency} onChange={event => setCurrency(event.target.value)}>
                {currencies.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: "有效样本", value: String(stats.samples), hint: `已平仓 ${stats.closed} 笔，排除 ${stats.excluded} 笔` },
              { label: "胜率", value: percent(stats.winRate), hint: `${stats.wins} 盈 / ${stats.losses} 亏 / ${stats.flat} 平` },
              { label: "累计净盈亏", value: stats.samples ? `${signed(stats.totalPnl)} ${activeCurrency}` : "—", hint: "成交盈亏扣除已记录手续费" },
              { label: "名义成交额收益率", value: percent(stats.turnoverReturn), hint: "累计净盈亏 ÷ 累计开仓名义金额" },
              { label: "平均盈利", value: stats.averageWin === null ? "—" : `${formatPrice(stats.averageWin)} ${activeCurrency}`, hint: `${stats.wins} 笔盈利交易` },
              { label: "平均亏损", value: stats.averageLoss === null ? "—" : `${formatPrice(stats.averageLoss)} ${activeCurrency}`, hint: `${stats.losses} 笔亏损交易的绝对金额` },
              { label: "平均盈亏比", value: stats.payoffRatio === null ? "—" : stats.payoffRatio.toFixed(2), hint: "平均盈利 ÷ 平均亏损" },
              { label: "平均已实现 R", value: stats.meanR === null ? "—" : `${stats.meanR >= 0 ? "+" : ""}${stats.meanR.toFixed(2)}R`, hint: `${stats.rSamples} 笔具备初始风险金额` },
            ].map(item => <div key={item.label} className="rounded-2xl border border-white/10 bg-white/[0.035] p-5">
              <p className="text-xs text-slate-400">{item.label}</p>
              <p className="mt-3 break-words text-2xl font-semibold tabular-nums">{item.value}</p>
              <p className="mt-2 text-xs leading-5 text-slate-500">{item.hint}</p>
            </div>)}
          </div>
          <p className="text-xs leading-6 text-slate-500">
            名义成交额收益率不是保证金收益率或账户收益率，未考虑杠杆、合约乘数及跨币种折算；仅用于价格和数量口径一致的交易。
            手续费未知、待补全、未平仓和模拟交易均不进入上述业绩样本，不能将未知费用视为零。
          </p>
        </section>
        <section className="mt-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-semibold">交易记录</h2>
            <button aria-label="刷新交易记录" className="rounded-lg border border-white/10 p-2 text-slate-400 hover:text-white" onClick={() => { setLoading(true); setRefresh((v) => v + 1); }}><RefreshCw className="size-4" /></button>
          </div>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row">
            <input aria-label="搜索标的或策略" className="w-full flex-1 rounded-xl border border-white/10 bg-white/[0.035] px-4 py-3 text-sm outline-none focus:border-cyan-300/40" placeholder="搜索标的、名称或策略…" value={search} onChange={(event) => setSearch(event.target.value)} />
            <label className="flex items-center gap-2 rounded-xl border border-white/10 px-3 text-sm text-slate-300"><Filter className="size-4" />
              <select aria-label="按状态筛选" className="bg-transparent py-3 outline-none" value={filter} onChange={(event) => setFilter(event.target.value as typeof filter)}>
                <option className="bg-slate-900" value="all">全部状态</option>
                {Object.entries(statusLabels).map(([value, label]) => <option className="bg-slate-900" key={value} value={value}>{label}</option>)}
              </select>
            </label>
          </div>
          {error && <p role="alert" className="mt-5 rounded-xl border border-rose-400/25 bg-rose-400/[0.06] p-4 text-sm text-rose-200">{error}</p>}
          {loading && <p className="mt-8 text-sm text-slate-400">正在读取交易记录…</p>}
          {!loading && !error && filtered.length === 0 && <div className="mt-5 rounded-2xl border border-dashed border-white/15 px-6 py-14 text-center">
            <BookOpenText className="mx-auto size-8 text-slate-500" /><p className="mt-4 text-sm text-slate-300">{entries.length ? "没有符合条件的记录" : "还没有交易记录"}</p>
            <p className="mt-2 text-xs text-slate-500">从三个问题开始，保存当时真实的判断和成交事实。</p>
          </div>}
          <div className="mt-5 space-y-3">
            {!loading && filtered.map((trade) => <Link key={trade.id} to={`/resources/trading/${trade.id}`} className="group flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.035] p-5 transition hover:border-cyan-300/30">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-3"><h3 className="text-lg font-semibold">{trade.plan.symbol || "未填写标的"}</h3>
                  <span className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-slate-400">{statusLabels[trade.status]}</span>
                  {trade.review && <span className="text-xs text-emerald-300">已复盘</span>}
                </div>
                <p className="mt-2 text-sm text-slate-400">{[trade.plan.name, trade.plan.strategy, trade.plan.direction === "long" ? "做多" : "做空"].filter(Boolean).join(" · ")}</p>
                {(trade.notes ?? []).length > 0 && <p className="mt-2 line-clamp-2 text-sm leading-6 text-slate-300">{trade.notes?.at(-1)?.summary}</p>}
                {trade.metrics.feesComplete === false && <p className="mt-1 text-xs text-amber-200">部分手续费待核实</p>}
                <p className="mt-2 text-xs text-slate-500">{new Date(trade.updatedAt).toLocaleString("zh-CN")}</p>
              </div>
              <div className="flex shrink-0 items-center gap-4">
                <div className="text-right">
                  <p className="text-sm font-semibold tabular-nums">{trade.metrics.realizedR === null ? "—" : `${trade.metrics.realizedR >= 0 ? "+" : ""}${formatPrice(trade.metrics.realizedR)}R`}</p>
                  <p className="mt-1 text-xs text-slate-500">已实现 R</p>
                </div>
                <ArrowRight className="size-4 text-slate-500 transition group-hover:translate-x-1 group-hover:text-cyan-300" />
              </div>
            </Link>)}
          </div>
        </section>
        </>}
      </div>
    </main>
  );
}
export default function TradingJournal(): JSX.Element {
  const access = usePrivateResourceSession();
  if (access.status !== "ready") return <PrivateResourceAccessState error={access.error} status={access.status} />;
  if (access.session?.user.role !== "owner") return <PrivateResourceAccessState error={null} status="forbidden" />;
  return <Journal session={access.session} />;
}
