import type { Zone } from "../../shared/liquidations.js";
import { useId, useMemo, useState } from "react";

import type { HistoryPoint } from "../../shared/contracts.js";

interface PriceChartProps {
  points: HistoryPoint[];
  zones?: Zone[];
  currency?: string;
  positive?: boolean;
  compact?: boolean;
  showVolume?: boolean;
  loading?: boolean;
  error?: string | null;
}

interface ChartGeometry {
  dots: Array<Zone & { x: number; y: number; intensity: number }>;
  ticks: { y: number; price: number }[];
  samples: { x: number; y: number; point: HistoryPoint }[];
  line: string;
  area: string;
  volumes: Array<{ x: number; height: number; width: number; buyHeight: number; sellHeight: number; label: string }>;
}

const WIDTH = 600;
const HEIGHT = 180;
const PADDING = 8;
const VOLUME_HEIGHT_RATIO = 0.25;

function volumeAmount(value: string | null | undefined): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function getGeometry(points: HistoryPoint[], showVolume: boolean, zones: Zone[]): ChartGeometry | null {
  const validPoints = points.filter(({ price }) => Number.isFinite(Number(price)));
  const values = validPoints.map(({ price }) => Number(price));
  if (values.length < 2) return null;

  let minimum = values[0] ?? 0;
  let maximum = minimum;
  for (const value of values) {
    if (value < minimum) minimum = value;
    if (value > maximum) maximum = value;
  }
  for (const zone of zones) {
    minimum = Math.min(minimum, zone.price);
    maximum = Math.max(maximum, zone.price);
  }
  const spread = maximum - minimum || Math.max(Math.abs(maximum) * 0.01, 1);

  const priceHeight = showVolume ? HEIGHT * (1 - VOLUME_HEIGHT_RATIO) : HEIGHT;
  const usablePriceHeight = priceHeight - PADDING * 2;
  const usableWidth = WIDTH - PADDING * 2;

  const coordinates = values.map((value, index) => {
    const x = PADDING + (index / (values.length - 1)) * usableWidth;
    const y = PADDING + (1 - (value - minimum) / spread) * usablePriceHeight;
    return [x, y] as const;
  });
  const line = coordinates.map(([x, y], index) => `${index === 0 ? "M" : "L"}${x.toFixed(2)},${y.toFixed(2)}`).join(" ");
  const area = `${line} L${(WIDTH - PADDING).toFixed(2)},${priceHeight} L${PADDING},${priceHeight} Z`;

  let volumes: ChartGeometry["volumes"] = [];
  if (showVolume && points.length > 0) {
    const volumeValues = validPoints.map(point => {
      const buy = volumeAmount(point.buyVolume);
      const sell = volumeAmount(point.sellVolume);
      return { buy, sell, total: Math.max(volumeAmount(point.volume), buy + sell) };
    });
    const maxVolume = Math.max(...volumeValues.map(volume => volume.total), Number.EPSILON);
    const volumeTop = priceHeight + PADDING;
    const volumeBottom = HEIGHT - PADDING;
    const usableVolumeHeight = volumeBottom - volumeTop;
    const barWidth = usableWidth / values.length;

    volumes = volumeValues.map((vol, index) => {
      const point = validPoints[index]!;
      const split = point.buyVolume != null && point.sellVolume != null;
      return {
        x: PADDING + (index / values.length) * usableWidth,
        height: (vol.total / maxVolume) * usableVolumeHeight,
        buyHeight: (vol.buy / maxVolume) * usableVolumeHeight,
        sellHeight: (vol.sell / maxVolume) * usableVolumeHeight,
        width: barWidth * 0.8,
        label: `${point.timestamp} · Candle volume: ${point.volume ?? "unavailable"} BTC. ${split ? `Recorded buys: ${point.buyVolume} BTC; recorded sells: ${point.sellVolume} BTC. Split may be partial.` : "Buy/sell split unavailable."}`,
      };
    });
  }

  const timestamps = validPoints.map(point => Date.parse(point.timestamp));
  const peak = Math.max(...zones.map(zone => zone.weight), Number.EPSILON);
  const dots = zones.map(zone => {
    const index = timestamps.findIndex(time => time >= zone.time);
    const x = coordinates[index]?.[0] ?? WIDTH - PADDING;
    const y = PADDING + (maximum - zone.price) / spread * usablePriceHeight;
    return { ...zone, x, y, intensity: Math.sqrt(zone.weight / peak) };
  });
  const ticks = Array.from({ length: 5 }, (_, i) => ({
    y: PADDING + usablePriceHeight * i / 4,
    price: minimum + spread * (1 - i / 4),
  }));
  const samples = coordinates.map(([x, y], i) => ({ x, y, point: validPoints[i] }));
  return { line, area, volumes, dots, ticks, samples };
}

const NO_ZONES: Zone[] = [];

export function PriceChart({ points, currency, zones = NO_ZONES, positive = true, compact = false, showVolume = false, loading = false, error = null }: PriceChartProps) {
  const rawId = useId();
  const gradientId = `chart-${rawId.replaceAll(":", "")}`;
  const geometry = useMemo(() => getGeometry(points, showVolume, zones), [points, showVolume, zones]);

  if (!geometry) {
    if (loading) {
      return (
        <div className={`chart-placeholder${compact ? " chart-placeholder--compact" : ""}`} role="status">
          <span className="chart-placeholder__label">Loading Bitcoin price history…</span>
        </div>
      );
    }
    return (
      <div className={`chart-empty${compact ? " chart-empty--compact" : ""}`} role="status" title={error ?? undefined}>
        HISTORY UNAVAILABLE
      </div>
    );
  }

  return (
    <div className={`price-chart${compact ? " price-chart--compact" : ""}${positive ? " is-positive" : " is-negative"}${showVolume ? " price-chart--with-volume" : ""}`}>
      {currency && <ChartScale geometry={geometry} currency={currency} />}
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} preserveAspectRatio="none" role="img" aria-label="Bitcoin price chart">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="currentColor" stopOpacity="0.28" />
            <stop offset="1" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path className="price-chart__area" d={geometry.area} fill={`url(#${gradientId})`} />
        <path className="price-chart__line" d={geometry.line} vectorEffect="non-scaling-stroke" />
        {showVolume && geometry.volumes.map((vol, index) => (
          <g key={index}>
            <title>{vol.label}</title>
            <rect className="price-chart__volume" x={vol.x} y={HEIGHT - PADDING - vol.height} width={vol.width} height={vol.height} />
            {vol.buyHeight > 0 && <rect className="price-chart__buy-volume" x={vol.x} y={HEIGHT - PADDING - vol.buyHeight} width={vol.width} height={vol.buyHeight} />}
            {vol.sellHeight > 0 && <rect className="price-chart__sell-volume" x={vol.x} y={HEIGHT - PADDING - vol.buyHeight - vol.sellHeight} width={vol.width} height={vol.sellHeight} />}
          </g>
        ))}
      </svg>
    </div>
  );
}


function ChartScale({ geometry, currency }: { geometry: ChartGeometry; currency: string }) {
  const { samples, ticks, dots } = geometry;
  const [cursor, setCursor] = useState<{ index: number; dotIndex?: number }>();
  const last = samples.length - 1;
  const selected = cursor && samples[cursor.index];
  const marker = selected ?? samples[last];
  const days = Date.parse(samples[last].point.timestamp) - Date.parse(samples[0].point.timestamp) > 36 * 3_600_000;
  const dot = cursor?.dotIndex == null ? undefined : dots[cursor.dotIndex];
  const detail = marker.point;
  const left = marker.x / WIDTH * 100;
  const top = marker.y / HEIGHT * 100;
  const label = (price: number) => price.toLocaleString("en-US", {
    notation: price >= 1e7 ? "compact" : "standard", maximumFractionDigits: price >= 1e7 ? 3 : 0,
  });
  function inspect(event: React.PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width * WIDTH;
    const y = event.clientY - bounds.top;
    let closest = event.pointerType === "touch" ? 18 : 10;
    let dotIndex: number | undefined;
    dots.forEach((item, i) => {
      const distance = Math.hypot((item.x - x) / WIDTH * bounds.width, item.y / HEIGHT * bounds.height - y);
      if (distance < closest) {
        closest = distance;
        dotIndex = i;
      }
    });
    const target = dotIndex == null ? x : dots[dotIndex].x;
    const index = Math.round((target - PADDING) / (WIDTH - 2 * PADDING) * last);
    setCursor({ index: Math.min(last, Math.max(0, index)), dotIndex });
  }
  return <div className="chart-scale" role="slider" tabIndex={0} aria-label="Inspect Bitcoin price history"
    aria-valuemin={0} aria-valuemax={last} aria-valuenow={selected ? cursor.index : last}
    aria-valuetext={`${detail.timestamp}, ${detail.price} ${currency}`}
    onPointerDown={inspect} onPointerMove={inspect}
    onPointerLeave={event => { if (event.pointerType === "mouse") setCursor(undefined); }}
    onBlur={() => setCursor(undefined)}
    onKeyDown={event => {
      if (event.key === "Escape") setCursor(undefined);
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const next = (cursor?.index ?? last) + (event.key === "ArrowLeft" ? -1 : 1);
      setCursor({ index: event.key === "Home" ? 0 : event.key === "End" ? last : Math.min(last, Math.max(0, next)) });
    }}>
    {ticks.map(({ y, price }) => <div key={y} className="chart-tick" style={{ top: y / HEIGHT * 100 + "%" }}>
      {Math.abs(y - marker.y) > 10 && <span>{label(price)}</span>}
    </div>)}
    {[0, 1, 2, 3, 4].map(i => {
      const sample = samples[Math.round(i * last / 4)];
      return <div key={i} className={`chart-time${i % 2 ? " chart-time--minor" : ""}`} style={{ left: sample.x / WIDTH * 100 + "%" }}>
        <span>{days ? sample.point.timestamp.slice(5, 10) : sample.point.timestamp.slice(11, 16)}</span>
      </div>;
    })}
    {dots.map((item, i) => {
      const size = 3 + 10 * item.intensity;
      return <i key={i} aria-hidden="true" className={`zone-dot liq-${item.side}${item === dot ? " is-inspected" : ""}`}
        style={{ left: item.x / WIDTH * 100 + "%", top: item.y / HEIGHT * 100 + "%",
          width: size, height: size, opacity: item === dot ? 1 : 0.36 + 0.64 * item.intensity }} />;
    })}
    <div className="chart-guide" style={{ top: top + "%" }}><b>{label(Number(detail.price))}</b></div>
    <i className="chart-dot" style={{ top: top + "%", left: left + "%" }} />
    {selected && <>
      <div className="chart-crosshair" style={{ left: left + "%" }} />
      <div className="chart-readout" style={left > 50 ? { left: 5 } : { right: 5 }}>
        <span>{detail.timestamp.slice(5, 16).replace("T", " ")} UTC</span>
        <strong>{Number(detail.price).toLocaleString("en-US", { maximumFractionDigits: 2 })} {currency}</strong>
        {detail.volume != null && <span>Vol {Number(detail.volume).toFixed(3)} BTC</span>}
        {detail.buyVolume != null && <span className="volume-legend__buy">Buy {Number(detail.buyVolume).toFixed(3)} BTC</span>}
        {detail.sellVolume != null && <span className="volume-legend__sell">Sell {Number(detail.sellVolume).toFixed(3)} BTC</span>}
        {dot && <span className={`liq-${dot.side}`}>{dot.side === "long" ? "Longs" : "Shorts"} ≈ ${label(dot.price)} · {Math.round(100 * dot.intensity ** 2)}% of peak</span>}
      </div>
    </>}
  </div>;
}
