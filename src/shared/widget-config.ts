export const WIDGET_LAYOUTS = ["price", "card", "ticker", "corner", "lower-third", "chart"] as const;
export const WIDGET_THEMES = ["dark", "light", "custom"] as const;
export const WIDGET_FONTS = ["display", "sans", "mono"] as const;
export const WIDGET_BACKGROUNDS = ["solid", "transparent"] as const;
export const WIDGET_SURFACE_MODES = ["transparent", "glass", "solid"] as const;
export const WIDGET_SKINS = ["dark", "bloom", "desk", "crt", "light"] as const;
export const WIDGET_UNITS = ["usd", "btc", "sats"] as const;
export const WIDGET_CHART_MODES = ["line", "candles"] as const;
export const WIDGET_SYMBOL_RANGES = ["1d", "5d", "1mo", "6mo", "1y"] as const;
export const HISTORY_RANGES = ["1h", "24h", "7d"] as const;
export const HISTORY_GRANULARITIES = ["1h", "24h", "7d", "1d"] as const;
export const MOTION_LEVELS = ["full", "reduced", "none"] as const;

export const WIDGET_MODULES = [
  "btc-price",
  "ribbon",
  "heatmap",
  "forex-matrix",
  "symbol-chart",
  "order-flow",
  "digital-credit",
  "sec-filings",
  "us-macro",
  "options-venues",
  "predictions",
  "commodities",
  "stocks",
  "indices",
  "treasuries",
  "derivatives",
  "onchain",
  "geopolitics",
  "security",
  "calendars",
  "news-wire",
] as const;

export type WidgetModule = (typeof WIDGET_MODULES)[number];
export type WidgetLayout = (typeof WIDGET_LAYOUTS)[number];
export type WidgetTheme = (typeof WIDGET_THEMES)[number];
export type WidgetFont = (typeof WIDGET_FONTS)[number];
export type WidgetBackground = (typeof WIDGET_BACKGROUNDS)[number];
export type WidgetSurfaceMode = (typeof WIDGET_SURFACE_MODES)[number];
export type WidgetSkin = (typeof WIDGET_SKINS)[number];
export type WidgetUnit = (typeof WIDGET_UNITS)[number];
export type WidgetChartMode = (typeof WIDGET_CHART_MODES)[number];
export type WidgetSymbolRange = (typeof WIDGET_SYMBOL_RANGES)[number];
export type HistoryRange = (typeof HISTORY_RANGES)[number];
export type HistoryGranularity = (typeof HISTORY_GRANULARITIES)[number];
export type MotionLevel = (typeof MOTION_LEVELS)[number];
export type WidgetMode = "embed" | "overlay";

export interface WidgetLayoutMeta {
  label: string;
  aspectRatio: string;
  aspectLabel: string;
  minWidth: number;
  minHeight: number;
  supportsChart: boolean;
}

export const WIDGET_LAYOUT_META: Record<WidgetLayout, WidgetLayoutMeta> = Object.freeze({
  price: { label: "Price only", aspectRatio: "16 / 9", aspectLabel: "16:9", minWidth: 320, minHeight: 180, supportsChart: false },
  card: { label: "Market card", aspectRatio: "16 / 9", aspectLabel: "16:9", minWidth: 320, minHeight: 180, supportsChart: true },
  ticker: { label: "Ticker bar", aspectRatio: "6 / 1", aspectLabel: "6:1", minWidth: 480, minHeight: 96, supportsChart: true },
  corner: { label: "Corner bug", aspectRatio: "1 / 1", aspectLabel: "1:1", minWidth: 240, minHeight: 240, supportsChart: true },
  "lower-third": { label: "Lower third", aspectRatio: "16 / 3", aspectLabel: "16:3", minWidth: 480, minHeight: 96, supportsChart: false },
  chart: { label: "Chart panel", aspectRatio: "16 / 9", aspectLabel: "16:9", minWidth: 360, minHeight: 203, supportsChart: true },
});

export interface WidgetModuleMeta {
  label: string;
  shortLabel: string;
  code: string;
  group: "classic" | "broadcast" | "markets" | "macro";
  description: string;
  aspectRatio: string;
  aspectLabel: string;
  minWidth: number;
  minHeight: number;
  recommendedObs: { width: number; height: number };
  supportsUnit?: boolean;
  filters?: ReadonlyArray<{ id: string; label: string }>;
}

export const WIDGET_MODULE_META: Record<WidgetModule, WidgetModuleMeta> = Object.freeze({
  "btc-price": {
    label: "BTC Price Widget",
    shortLabel: "BTC Price",
    code: "BTCX",
    group: "classic",
    description: "Classic live Bitcoin spot & intraday chart widget in 160+ fiat currencies",
    aspectRatio: "16 / 9",
    aspectLabel: "16:9",
    minWidth: 320,
    minHeight: 180,
    recommendedObs: { width: 640, height: 360 },
  },
  ribbon: {
    label: "Broadcast Ticker Ribbon",
    shortLabel: "Ticker Ribbon",
    code: "TAPE",
    group: "broadcast",
    description: "Bloomberg/CNBC-style horizontal live ticker bar for stream bottom or top edge",
    aspectRatio: "24 / 1",
    aspectLabel: "24:1",
    minWidth: 960,
    minHeight: 56,
    recommendedObs: { width: 1920, height: 64 },
    supportsUnit: true,
  },
  heatmap: {
    label: "Market Heatmap",
    shortLabel: "Heatmap",
    code: "MAP",
    group: "markets",
    description: "Color-coded sector tiles across Stocks, Crypto, Commodities & FX",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 480,
    minHeight: 300,
    recommendedObs: { width: 640, height: 400 },
    supportsUnit: true,
    filters: [
      { id: "all", label: "All" },
      { id: "stocks", label: "Stocks" },
      { id: "crypto", label: "Crypto" },
      { id: "commodities", label: "Commodities" },
      { id: "forex", label: "Forex" },
    ],
  },
  "forex-matrix": {
    label: "FX Cross-Rates Matrix",
    shortLabel: "FX Matrix",
    code: "FX",
    group: "markets",
    description: "Bloomberg FXC green/red cross-rate squares across major currencies",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 480,
    minHeight: 300,
    recommendedObs: { width: 680, height: 420 },
    filters: [
      { id: "5x5", label: "5×5 Core" },
      { id: "7x7", label: "7×7 Global" },
      { id: "major", label: "Majors List" },
      { id: "latam", label: "LatAm List" },
    ],
  },
  "symbol-chart": {
    label: "Multi-Symbol Chart",
    shortLabel: "Symbol Chart",
    code: "CHART",
    group: "markets",
    description: "Live stock, ETF, FX, or futures chart (Line or OHLC + Volume)",
    aspectRatio: "16 / 9",
    aspectLabel: "16:9",
    minWidth: 480,
    minHeight: 270,
    recommendedObs: { width: 720, height: 405 },
    supportsUnit: true,
  },
  "order-flow": {
    label: "Order Book & Whale Tape",
    shortLabel: "Order Flow",
    code: "FLOW",
    group: "markets",
    description: "Live Coinbase Premium, Bid/Ask imbalance, spread & whale prints",
    aspectRatio: "4 / 3",
    aspectLabel: "4:3",
    minWidth: 440,
    minHeight: 330,
    recommendedObs: { width: 560, height: 420 },
    supportsUnit: true,
  },
  "digital-credit": {
    label: "Digital Credit & BTC Prefs",
    shortLabel: "Digital Credit",
    code: "DC",
    group: "markets",
    description: "BTC-backed preferreds (STRK, STRF, STRD, STRC, SATA) with effective yield & par spread",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 460,
    minHeight: 290,
    recommendedObs: { width: 600, height: 375 },
    supportsUnit: true,
    filters: [
      { id: "all", label: "All" },
      { id: "preferred", label: "BTC Prefs" },
      { id: "equity", label: "Treasuries" },
    ],
  },
  "sec-filings": {
    label: "SEC EDGAR Live Filings",
    shortLabel: "SEC Filings",
    code: "CF",
    group: "macro",
    description: "Official SEC 8-K, 10-Q, 10-K & S-3 filings for BTC treasuries & Big Tech",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 460,
    minHeight: 290,
    recommendedObs: { width: 600, height: 375 },
    filters: [
      { id: "all", label: "All" },
      { id: "btc-treasury", label: "BTC Cos" },
      { id: "8-k", label: "8-K Only" },
      { id: "big-tech", label: "Big Tech" },
    ],
  },
  "us-macro": {
    label: "US Macro (FRED) & FOMC",
    shortLabel: "US Macro",
    code: "ECST",
    group: "macro",
    description: "FRED Fed Funds, CPI YoY, M2 Money Supply, 10Y-2Y Yield Curve & FOMC dates",
    aspectRatio: "16 / 9",
    aspectLabel: "16:9",
    minWidth: 460,
    minHeight: 260,
    recommendedObs: { width: 620, height: 348 },
    filters: [
      { id: "fred", label: "FRED Series" },
      { id: "fomc", label: "FOMC & Fed" },
    ],
  },
  "options-venues": {
    label: "BTC Options & Cross-Venue",
    shortLabel: "Options/XBBO",
    code: "OMON",
    group: "markets",
    description: "Deribit BTC Options OI, Put/Call, IV, Max Pain & multi-exchange spot spread",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 460,
    minHeight: 290,
    recommendedObs: { width: 600, height: 375 },
    supportsUnit: true,
  },
  stocks: {
    label: "Stocks & Watchlist",
    shortLabel: "Stocks",
    code: "EQ",
    group: "markets",
    description: "Equities & custom ticker list priced in USD, BTC, or SATS",
    aspectRatio: "4 / 3",
    aspectLabel: "4:3",
    minWidth: 420,
    minHeight: 300,
    recommendedObs: { width: 520, height: 390 },
    supportsUnit: true,
    filters: [
      { id: "all", label: "Top Equities" },
      { id: "tech", label: "Big Tech & AI" },
      { id: "crypto", label: "Crypto Proxies" },
    ],
  },
  commodities: {
    label: "Commodities Futures",
    shortLabel: "Commodities",
    code: "CMD",
    group: "markets",
    description: "Gold, Silver, Oil, Natural Gas, Wheat, Corn & Coffee + BTC/XAU",
    aspectRatio: "4 / 3",
    aspectLabel: "4:3",
    minWidth: 420,
    minHeight: 300,
    recommendedObs: { width: 520, height: 380 },
    supportsUnit: true,
    filters: [
      { id: "all", label: "All" },
      { id: "metal", label: "Metals" },
      { id: "energy", label: "Energy" },
      { id: "agriculture", label: "Agri" },
    ],
  },
  indices: {
    label: "Global Indices & Yields",
    shortLabel: "Indices",
    code: "IDX",
    group: "markets",
    description: "S&P 500, Nasdaq 100, Dow Jones, VIX, DXY & US 10Y/5Y Yields",
    aspectRatio: "4 / 3",
    aspectLabel: "4:3",
    minWidth: 400,
    minHeight: 280,
    recommendedObs: { width: 480, height: 340 },
    supportsUnit: true,
  },
  predictions: {
    label: "Polymarket Live Odds",
    shortLabel: "Polymarket",
    code: "PM",
    group: "macro",
    description: "Live macro, crypto & geopolitics prediction market probabilities",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 440,
    minHeight: 280,
    recommendedObs: { width: 560, height: 360 },
    supportsUnit: true,
    filters: [
      { id: "all", label: "All" },
      { id: "macro", label: "Macro & Fed" },
      { id: "crypto", label: "Crypto" },
      { id: "geopolitics", label: "Geopolitics" },
    ],
  },
  treasuries: {
    label: "BTC Treasuries & ETFs",
    shortLabel: "Treasuries",
    code: "BTCT",
    group: "macro",
    description: "Public corporate BTC holdings & US Spot Bitcoin ETFs",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 440,
    minHeight: 280,
    recommendedObs: { width: 560, height: 360 },
    supportsUnit: true,
    filters: [
      { id: "companies", label: "Corporates" },
      { id: "etfs", label: "US Spot ETFs" },
    ],
  },
  derivatives: {
    label: "Perps Funding & OI",
    shortLabel: "Derivatives",
    code: "PERP",
    group: "markets",
    description: "Binance Futures 8h funding, open interest, basis & L/S ratio",
    aspectRatio: "16 / 9",
    aspectLabel: "16:9",
    minWidth: 420,
    minHeight: 230,
    recommendedObs: { width: 520, height: 280 },
    supportsUnit: true,
  },
  onchain: {
    label: "Bitcoin On-Chain & Fees",
    shortLabel: "On-Chain",
    code: "MEMP",
    group: "markets",
    description: "Block height, mempool sat/vB fees, hashrate & halving countdown",
    aspectRatio: "16 / 9",
    aspectLabel: "16:9",
    minWidth: 420,
    minHeight: 230,
    recommendedObs: { width: 520, height: 280 },
  },
  geopolitics: {
    label: "Maritime Chokepoints",
    shortLabel: "Geopolitics",
    code: "GEO",
    group: "macro",
    description: "6 strategic global maritime corridors with live RSS disruption status",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 460,
    minHeight: 280,
    recommendedObs: { width: 600, height: 360 },
  },
  security: {
    label: "Cyber, AI Threats & Hacks",
    shortLabel: "Security",
    code: "SEC",
    group: "macro",
    description: "Live CISA KEV zero-days, AI threats & crypto hack alerts",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 460,
    minHeight: 280,
    recommendedObs: { width: 580, height: 360 },
    filters: [
      { id: "all", label: "All" },
      { id: "ai-threat", label: "AI Threats" },
      { id: "crypto-hack", label: "Crypto Hacks" },
      { id: "zero-day", label: "CVE / 0-Day" },
      { id: "breach", label: "Breaches" },
    ],
  },
  calendars: {
    label: "Earnings & IPO Calendar",
    shortLabel: "Calendars",
    code: "CAL",
    group: "macro",
    description: "Live Nasdaq upcoming corporate earnings & IPO listings",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 440,
    minHeight: 280,
    recommendedObs: { width: 560, height: 360 },
    filters: [
      { id: "earnings", label: "Earnings" },
      { id: "ipos", label: "IPOs" },
    ],
  },
  "news-wire": {
    label: "Financial Newswires",
    shortLabel: "Newswires",
    code: "NEWS",
    group: "broadcast",
    description: "Live headlines from Benzinga, Motley Fool, MarketWatch, CNBC, Yahoo & Crypto",
    aspectRatio: "16 / 10",
    aspectLabel: "16:10",
    minWidth: 460,
    minHeight: 260,
    recommendedObs: { width: 640, height: 340 },
    filters: [
      { id: "all", label: "All Wires" },
      { id: "benzinga", label: "Benzinga" },
      { id: "fool", label: "Motley Fool" },
      { id: "marketwatch", label: "MarketWatch" },
      { id: "cnbc", label: "CNBC" },
      { id: "yahoo", label: "Yahoo Finance" },
      { id: "crypto", label: "Crypto" },
    ],
  },
});

export function layoutSupportsChart(layout: WidgetLayout): boolean {
  return WIDGET_LAYOUT_META[layout].supportsChart;
}

export interface WidgetConfig {
  version: 1;
  module: WidgetModule;
  currency: string;
  layout: WidgetLayout;
  theme: WidgetTheme;
  skin: WidgetSkin;
  unit: WidgetUnit;
  accent: string;
  text: string;
  surface: string;
  font: WidgetFont;
  scale: number;
  background: WidgetBackground;
  surfaceMode: WidgetSurfaceMode;
  opacity: number;
  showHeader: boolean;
  legibilityShadow: boolean;
  symbol: string;
  filter: string;
  limit: number;
  chartMode: WidgetChartMode;
  chartRange: WidgetSymbolRange;
  showChange: boolean;
  showChart: boolean;
  showVolume: boolean;
  range: HistoryRange;
  motion: MotionLevel;
}

export const DEFAULT_EMBED_CONFIG: WidgetConfig = Object.freeze({
  version: 1,
  module: "btc-price",
  currency: "USD",
  layout: "card",
  theme: "dark",
  skin: "dark",
  unit: "usd",
  accent: "CB4B16",
  text: "FDF6E3",
  surface: "0D1012",
  font: "mono",
  scale: 100,
  background: "solid",
  surfaceMode: "solid",
  opacity: 100,
  showHeader: true,
  legibilityShadow: false,
  symbol: "NVDA",
  filter: "all",
  limit: 6,
  chartMode: "line",
  chartRange: "1mo",
  showChange: true,
  showChart: true,
  showVolume: true,
  range: "24h",
  motion: "full",
});

export const DEFAULT_OVERLAY_CONFIG: WidgetConfig = Object.freeze({
  ...DEFAULT_EMBED_CONFIG,
  layout: "lower-third",
  background: "transparent",
  surfaceMode: "glass",
  opacity: 72,
  legibilityShadow: true,
  showVolume: false,
});

const HEX_COLOR = /^[0-9A-F]{6}$/;
const CURRENCY_CODE = /^[A-Z]{3}$/;
const SYMBOL_CODE = /^[A-Z0-9^.=/-]{1,16}$/;
const FILTER_CODE = /^[a-z0-9_-]{1,24}$/i;

function enumValue<T extends string>(value: string | null, values: readonly T[], fallback: T): T {
  return value !== null && (values as readonly string[]).includes(value) ? (value as T) : fallback;
}

function colorValue(value: string | null, fallback: string): string {
  const normalized = value?.toUpperCase() ?? "";
  return HEX_COLOR.test(normalized) ? normalized : fallback;
}

function booleanValue(value: string | null, fallback: boolean): boolean {
  if (value === "1" || value === "true") return true;
  if (value === "0" || value === "false") return false;
  return fallback;
}

function clampInt(value: string | null, min: number, max: number, fallback: number): number {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

export function parseWidgetConfig(params: URLSearchParams, mode: WidgetMode): WidgetConfig {
  const defaults = mode === "overlay" ? DEFAULT_OVERLAY_CONFIG : DEFAULT_EMBED_CONFIG;
  const currency = params.get("currency")?.toUpperCase() ?? defaults.currency;
  const rawSymbol = params.get("symbol")?.trim().toUpperCase() ?? "";
  const rawFilter = params.get("filter")?.trim().toLowerCase() ?? "";
  const module = enumValue(params.get("module"), WIDGET_MODULES, defaults.module);
  const background = enumValue(params.get("background"), WIDGET_BACKGROUNDS, defaults.background);
  const surfaceMode = params.has("bg")
    ? enumValue(params.get("bg"), WIDGET_SURFACE_MODES, defaults.surfaceMode)
    : module !== "btc-price" && params.has("background")
      ? (background === "transparent" ? "transparent" : "solid")
      : defaults.surfaceMode;

  return {
    version: 1,
    module,
    currency: CURRENCY_CODE.test(currency) ? currency : defaults.currency,
    layout: enumValue(params.get("layout"), WIDGET_LAYOUTS, defaults.layout),
    theme: enumValue(params.get("theme"), WIDGET_THEMES, defaults.theme),
    skin: enumValue(params.get("skin"), WIDGET_SKINS, defaults.skin),
    unit: enumValue(params.get("unit"), WIDGET_UNITS, defaults.unit),
    accent: colorValue(params.get("accent"), defaults.accent),
    text: colorValue(params.get("text"), defaults.text),
    surface: colorValue(params.get("surface"), defaults.surface),
    font: enumValue(params.get("font"), WIDGET_FONTS, defaults.font),
    scale: clampInt(params.get("scale"), 75, 200, defaults.scale),
    background,
    surfaceMode,
    opacity: clampInt(params.get("opacity"), 0, 100, defaults.opacity),
    showHeader: booleanValue(params.get("header"), defaults.showHeader),
    legibilityShadow: booleanValue(params.get("shadow"), defaults.legibilityShadow),
    symbol: SYMBOL_CODE.test(rawSymbol) ? rawSymbol : defaults.symbol,
    filter: FILTER_CODE.test(rawFilter) ? rawFilter : defaults.filter,
    limit: clampInt(params.get("limit"), 3, 18, defaults.limit),
    chartMode: enumValue(params.get("chartMode"), WIDGET_CHART_MODES, defaults.chartMode),
    chartRange: enumValue(params.get("chartRange"), WIDGET_SYMBOL_RANGES, defaults.chartRange),
    showChange: booleanValue(params.get("change"), defaults.showChange),
    showChart: booleanValue(params.get("chart"), defaults.showChart),
    showVolume: booleanValue(params.get("volume"), defaults.showVolume),
    range: enumValue(params.get("range"), HISTORY_RANGES, defaults.range),
    motion: enumValue(params.get("motion"), MOTION_LEVELS, defaults.motion),
  };
}

export function serializeWidgetConfig(config: WidgetConfig): URLSearchParams {
  const params = new URLSearchParams([
    ["v", "1"],
    ["currency", config.currency],
    ["layout", config.layout],
    ["theme", config.theme],
    ["accent", config.accent],
    ["text", config.text],
    ["surface", config.surface],
    ["font", config.font],
    ["scale", String(config.scale)],
    ["background", config.background],
    ["change", config.showChange ? "1" : "0"],
    ["chart", config.showChart ? "1" : "0"],
    ["volume", config.showVolume ? "1" : "0"],
    ["range", config.range],
    ["motion", config.motion],
  ]);

  if (config.module !== "btc-price") {
    params.set("module", config.module);
    params.set("skin", config.skin);
    params.set("unit", config.unit);
    params.set("bg", config.surfaceMode);
    params.set("opacity", String(config.opacity));
    params.set("header", config.showHeader ? "1" : "0");
    params.set("shadow", config.legibilityShadow ? "1" : "0");
    params.set("limit", String(config.limit));
    if (config.filter && config.filter !== "all") params.set("filter", config.filter);
    if (config.module === "symbol-chart") {
      params.set("symbol", config.symbol);
      params.set("chartMode", config.chartMode);
      params.set("chartRange", config.chartRange);
    }
  }
  return params;
}
