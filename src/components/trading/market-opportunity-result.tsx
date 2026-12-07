import type { JSX } from "react";
import type { LockedDecision } from "@/lib/marketSignal";
import { executionNote, formatSignalDate, outcomeAmountLabel, outcomeText, statusText, type SpotDecisionView, type SpotRebalanceOutcome } from "@/lib/marketSignalHistory";
import { formatPrice } from "@/lib/trading";

const reasonText: Record<LockedDecision["reason"], string> = {
  ok: "紧门控打开",
  flat: "紧门控关闭或趋势分数为 0",
  warmup: "预热：完整 UTC 日或 1 分钟波动不足，目标为 0",
};
const sourceText: Record<string, string> = { manual: "手动读取", automatic: "定时任务", website: "本站保存" };
const outcomeCodeText: Record<string, string> = {
  SUBMITTED: "已提交市价单",
  EXISTING_ORDER: "已找回同一决策日的委托",
  ALREADY_REBALANCED: "该决策日已经调过仓",
  WITHIN_MIN_NOTIONAL: "差额低于最小名义金额，记为已对齐",
  ORDER_ACCOUNT_BUSY: "账户有锁定余额或未完成委托，已跳过",
  NO_EQUITY: "账户没有可用权益",
  warmup: "预热中，未下单",
  candle_not_ready: "最新 UTC 日线尚未收盘，未下单",
};

const weightText = (value: number) => new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 4 }).format(value);
const percentText = (value: number) => `${new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 }).format(value * 100)}%`;
const signText = (value: number | null) => value === null ? "—" : value > 0 ? "+1" : value < 0 ? "−1" : "0";
const volText = (value: number | null) => value === null ? "不可用" : percentText(value);

function Fact({ label, value }: { label: string; value: string }): JSX.Element {
  return <div className="min-w-0"><dt className="text-xs text-slate-400">{label}</dt>
    <dd className="mt-1 break-words text-sm font-semibold tabular-nums text-slate-100">{value}</dd></div>;
}

function SpotRebalanceNote({ outcome }: { outcome?: SpotRebalanceOutcome | null }): JSX.Element | null {
  if (outcome === undefined) return null;
  if (outcome === null) return <p className="text-xs leading-6 text-slate-400">这次决策没有调仓回执。未开启执行时，定时任务不会写入 rebalance.json。{executionNote}</p>;
  const filled = outcome.order;
  return <div className="space-y-2 border-t border-white/10 pt-3 text-sm">
    <h4 className="font-medium text-slate-100">现货调仓 · {outcomeText[outcome.status]}</h4>
    <p className="leading-6 text-slate-300">{outcomeCodeText[outcome.code] ?? outcome.code}{outcome.side ? ` · ${outcomeAmountLabel(outcome)}` : ""}</p>
    <dl className="grid grid-cols-2 gap-3 text-xs text-slate-400 sm:grid-cols-4">
      <Fact label="状态码" value={outcome.code} />
      {outcome.executeWeight !== undefined && <Fact label="执行权重" value={weightText(outcome.executeWeight)} />}
      {outcome.asOfDay && <Fact label="决策日" value={outcome.asOfDay} />}
      {filled && <Fact label="成交数量 / 成交额" value={`${filled.executedQty} BTC · ${filled.quoteQty} USDT`} />}
    </dl>
    {filled && <p className="text-xs text-slate-500">交易所状态 {filled.status}{outcome.clientId ? ` · 客户订单号 ${outcome.clientId}` : ""}</p>}
  </div>;
}

export default function MarketOpportunityResult({ view }: { view: SpotDecisionView }): JSX.Element {
  const { lockedDecision: decision } = view;
  const holding = decision.reason === "ok" ? "持有 BTC 现货" : decision.reason === "warmup" ? "等待数据，目标为空仓" : "空仓，持有 USDT";
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <span role="status" className={`rounded-md px-2 py-1 text-xs font-medium ${view.expired ? "bg-amber-300/10 text-amber-200" : "bg-violet-300/10 text-violet-200"}`}>{view.expired ? statusText.expired : statusText[view.status]}</span>
        <span className="text-xs font-medium text-slate-400">BTCUSDT · 币安现货</span>
        {view.source && <span className="text-xs text-slate-500">{sourceText[view.source] ?? view.source}</span>}
      </div>
      <p className="text-xs text-slate-400">{formatSignalDate(view.recordedAt)}{view.timing ? ` · ${(view.timing.totalMs / 1000).toFixed(1)} 秒` : ""}</p>
    </div>
    <div>
      <h3 className="text-lg font-semibold text-white">{view.title}</h3>
      <p className="mt-1 text-sm text-slate-300">{holding}</p>
    </div>
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-y border-white/10 py-3 sm:grid-cols-4">
      <Fact label="信号权重 targetPos" value={weightText(decision.targetPos)} />
      <Fact label="实盘权重 executeWeight" value={`${weightText(decision.executeWeight)} · ${percentText(decision.executeWeight)}`} />
      <Fact label="紧门控 gateOn" value={decision.gateOn ? "开" : "关"} />
      <Fact label="第一道死区后 h1Pos" value={weightText(decision.h1Pos)} />
      <Fact label="波动预测 volf" value={volText(decision.volf)} />
      <Fact label="动量符号 14 / 30 / 60" value={`${signText(decision.moms.d14)} / ${signText(decision.moms.d30)} / ${signText(decision.moms.d60)}`} />
      <Fact label="原因" value={reasonText[decision.reason]} />
      <Fact label="计划调仓 fillAt" value={decision.fillAt ? formatSignalDate(Date.parse(decision.fillAt)) : "—"} />
      <Fact label="补跑 catchUp" value={decision.catchUp ? "已晚于计划时刻 10 分钟以上" : "否"} />
      <Fact label="现货最新价" value={formatPrice(view.latestPrice)} />
      <Fact label="前一 UTC 收盘" value={formatPrice(view.lastClose)} />
      <Fact label="收盘日 asOfDay" value={view.asOfDay ?? decision.asOfDay ?? "—"} />
    </dl>
    {decision.targetPos > 1 && <p className="text-xs leading-6 text-slate-400">信号公式里的权重可以超过 1。现货账户不能持有超过全部权益的 BTC，所以下单权重另有 1.0 上限。</p>}
    <div className="space-y-2 text-sm leading-7 text-slate-300">
      {view.reasons.map(reason => <p key={reason.code}><span className="mr-2 font-mono text-xs text-slate-500">{reason.code}</span>{reason.message}</p>)}
      {view.summary !== view.reasons[0]?.message && <p className="whitespace-pre-wrap break-words text-slate-400">{view.summary}</p>}
    </div>
    {view.expired && <p className="text-sm leading-6 text-amber-200">这一决策日的计划调仓时刻已过。下一次权重仍只看新的 UTC 收盘。</p>}
    {view.notes && view.notes.length > 0 && <ul className="list-disc space-y-1 pl-4 text-xs leading-6 text-slate-500">{view.notes.map(note => <li key={note}>{note}</li>)}</ul>}
    <SpotRebalanceNote outcome={view.outcome} />
    <details className="border-t border-white/10 pt-3 text-xs text-slate-400"><summary className="cursor-pointer">规则与调用 · {view.modelName ?? "locked-tight-gate"}</summary>
      <dl className="mt-3 grid gap-2 break-all leading-6 sm:grid-cols-2">
        <div><dt>规则版本</dt><dd>{view.promptVersion ?? "tight-and-gate-h1-lo-25"}</dd></div>
        <div><dt>价格参考</dt><dd>spotLast · 现货最新价</dd></div>
        <div><dt>场馆</dt><dd>binance-spot</dd></div>
        {decision.ret60 !== null && <div><dt>60 日对数收益</dt><dd>{decision.ret60.toFixed(4)}</dd></div>}
        <div><dt>前收高于 MA200</dt><dd>{decision.aboveMa200 ? "是" : "否"}</dd></div>
        <div><dt>趋势分数 s</dt><dd>{decision.s === null ? "—" : decision.s.toFixed(4)}</dd></div>
        {view.analysisId && <div><dt>分析编号</dt><dd>{view.analysisId}</dd></div>}
        {view.codeVersion && <div><dt>代码版本</dt><dd>{view.codeVersion}</dd></div>}
        {view.timing && <div><dt>耗时</dt><dd>请求 {formatSignalDate(view.timing.requestedAt)} · 完成 {formatSignalDate(view.timing.completedAt)} · {view.timing.totalMs} ms</dd></div>}
      </dl>
      <p className="mt-3 leading-6">每日一次、无杠杆。00:01 UTC 只用前一日收盘之前已经可知的价格特征决定权重，定时器约在 00:02:30 UTC 触发。不使用 15 分钟 TCN、M1/M2、百炼或合约止盈止损。</p>
    </details>
  </div>;
}
