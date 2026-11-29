import { useState } from "react";
import { oldestScanTime, parseBeijingScanTime, type ScanTimeFilter } from "@/lib/marketScanner";

const presets = [
  { kind: "recent", label: "最近 24 小时" },
  { kind: "today", label: "今天" },
  { kind: "yesterday", label: "昨天" },
] as const;
const control = "rounded-md border px-3 py-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-cyan-300";
const active = "border-cyan-400/40 bg-cyan-400/10 text-cyan-100";
const inactive = "border-white/15 text-slate-300 hover:bg-white/5";
const field = "w-full min-w-0 rounded-md border border-white/15 bg-slate-950 px-3 py-2 text-sm text-slate-200 [color-scheme:dark]";
const beijingOffset = 8 * 60 * 60_000;
const inputTime = (time: number) => new Date(time + beijingOffset).toISOString().slice(0, 16);

export default function MarketScanFilter({ selected, apply }: { selected: ScanTimeFilter; apply: (filter: ScanTimeFilter) => void }) {
  const [custom, setCustom] = useState(false);
  const [error, setError] = useState("");
  const now = Date.now();
  return <div className="mt-4 space-y-3 border-y border-white/10 py-3">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span className="text-xs text-slate-400">扫描运行时间（北京时间）</span>
      <div role="group" aria-label="扫描时间筛选" className="flex flex-wrap gap-2">
        {presets.map(({ kind, label }) => <button key={kind} type="button"
          aria-pressed={selected.kind === kind} className={`${control} ${selected.kind === kind ? active : inactive}`}
          onClick={() => { setCustom(false); setError(""); apply({ kind }); }}>{label}</button>)}
        <button type="button" aria-expanded={custom} aria-controls="scan-custom-time"
          className={`${control} ${selected.kind === "custom" || custom ? active : inactive}`}
          onClick={() => { setCustom(value => !value); setError(""); }}>自定义</button>
      </div>
    </div>
    {custom && <form id="scan-custom-time" className="space-y-2" onSubmit={event => {
      event.preventDefault();
      const data = new FormData(event.currentTarget);
      const from = parseBeijingScanTime(String(data.get("scanFrom") ?? ""));
      const end = parseBeijingScanTime(String(data.get("scanTo") ?? ""));
      const current = Date.now();
      if (!Number.isFinite(from) || !Number.isFinite(end) || from < oldestScanTime(current) || from > end || end > current) {
        setError("请选择最近 30 天内的起止时间，结束时间须不早于开始时间。");
        return;
      }
      // Include scans that ran within the selected end minute.
      apply({ kind: "custom", from, to: end + 59_999 });
      setError("");
    }}>
      <div className="grid min-w-0 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <label className="min-w-0 space-y-1 text-xs text-slate-400">筛选开始时间
          <input required className={field} type="datetime-local" name="scanFrom" min={inputTime(oldestScanTime(now))}
            max={inputTime(now)} defaultValue={selected.kind === "custom" ? inputTime(selected.from) : undefined} />
        </label>
        <label className="min-w-0 space-y-1 text-xs text-slate-400">筛选结束时间
          <input required className={field} type="datetime-local" name="scanTo" min={inputTime(oldestScanTime(now))}
            max={inputTime(now)} defaultValue={selected.kind === "custom" ? inputTime(selected.to) : undefined} />
        </label>
        <button type="submit" className={`${control} ${active} justify-self-start`}>应用筛选</button>
      </div>
      {error && <p role="alert" className="text-xs text-amber-200">{error}</p>}
    </form>}
  </div>;
}
