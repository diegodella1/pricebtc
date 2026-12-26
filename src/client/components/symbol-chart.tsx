import { useState } from "react";
import type { TerminalChartPoint } from "../../shared/terminal-contracts.js";

interface SymbolChartCanvasProps {
  points: TerminalChartPoint[];
  mode: "line" | "candles";
  positive: boolean;
  currency: string;
}

export function SymbolChartCanvas({ points, mode, positive, currency }: SymbolChartCanvasProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  if (points.length < 2) {
    return <div className="t-sym-chart__empty">Loading chart series…</div>;
  }

  const width = 420;
  const height = 140;
  const padLeft = 4;
  const padRight = 50;
  const padTop = 8;
  const padBottom = 16;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  let minVal = Infinity;
  let maxVal = -Infinity;
  for (const p of points) {
    const lo = mode === "candles" ? p.low : p.price;
    const hi = mode === "candles" ? p.high : p.price;
    if (lo < minVal) minVal = lo;
    if (hi > maxVal) maxVal = hi;
  }
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return null;
  const span = maxVal - minVal || Math.max(Math.abs(maxVal) * 0.01, 0.0001);
  const yOf = (v: number) => padTop + ((maxVal - v) / span) * plotH;
  const xOf = (idx: number) => padLeft + (idx / Math.max(1, points.length - 1)) * plotW;

  const linePoints = points.map((p, i) => `${xOf(i).toFixed(1)},${yOf(p.price).toFixed(1)}`).join(" ");
  const areaPath = `M ${xOf(0).toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${points
    .map((p, i) => `${xOf(i).toFixed(1)} ${yOf(p.price).toFixed(1)}`)
    .join(" L ")} L ${xOf(points.length - 1).toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

  const strokeColor = positive ? "var(--positive, #10B981)" : "var(--negative, #F43F5E)";
  const hovered = hoverIdx != null && points[hoverIdx] ? points[hoverIdx] : null;
  const fmt = (v: number) => {
    const decimals = v >= 100 ? 2 : v >= 2 ? 2 : 4;
    const prefix = currency === "USD" ? "$" : "";
    return `${prefix}${v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
  };

  const candleW = Math.max(2, Math.min(7, (plotW / points.length) * 0.65));

  return (
    <div
      className="t-sym-chart"
      onMouseLeave={() => setHoverIdx(null)}
    >
      {hovered && (
        <div className="t-sym-chart__tip">
          <strong>{fmt(hovered.close)}</strong>
          <span>{hovered.timestamp.slice(0, 16).replace("T", " ")}</span>
        </div>
      )}
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="t-sym-chart__svg"
        onMouseMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
          const plotRatio = (ratio * width - padLeft) / plotW;
          const idx = Math.round(Math.max(0, Math.min(1, plotRatio)) * (points.length - 1));
          setHoverIdx(idx);
        }}
      >
        {[0, 0.5, 1].map((t) => {
          const val = maxVal - t * span;
          const y = padTop + t * plotH;
          return (
            <g key={t}>
              <line x1={padLeft} y1={y} x2={padLeft + plotW} y2={y} stroke="var(--line-soft)" strokeDasharray="2 3" />
              <text x={width - 2} y={y + 3} textAnchor="end" fill="var(--text-muted)" fontSize="8.5" fontFamily="var(--font-mono)">
                {fmt(val)}
              </text>
            </g>
          );
        })}

        {mode === "line" ? (
          <>
            <path d={areaPath} fill={strokeColor} fillOpacity="0.11" />
            <polyline fill="none" stroke={strokeColor} strokeWidth="1.6" points={linePoints} />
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
                />
              </g>
            );
          })
        )}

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
            <circle cx={xOf(hoverIdx)} cy={yOf(hovered.close)} r="3" fill="var(--accent)" />
          </>
        )}
      </svg>
    </div>
  );
}
