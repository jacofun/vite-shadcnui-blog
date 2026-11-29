import type { TradeSettlement } from "@/lib/tradeSettlement";

const exitLabels = { take_profit: "止盈单成交", stop_loss: "止损单成交", manual_or_external: "手动或外部平仓", mixed: "多种退出成交" };
const reasons: Record<string, string> = {
  ambiguous_exit_fills: "成交中存在无法唯一归属到本方案的数量或方向。",
  entry_fills_unverified: "尚未核实完整开仓成交。",
  exit_fills_unverified: "退出成交数量不足以核实本次平仓。",
  fill_window_unavailable: "成交超出自动对账支持的时间范围。",
  reconciliation_order_unverified: "订单归档、账户或平仓记录未通过核对。",
};
const beijing = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const number = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 6 });
const show = (value: number | null, unit: string) => value === null ? "未核实" : `${number.format(value)} ${unit}`;
function duration(ms: number | null) {
  if (ms === null) return "未核实";
  const minutes = Math.floor(ms / 60000);
  if (minutes === 0) return `${Math.floor(ms / 1000)} 秒`;
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} 小时 ${minutes % 60} 分钟` : `${minutes} 分钟`;
}

export default function TradeSettlementPanel({ settlement }: { settlement: TradeSettlement }) {
  return <section aria-label="平仓归档" className="space-y-2 border-t border-white/10 pt-2 text-xs text-slate-400">
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h5 className="text-sm font-medium text-slate-200">平仓归档</h5>
      <span className={settlement.state === "verified" ? "text-emerald-200" : "text-amber-200"}>
        {settlement.state === "verified" ? "成交已核实" : settlement.state === "pending" ? "待对账" : "成交归属待核实"}
      </span>
      {settlement.state === "verified" && <span>{exitLabels[settlement.exitType]}</span>}
    </div>
    {settlement.state === "pending" && <p>仓位已经关闭，等待核对币安成交明细。</p>}
    {settlement.state === "unverified" && <p>{reasons[settlement.reason] ?? "现有成交证据不足，结果未计入绩效。"} · {settlement.reason}</p>}
    {settlement.state === "verified" && <>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        {[
          ["开仓均价", show(settlement.avgEntryPrice, "USDT")], ["平仓均价", show(settlement.avgExitPrice, "USDT")],
          ["平仓时间", `${beijing.format(settlement.exitTime)}（北京时间）`], ["持仓时长", duration(settlement.holdingDurationMs)],
          ["毛已实现盈亏", show(settlement.grossRealizedPnlUsdt, "USDT")],
          ["手续费", settlement.commission.map(fee => show(fee.amount, fee.asset)).join("、") || "未核实"],
          ["扣手续费盈亏", show(settlement.netRealizedPnlUsdt, "USDT")], ["实际 R（不含资金费）", show(settlement.netR, "R")],
          ["资金费", show(settlement.fundingUsdt, "USDT")], ["含资金费净盈亏", show(settlement.netWithFundingUsdt, "USDT")],
          ["最大有利波动", show(settlement.mfePriceDistance, "USDT")], ["最大不利波动", show(settlement.maePriceDistance, "USDT")],
        ].map(([label, value]) => <div key={label} className="min-w-0">
          <dt>{label}</dt><dd className="mt-0.5 break-words font-medium tabular-nums text-slate-200">{value}</dd>
        </div>)}
      </dl>
      <p>波动按持仓期间的完整 1 分钟标记价计算。</p>
    </>}
  </section>;
}
