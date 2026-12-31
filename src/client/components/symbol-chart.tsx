import { useEffect, useId, useRef, useState } from "react";
import type { TerminalChartPoint, TerminalChartRange } from "../../shared/terminal-contracts.js";
import { formatChartPriceInUnit, type QuoteUnit } from "../lib/terminal-layout.js";

interface SymbolChartCanvasProps {
  points: TerminalChartPoint[];
  mode: "line" | "candles";
  positive: boolean;
  currency: string;
  range?: TerminalChartRange;
  previousClose?: number | null;
  quoteUnit?: QuoteUnit;
  btcPriceUsd?: number | null;
}

function formatAxisTime(iso: string, range: TerminalChartRange): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso.slice(5, 10);
  if (range === "1d") return d.toISOString().slice(11, 16);
  if (range === "5d") return `${d.toISOString().slice(5, 10)} ${d.toISOString().slice(11, 13)}h`;
  if (range === "1y") return d.toISOString().slice(0, 7);
  return d.toISOString().slice(5, 10);
}

function formatCompactVolume(vol: number | null): string | null {
  if (vol == null || !Number.isFinite(vol) || vol <= 0) return null;
  if (vol >= 1e9) return `${(vol / 1e9).toFixed(2)}B`;
  if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
  return String(Math.round(vol));
}

export function SymbolChartCanvas({
  points,
  mode,
  positive,
  currency,
  range = "1mo",
  previousClose = null,
  quoteUnit = "usd",
  btcPriceUsd = null,
}: SymbolChartCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 360, h: 120 });
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const gradId = useId().replace(/:/g, "");

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width >= 40 && rect.height >= 40) {
        setSize((prev) =>
          Math.abs(prev.w - rect.width) < 1 && Math.abs(prev.h - rect.height) < 1
            ? prev
            : { w: Math.round(rect.width), h: Math.round(rect.height) },
        );
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (points.length < 2) {
    return (
      <div className="t-sym-chart t-sym-chart--empty" ref={containerRef}>
        <div className="t-sym-chart__empty">Loading chart series…</div>
      </div>
    );
  }

  const width = Math.max(180, size.w);
  const height = Math.max(72, size.h);
  const compactH = height < 96;
  const padLeft = 6;
  const padRight = quoteUnit === "sats" ? 72 : 58;
  const padTop = 7;
  const padBottom = compactH ? 13 : 16;
  const plotW = Math.max(60, width - padLeft - padRight);
  const plotH = Math.max(36, height - padTop - padBottom);
  const volH = compactH ? 0 : Math.min(20, Math.round(plotH * 0.22));
  const pricePlotH = Math.max(28, plotH - (volH > 0 ? Math.round(volH * 0.55) : 0));

  let minVal = Infinity;
  let maxVal = -Infinity;
  let maxVol = 0;
  for (const p of points) {
    const lo = mode === "candles" ? p.low : p.price;
    const hi = mode === "candles" ? p.high : p.price;
    if (lo < minVal) minVal = lo;
    if (hi > maxVal) maxVal = hi;
    if (p.volume != null && p.volume > maxVol) maxVol = p.volume;
  }
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return null;
  const span = maxVal - minVal || Math.max(Math.abs(maxVal) * 0.01, 0.0001);
  const yOf = (v: number) => padTop + ((maxVal - v) / span) * pricePlotH;
  const xOf = (idx: number) => padLeft + (idx / Math.max(1, points.length - 1)) * plotW;

  const linePoints = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.price).toFixed(1)}`).join(" ");
  const baselineY = padTop + pricePlotH;
  const areaPath = `M ${xOf(0).toFixed(1)} ${baselineY.toFixed(1)} L ${points
    .map((p, i) => `${xOf(i).toFixed(1)} ${yOf(p.price).toFixed(1)}`)
    .join(" L ")} L ${xOf(points.length - 1).toFixed(1)} ${baselineY.toFixed(1)} Z`;

  const strokeColor = positive ? "var(--positive, #10B981)" : "var(--negative, #F43F5E)";
  const hovered = hoverIdx != null && points[hoverIdx] ? points[hoverIdx] : null;
  const fmt = (v: number) => formatChartPriceInUnit(v, currency, quoteUnit, btcPriceUsd);
  const candleW = Math.max(2, Math.min(7, (plotW / points.length) * 0.66));
  const barW = Math.max(1.5, Math.min(5, (plotW / points.length) * 0.6));

  const showPrevClose =
    previousClose != null &&
    Number.isFinite(previousClose) &&
    previousClose >= minVal - span * 0.05 &&
    previousClose <= maxVal + span * 0.05;
  const prevCloseY = showPrevClose ? Math.max(padTop, Math.min(baselineY, yOf(previousClose!))) : null;

  const xTickIndices =
    points.length >= 3 ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : [0, points.length - 1];
  const hoverAlignRight = hoverIdx != null && hoverIdx > points.length * 0.55;

  const handlePointer = (clientX: number, rect: DOMRect) => {
    const localX = clientX - rect.left;
    const plotRatio = (localX - padLeft) / Math.max(1, plotW);
    const idx = Math.round(Math.max(0, Math.min(1, plotRatio)) * (points.length - 1));
    setHoverIdx(idx);
  };

  return (
    <div
      ref={containerRef}
      className="t-sym-chart"
      onPointerLeave={() => setHoverIdx(null)}
    >
      {hovered && (
        <div className={`t-sym-chart__tip${hoverAlignRight ? " is-left" : ""}`}>
          <strong>{fmt(hovered.close)}</strong>
          {mode === "candles" ? (
            <span>
              O {fmt(hovered.open)} · H {fmt(hovered.high)} · L {fmt(hovered.low)}
            </span>
          ) : (
            <span>
              H {fmt(hovered.high)} · L {fmt(hovered.low)}
            </span>
          )}
          {formatCompactVolume(hovered.volume) && <span>Vol {formatCompactVolume(hovered.volume)}</span>}
          <span>{hovered.timestamp.slice(0, 16).replace("T", " ")}</span>
        </div>
      )}
      <svg
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        className="t-sym-chart__svg"
        role="img"
        aria-label={`${currency} ${range} price chart`}
        onPointerMove={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerDown={(e) => handlePointer(e.clientX, e.currentTarget.getBoundingClientRect())}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines + crisp Y-axis price labels */}
        {[0, 0.5, 1].map((t) => {
          const val = maxVal - t * span;
          const y = padTop + t * pricePlotH;
          return (
            <g key={t}>
              <line x1={padLeft} y1={y} x2={padLeft + plotW} y2={y} stroke="var(--line-soft)" strokeDasharray="2 3" />
              <text
                x={width - 4}
                y={y + 3}
                textAnchor="end"
                fill="var(--text-muted)"
                fontSize="9"
                fontFamily="var(--font-mono)"
              >
                {fmt(val)}
              </text>
            </g>
          );
        })}

        {/* Previous close reference line */}
        {prevCloseY != null && (
          <line
            x1={padLeft}
            y1={prevCloseY}
            x2={padLeft + plotW}
            y2={prevCloseY}
            stroke="var(--accent)"
            strokeOpacity="0.45"
            strokeWidth="1"
            strokeDasharray="3 3"
          />
        )}

        {/* Volume histogram at bottom of plot */}
        {volH > 0 && maxVol > 0 && points.map((p, i) => {
          if (!p.volume || p.volume <= 0) return null;
          const h = Math.max(1, (p.volume / maxVol) * volH);
          const up = p.close >= p.open;
          return (
            <rect
              key={`v-${p.timestamp}`}
              x={xOf(i) - barW / 2}
              y={padTop + plotH - h}
              width={barW}
              height={h}
              fill={up ? "var(--positive, #10B981)" : "var(--negative, #F43F5E)"}
              fillOpacity="0.18"
            />
          );
        })}

        {/* Main series: Area+Line or OHLC Candles */}
        {mode === "line" ? (
          <>
            <path d={areaPath} fill={`url(#${gradId})`} />
            <polyline fill="none" stroke={strokeColor} strokeWidth="1.6" strokeLinejoin="round" points={linePoints} />
          </>
        ) : (
          points.map((p, i) => {
            const x = xOf(i);
            const up = p.close >= p.open;
            const color = up ? "var(--positive, #10B981)" : "var(--negative, #F43F5E)";
            const yTop = yOf(Math.max(p.open, p.close));
            const yBot = yOf(Math.min(p.open, p.close));
            return (
              <g key={p.timestamp}>
                <line x1={x} y1={yOf(p.high)} x2={x} y2={yOf(p.low)} stroke={color} strokeWidth="1" />
                <rect
                  x={x - candleW / 2}
                  y={yTop}
                  width={candleW}
                  height={Math.max(1.5, yBot - yTop)}
                  fill={color}
                  rx="0.5"
                />
              </g>
            );
          })
        )}

        {/* Crisp X-axis date ticks */}
        {xTickIndices.map((idx, i) => {
          const anchor = i === 0 ? "start" : i === xTickIndices.length - 1 ? "end" : "middle";
          return (
            <text
              key={`x-${idx}`}
              x={xOf(idx)}
              y={height - 3}
              textAnchor={anchor}
              fill="var(--text-muted)"
              fontSize="8.5"
              fontFamily="var(--font-mono)"
            >
              {formatAxisTime(points[idx]!.timestamp, range)}
            </text>
          );
        })}

        {/* Interactive crosshair (mouse + touch) */}
        {hoverIdx != null && hovered && (
          <>
            <line
              x1={xOf(hoverIdx)}
              y1={padTop}
              x2={xOf(hoverIdx)}
              y2={padTop + plotH}
              stroke="var(--accent)"
              strokeWidth="1"
              strokeDasharray="2 2"
            />
            <line
              x1={padLeft}
              y1={yOf(hovered.close)}
              x2={padLeft + plotW}
              y2={yOf(hovered.close)}
              stroke="var(--accent)"
              strokeOpacity="0.3"
              strokeWidth="1"
              strokeDasharray="2 3"
            />
            <circle cx={xOf(hoverIdx)} cy={yOf(hovered.close)} r="3.2" fill="var(--accent)" stroke="var(--background)" strokeWidth="1.2" />
          </>
        )}
      </svg>
    </div>
  );
}
