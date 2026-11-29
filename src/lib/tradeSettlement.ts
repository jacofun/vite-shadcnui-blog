export type TradeSettlement =
  | { state: "pending" }
  | { state: "unverified"; reason: string }
  | { state: "verified"; exitType: "take_profit" | "stop_loss" | "manual_or_external" | "mixed";
      exitTime: number; avgExitPrice: number; avgEntryPrice: number | null; holdingDurationMs: number | null;
      grossRealizedPnlUsdt: number | null; netRealizedPnlUsdt: number | null; netR: number | null;
      commission: { asset: string; amount: number }[]; fundingUsdt: number | null;
      netWithFundingUsdt: number | null; netWithFundingR: number | null;
      mfePriceDistance: number | null; maePriceDistance: number | null };

const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

export function validTradeSettlement(value: unknown): value is TradeSettlement {
  if (!object(value)) return false;
  if (value.state === "pending") return true;
  if (value.state === "unverified") return typeof value.reason === "string" && /^[a-zA-Z_]{1,80}$/.test(value.reason);
  return value.state === "verified" && ["take_profit", "stop_loss", "manual_or_external", "mixed"].some(type => value.exitType === type) &&
    finite(value.avgExitPrice) && value.avgExitPrice > 0 &&
    finite(value.exitTime) && Number.isSafeInteger(value.exitTime) && value.exitTime > 0 && value.exitTime < 8640000000000000 &&
    ["avgEntryPrice", "holdingDurationMs", "grossRealizedPnlUsdt", "netRealizedPnlUsdt", "netR", "fundingUsdt",
      "netWithFundingUsdt", "netWithFundingR", "mfePriceDistance", "maePriceDistance"].every(key => value[key] === null || finite(value[key])) &&
    Array.isArray(value.commission) && value.commission.length <= 12 && value.commission.every(fee =>
      object(fee) && typeof fee.asset === "string" && /^[A-Z0-9]{1,16}$/.test(fee.asset) && finite(fee.amount));
}
