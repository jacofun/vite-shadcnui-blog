import { useEffect, useRef, useState } from "react";
import type { PrivateAuthSession } from "@/lib/privateAuth";
import { fetchFilteredScanPage, maxSelectedScans, scanTimeRange, type DeterministicScanRecord, type LegacyScanRecord,
  type ScanTimeFilter, type ScanTimeRange } from "@/lib/marketScanner";
import MarketScanExport from "./market-scan-export";
import MarketScanFilter from "./market-scan-filter";
import { MarketSignalArchiveDetail } from "./market-signal-history";
import MarketSwingMetrics from "./market-swing-metrics";

const date = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const candleDate = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const candleClock = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const statuses = { passed: "通过初筛", watch: "待下一根确认", filtered: "已过滤", none: "无触发", error: "扫描失败" };
const trends: Record<string, string> = { up: "上行", down: "下行", flat: "中性" };
const checkLabels: Record<string, string> = {
  close_cross: "收盘穿越关键区", rvol20: "相对成交量 ≥", trend_4h: "4h 趋势一致",
  distance_atr: "距区间边缘 ≤", room_atr: "距下个反向区 ≥", wick_reclaim: "盘中穿越后收回", next_close: "下一根收盘确认",
};
const display = (value: string | number | null) =>
  value === null ? "—" : typeof value === "number" ? number.format(value) : trends[value] ?? value;
const cell = "border-t border-white/10 px-3 py-3 align-top";
const pinned = "sticky border-r border-white/10";
const selectionPin = `${pinned} left-0 z-20 w-16 min-w-16 max-w-16 px-2`;
const analysisPin = `${pinned} left-16 z-10`;
const selectionCell = `border-t border-white/10 py-3 align-top text-xs leading-5 ${selectionPin}`;
const autoCell = `${cell} ${analysisPin} text-xs leading-5`;
const autoContent = "w-28 break-words sm:w-44";
const control = "min-h-9 whitespace-nowrap rounded-md border border-white/15 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/5 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-40";
const columns = ["选入清单", "自动分析", "已收盘 K 线时段", "运行时间", "结果", "所用 K 线收盘价", "量比", "4h 趋势", "评估详情"];
const unavailable = <span className="text-slate-500">无决策日志</span>;
const autoStatuses = { disabled: "未启用", pending: "等待结果", duplicate: "重复信号", daily_limit: "达到当日上限",
  episode: "同轮已分析", reserved_quota: "普通额度用完", busy: "分析服务忙", stale: "信号已过时" };
const opportunityStatuses = { candidate: "候选机会", watch: "继续观察", none: "暂无机会", expired: "已过期" };
const m1Reasons: Record<string, string> = {
  continuation: "顺势延续", reversal: "反转信号", style_setup_missing: "形态条件未满足",
  near_zone: "接近有效区域", no_near_zone: "附近无有效区域",
  rvol_sufficient: "相对成交量达标", rvol_unavailable: "相对成交量缺失", rvol_below_minimum: "相对成交量未达标",
  trends_aligned: "三个周期趋势同向", trends_partially_aligned: "两个周期趋势同向", atr_in_range: "ATR 在阈值内",
  atr_unavailable: "ATR 缺失", atr_out_of_range: "ATR 超出阈值", missing_analysis_frames: "分析周期数据缺失",
};

function ScanTime({ value }: { value: number | null }) {
  return value === null ? <span className="text-slate-400">—</span> :
    <time dateTime={new Date(value).toISOString()}>{date.format(value)}</time>;
}

function CandleWindow({ end, interval }: { end: number; interval: "5m" | "15m" }) {
  const start = end - (interval === "5m" ? 5 : 15) * 60_000;
  const endDisplay = candleClock.format(end) === "00:00" ? candleDate : candleClock;
  return <>
    <time dateTime={new Date(start).toISOString()}>{candleDate.format(start)}</time>
    {"–"}<time dateTime={new Date(end).toISOString()}>{endDisplay.format(end)}</time>
    <span className="ml-1 text-xs text-slate-400">{interval}</span>
  </>;
}

function ScanDetails({ row }: { row: LegacyScanRecord }) {
  if (row.status === "error") return <span className="text-amber-200">
    {row.errorCode === "SCAN_CANDLE_NOT_READY" ? "本次 15m K 线尚未发布" : row.errorCode}
  </span>;
  return <details>
    <summary className="cursor-pointer text-cyan-200">筛选过程</summary>
    <div className="mt-2 space-y-3">
      {row.movement && <div>
        <p className="font-medium text-slate-200">1m 行情 · <ScanTime value={row.movement.closedAt} /></p>
        {row.movement.windows.map(window => <p key={window.minutes} className="mt-1 text-slate-400">
          {window.minutes}m {window.changePct > 0 ? "+" : ""}{display(window.changePct)}%
          {window.thresholdPct !== null && <> · 普通门槛 {display(window.thresholdPct)}%</>}
          {" · 严重门槛 "}{display(window.severeAtPct)}%
          {window.volumeRatio !== null && <> · 量比 {display(window.volumeRatio)}</>}
        </p>)}
      </div>}
      {row.movementErrorCode && <p className="text-amber-200">1m 数据异常 · {row.movementErrorCode}</p>}
      {row.structureErrorCode && <p className="text-amber-200">15m 结构读取失败 · {row.structureErrorCode}</p>}
      {row.rules.map(rule => <div key={rule.kind}>
        <p className="font-medium text-slate-200">
          {rule.kind === "breakout" ? "顺势突破" : "假突破回收"} · {statuses[rule.status]}
          {rule.direction ? (rule.direction === "long" ? " · 多向" : " · 空向") : ""}
        </p>
        {rule.zone && <p className="mt-1 text-slate-400">1h 关键区 {display(rule.zone.lower)}–{display(rule.zone.upper)}</p>}
        <ul className="mt-1 space-y-1 text-slate-400">
          {rule.checks.map(check => <li key={check.code}>
            <span className={check.passed === true ? "text-emerald-300" : check.passed === false ? "text-amber-200" : "text-slate-400"}>
              {check.passed === true ? "通过" : check.passed === false ? "未通过" : "待确认或数据不足"}
            </span>
            {" · "}{checkLabels[check.code] ?? check.code}
            {check.expected !== null && <> {display(check.expected)}{check.code.endsWith("_atr") ? " ATR" : ""}，实测 {display(check.value)}</>}
          </li>)}
        </ul>
      </div>)}
    </div>
  </details>;
}

function DeterministicRow({ row, openAnalysis, selected, selectionFull, toggle }: { row: DeterministicScanRecord;
  openAnalysis: (analysisId: string) => void; selected: boolean; selectionFull: boolean; toggle: (id: string) => void }) {
  const swing = row.swingDecision;
  const label = swing ? (swing.triggered ? "TCN 已通过" : "TCN 未通过") :
    row.status === "no_trigger" ? "M1 未触发" : "M1 已触发";
  const analysisLabel = row.opportunityStatus && (swing && row.opportunityStatus === "watch" ?
    "未提交开仓" : opportunityStatuses[row.opportunityStatus]);
  const noArchiveLabel = row.status === "daily_limit" ? autoStatuses.daily_limit :
    row.status === "triggered" ? "已触发 · 暂无归档" :
    swing?.triggered ? "未进入下单流程" : label;
  const analysisId = row.analysisId;
  const exportId = row.exportAnalysisId;
  const canSelect = exportId && (selected || !selectionFull);
  const pinnedBackground = selected ? "bg-cyan-950" : "bg-slate-900";
  return <tr className={`${canSelect ? "cursor-pointer" : ""} ${selected ? "bg-cyan-950/65" : canSelect ? "hover:bg-white/[0.04]" : ""}`}
    onClick={canSelect ? event => {
      if (event.target instanceof Element && event.target.closest("a, button, summary")) return;
      const text = window.getSelection();
      if (text?.type === "Range" && event.currentTarget.contains(text.anchorNode)) return;
      toggle(exportId);
    } : undefined}>
    <td className={`${selectionCell} ${pinnedBackground}`}>
      {exportId ? <button type="button" className={`rounded px-1 font-medium focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-40
        ${selected ? "text-cyan-100" : "text-cyan-300 hover:underline"}`}
        aria-label={`选择 ${date.format(row.candleClosedAt)} 收盘记录`} aria-pressed={selected} disabled={!canSelect}
        onClick={() => toggle(exportId)}>{selected ? "已选" : "选入"}</button> : unavailable}
    </td>
    <td className={`${autoCell} ${pinnedBackground}`}><div className={autoContent}>
      {analysisId && analysisLabel ? <button type="button" className="text-left font-medium text-cyan-200 underline-offset-2 hover:underline"
        onClick={() => openAnalysis(analysisId)}>{analysisLabel} · 查看分析</button> :
        <span className={row.status === "no_trigger" ? "text-slate-400" : "text-amber-200"}>
          {noArchiveLabel}
        </span>}
      {row.decisionReason && <>
        <p className="mt-1 hidden text-amber-200/90 sm:block">{row.decisionReason}</p>
        <details className="mt-1 text-amber-200/90 sm:hidden">
          <summary className="cursor-pointer">判定原因</summary>
          <p className="mt-1">{row.decisionReason}</p>
        </details>
      </>}
    </div></td>
    <td className={`${cell} whitespace-nowrap`}><CandleWindow end={row.candleClosedAt} interval={row.candleInterval ?? "15m"} /></td>
    <td className={`${cell} whitespace-nowrap`}><ScanTime value={row.scannedAt} /></td>
    <td className={`${cell} whitespace-nowrap ${(swing ? swing.triggered : row.status !== "no_trigger") ? "text-emerald-300" : ""}`}>{label}
      {row.m1 && <span className="ml-1 text-xs text-slate-400">{row.m1.score} 分</span>}
    </td>
    <td className={cell}>{display(row.close ?? null)}</td>
    <td className={cell}>{display(row.rvol20 ?? null)}</td>
    <td className={cell}>{display(row.trend4h ?? null)}</td>
    <td className={`${cell} min-w-36 text-xs leading-5`}>
      {swing ? <details>
        <summary className="cursor-pointer text-cyan-200">TCN 评估</summary>
        <div className="mt-2 min-w-48"><MarketSwingMetrics swing={swing} /></div>
      </details> : row.m1 ? <details>
        <summary className="cursor-pointer text-cyan-200">M1 评估</summary>
        <ul className="mt-1 space-y-1 text-slate-400">
          {row.m1.reasons.map(reason => <li key={reason}>{m1Reasons[reason] ?? reason}</li>)}
        </ul>
      </details> : "—"}
    </td>
  </tr>;
}

function ScanHistoryPages({ session, range, selected, toggleSelection }: { session: PrivateAuthSession; range: ScanTimeRange;
  selected: string[]; toggleSelection: (id: string) => void }) {
  const [pages, setPages] = useState<Awaited<ReturnType<typeof fetchFilteredScanPage>>[]>([]);
  const [index, setIndex] = useState(0);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [analysis, setAnalysis] = useState<{ analysisId: string; scanId: string } | null>(null);
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!analysis) return;
    detail.current?.scrollIntoView({ block: "start" });
    detail.current?.focus({ preventScroll: true });
  }, [analysis]);
  const current = pages[index];
  const cursor = index === 0 ? range.before : pages[index - 1]?.next ?? null;
  useEffect(() => {
    if (current || cursor === null) return;
    const controller = new AbortController();
    fetchFilteredScanPage(session, range, cursor, controller.signal).then(page => {
      if (controller.signal.aborted) return;
      if (index > 0 && page.records.length === 0) {
        setPages(existing => existing.map((item, i) => i === index - 1 ? { ...item, next: null } : item));
        setIndex(index - 1);
      } else {
        setPages(existing => [...existing.slice(0, index), page]);
      }
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "扫描记录读取失败。");
    });
    return () => controller.abort();
  }, [session, range, cursor, current, index, retry]);
  const displayIndex = Math.min(index, pages.length - 1);
  const page = pages[displayIndex];
  const pending = !current && !error;
  const hasMore = Boolean(pages.at(-1)?.next);
  const lastLink = pages.length - (hasMore ? 0 : 1);
  const firstLink = Math.max(0, Math.min(displayIndex - 1, lastLink - 2));
  const pageLinks = Array.from({ length: Math.max(0, Math.min(3, lastLink - firstLink + 1)) }, (_, i) => firstLink + i);
  function go(nextIndex: number) {
    setError("");
    setAnalysis(null);
    setIndex(nextIndex);
    setRetry(value => value + 1);
  }
  function pagination(position: "top" | "bottom") {
    if (!page?.records.length) return null;
    const top = position === "top";
    return <nav aria-label={top ? "扫描记录上方分页" : "扫描记录下方分页"}
      className={`mt-4 flex flex-wrap items-center gap-2 ${top ? "justify-start" : "justify-between"}`}>
      <p aria-live={top ? "polite" : undefined} className={`text-xs text-slate-400 ${top ? "order-1" : ""}`}>
        第 {displayIndex + 1} 页{!hasMore && ` / 共 ${pages.length} 页`} · 本页 {page.records.length} 条
      </p>
      <div className={`flex flex-wrap items-center gap-1 sm:gap-2 ${top ? "" : "ml-auto"}`}>
        <button type="button" className={control} disabled={displayIndex === 0} onClick={() => go(displayIndex - 1)}>上一页</button>
        {firstLink > 0 && <>
          <button type="button" className={control} aria-label="第 1 页" onClick={() => go(0)}>1</button>
          {firstLink > 1 && <span aria-hidden="true" className="px-1 text-slate-400">…</span>}
        </>}
        {pageLinks.map(i => <button key={i} type="button" aria-label={`第 ${i + 1} 页`}
          aria-current={i === displayIndex ? "page" : undefined}
          className={`${control} aria-[current=page]:border-cyan-400/50 aria-[current=page]:bg-cyan-400/10 aria-[current=page]:text-cyan-100`}
          disabled={pending && i === index} onClick={() => go(i)}>{i + 1}</button>)}
        <button type="button" className={control} disabled={displayIndex >= lastLink || pending}
          onClick={() => go(displayIndex + 1)}>下一页</button>
      </div>
    </nav>;
  }

  return <div aria-busy={pending}>
    {pending && <p role="status" className="mt-4 text-sm text-slate-300">正在读取第 {index + 1} 页…</p>}
    {error && <div className="mt-4 flex flex-wrap items-center gap-2">
      <p role="alert" className="text-sm text-amber-200">{error}</p>
      <button type="button" className={control} onClick={() => go(index)}>重试第 {index + 1} 页</button>
    </div>}
    {page && <>
      {pagination("top")}
      {page.records.length === 0 ? <p className="mt-4 text-sm text-slate-300">所选时段暂无扫描记录。</p> :
        <div className="mt-2 min-w-0 overflow-x-auto rounded-lg border border-white/10" tabIndex={0} role="region" aria-label="可横向滚动的扫描表格">
          <table className="w-full min-w-[59rem] text-left text-sm text-slate-300" aria-label="BTCUSDT 扫描结果和筛选过程">
            <thead className="bg-slate-900/70 text-xs text-slate-400"><tr>
              {columns.map((label, i) => <th key={label} scope="col"
                className={`whitespace-nowrap py-2 font-medium ${i === 0 ? `${selectionPin} bg-slate-900` :
                  i === 1 ? `${analysisPin} bg-slate-900 px-3` : "px-3"}`}>{label}</th>)}
            </tr></thead>
            <tbody>{page.records.map(row => row.kind === "deterministic" ?
              <DeterministicRow key={row.id} row={row} openAnalysis={analysisId => setAnalysis({ analysisId, scanId: row.id })}
                selected={!!row.exportAnalysisId && selected.includes(row.exportAnalysisId)} selectionFull={selected.length >= maxSelectedScans}
                toggle={toggleSelection} /> :
              <tr key={row.id}>
              <td className={`${selectionCell} bg-slate-900`}>{unavailable}</td>
              <td className={`${autoCell} bg-slate-900`}><div className={autoContent}>
                {!row.autoAnalysis ? (row.status === "error" ? "扫描失败" : "—") : row.autoAnalysis.status === "completed" ?
                  <button type="button" className="text-cyan-200 underline-offset-2 hover:underline" onClick={() => {
                    if (row.autoAnalysis?.status === "completed") setAnalysis({ analysisId: row.autoAnalysis.analysisId, scanId: row.id });
                  }}>查看分析</button> : row.autoAnalysis.status === "failed" ?
                    <details className="text-amber-200">
                      <summary className="cursor-pointer">分析失败</summary>
                      <div>{row.autoAnalysis.stage} · {row.autoAnalysis.errorCode}</div>
                      <div className="font-mono whitespace-normal break-all">请求编号 {row.id}</div>
                    </details> : autoStatuses[row.autoAnalysis.status]}
              </div></td>
              <td className={`${cell} whitespace-nowrap`}>
                {row.candleClosedAt === null
                  ? <><ScanTime value={row.movement?.closedAt ?? null} />{row.movement && <span className="ml-1 text-xs text-slate-400">1m 收盘</span>}</>
                  : <CandleWindow end={row.candleClosedAt} interval="15m" />}
              </td>
              <td className={`${cell} whitespace-nowrap`}><ScanTime value={row.scannedAt} /></td>
              <td className={`${cell} whitespace-nowrap ${row.status === "passed" ? "text-emerald-300" : ""}`}>
                {row.trigger?.kind === "movement" ? row.trigger.severe ? "严重异动" : "普通异动" :
                  row.trigger?.kind === "structure" ? "结构事件" : statuses[row.status]}
              </td>
              <td className={cell}>{row.status === "error" ? "—" : display(row.close)}</td>
              <td className={cell}>{row.status === "error" ? "—" : display(row.rvol20)}</td>
              <td className={cell}>{row.status === "error" || row.trend4h === null ? "—" : trends[row.trend4h]}</td>
              <td className={`${cell} min-w-36 text-xs leading-5`}><ScanDetails row={row} /></td>
            </tr>)}</tbody>
          </table>
        </div>}
      {pagination("bottom")}
    </>}
    {analysis && <div ref={detail} tabIndex={-1} aria-label="所选扫描的分析详情" role="region"
      className="mt-5 scroll-mt-24 space-y-4 border-t border-white/10 pt-4">
      <button type="button" onClick={() => setAnalysis(null)} className="text-sm text-slate-300 underline-offset-2 hover:underline">收起分析</button>
      <MarketSignalArchiveDetail key={analysis.analysisId} {...analysis} session={session} />
    </div>}
  </div>;
}

export default function MarketScannerTable({ session }: { session: PrivateAuthSession }) {
  const [query, setQuery] = useState<{ filter: ScanTimeFilter; range: ScanTimeRange; revision: number }>(() => {
    const filter = { kind: "recent" } as const;
    return { filter, range: scanTimeRange(filter, Date.now()), revision: 0 };
  });
  const [filterError, setFilterError] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  function apply(filter: ScanTimeFilter) {
    try {
      const range = scanTimeRange(filter, Date.now());
      setQuery(previous => ({ filter, range, revision: previous.revision + 1 }));
      setFilterError("");
    } catch (error) {
      setFilterError(error instanceof Error ? error.message : "无法应用此筛选时段。");
    }
  }
  function toggleSelection(id: string) {
    setSelected(ids => ids.includes(id) ? ids.filter(value => value !== id) :
      ids.length < maxSelectedScans ? [...ids, id] : ids);
  }
  return <section className="mt-7 min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5" aria-label="自动扫描记录">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-xl font-semibold text-white">自动扫描记录</h2>
      <button type="button" className={control} onClick={() => apply(query.filter)}>刷新记录</button>
    </div>
    <MarketScanFilter selected={query.filter} apply={apply} />
    {filterError && <p role="alert" className="mt-2 text-xs text-amber-200">{filterError}</p>}
    <p className="mt-3 text-xs text-slate-400">BTCUSDT · {date.format(query.range.from)} 至 {date.format(query.range.to)}</p>
    <MarketScanExport session={session} selected={selected} clear={() => setSelected([])} />
    <ScanHistoryPages key={query.revision} session={session} range={query.range} selected={selected} toggleSelection={toggleSelection} />
  </section>;
}
