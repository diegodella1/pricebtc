import sharp from "sharp";
import type { HistoryPoint, PricePayload } from "../shared/contracts.js";
import { escapeHtml } from "./seo.js";

interface OgImageOptions {
  price: PricePayload | null;
  currency?: string;
  history?: HistoryPoint[];
}

function buildSparklinePaths(points: HistoryPoint[], x: number, y: number, w: number, h: number): { line: string; area: string } | null {
  const values = points.map((p) => Number(p.price)).filter(Number.isFinite);
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = max - min || Math.max(Math.abs(max) * 0.01, 1);
  const coords = values.map((val, idx) => {
    const px = x + (idx / (values.length - 1)) * w;
    const py = y + (1 - (val - min) / spread) * h;
    return [px, py] as const;
  });
  const line = coords.map(([px, py], i) => `${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
  const area = `${line} L${(x + w).toFixed(1)},${(y + h).toFixed(1)} L${x.toFixed(1)},${(y + h).toFixed(1)} Z`;
  return { line, area };
}

export async function generateOgImage({ price, currency = "USD", history = [] }: OgImageOptions): Promise<Buffer> {
  const width = 1200;
  const height = 630;
  const bgColor = "#08090D";
  const surfaceColor = "#0D1017";
  const textColor = "#F4F6FB";
  const mutedColor = "#8B93A7";
  const accentColor = "#F7931A";

  if (!price) {
    return generatePlaceholderImage(width, height, bgColor);
  }

  const priceValue = Number(price.price).toLocaleString("en-US", {
    style: "currency",
    currency: currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  const isPositive = price.change24h >= 0;
  const change24h = isPositive ? `+${price.change24h.toFixed(2)}%` : `${price.change24h.toFixed(2)}%`;
  const changeColor = isPositive ? "#10B981" : "#F43F5E";
  const sourceLabel = price.method === "vwap" && !price.degraded
    ? "Coinbase + Binance Index"
    : "Coinbase Exchange";
  const spark = buildSparklinePaths(history, 670, 175, 450, 260);

  const svg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="glow" cx="25%" cy="0%" r="75%">
          <stop offset="0%" stop-color="${accentColor}" stop-opacity="0.18"/>
          <stop offset="100%" stop-color="${bgColor}" stop-opacity="0"/>
        </radialGradient>
        <linearGradient id="sparkFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${changeColor}" stop-opacity="0.32"/>
          <stop offset="100%" stop-color="${changeColor}" stop-opacity="0"/>
        </linearGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="${bgColor}"/>
      <rect width="${width}" height="${height}" fill="url(#glow)"/>
      <rect x="44" y="44" width="${width - 88}" height="${height - 88}" rx="20" fill="${surfaceColor}" stroke="rgba(244,246,251,0.12)" stroke-width="1.5"/>

      <!-- Brand -->
      <circle cx="96" cy="108" r="14" fill="${accentColor}"/>
      <text x="96" y="115" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="700" fill="${bgColor}" text-anchor="middle">₿</text>
      <text x="122" y="116" font-family="monospace" font-size="22" font-weight="700" fill="${textColor}" letter-spacing="3">
        PRICEB.TC
      </text>

      <!-- Live Badge -->
      <rect x="980" y="90" width="136" height="36" rx="18" fill="rgba(16,185,129,0.12)" stroke="rgba(16,185,129,0.35)" stroke-width="1"/>
      <circle cx="1004" cy="108" r="5" fill="${price.status === "live" ? "#10B981" : accentColor}"/>
      <text x="1020" y="114" font-family="monospace" font-size="15" font-weight="600" fill="${price.status === "live" ? "#10B981" : accentColor}">
        ${price.status === "live" ? "LIVE FEED" : "STALE"}
      </text>

      <!-- Title -->
      <text x="82" y="205" font-family="monospace" font-size="20" font-weight="600" fill="${accentColor}" letter-spacing="2">
        BTC / ${escapeHtml(currency)}
      </text>

      <!-- Price -->
      <text x="82" y="310" font-family="system-ui, -apple-system, sans-serif" font-size="84" font-weight="700" fill="${textColor}">
        ${escapeHtml(priceValue)}
      </text>

      <!-- 24h Change -->
      <text x="82" y="388" font-family="system-ui, -apple-system, sans-serif" font-size="42" font-weight="700" fill="${changeColor}">
        ${escapeHtml(change24h)}
      </text>
      <text x="270" y="388" font-family="monospace" font-size="24" font-weight="500" fill="${mutedColor}">
        24H
      </text>

      ${spark ? `
      <g>
        <path d="${spark.area}" fill="url(#sparkFill)"/>
        <path d="${spark.line}" fill="none" stroke="${changeColor}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      </g>` : ""}

      <!-- Source Footer -->
      <line x1="82" y1="496" x2="1118" y2="496" stroke="rgba(244,246,251,0.08)" stroke-width="1"/>
      <text x="82" y="544" font-family="monospace" font-size="18" fill="${mutedColor}">
        ${escapeHtml(sourceLabel)} · Free API &amp; OBS Overlays
      </text>
      <text x="1118" y="544" font-family="monospace" font-size="18" fill="${accentColor}" text-anchor="end">
        priceb.tc
      </text>
    </svg>
  `;

  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function generatePlaceholderImage(width: number, height: number, bgColor: string): Promise<Buffer> {
  const svg = `
    <svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
      <rect width="${width}" height="${height}" fill="${bgColor}"/>
      <text x="600" y="315" font-family="system-ui" font-size="48" font-weight="700" fill="#8B93A7" text-anchor="middle">
        PRICEB.TC — Bitcoin Price Loading...
      </text>
    </svg>
  `;

  return sharp(Buffer.from(svg)).png().toBuffer();
}
