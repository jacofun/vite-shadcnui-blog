export const REVIEW_WINDOWS: readonly [4, 12, 24];
export const UUID: RegExp;
export const SYMBOL: RegExp;
export interface SwingDecision {
  signalTime: number;
  signalPrice: number;
  type: "pullback" | "breakout" | null;
  direction: "long" | "short" | null;
  expectedNetR: number | null;
  targetProbability: number | null;
  threshold: number;
  triggered: boolean;
  reason: "swing_no_pattern" | "swing_below_threshold" | "swing_invalid_prices" | "swing_candidate";
}
export function validSwingDecision(result: unknown): result is SwingDecision;
export function frozenSwingDecision(result: unknown): SwingDecision | undefined;
export function validResearchV4(result: unknown): boolean;
