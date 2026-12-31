import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { fetchZones, groupZones, type ZoneSnapshot } from "../../shared/liquidations.js";
import { HISTORY_RANGES, type HistoryRange } from "../../shared/widget-config.js";
import { IS_STATIC_BUILD } from "../lib/api.js";
import { PriceChart, type ChartDisplayMode } from "./price-chart.js";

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

type MarketChartProps = ComponentProps<typeof PriceChart> & {
  range: HistoryRange;
  onRange: (range: HistoryRange) => void;
  wide: boolean;
  onExpand?: () => void;
};

export function MarketChart({ range, onRange, wide, onExpand, ...chart }: MarketChartProps) {
  const [enabled, setEnabled] = useState(true);
  const [chartType, setChartType] = useState<ChartDisplayMode>("line");
  const hasOhlc = chart.points.some((p) => p.open != null && p.high != null && p.low != null);
  const activeChartType: ChartDisplayMode = chartType === "candles" && hasOhlc ? "candles" : "line";
  const visible = enabled && !!chart.showVolume;
  const snapshot = useZones(range, visible);
  const spot = Number(chart.points.at(-1)?.price);
  const hasMultiplePoints = chart.points.length > 1;
  const zones = useMemo(
    () =>
      snapshot && spot > 0 && hasMultiplePoints
        ? snapshot.active.filter(zone => (zone.side === "long" ? zone.price < spot : zone.price > spot))
        : [],
    [snapshot, spot, hasMultiplePoints],
  );
  const clusters = useMemo(() => groupZones(zones, spot), [zones, spot]);
  return <>
    <div className="chart-bar">
      <div className="pill-controls" role="group" aria-label="Chart range">
        {HISTORY_RANGES.map(value => <button key={value} type="button" aria-pressed={range === value}
          onClick={() => onRange(value)}>{value.toUpperCase()}</button>)}
      </div>
      {hasOhlc && (
        <div className="pill-controls pill-controls--chart-mode" role="group" aria-label="Chart display mode">
          <button type="button" aria-pressed={activeChartType === "line"} onClick={() => setChartType("line")}>Line</button>
          <button type="button" aria-pressed={activeChartType === "candles"} onClick={() => setChartType("candles")}>Candles</button>
        </div>
      )}
      <span>{chart.currency} · UTC</span>
      {chart.showVolume && <button type="button" className="zone-switch" aria-pressed={enabled} onClick={() => setEnabled(!enabled)}>
        <i aria-hidden="true" />Longs / Shorts
      </button>}
      {onExpand && <button type="button" className="chart-expand" aria-pressed={wide}
        aria-label={wide ? "Restore chart width" : "Expand chart"} title={wide ? "Restore chart width" : "Expand chart"} onClick={onExpand}>
        <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <path d={wide ? "M2 7h5V2m6 0v5h5M2 13h5v5m6 0v-5h5" : "M2 7V2h5m6 0h5v5M2 13v5h5m6 0h5v-5"} />
        </svg>
      </button>}
    </div>
    {visible && <div className="zone-key">
      <span role="status">{snapshot === null ? "Futures unavailable" :
        !snapshot || chart.loading ? "Loading futures…" : !zones.length ? "No active zones" : "Est. liquidations"}</span>
      {(["short", "long"] as const).map(side => {
        const peak = clusters.find(zone => zone.side === side);
        if (!peak) return null;
        const distance = (peak.price / spot - 1) * 100;
        return <span key={side} className={`liq-${side}`}>
          {side === "short" ? "Shorts ↑" : "Longs ↓"} <b>${Math.round(peak.price).toLocaleString("en-US")}</b> {distance > 0 ? "+" : ""}{distance.toFixed(2)}%
        </span>;
      })}
    </div>}
    <div className={`hero__chart${zones.length ? " has-zones" : ""}`}>
      <PriceChart key={range + chart.currency} {...chart} chartType={activeChartType} zones={zones} />
    </div>
    {visible && snapshot && zones.length > 0 && <div className="liq-summary">
      <details>
        <summary>How to read the map · {new Date(snapshot.latest).toISOString().slice(11, 16)} UTC</summary>
        Each dot marks an estimated liquidation price at the time of an increase in Binance BTCUSDT futures open interest.
        Larger, brighter dots and longer right-edge liquidity bars indicate heavier open-interest clusters.
        Figures show the strongest zone on each side and its distance from spot, treating USDT as USD.
        We assume equal 50× and 100× positions on both sides at candle close, with 0.4% maintenance margin.
        Later futures candles clear touched levels. Actual entries, leverage and exits are unknown.
        These estimates do not predict direction.
      </details>
    </div>}
  </>;
}
