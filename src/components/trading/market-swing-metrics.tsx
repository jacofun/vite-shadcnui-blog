import type { SwingDecision } from "../../../functions/private-auth/market-research-contract.js";

const shapes = { pullback: "顺势回调", breakout: "箱体突破" };
const reasons: Record<SwingDecision["reason"], string> = {
  swing_no_pattern: "本根 15 分钟收盘线未形成已训练的波段形态",
  swing_below_threshold: "预期净 R 低于模型门槛",
  swing_invalid_prices: "入场或保护价格未通过步长校验",
  swing_candidate: "波段形态、预期净 R 和计划价位均通过",
};

export default function MarketSwingMetrics({ swing }: { swing: SwingDecision }) {
  const direction = swing.direction === "long" ? "做多" : swing.direction === "short" ? "做空" : "—";
  const values = [
    ["形态 · 方向", swing.type ? `${shapes[swing.type]} · ${direction}` : "无波段形态"],
    ["TCN 预期净 R", swing.expectedNetR === null ? "—" : `${swing.expectedNetR.toFixed(3)} R`],
    ["预期净 R 门槛", `${swing.threshold.toFixed(3)} R`],
    ["模型目标达成概率", swing.targetProbability === null ? "—" : `${(100 * swing.targetProbability).toFixed(1)}%`],
  ];
  return <div className="space-y-2">
    <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
      {values.map(([label, value]) => <div key={label}>
        <dt className="text-xs text-slate-400">{label}</dt>
        <dd className="font-medium text-slate-200 tabular-nums">{value}</dd>
      </div>)}
    </dl>
    <p className="text-xs leading-5 text-slate-400">{reasons[swing.reason]}。</p>
  </div>;
}
