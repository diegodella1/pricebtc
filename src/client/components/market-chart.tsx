import { useEffect, useState, type ComponentProps } from "react";
import { fetchZones, groupZones, type ZoneSnapshot } from "../../shared/liquidations.js";
import type { HistoryRange } from "../../shared/widget-config.js";
import { IS_STATIC_BUILD } from "../lib/api.js";
import { PriceChart } from "./price-chart.js";

async function loadZones(range: HistoryRange, signal: AbortSignal): Promise<ZoneSnapshot> {
  if (IS_STATIC_BUILD) return fetchZones(range, signal);
  const response = await fetch("/api/liquidation-zones?range=" + range, { signal });
  if (!response.ok) throw new Error("Futures unavailable");
  return response.json();
}

function useZones(range: HistoryRange, enabled: boolean) {
  const [result, setResult] = useState<{ range: HistoryRange; data: ZoneSnapshot | null }>();
  useEffect(() => {
    setResult(undefined);
    if (!enabled) return;
    const controller = new AbortController();
    const refresh = async () => {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]);
      const data = await loadZones(range, signal).catch(() => null);
      if (!controller.signal.aborted) setResult({ range, data });
    };
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [range, enabled]);
  return enabled && result?.range === range ? result.data : undefined;
}

export function MarketChart({ range, ...chart }: ComponentProps<typeof PriceChart> & { range: HistoryRange }) {
  const [enabled, setEnabled] = useState(false);
  const visible = enabled && !!chart.showVolume;
  const snapshot = useZones(range, visible);
  const spot = Number(chart.points.at(-1)?.price);
  const zones = snapshot && spot > 0 && chart.points.length > 1 ? groupZones(snapshot.active, spot) : [];
  return <>
    {chart.showVolume && <div className="liq-toolbar">
      <button type="button" aria-pressed={enabled} onClick={() => setEnabled(!enabled)}>
        Longs / Shorts
      </button>
      {visible && <span role="status">{snapshot === null ? "Futures unavailable" :
        !snapshot ? "Loading futures…" : !zones.length ? "No active zones" : "Estimated liquidation zones"}</span>}
    </div>}
    <div className={`hero__chart${zones.length ? " has-zones" : ""}`}>
      <PriceChart key={range + chart.currency} {...chart} zones={zones} />
    </div>
    {visible && snapshot && zones.length > 0 && <div className="liq-summary">
      {(["short", "long"] as const).map(side => {
        const peak = zones.find(zone => zone.side === side);
        if (!peak) return null;
        const distance = (peak.price / spot - 1) * 100;
        return <span key={side} className={`liq-${side}`}>
          {side === "short" ? "Shorts ↑" : "Longs ↓"} ≈ ${Math.round(peak.price).toLocaleString("en-US")} ({distance > 0 ? "+" : ""}{distance.toFixed(2)}%)
        </span>;
      })}
      <details>
        <summary>How to read the map · {new Date(snapshot.latest).toISOString().slice(11, 16)} UTC</summary>
        Brighter bands show larger increases in Binance BTCUSDT futures open interest grouped by price.
        Figures show the strongest zone on each side and its distance from spot, treating USDT as USD.
        We assume equal 50× and 100× positions on both sides at candle close, with 0.4% maintenance margin.
        Later futures candles clear touched levels. Actual entries, leverage and exits are unknown.
        These estimates do not predict direction.
      </details>
    </div>}
  </>;
}
