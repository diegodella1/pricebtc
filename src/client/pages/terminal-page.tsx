import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { SiteHeader } from "../components/site-header.js";
import { MarketChart } from "../components/market-chart.js";
import { SymbolChartCanvas } from "../components/symbol-chart.js";
import { BtcConverter } from "../components/btc-converter.js";
import { PriceAlertControl } from "../components/price-alert-control.js";
import { CurrencyChips } from "../components/currency-chips.js";
import { useCurrencies, useLivePrice, usePriceHistory } from "../hooks/use-market.js";
import { useSymbolChart, useTerminalData, useTerminalFlow, useTerminalTv } from "../hooks/use-terminal.js";
import { IS_STATIC_BUILD } from "../lib/api.js";
import { formatPercent, formatPrice, formatRelativeTime } from "../lib/format.js";
import { getMarketTelemetry } from "../lib/market-telemetry.js";
import {
  clampCols,
  computeAutoFitLayout,
  formatChartPriceInUnit,
  formatMarketQuoteInUnit,
  formatMoneyInUnit,
  normalizeRows,
  reorderPanels,
  resizePanelWithAutoBalance,
  togglePanelRows,
  type PanelId,
  type PanelLayoutItem,
  type PanelRows,
  type QuoteUnit,
  type TerminalSkin,
} from "../lib/terminal-layout.js";
import type { HistoryRange } from "../../shared/widget-config.js";
import {
  TERMINAL_TV_CHANNELS,
  type TerminalChartRange,
  type TerminalMarketQuote,
} from "../../shared/terminal-contracts.js";
import { getWorldMarketClocks } from "../lib/world-clocks.js";
import "../terminal.css";

type PresetId = "full" | "btc-std" | "equities" | "trader" | "macro" | "tv" | "intel" | "focus";

interface SavedCustomDesk {
  id: string;
  name: string;
  panels: PanelLayoutItem[];
  unit: QuoteUnit;
  skin: TerminalSkin;
}

const CUSTOM_DESKS_KEY = "pricebtc:terminal:custom-desks:v1";

const PANEL_META: Record<PanelId, { title: string; tag: string; mnemonic: string; defaultCols: number; defaultRows: PanelRows }> = {
  "btc-chart": { title: "BTC Live Market", tag: "LIVE SSE", mnemonic: "BTCX", defaultCols: 6, defaultRows: 2 },
  "symbol-chart": { title: "Interactive Symbol Chart", tag: "TICKER CHART", mnemonic: "CHART", defaultCols: 6, defaultRows: 2 },
  heatmap: { title: "Market Heatmap", tag: "SECTORS", mnemonic: "MAP", defaultCols: 6, defaultRows: 1 },
  "order-flow": { title: "Order Book & Whale Tape", tag: "FLOW", mnemonic: "FLOW", defaultCols: 3, defaultRows: 1 },
  "digital-credit": { title: "Digital Credit & BTC Prefs", tag: "DC · YIELD", mnemonic: "DC", defaultCols: 4, defaultRows: 1 },
  "sec-filings": { title: "SEC EDGAR Live Filings", tag: "CF · 8-K/10-K", mnemonic: "CF", defaultCols: 4, defaultRows: 1 },
  "us-macro": { title: "US Macro (FRED) & FOMC", tag: "ECST / FED", mnemonic: "ECST", defaultCols: 4, defaultRows: 1 },
  "options-venues": { title: "BTC Options & Cross-Venue", tag: "OMON / XBBO", mnemonic: "OMON", defaultCols: 4, defaultRows: 1 },
  stocks: { title: "Stocks & Watchlist", tag: "WATCHLIST", mnemonic: "EQ", defaultCols: 3, defaultRows: 1 },
  forex: { title: "Forex Pairs", tag: "FX", mnemonic: "FX", defaultCols: 3, defaultRows: 1 },
  calendars: { title: "Earnings & IPOs", tag: "CALENDAR", mnemonic: "CAL", defaultCols: 3, defaultRows: 1 },
  predictions: { title: "Prediction Markets", tag: "PM · POLYMARKET", mnemonic: "PM", defaultCols: 3, defaultRows: 1 },
  treasuries: { title: "BTC Treasuries & Spot ETFs", tag: "BTCT / BETF", mnemonic: "BTCT", defaultCols: 3, defaultRows: 1 },
  geopolitics: { title: "Geopolitics & Trade Routes", tag: "CHOKEPOINTS", mnemonic: "GEO", defaultCols: 3, defaultRows: 1 },
  "macro-gdp": { title: "World Economies (190+ Countries)", tag: "WORLD BANK", mnemonic: "GDP", defaultCols: 3, defaultRows: 1 },
  security: { title: "Cyber, AI Threats & Hacks", tag: "CISA / SEC", mnemonic: "SEC", defaultCols: 3, defaultRows: 1 },
  indices: { title: "Global Indices & Yields", tag: "IDX / RATES", mnemonic: "IDX", defaultCols: 3, defaultRows: 1 },
  commodities: { title: "Commodities Futures", tag: "XAU / OIL / AGRI", mnemonic: "CMD", defaultCols: 3, defaultRows: 1 },
  derivatives: { title: "Derivatives & Leverage", tag: "PERPS", mnemonic: "PERP", defaultCols: 3, defaultRows: 1 },
  onchain: { title: "Bitcoin On-Chain & Fees", tag: "MEMPOOL", mnemonic: "MEMP", defaultCols: 3, defaultRows: 1 },
  "live-tv": { title: "Live Financial TV", tag: "YOUTUBE", mnemonic: "TV", defaultCols: 4, defaultRows: 1 },
  "news-wire": { title: "Financial Newswires", tag: "BZ / FOOL / MW", mnemonic: "NEWS", defaultCols: 4, defaultRows: 1 },
  converter: { title: "Converter & Alerts", tag: "TOOLS", mnemonic: "CONV", defaultCols: 4, defaultRows: 1 },
};

const ALL_PANEL_IDS = Object.keys(PANEL_META) as PanelId[];
const COL_STEPS = [4, 6, 8, 12] as const;

const SKIN_OPTIONS: Array<{ id: TerminalSkin; label: string; cmd: string }> = [
  { id: "dark", label: "Dark", cmd: "DARK" },
  { id: "bloom", label: "Bloom", cmd: "BLOOM" },
  { id: "desk", label: "Desk", cmd: "DESK" },
  { id: "crt", label: "CRT", cmd: "CRT" },
];

const WATCHLIST_KEY = "pricebtc:terminal:watchlist:v1";
const DEFAULT_WATCHLIST = ["NVDA", "AAPL", "MSTR", "COIN", "TSLA", "MSFT"];
const QUICK_CHART_SYMBOLS = ["NVDA", "AAPL", "MSTR", "SPY", "GC=F", "EURUSD=X", "BTC-USD"] as const;

interface PresetSpec {
  label: string;
  code: string;
  description: string;
  recommendedUnit?: QuoteUnit;
  recommendedSkin?: TerminalSkin;
  panels: PanelLayoutItem[];
}

const PRESETS: Record<PresetId, PresetSpec> = {
  full: {
    label: "Full Bento",
    code: "360°",
    description: "Complete zero-scroll multi-asset cockpit: BTC, Charts, Heatmap, Polymarket, FX, Commodities & News",
    panels: [
      { id: "btc-chart", cols: 6, rows: 1 },
      { id: "symbol-chart", cols: 3, rows: 1 },
      { id: "order-flow", cols: 3, rows: 1 },
      { id: "heatmap", cols: 3, rows: 1 },
      { id: "stocks", cols: 3, rows: 1 },
      { id: "predictions", cols: 3, rows: 1 },
      { id: "treasuries", cols: 3, rows: 1 },
      { id: "forex", cols: 3, rows: 1 },
      { id: "commodities", cols: 3, rows: 1 },
      { id: "calendars", cols: 3, rows: 1 },
      { id: "news-wire", cols: 3, rows: 1 },
      { id: "geopolitics", cols: 3, rows: 1 },
      { id: "security", cols: 3, rows: 1 },
      { id: "macro-gdp", cols: 3, rows: 1 },
      { id: "onchain", cols: 3, rows: 1 },
    ],
  },
  "btc-std": {
    label: "BTC Standard",
    code: "BTC",
    description: "Bitcoin capital markets desk: Digital Credit (STRK/STRF/STRD/STRC), Treasuries, SEC 8-K, Options & On-Chain",
    recommendedUnit: "sats",
    panels: [
      { id: "btc-chart", cols: 6, rows: 2 },
      { id: "digital-credit", cols: 6, rows: 1 },
      { id: "treasuries", cols: 3, rows: 1 },
      { id: "options-venues", cols: 3, rows: 1 },
      { id: "sec-filings", cols: 4, rows: 1 },
      { id: "onchain", cols: 4, rows: 1 },
      { id: "derivatives", cols: 4, rows: 1 },
    ],
  },
  equities: {
    label: "Wall St",
    code: "EQ",
    description: "Equities research desk: Multi-Symbol Chart, Sector Heatmap, Watchlist, SEC EDGAR Filings & Nasdaq Calendars",
    panels: [
      { id: "symbol-chart", cols: 6, rows: 2 },
      { id: "heatmap", cols: 6, rows: 1 },
      { id: "stocks", cols: 3, rows: 1 },
      { id: "sec-filings", cols: 3, rows: 1 },
      { id: "calendars", cols: 4, rows: 1 },
      { id: "forex", cols: 4, rows: 1 },
      { id: "news-wire", cols: 4, rows: 1 },
    ],
  },
  trader: {
    label: "Trader Desk",
    code: "PRO",
    description: "Execution & derivatives flow: L2 Order Book, Whale Tape, Perps Funding, Deribit Options & Cross-Venue Spread",
    panels: [
      { id: "btc-chart", cols: 6, rows: 2 },
      { id: "order-flow", cols: 3, rows: 2 },
      { id: "options-venues", cols: 3, rows: 1 },
      { id: "derivatives", cols: 3, rows: 1 },
      { id: "digital-credit", cols: 4, rows: 1 },
      { id: "onchain", cols: 4, rows: 1 },
      { id: "predictions", cols: 4, rows: 1 },
    ],
  },
  macro: {
    label: "Macro & Fed",
    code: "FRED",
    description: "Central banks & global macro: FRED CPI/M2/Fed Funds/10Y-2Y, FX Cross-Rates, Commodities, Chokepoints & 190+ GDP",
    panels: [
      { id: "us-macro", cols: 6, rows: 1 },
      { id: "forex", cols: 6, rows: 1 },
      { id: "commodities", cols: 4, rows: 1 },
      { id: "indices", cols: 4, rows: 1 },
      { id: "predictions", cols: 4, rows: 1 },
      { id: "geopolitics", cols: 6, rows: 1 },
      { id: "macro-gdp", cols: 6, rows: 1 },
    ],
  },
  tv: {
    label: "Desk + TV",
    code: "LIVE",
    description: "Broadcast newsroom desk: Live Financial TV, BTC Chart, Symbol Chart, Heatmap, Newswires & Polymarket",
    panels: [
      { id: "btc-chart", cols: 6, rows: 1 },
      { id: "live-tv", cols: 6, rows: 1 },
      { id: "symbol-chart", cols: 4, rows: 1 },
      { id: "heatmap", cols: 4, rows: 1 },
      { id: "news-wire", cols: 4, rows: 1 },
      { id: "geopolitics", cols: 6, rows: 1 },
      { id: "predictions", cols: 6, rows: 1 },
    ],
  },
  intel: {
    label: "Intel & Risk",
    code: "RISK",
    description: "OSINT & market catalysts: Polymarket Odds, CISA KEV Cyber/Hacks, Maritime Chokepoints, SEC Filings & FRED",
    panels: [
      { id: "predictions", cols: 6, rows: 1 },
      { id: "security", cols: 6, rows: 1 },
      { id: "geopolitics", cols: 6, rows: 1 },
      { id: "sec-filings", cols: 6, rows: 1 },
      { id: "us-macro", cols: 6, rows: 1 },
      { id: "news-wire", cols: 6, rows: 1 },
    ],
  },
  focus: {
    label: "Minimal",
    code: "ZEN",
    description: "Clean 4-panel starter layout for laptops or first-time visitors: BTC, Interactive Chart, Heatmap & News",
    panels: [
      { id: "btc-chart", cols: 6, rows: 1 },
      { id: "symbol-chart", cols: 6, rows: 1 },
      { id: "heatmap", cols: 6, rows: 1 },
      { id: "news-wire", cols: 6, rows: 1 },
    ],
  },
};

const QUICK_BAR_PRESETS: Array<{ id: PresetId; shortLabel: string }> = [
  { id: "full", shortLabel: "Full Bento" },
  { id: "btc-std", shortLabel: "BTC Std" },
  { id: "equities", shortLabel: "Wall St" },
  { id: "trader", shortLabel: "Trader" },
  { id: "macro", shortLabel: "Macro" },
  { id: "tv", shortLabel: "TV" },
];

type MobileTabId = "pulse" | "markets" | "crypto" | "macro" | "intel";

const MOBILE_TABS: ReadonlyArray<{
  id: MobileTabId;
  label: string;
  panels: readonly PanelId[];
}> = [
  { id: "pulse", label: "Pulse", panels: ["btc-chart", "symbol-chart", "heatmap"] },
  { id: "markets", label: "Markets", panels: ["stocks", "digital-credit", "forex", "commodities", "indices"] },
  { id: "crypto", label: "Crypto", panels: ["order-flow", "derivatives", "options-venues", "onchain", "treasuries"] },
  { id: "macro", label: "Macro", panels: ["us-macro", "predictions", "calendars", "sec-filings", "macro-gdp"] },
  { id: "intel", label: "Intel", panels: ["news-wire", "geopolitics", "security", "live-tv", "converter"] },
];

const PANEL_SHORT_LABELS: Record<PanelId, string> = {
  "btc-chart": "BTC",
  "symbol-chart": "Chart",
  heatmap: "Heatmap",
  "order-flow": "Flow",
  "digital-credit": "Credit",
  "sec-filings": "SEC",
  "us-macro": "FRED",
  "options-venues": "Options",
  stocks: "Stocks",
  forex: "Forex",
  calendars: "Calendar",
  predictions: "Odds",
  treasuries: "Treasuries",
  geopolitics: "Geo",
  "macro-gdp": "GDP",
  security: "Cyber",
  indices: "Indices",
  commodities: "Commod",
  derivatives: "Perps",
  onchain: "On-Chain",
  "live-tv": "Live TV",
  "news-wire": "News",
  converter: "Convert",
};

function findMobileTabForPanel(id: PanelId): MobileTabId {
  return MOBILE_TABS.find((t) => t.panels.includes(id))?.id ?? "pulse";
}

const TV_CHANNELS = TERMINAL_TV_CHANNELS;

const TERMINAL_FAQ = [
  {
    q: "What is PRICEB.TC Terminal?",
    a: "PRICEB.TC Terminal is a free, browser-based Bitcoin Bloomberg Terminal and global crypto finance terminal. It combines live BTC/USD market data, order book depth, Coinbase Premium, mempool fees, derivatives funding, global indices (S&P 500, Nasdaq, DXY), metals, oil, agricultural grains (wheat, corn, soybeans, coffee, sugar), World Bank macro data for 190+ countries (GDP, inflation, growth), geopolitics & maritime trade chokepoints, news wire, and on-demand live financial TV.",
  },
  {
    q: "Is this Bitcoin finance terminal really free with no account?",
    a: "Yes. All 23 terminal panels (including Interactive Multi-Symbol Chart, Market Heatmap, Digital Credit, SEC EDGAR Filings, FRED US Macro, BTC Options, Stocks & Watchlist, Forex Cross-Rates Matrix, Nasdaq Earnings & IPOs, Financial Newswires, Live Financial TV, Prediction Markets, BTC Treasuries & Spot ETFs, Cyber/AI Threats & Hacks, Geopolitics & Trade Routes, and 190+ Countries Macro), custom drag-and-drop Bento layouts, USD/BTC/SATS quoting, presets, price alerts, and the underlying JSON endpoints (/api/terminal, /api/terminal/flow, /api/terminal/chart, /api/terminal/tv) are free with no sign-up or paywall.",
  },
  {
    q: "How do drag-and-drop and auto-resizing windows work?",
    a: "Drag any panel header to reorder windows live, or drag the right-edge resize handle on any panel to widen or narrow it. Auto-fit automatically balances every row to 12 columns and adapts each panel's internal layout so there are never dead gaps.",
  },
  {
    q: "How does the Geopolitics & Trade Routes monitor evaluate maritime chokepoints?",
    a: "It monitors 6 strategic corridors (Strait of Hormuz, Bab el-Mandeb/Red Sea, Suez Canal, Panama Canal, Strait of Malacca, and Black Sea/Bosporus) by scanning live maritime and world RSS feeds (gCaptain, BBC World, Al Jazeera) and linking every watch or disruption alert directly to the source headline—never inventing fake blockades.",
  },
  {
    q: "Where do the 190+ countries macro, Bitcoin, and commodity feeds come from?",
    a: "BTC spot and order flow come from Coinbase Exchange and Binance; on-chain block height, fees, and hashrate come from mempool.space; perpetual funding and open interest come from Binance Futures; GDP, inflation, and growth for 190+ sovereign countries come from the World Bank Open Data API; and equity/commodity quotes (gold, oil, wheat, corn, soybeans, coffee, sugar) are indicative delayed public feeds.",
  },
  {
    q: "Can AI agents or developers read the terminal data programmatically?",
    a: "Yes. Read live JSON at /api/terminal and /api/terminal/flow, or fetch a clean timestamped Markdown summary at /terminal.md with zero API key required.",
  },
] as const;

const REGION_FILTERS = [
  { id: "all", label: "All", pattern: null },
  { id: "americas", label: "Americas", pattern: /America/i },
  { id: "europe", label: "Europe", pattern: /Europe/i },
  { id: "asia", label: "Asia", pattern: /Asia/i },
  { id: "mena", label: "MENA", pattern: /Middle East/i },
  { id: "africa", label: "Africa", pattern: /Africa/i },
] as const;

const STORAGE_KEY = "pricebtc:terminal:layout:v8";
const LEGACY_SIZE_MAP: Record<string, number> = { sm: 4, md: 6, lg: 8, full: 12 };

function parseSizeToken(token: string | undefined, fallbackCols: number, fallbackRows: PanelRows): { cols: number; rows: PanelRows } {
  if (!token) return { cols: fallbackCols, rows: fallbackRows };
  if (token in LEGACY_SIZE_MAP) return { cols: LEGACY_SIZE_MAP[token]!, rows: fallbackRows };
  const [colsStr, rowsStr] = token.toLowerCase().split("x");
  const numericCols = Number(colsStr);
  const numericRows = rowsStr ? Number(rowsStr) : fallbackRows;
  return {
    cols: Number.isFinite(numericCols) ? clampCols(numericCols) : fallbackCols,
    rows: normalizeRows(numericRows),
  };
}

function parseQuoteUnit(raw: string | null | undefined): QuoteUnit {
  if (raw === "btc" || raw === "sats" || raw === "usd") return raw;
  return "usd";
}

function parseSkin(raw: string | null | undefined): TerminalSkin {
  if (raw === "bloom" || raw === "desk" || raw === "crt" || raw === "dark") return raw;
  return "dark";
}

function parseInitialLayout(): { preset: PresetId | "custom"; autoFit: boolean; quoteUnit: QuoteUnit; skin: TerminalSkin; panels: PanelLayoutItem[] } {
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const urlUnit = params.get("unit");
    const urlSkin = params.get("skin");
    const rawPreset = params.get("preset");
    const presetParam = (rawPreset === "core" ? "btc-std" : rawPreset) as PresetId | null;
    if (presetParam && presetParam in PRESETS) {
      return { preset: presetParam, autoFit: true, quoteUnit: parseQuoteUnit(urlUnit), skin: parseSkin(urlSkin), panels: PRESETS[presetParam].panels };
    }
    const panelsParam = params.get("panels");
    if (panelsParam) {
      const parsed = panelsParam
        .split(",")
        .map((chunk) => {
          const [id, sizeToken] = chunk.split(":");
          if (!id || !(id in PANEL_META)) return null;
          const meta = PANEL_META[id as PanelId];
          const { cols, rows } = parseSizeToken(sizeToken, meta.defaultCols, meta.defaultRows);
          return { id: id as PanelId, cols, rows };
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);
      if (parsed.length > 0) return { preset: "custom", autoFit: true, quoteUnit: parseQuoteUnit(urlUnit), skin: parseSkin(urlSkin), panels: parsed };
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as {
          preset?: PresetId | "custom";
          autoFit?: boolean;
          quoteUnit?: QuoteUnit;
          skin?: TerminalSkin;
          panels?: Array<{ id?: string; cols?: number; rows?: number; size?: string }>;
        };
        if (Array.isArray(stored.panels) && stored.panels.length > 0) {
          const valid = stored.panels
            .filter((p): p is { id: PanelId; cols?: number; rows?: number; size?: string } => !!p && typeof p.id === "string" && p.id in PANEL_META)
            .map((p) => {
              const meta = PANEL_META[p.id];
              const fallback = parseSizeToken(p.size, meta.defaultCols, meta.defaultRows);
              return {
                id: p.id,
                cols: typeof p.cols === "number" ? clampCols(p.cols) : fallback.cols,
                rows: typeof p.rows === "number" ? normalizeRows(p.rows) : fallback.rows,
              };
            });
          if (valid.length > 0) {
            return {
              preset: stored.preset ?? "custom",
              autoFit: stored.autoFit ?? true,
              quoteUnit: urlUnit ? parseQuoteUnit(urlUnit) : parseQuoteUnit(stored.quoteUnit),
              skin: urlSkin ? parseSkin(urlSkin) : parseSkin(stored.skin),
              panels: valid,
            };
          }
        }
      }
    } catch {
      /* Fallback to default preset */
    }
    if (urlUnit || urlSkin) {
      return { preset: "btc-std", autoFit: true, quoteUnit: parseQuoteUnit(urlUnit), skin: parseSkin(urlSkin), panels: PRESETS["btc-std"].panels };
    }
  }
  return { preset: "btc-std", autoFit: true, quoteUnit: "usd", skin: "dark", panels: PRESETS["btc-std"].panels };
}

function parseYoutubeCustom(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return `https://www.youtube-nocookie.com/embed/${trimmed}?autoplay=1&mute=1`;
  }
  try {
    const u = new URL(trimmed);
    const v = u.searchParams.get("v");
    if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) {
      return `https://www.youtube-nocookie.com/embed/${v}?autoplay=1&mute=1`;
    }
    const shortMatch = u.pathname.match(/\/(?:live|embed|shorts)\/([a-zA-Z0-9_-]{11})/);
    if (shortMatch?.[1]) {
      return `https://www.youtube-nocookie.com/embed/${shortMatch[1]}?autoplay=1&mute=1`;
    }
    if (u.hostname === "youtu.be" && /^\/[a-zA-Z0-9_-]{11}$/.test(u.pathname)) {
      return `https://www.youtube-nocookie.com/embed${u.pathname}?autoplay=1&mute=1`;
    }
  } catch {
    return null;
  }
  return null;
}

export function TerminalPage() {
  const initial = useMemo(() => parseInitialLayout(), []);
  const [preset, setPreset] = useState<PresetId | "custom">(initial.preset);
  const [autoFit, setAutoFit] = useState<boolean>(initial.autoFit);
  const [quoteUnit, setQuoteUnit] = useState<QuoteUnit>(initial.quoteUnit);
  const [skin, setSkin] = useState<TerminalSkin>(initial.skin);
  const [panels, setPanels] = useState<PanelLayoutItem[]>(initial.panels);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [desksOpen, setDesksOpen] = useState(false);
  const [newDeskName, setNewDeskName] = useState("");
  const [customDesks, setCustomDesks] = useState<SavedCustomDesk[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const raw = localStorage.getItem(CUSTOM_DESKS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) {
          return parsed
            .filter((d): d is SavedCustomDesk => Boolean(d && typeof d === "object" && "id" in d && "name" in d && "panels" in d && Array.isArray((d as SavedCustomDesk).panels)))
            .slice(0, 4);
        }
      }
    } catch {
      /* Custom desks optional */
    }
    return [];
  });
  const [worldClocks, setWorldClocks] = useState(() => getWorldMarketClocks());
  const [topSponsor, setTopSponsor] = useState<{ name: string; url: string } | null>(null);

  useEffect(() => {
    if (IS_STATIC_BUILD) return;
    const controller = new AbortController();
    void fetch("/api/sats-bid/crypto-sponsors/leaderboard?limit=1", { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { leader?: { name?: string; url?: string } | null } | null) => {
        if (!controller.signal.aborted && data?.leader?.name && data.leader.url) {
          setTopSponsor({ name: data.leader.name, url: data.leader.url });
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);
  const [dcFilter, setDcFilter] = useState<"all" | "preferred" | "equity">("all");
  const [secFilingFilter, setSecFilingFilter] = useState<"all" | "btc-treasury" | "8-K" | "big-tech">("all");
  const [macroTab, setMacroTab] = useState<"fred" | "fomc">("fred");
  const [mobileToolsOpen, setMobileToolsOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileTabId>("pulse");
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 780px)").matches : false,
  );
  const [zenMode, setZenMode] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdIndex, setCmdIndex] = useState(0);
  const [focusedPanel, setFocusedPanel] = useState<PanelId | null>(null);
  const [chartPulse, setChartPulse] = useState(false);
  const [btcTickFlash, setBtcTickFlash] = useState<"up" | "down" | null>(null);
  const [hiddenUndo, setHiddenUndo] = useState<{ item: PanelLayoutItem; index: number } | null>(null);
  const [inspectedQuote, setInspectedQuote] = useState<TerminalMarketQuote | null>(null);
  const [maximized, setMaximized] = useState<PanelId | null>(null);
  const [dragId, setDragId] = useState<PanelId | null>(null);
  const [dropTargetId, setDropTargetId] = useState<PanelId | null>(null);
  const [resizingId, setResizingId] = useState<PanelId | null>(null);
  const [sharedCopied, setSharedCopied] = useState(false);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const cmdInputRef = useRef<HTMLInputElement | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const lastLiveSwapAt = useRef<number>(0);
  const prevBtcPriceRef = useRef<number | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  const [currency, setCurrency] = useState("USD");
  const [range, setRange] = useState<HistoryRange>("24h");
  const [commodityFilter, setCommodityFilter] = useState<"all" | "metal" | "energy" | "agriculture">("all");
  const [countryQuery, setCountryQuery] = useState("");
  const [countryRegion, setCountryRegion] = useState<(typeof REGION_FILTERS)[number]["id"]>("all");
  const [countrySort, setCountrySort] = useState<"gdp" | "inflation" | "growth">("gdp");
  const [geoTopic, setGeoTopic] = useState<"all" | "maritime" | "geopolitics">("all");
  const [geoView, setGeoView] = useState<"routes" | "wire">("routes");
  const [secFilter, setSecFilter] = useState<"all" | "ai-threat" | "crypto-hack" | "zero-day" | "breach">("all");
  const [pmFilter, setPmFilter] = useState<"all" | "crypto" | "macro" | "geopolitics">("all");
  const [treasuryTab, setTreasuryTab] = useState<"companies" | "etfs">("companies");
  const [activeSymbol, setActiveSymbol] = useState<string>("NVDA");
  const [symbolInput, setSymbolInput] = useState<string>("NVDA");
  const [symbolRange, setSymbolRange] = useState<TerminalChartRange>("1mo");
  const [symbolChartMode, setSymbolChartMode] = useState<"line" | "candles">("line");
  const [heatmapFilter, setHeatmapFilter] = useState<"all" | "stocks" | "crypto" | "commodities" | "forex">("all");
  const [stockTab, setStockTab] = useState<"watchlist" | "all" | "tech" | "crypto">("watchlist");
  const [watchInput, setWatchInput] = useState("");
  const [watchlist, setWatchlist] = useState<string[]>(() => {
    if (typeof window === "undefined") return DEFAULT_WATCHLIST;
    try {
      const raw = localStorage.getItem(WATCHLIST_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((s): s is string => typeof s === "string" && /^[A-Z0-9^.=/-]{1,16}$/.test(s)).slice(0, 24);
        }
      }
    } catch {
      /* Default watchlist */
    }
    return DEFAULT_WATCHLIST;
  });
  const [customQuotes, setCustomQuotes] = useState<Record<string, TerminalMarketQuote>>({});
  const [customQuoteFailed, setCustomQuoteFailed] = useState<Record<string, boolean>>({});
  const [forexFilter, setForexFilter] = useState<"matrix" | "all" | "major" | "cross" | "latam">("matrix");
  const [calendarTab, setCalendarTab] = useState<"earnings" | "ipos">("earnings");
  const [newsSourceFilter, setNewsSourceFilter] = useState<string>("all");
  const [tapePaused, setTapePaused] = useState(false);
  const [pausedTrades, setPausedTrades] = useState<NonNullable<typeof flow>["trades"]>([]);
  const [expandedPanels, setExpandedPanels] = useState<Partial<Record<PanelId, boolean>>>({});
  const toggleShowAll = useCallback((id: PanelId) => {
    setExpandedPanels((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);
  const toggleWatch = useCallback((rawSym: string) => {
    const sym = rawSym.trim().toUpperCase();
    if (!/^[A-Z0-9^.=/-]{1,16}$/.test(sym)) return;
    setWatchlist((prev) => (prev.includes(sym) ? prev.filter((s) => s !== sym) : [sym, ...prev].slice(0, 24)));
  }, []);
  const selectSymbol = useCallback((rawSym: string) => {
    const sym = rawSym.trim().toUpperCase();
    if (!/^[A-Z0-9^.=/-]{1,16}$/.test(sym)) return;
    setActiveSymbol(sym);
    setSymbolInput(sym);
  }, []);
  const [tvChannel, setTvChannel] = useState<string>("bloomberg");
  const [tvActive, setTvActive] = useState(false);
  const [customTvInput, setCustomTvInput] = useState("");
  const [customTvEmbed, setCustomTvEmbed] = useState<string | null>(null);

  const computedPanels = useMemo(() => computeAutoFitLayout(panels, autoFit), [panels, autoFit]);
  const visiblePanels = useMemo(() => {
    if (!isMobileViewport) return computedPanels;
    const spec = MOBILE_TABS.find((t) => t.id === mobileTab) ?? MOBILE_TABS[0]!;
    return spec.panels.map((id, idx) => ({
      id,
      cols: 12,
      rows: 1 as PanelRows,
      effectiveCols: 12,
      rowIndex: idx,
      colStart: 1,
      rowStart: idx + 1,
    }));
  }, [computedPanels, isMobileViewport, mobileTab]);

  const { currencies } = useCurrencies();
  const { price, connectionState } = useLivePrice(currency);
  const { points, loading: historyLoading, error: historyError } = usePriceHistory(currency, range);
  const { data: terminal, loading: terminalLoading, refresh: refreshTerminal } = useTerminalData(true);
  const hasFlowPanel = visiblePanels.some((p) => p.id === "order-flow");
  const { flow } = useTerminalFlow(hasFlowPanel);
  const hasSymbolChart = visiblePanels.some((p) => p.id === "symbol-chart");
  const { chart: symbolChart, loading: symbolChartLoading, error: symbolChartError } = useSymbolChart(activeSymbol, symbolRange, hasSymbolChart);
  const hasLiveTvPanel = visiblePanels.some((p) => p.id === "live-tv");
  const { stream: tvStream, loading: tvLoading, refresh: refreshTvStream } = useTerminalTv(
    tvChannel,
    hasLiveTvPanel && !customTvEmbed,
  );

  const live = connectionState === "live" && price?.status === "live";
  const numericPrice = price && Number.isFinite(Number(price.price)) ? Number(price.price) : null;
  const btcPriceUsd = price && Number.isFinite(Number(price.priceUsd)) && Number(price.priceUsd) > 0 ? Number(price.priceUsd) : null;
  const satsPerUsd = btcPriceUsd ? Math.round(100_000_000 / btcPriceUsd) : null;
  const formatCompactMoney = useCallback(
    (value: number | null | undefined) => formatMoneyInUnit(value, quoteUnit, btcPriceUsd),
    [quoteUnit, btcPriceUsd],
  );
  const formatMarketNumber = useCallback(
    (quote: Parameters<typeof formatMarketQuoteInUnit>[0]) => formatMarketQuoteInUnit(quote, quoteUnit, btcPriceUsd),
    [quoteUnit, btcPriceUsd],
  );
  const displayedPoints = useMemo(
    () => (!price || !points.length ? points : [...points, { timestamp: price.marketTimestamp, price: price.price }]),
    [points, price],
  );
  const telemetry = useMemo(() => getMarketTelemetry(displayedPoints), [displayedPoints]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ preset, autoFit, quoteUnit, skin, panels }));
    } catch {
      /* Storage optional */
    }
  }, [preset, autoFit, quoteUnit, skin, panels]);

  useEffect(() => {
    try {
      localStorage.setItem(WATCHLIST_KEY, JSON.stringify(watchlist));
    } catch {
      /* Storage optional */
    }
  }, [watchlist]);

  const customAttemptedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!terminal?.markets) return;
    const known = new Set(terminal.markets.flatMap((m) => [m.symbol.toUpperCase(), m.displaySymbol.toUpperCase()]));
    const missing = watchlist.filter(
      (sym) => !known.has(sym) && !customAttemptedRef.current.has(sym),
    );
    if (!missing.length) return;
    const batch = missing.slice(0, 6);
    for (const sym of batch) customAttemptedRef.current.add(sym);
    const controller = new AbortController();
    void Promise.allSettled(
      batch.map(async (sym) => {
        const res = await fetch(`/api/terminal/chart?symbol=${encodeURIComponent(sym)}&range=5d`, { signal: controller.signal });
        if (!res.ok) return { sym, quote: null as TerminalMarketQuote | null };
        const json = (await res.json()) as { symbol: string; name: string; price: number; changePercent: number | null; currency: string };
        return {
          sym,
          quote: {
            symbol: json.symbol,
            displaySymbol: sym,
            name: json.name,
            category: "stock" as const,
            price: json.price,
            changePercent: json.changePercent,
            currency: json.currency || "USD",
            delayed: true,
          },
        };
      }),
    ).then((results) => {
      if (controller.signal.aborted) return;
      const nextQuotes: Record<string, TerminalMarketQuote> = {};
      const nextFailed: Record<string, boolean> = {};
      for (const r of results) {
        if (r.status === "fulfilled") {
          if (r.value.quote) nextQuotes[r.value.sym] = r.value.quote;
          else nextFailed[r.value.sym] = true;
        }
      }
      if (Object.keys(nextQuotes).length > 0) setCustomQuotes((prev) => ({ ...prev, ...nextQuotes }));
      if (Object.keys(nextFailed).length > 0) setCustomQuoteFailed((prev) => ({ ...prev, ...nextFailed }));
    });
    return () => controller.abort();
  }, [terminal?.markets, watchlist]);

  useEffect(() => {
    if (numericPrice == null) return;
    const prev = prevBtcPriceRef.current;
    prevBtcPriceRef.current = numericPrice;
    if (prev == null || prev === numericPrice) return;
    setBtcTickFlash(numericPrice > prev ? "up" : "down");
    const t = window.setTimeout(() => setBtcTickFlash(null), 550);
    return () => window.clearTimeout(t);
  }, [numericPrice]);

  useEffect(() => {
    if (cmdOpen) {
      window.setTimeout(() => cmdInputRef.current?.focus(), 10);
    }
  }, [cmdOpen]);

  useEffect(() => {
    if (!price) return;
    document.title = `${formatPrice(price.price, currency)} (${formatPercent(price.change24h)}) · Free Bitcoin Bloomberg Terminal | PRICEB.TC`;
  }, [price, currency]);

  useEffect(() => {
    return () => {
      document.title = "Free Bitcoin Bloomberg Terminal — Live Crypto Finance Terminal | PRICEB.TC";
      if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(CUSTOM_DESKS_KEY, JSON.stringify(customDesks));
    } catch {
      /* Storage optional */
    }
  }, [customDesks]);

  useEffect(() => {
    const timer = window.setInterval(() => setWorldClocks(getWorldMarketClocks()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 780px)");
    const onChange = () => setIsMobileViewport(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const cycleQuoteUnit = useCallback(() => {
    setQuoteUnit((curr) => (curr === "usd" ? "btc" : curr === "btc" ? "sats" : "usd"));
  }, []);

  const handleMainTouchStart = useCallback((e: React.TouchEvent<HTMLElement>) => {
    if (!isMobileViewport || maximized !== null || e.touches.length !== 1) {
      swipeStartRef.current = null;
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest(".hero__chart, .t-sym-chart, .t-table-wrap, .currency-chips, .chart-bar, .t-filter-pills, .t-chip-bar, .t-fx-matrix, .t-tv-channels, .t-tv-stage, .terminal-mobile-dock, input, textarea, select")) {
      swipeStartRef.current = null;
      return;
    }
    const touch = e.touches[0]!;
    if (touch.clientX < 24 || touch.clientX > window.innerWidth - 24) {
      swipeStartRef.current = null;
      return;
    }
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY, t: Date.now() };
  }, [isMobileViewport, maximized]);

  const handleMainTouchEnd = useCallback((e: React.TouchEvent<HTMLElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || !isMobileViewport || maximized !== null || e.changedTouches.length !== 1) return;
    const touch = e.changedTouches[0]!;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    const dt = Date.now() - start.t;
    if (dt > 550 || Math.abs(dx) < 68 || Math.abs(dx) < Math.abs(dy) * 1.6) return;
    const currIdx = MOBILE_TABS.findIndex((t) => t.id === mobileTab);
    if (currIdx === -1) return;
    const nextIdx = dx < 0 ? currIdx + 1 : currIdx - 1;
    if (nextIdx >= 0 && nextIdx < MOBILE_TABS.length) {
      setMaximized(null);
      setMobileTab(MOBILE_TABS[nextIdx]!.id);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [isMobileViewport, maximized, mobileTab]);

  const handleMainTouchCancel = useCallback(() => {
    swipeStartRef.current = null;
  }, []);

  const applyPreset = useCallback((id: PresetId, adoptUnit = false) => {
    const spec = PRESETS[id];
    setPreset(id);
    setPanels(spec.panels);
    if (adoptUnit && spec.recommendedUnit) setQuoteUnit(spec.recommendedUnit);
    if (adoptUnit && spec.recommendedSkin) setSkin(spec.recommendedSkin);
    setMaximized(null);
    setDesksOpen(false);
  }, []);

  const saveCurrentDesk = useCallback(() => {
    const name = newDeskName.trim() || `My Desk ${customDesks.length + 1}`;
    const entry: SavedCustomDesk = {
      id: `desk-${Date.now()}`,
      name: name.slice(0, 28),
      panels,
      unit: quoteUnit,
      skin,
    };
    setCustomDesks((prev) => [entry, ...prev].slice(0, 4));
    setNewDeskName("");
  }, [customDesks.length, newDeskName, panels, quoteUnit, skin]);

  const loadCustomDesk = useCallback((desk: SavedCustomDesk) => {
    const valid = desk.panels.filter((p) => p.id in PANEL_META);
    if (valid.length === 0) return;
    setPreset("custom");
    setPanels(valid);
    setQuoteUnit(desk.unit);
    setSkin(desk.skin);
    setMaximized(null);
    setDesksOpen(false);
  }, []);

  const deleteCustomDesk = useCallback((id: string) => {
    setCustomDesks((prev) => prev.filter((d) => d.id !== id));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCmdOpen((v) => !v);
        setCmdQuery("");
        setCmdIndex(0);
        return;
      }
      if (event.key === "Escape") {
        if (cmdOpen) { setCmdOpen(false); return; }
        if (mobileMenuOpen) { setMobileMenuOpen(false); return; }
        if (mobileToolsOpen) { setMobileToolsOpen(false); return; }
        if (desksOpen) { setDesksOpen(false); return; }
        if (helpOpen) { setHelpOpen(false); return; }
        if (inspectedQuote) { setInspectedQuote(null); return; }
        if (maximized) { setMaximized(null); return; }
        if (drawerOpen) { setDrawerOpen(false); return; }
        if (zenMode) { setZenMode(false); return; }
      }
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (event.key === "`" || event.key === "/") {
        event.preventDefault();
        setCmdOpen(true);
        setCmdQuery("");
        setCmdIndex(0);
        return;
      }
      if (event.key === "?") {
        event.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }
      const presetOrder: PresetId[] = ["full", "btc-std", "equities", "trader", "macro", "tv", "intel", "focus"];
      const digit = Number(event.key);
      if (digit >= 1 && digit <= presetOrder.length) {
        applyPreset(presetOrder[digit - 1]!);
        return;
      }
      if (event.key.toLowerCase() === "f" && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        setZenMode((v) => !v);
        return;
      }
      if (event.key.toLowerCase() === "r" && !event.ctrlKey && !event.metaKey) {
        void refreshTerminal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [applyPreset, cmdOpen, desksOpen, drawerOpen, helpOpen, inspectedQuote, maximized, mobileMenuOpen, mobileToolsOpen, refreshTerminal, zenMode]);

  const jumpToPanel = useCallback((id: PanelId) => {
    if (isMobileViewport) {
      setMobileTab(findMobileTabForPanel(id));
      setMobileMenuOpen(false);
    } else {
      setPanels((prev) => {
        if (prev.some((p) => p.id === id)) return prev;
        setPreset("custom");
        return [...prev, { id, cols: PANEL_META[id].defaultCols, rows: PANEL_META[id].defaultRows }];
      });
    }
    setFocusedPanel(id);
    window.setTimeout(() => {
      const el = document.getElementById(`panel-${id}`);
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
    window.setTimeout(() => setFocusedPanel((curr) => (curr === id ? null : curr)), 1800);
  }, [isMobileViewport]);

  const handleQuoteClick = useCallback((quote: TerminalMarketQuote) => {
    if (hasSymbolChart) {
      selectSymbol(quote.symbol);
      setChartPulse(true);
      window.setTimeout(() => setChartPulse(false), 750);
    } else {
      setInspectedQuote(quote);
    }
  }, [hasSymbolChart, selectSymbol]);

  const togglePanel = useCallback((id: PanelId) => {
    setPreset("custom");
    setPanels((prev) => {
      const existingIdx = prev.findIndex((p) => p.id === id);
      if (existingIdx !== -1) {
        if (prev.length === 1) return prev;
        const removed = prev[existingIdx]!;
        setHiddenUndo({ item: removed, index: existingIdx });
        if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
        undoTimerRef.current = window.setTimeout(() => setHiddenUndo(null), 4_500);
        return prev.filter((p) => p.id !== id);
      }
      return [...prev, { id, cols: PANEL_META[id].defaultCols, rows: PANEL_META[id].defaultRows }];
    });
  }, []);

  const undoHidePanel = useCallback(() => {
    if (!hiddenUndo) return;
    const { item, index } = hiddenUndo;
    setPanels((prev) => {
      if (prev.some((p) => p.id === item.id)) return prev;
      const copy = [...prev];
      copy.splice(Math.min(index, copy.length), 0, item);
      return copy;
    });
    setHiddenUndo(null);
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
  }, [hiddenUndo]);

  const toggleHeight = useCallback((id: PanelId) => {
    setPreset("custom");
    setPanels((prev) => togglePanelRows(prev, id));
  }, []);

  const cycleSize = useCallback((id: PanelId) => {
    setPreset("custom");
    setPanels((prev) => {
      const current = prev.find((p) => p.id === id);
      if (!current) return prev;
      const nextCols = COL_STEPS.find((step) => step > current.cols) ?? COL_STEPS[0];
      return autoFit ? resizePanelWithAutoBalance(prev, id, nextCols) : prev.map((p) => (p.id === id ? { ...p, cols: nextCols } : p));
    });
  }, [autoFit]);

  const movePanel = useCallback((fromId: PanelId, toId: PanelId) => {
    if (fromId === toId) return;
    setPreset("custom");
    setPanels((prev) => reorderPanels(prev, fromId, toId));
  }, []);

  const startResize = useCallback((id: PanelId, startCols: number, event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const gridEl = gridRef.current;
    if (!gridEl) return;
    const gridWidth = gridEl.getBoundingClientRect().width;
    if (gridWidth <= 0) return;

    const startX = event.clientX;
    const colWidth = gridWidth / 12;
    setResizingId(id);
    setPreset("custom");

    const onMove = (moveEvent: PointerEvent) => {
      const deltaCols = Math.round((moveEvent.clientX - startX) / colWidth);
      const targetCols = clampCols(startCols + deltaCols);
      setPanels((prev) =>
        autoFit ? resizePanelWithAutoBalance(prev, id, targetCols) : prev.map((p) => (p.id === id ? { ...p, cols: targetCols } : p)),
      );
    };

    const onUp = () => {
      setResizingId(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  }, [autoFit]);

  const nudgePanel = useCallback((id: PanelId, delta: -1 | 1) => {
    setPreset("custom");
    setPanels((prev) => {
      const idx = prev.findIndex((p) => p.id === id);
      const next = idx + delta;
      if (idx === -1 || next < 0 || next >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(next, 0, moved!);
      return copy;
    });
  }, []);

  const shareLayout = async () => {
    const encoded = panels.map((p) => `${p.id}:${p.cols}x${normalizeRows(p.rows)}`).join(",");
    const url = `${window.location.origin}/?panels=${encodeURIComponent(encoded)}&unit=${quoteUnit}&skin=${skin}`;
    try {
      await navigator.clipboard.writeText(url);
      setSharedCopied(true);
      window.setTimeout(() => setSharedCopied(false), 1800);
    } catch {
      /* Clipboard optional */
    }
  };

  const getPanelStudioHref = (id: PanelId): string | null => {
    const map: Partial<Record<PanelId, string>> = {
      "btc-chart": "btc-price",
      "symbol-chart": "symbol-chart",
      heatmap: "heatmap",
      "order-flow": "order-flow",
      "digital-credit": "digital-credit",
      "sec-filings": "sec-filings",
      "us-macro": "us-macro",
      "options-venues": "options-venues",
      stocks: "stocks",
      forex: "forex-matrix",
      calendars: "calendars",
      predictions: "predictions",
      treasuries: "treasuries",
      geopolitics: "geopolitics",
      security: "security",
      indices: "indices",
      commodities: "commodities",
      derivatives: "derivatives",
      onchain: "onchain",
      "news-wire": "news-wire",
    };
    const mod = map[id];
    if (!mod) return null;
    const qs = new URLSearchParams({ mode: "overlay", module: mod, unit: quoteUnit, skin });
    if (id === "symbol-chart") {
      qs.set("symbol", activeSymbol);
      qs.set("chartMode", symbolChartMode);
      qs.set("chartRange", symbolRange);
    } else if (id === "heatmap" && heatmapFilter !== "all") {
      qs.set("filter", heatmapFilter);
    } else if (id === "predictions" && pmFilter !== "all") {
      qs.set("filter", pmFilter);
    } else if (id === "commodities" && commodityFilter !== "all") {
      qs.set("filter", commodityFilter);
    } else if (id === "calendars") {
      qs.set("filter", calendarTab);
    } else if (id === "treasuries") {
      qs.set("filter", treasuryTab);
    } else if (id === "security" && secFilter !== "all") {
      qs.set("filter", secFilter);
    } else if (id === "news-wire" && newsSourceFilter !== "all") {
      qs.set("filter", newsSourceFilter);
    } else if (id === "forex") {
      qs.set("filter", forexFilter === "major" || forexFilter === "latam" ? forexFilter : "5x5");
    } else if (id === "digital-credit" && dcFilter !== "all") {
      qs.set("filter", dcFilter);
    } else if (id === "sec-filings" && secFilingFilter !== "all") {
      qs.set("filter", secFilingFilter);
    } else if (id === "us-macro") {
      qs.set("filter", macroTab);
    }
    return `/studio?${qs.toString()}`;
  };

  const indices = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "index"), [terminal?.markets]);
  const commodities = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "commodity"), [terminal?.markets]);
  const filteredCommodities = useMemo(
    () => (commodityFilter === "all" ? commodities : commodities.filter((c) => c.subCategory === commodityFilter)),
    [commodities, commodityFilter],
  );
  const stocks = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "stock" && m.subCategory !== "etf"), [terminal?.markets]);
  const spotEtfs = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "stock" && m.subCategory === "etf"), [terminal?.markets]);
  const forexPairs = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "forex"), [terminal?.markets]);
  const filteredForex = useMemo(
    () => (forexFilter === "all" || forexFilter === "matrix" ? forexPairs : forexPairs.filter((f) => f.subCategory === forexFilter)),
    [forexFilter, forexPairs],
  );
  const fxUsdRates = useMemo(() => {
    const bySym = new Map(forexPairs.map((q) => [q.displaySymbol.toUpperCase(), q]));
    const getUsdPer = (code: string): { now: number; prev: number } | null => {
      if (code === "USD") return { now: 1, prev: 1 };
      const direct = bySym.get(`${code}/USD`);
      if (direct && direct.price > 0) {
        const prev =
          direct.previousClose && direct.previousClose > 0
            ? direct.previousClose
            : direct.changePercent != null
              ? direct.price / (1 + direct.changePercent / 100)
              : direct.price;
        return { now: direct.price, prev };
      }
      const inv = bySym.get(`USD/${code}`);
      if (inv && inv.price > 0) {
        const prevInv =
          inv.previousClose && inv.previousClose > 0
            ? inv.previousClose
            : inv.changePercent != null
              ? inv.price / (1 + inv.changePercent / 100)
              : inv.price;
        return { now: 1 / inv.price, prev: 1 / prevInv };
      }
      return null;
    };
    const codes = ["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "CAD"] as const;
    const map: Record<string, { now: number; prev: number }> = {};
    for (const c of codes) {
      const r = getUsdPer(c);
      if (r) map[c] = r;
    }
    return { map, bySym };
  }, [forexPairs]);
  const rates = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "rate"), [terminal?.markets]);
  const heatmapItems = useMemo(() => {
    const all = (terminal?.markets ?? []).filter((m) => m.category !== "rate");
    if (heatmapFilter === "stocks") return all.filter((m) => m.category === "stock" && m.subCategory !== "etf" && m.subCategory !== "crypto");
    if (heatmapFilter === "crypto") return all.filter((m) => m.subCategory === "crypto" || m.subCategory === "etf");
    if (heatmapFilter === "commodities") return all.filter((m) => m.category === "commodity");
    if (heatmapFilter === "forex") return all.filter((m) => m.category === "forex");
    // Balanced multi-asset overview: flagship Stocks + Crypto proxies + Indices + Commodities
    const priority = ["NVDA", "AAPL", "MSFT", "TSLA", "MSTR", "COIN", "IBIT", "XAU", "WTI", "SPX", "NDX", "GOOGL", "AMZN", "META", "AMD", "XAG", "EUR/USD", "BRENT"];
    const rankOf = (sym: string) => {
      const idx = priority.indexOf(sym);
      return idx === -1 ? 999 : idx;
    };
    return [...all]
      .filter((m) => m.category === "stock" || m.category === "commodity" || m.category === "index" || m.displaySymbol === "EUR/USD")
      .sort((a, b) => rankOf(a.displaySymbol) - rankOf(b.displaySymbol));
  }, [heatmapFilter, terminal?.markets]);
  const watchlistQuotes = useMemo(() => {
    const map = new Map<string, TerminalMarketQuote>();
    for (const q of terminal?.markets ?? []) {
      map.set(q.symbol.toUpperCase(), q);
      map.set(q.displaySymbol.toUpperCase(), q);
    }
    return watchlist.map((sym) => map.get(sym) ?? customQuotes[sym] ?? {
      symbol: sym,
      displaySymbol: sym,
      name: sym,
      category: "stock" as const,
      price: Number.NaN,
      changePercent: null,
      currency: "USD",
      delayed: true,
    });
  }, [customQuotes, terminal?.markets, watchlist]);
  const filteredNews = useMemo(() => {
    const all = terminal?.news ?? [];
    if (newsSourceFilter === "all") return all;
    if (newsSourceFilter === "crypto") return all.filter((n) => /coindesk|cointelegraph|bitcoin/i.test(n.source));
    return all.filter((n) => n.source.toLowerCase().includes(newsSourceFilter));
  }, [newsSourceFilter, terminal?.news]);
  const spx = indices.find((i) => i.displaySymbol === "SPX");
  const dxy = indices.find((i) => i.displaySymbol === "DXY");
  const us10y = rates.find((r) => r.displaySymbol === "US10Y");
  const gold = commodities.find((c) => c.displaySymbol === "XAU");
  const wti = commodities.find((c) => c.displaySymbol === "WTI");
  const wheat = commodities.find((c) => c.displaySymbol === "WHEAT");

  const predictionMarkets = useMemo(() => terminal?.predictions?.markets ?? [], [terminal?.predictions?.markets]);
  const filteredPredictions = useMemo(
    () => (pmFilter === "all" ? predictionMarkets : predictionMarkets.filter((m) => m.category === pmFilter)),
    [predictionMarkets, pmFilter],
  );

  const commandItems = useMemo(() => {
    if (!cmdOpen) return [];
    type CmdItem = { code: string; label: string; hint: string; run: () => void };
    const list: CmdItem[] = [
      ...ALL_PANEL_IDS.map((id) => ({
        code: PANEL_META[id].mnemonic,
        label: PANEL_META[id].title,
        hint: "Jump / Open panel",
        run: () => jumpToPanel(id),
      })),
      { code: "DESKS", label: "Open Predefined Workspace Desks & Templates", hint: "Layouts", run: () => setDesksOpen(true) },
      { code: "SATS", label: "Price everything in Satoshis", hint: "Unit", run: () => setQuoteUnit("sats") },
      { code: "BTC", label: "Price everything in Bitcoin (BTC)", hint: "Unit", run: () => setQuoteUnit("btc") },
      { code: "USD", label: "Price everything in US Dollars", hint: "Unit", run: () => setQuoteUnit("usd") },
      ...SKIN_OPTIONS.map((s) => ({
        code: s.cmd,
        label: `${s.label} Terminal Skin`,
        hint: "Theme",
        run: () => setSkin(s.id),
      })),
      { code: "FULL", label: "Desk: Full Bento (15 panels)", hint: "Layout", run: () => applyPreset("full") },
      { code: "BTCSTD", label: "Desk: BTC Standard (Digital Credit, SEC, Options)", hint: "Layout", run: () => applyPreset("btc-std", true) },
      { code: "EQUITIES", label: "Desk: Wall St & Equities (Heatmap, SEC, Calendars)", hint: "Layout", run: () => applyPreset("equities") },
      { code: "TRADER", label: "Desk: Pro Crypto Trader (Flow, Perps, Options)", hint: "Layout", run: () => applyPreset("trader") },
      { code: "MACRO", label: "Desk: Macro & Central Banks (FRED, FX, GDP)", hint: "Layout", run: () => applyPreset("macro") },
      { code: "DESKTV", label: "Desk: Broadcast + Live Financial TV", hint: "Layout", run: () => applyPreset("tv") },
      { code: "INTEL", label: "Desk: Intel & Risk (Polymarket, Cyber, Geo, SEC)", hint: "Layout", run: () => applyPreset("intel") },
      { code: "FOCUS", label: "Desk: Minimal 4-Panel Focus", hint: "Layout", run: () => applyPreset("focus") },
      { code: "ZEN", label: "Toggle Zen Fullscreen Mode (F)", hint: "View", run: () => setZenMode((v) => !v) },
      { code: "HELP", label: "Keyboard Shortcuts Cheat-Sheet (?)", hint: "Help", run: () => setHelpOpen(true) },
      { code: "BENTO", label: "Toggle Bento Auto-Fit ON/OFF", hint: "Layout", run: () => setAutoFit((v) => !v) },
      { code: "RESET", label: "Reset default workspace", hint: "Layout", run: () => applyPreset("full") },
      ...(terminal?.markets ?? []).map((q) => ({
        code: `CHART ${q.displaySymbol}`,
        label: `Chart ${q.name} (${formatMarketNumber(q)})`,
        hint: "Load chart",
        run: () => {
          selectSymbol(q.symbol);
          jumpToPanel("symbol-chart");
        },
      })),
      ...(terminal?.markets ?? []).map((q) => ({
        code: `DES ${q.displaySymbol}`,
        label: `${q.name} (${formatMarketNumber(q)})`,
        hint: "Inspect asset",
        run: () => setInspectedQuote(q),
      })),
    ];
    const q = cmdQuery.trim().toLowerCase();
    if (!q) return list.slice(0, 14);
    const cleaned = q.replace(/^des\s+/, "");
    const score = (item: CmdItem): number | null => {
      const code = item.code.toLowerCase();
      const label = item.label.toLowerCase();
      if (code === q || (cleaned !== q && code === `des ${cleaned}`)) return 0;
      if (code.startsWith(q)) return 1;
      if (code.includes(q) || (cleaned.length > 0 && code.includes(cleaned))) return 2;
      if (label.startsWith(q)) return 3;
      if (label.includes(q) || (cleaned.length > 0 && label.includes(cleaned))) return 4;
      return null;
    };
    return list
      .map((item, idx) => ({ item, idx, rank: score(item) }))
      .filter((entry): entry is { item: CmdItem; idx: number; rank: number } => entry.rank !== null)
      .sort((a, b) => a.rank - b.rank || a.idx - b.idx)
      .slice(0, 14)
      .map((entry) => entry.item);
  }, [applyPreset, cmdOpen, cmdQuery, formatMarketNumber, jumpToPanel, selectSymbol, terminal?.markets]);

  const chokepoints = useMemo(() => terminal?.geopolitics?.chokepoints ?? [], [terminal?.geopolitics?.chokepoints]);
  const disruptedRoutesCount = useMemo(() => chokepoints.filter((c) => c.status === "disrupted").length, [chokepoints]);
  const watchRoutesCount = useMemo(() => chokepoints.filter((c) => c.status === "watch").length, [chokepoints]);
  const filteredGeoHeadlines = useMemo(() => {
    const all = terminal?.geopolitics?.headlines ?? [];
    if (geoTopic === "all") return all;
    return all.filter((h) => h.topic === geoTopic);
  }, [terminal?.geopolitics?.headlines, geoTopic]);

  const securityAlerts = useMemo(() => terminal?.security?.alerts ?? [], [terminal?.security?.alerts]);
  const securityCounts = terminal?.security?.counts;
  const filteredSecurityAlerts = useMemo(
    () => (secFilter === "all" ? securityAlerts : securityAlerts.filter((a) => a.category === secFilter)),
    [securityAlerts, secFilter],
  );

  const allCountries = useMemo(() => {
    if (terminal?.countries?.length) return terminal.countries;
    return (terminal?.gdp ?? []).map((g) => ({
      code: g.code,
      iso2: g.code.slice(0, 2),
      country: g.country,
      region: "Global",
      gdpUsd: g.gdpUsd,
      gdpYear: g.year,
      inflationPercent: null,
      inflationYear: null,
      gdpGrowthPercent: null,
      growthYear: null,
    }));
  }, [terminal?.countries, terminal?.gdp]);

  const btcNationRank = useMemo(() => {
    if (!terminal?.btcMarketCapUsd || !allCountries.length) return null;
    const higher = allCountries.filter((c) => c.gdpUsd != null && c.gdpUsd > terminal.btcMarketCapUsd!).length;
    return higher + 1;
  }, [allCountries, terminal?.btcMarketCapUsd]);

  const filteredCountries = useMemo(() => {
    const q = countryQuery.trim().toLowerCase();
    const regionRule = REGION_FILTERS.find((r) => r.id === countryRegion)?.pattern ?? null;
    type CountryDisplayRow = {
      code: string;
      country: string;
      region: string;
      gdpUsd: number | null;
      gdpYear: string | null;
      inflationPercent: number | null;
      gdpGrowthPercent: number | null;
      isBtc?: boolean;
    };

    const base: CountryDisplayRow[] = allCountries
      .filter((c) => {
        if (regionRule && !regionRule.test(c.region)) return false;
        if (q && !c.country.toLowerCase().includes(q) && !c.code.toLowerCase().includes(q) && !c.region.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .map((c) => ({ ...c }));

    const includeBtc =
      terminal?.btcMarketCapUsd != null &&
      countrySort === "gdp" &&
      countryRegion === "all" &&
      (q === "" || "bitcoin".includes(q) || "btc".includes(q));

    if (includeBtc) {
      base.push({
        code: "BTC",
        country: "Bitcoin Market Cap (Live)",
        region: "Global Decentralized",
        gdpUsd: terminal.btcMarketCapUsd,
        gdpYear: "LIVE",
        inflationPercent: 0.83,
        gdpGrowthPercent: null,
        isBtc: true,
      });
    }

    return base.sort((a, b) => {
      if (countrySort === "inflation") return (b.inflationPercent ?? -999) - (a.inflationPercent ?? -999);
      if (countrySort === "growth") return (b.gdpGrowthPercent ?? -999) - (a.gdpGrowthPercent ?? -999);
      return (b.gdpUsd ?? -1) - (a.gdpUsd ?? -1);
    });
  }, [allCountries, countryQuery, countryRegion, countrySort, terminal?.btcMarketCapUsd]);

  const selectedTv = TV_CHANNELS.find((c) => c.id === tvChannel) ?? TV_CHANNELS[0];
  const resolvedTv = !customTvEmbed && tvStream?.id === selectedTv.id ? tvStream : null;
  const tvResolving = !customTvEmbed && tvLoading && !resolvedTv;
  const activeTvSrc =
    customTvEmbed ??
    resolvedTv?.embedUrl ??
    `https://www.youtube-nocookie.com/embed/live_stream?channel=${selectedTv.channelId}&autoplay=1&mute=1`;
  const activeTvWatchUrl =
    resolvedTv?.watchUrl ?? `https://www.youtube.com/channel/${selectedTv.channelId}/live`;

  const totalGridRows = useMemo(
    () => Math.max(1, ...computedPanels.map((p) => p.rowIndex + p.rows)),
    [computedPanels],
  );
  const useLeadTallRow = useMemo(() => {
    if (totalGridRows !== 4) return false;
    const btcPanel = computedPanels.find((p) => p.id === "btc-chart");
    return btcPanel != null && btcPanel.rowIndex === 0 && btcPanel.rows === 1;
  }, [computedPanels, totalGridRows]);

  const renderPanelContent = (id: PanelId, isExpanded: boolean, cols: number) => {
    const showAll = Boolean(expandedPanels[id]);
    const wideGrid = cols >= 5 || isExpanded;
    switch (id) {
      case "btc-chart":
        return (
          <>
            <div className="t-btc-head">
              <div className="t-btc-head__left">
                <div className={`t-btc-price${btcTickFlash ? ` is-tick-${btcTickFlash}` : ""}`}>
                  {quoteUnit === "sats" && satsPerUsd
                    ? `${satsPerUsd.toLocaleString("en-US")} sats / $1`
                    : price
                      ? formatPrice(price.price, currency)
                      : "—"}
                </div>
                <div className="t-btc-meta">
                  <span className={price && price.change24h >= 0 ? "is-positive" : "is-negative"}>
                    {price ? `${formatPercent(price.change24h)}` : "—"}
                  </span>
                  {quoteUnit === "sats" ? (
                    <span>1 BTC = <strong>{price ? formatPrice(price.price, currency) : "—"}</strong></span>
                  ) : (
                    <span>
                      <strong>{satsPerUsd ? satsPerUsd.toLocaleString("en-US") : "—"}</strong> sats/$
                    </span>
                  )}
                  {isExpanded && price?.high24h && <span>H {formatPrice(price.high24h, currency)}</span>}
                  {isExpanded && price?.low24h && <span>L {formatPrice(price.low24h, currency)}</span>}
                </div>
              </div>
              <CurrencyChips value={currency} onChange={setCurrency} currencies={currencies} />
            </div>
            <MarketChart
              currency={currency}
              range={range}
              onRange={setRange}
              wide={false}
              points={displayedPoints}
              positive={(telemetry?.changePercent ?? 0) >= 0}
              showVolume={currency === "USD"}
              loading={historyLoading}
              error={historyError}
            />
          </>
        );

      case "symbol-chart": {
        const watched = watchlist.includes(activeSymbol.toUpperCase());
        const quoteMatch = (terminal?.markets ?? []).find(
          (m) => m.symbol.toUpperCase() === activeSymbol.toUpperCase() || m.displaySymbol.toUpperCase() === activeSymbol.toUpperCase(),
        );
        const prettySym =
          quoteMatch?.displaySymbol ??
          (/^[A-Z]{6}=X$/.test(activeSymbol) ? `${activeSymbol.slice(0, 3)}/${activeSymbol.slice(3, 6)}` : symbolChart?.symbol ?? activeSymbol);
        const displayPrice = symbolChart?.price ?? quoteMatch?.price ?? null;
        const displayChange = symbolRange === "1d" && quoteMatch?.changePercent != null
          ? quoteMatch.changePercent
          : symbolChart?.changePercent ?? quoteMatch?.changePercent ?? null;
        const displayCurrency = symbolChart?.currency ?? quoteMatch?.currency ?? "USD";
        const positive = (displayChange ?? 0) >= 0;
        return (
          <>
            <form
              className="t-chart-form"
              onSubmit={(e) => {
                e.preventDefault();
                selectSymbol(symbolInput);
              }}
            >
              <input
                type="text"
                list="terminal-symbol-list"
                className="t-country-search"
                aria-label="Symbol ticker"
                placeholder="Ticker (NVDA, AAPL, GC=F, EURUSD=X…)"
                value={symbolInput}
                onChange={(e) => setSymbolInput(e.target.value.toUpperCase())}
              />
              <button type="submit" className="t-more-btn">Go</button>
              <button
                type="button"
                className={`t-star-btn${watched ? " is-watched" : ""}`}
                title={watched ? "Remove from Watchlist" : "Add to Watchlist"}
                aria-label={watched ? `Remove ${activeSymbol} from Watchlist` : `Add ${activeSymbol} to Watchlist`}
                onClick={() => toggleWatch(activeSymbol)}
              >
                {watched ? "★" : "☆"}
              </button>
              {quoteMatch && (
                <button type="button" className="t-more-btn" onClick={() => setInspectedQuote(quoteMatch)}>DES</button>
              )}
            </form>
            <div className="t-mini-bar">
              <div className="t-sym-head">
                <strong>{prettySym}</strong>
                <span className="t-sym-price">
                  {displayPrice != null
                    ? formatChartPriceInUnit(displayPrice, displayCurrency, quoteUnit, btcPriceUsd)
                    : "—"}
                </span>
                {displayChange != null && (
                  <em className={positive ? "is-positive" : "is-negative"} title={`Change over ${symbolRange.toUpperCase()} timeframe`}>
                    {formatPercent(displayChange)} <small>{symbolRange.toUpperCase()}</small>
                  </em>
                )}
              </div>
              <div className="t-filter-pills" role="group" aria-label="Chart range">
                {(["1d", "5d", "1mo", "6mo", "1y"] as const).map((r) => (
                  <button key={r} type="button" aria-pressed={symbolRange === r} onClick={() => setSymbolRange(r)}>
                    {r.toUpperCase()}
                  </button>
                ))}
                <button
                  type="button"
                  aria-pressed={symbolChartMode === "candles"}
                  onClick={() => setSymbolChartMode((m) => (m === "line" ? "candles" : "line"))}
                  title="Toggle Line / Candles"
                >
                  {symbolChartMode === "line" ? "OHLC" : "Line"}
                </button>
              </div>
            </div>
            {isExpanded && (
              <div className="t-mini-bar">
                <div className="t-filter-pills" role="group" aria-label="Quick chart symbols">
                  {QUICK_CHART_SYMBOLS.map((sym) => (
                    <button key={sym} type="button" aria-pressed={activeSymbol === sym} onClick={() => selectSymbol(sym)}>
                      {sym.replace("=X", "").replace("=F", "")}
                    </button>
                  ))}
                </div>
                {symbolChart?.fiftyTwoWeekLow != null && symbolChart?.fiftyTwoWeekHigh != null && (
                  <span className="t-mini-metric">
                    52W {formatChartPriceInUnit(symbolChart.fiftyTwoWeekLow, displayCurrency, quoteUnit, btcPriceUsd)}–{formatChartPriceInUnit(symbolChart.fiftyTwoWeekHigh, displayCurrency, quoteUnit, btcPriceUsd)}
                  </span>
                )}
              </div>
            )}
            {symbolChart && symbolChart.points.length >= 2 ? (
              <SymbolChartCanvas
                points={symbolChart.points}
                mode={symbolChartMode}
                positive={positive}
                currency={displayCurrency}
                range={symbolRange}
                previousClose={symbolChart.previousClose}
                quoteUnit={quoteUnit}
                btcPriceUsd={btcPriceUsd}
              />
            ) : symbolChartLoading ? (
              <div className="t-sym-chart t-skeleton-box" aria-label={`Loading ${activeSymbol} chart`} />
            ) : (
              <p className="t-muted-note">
                {symbolChartError ?? `Enter any stock, ETF, FX, or futures symbol.`}
              </p>
            )}
          </>
        );
      }

      case "heatmap": {
        const cap = showAll ? heatmapItems.length : isExpanded ? 18 : wideGrid ? 12 : 9;
        const tiles = heatmapItems.slice(0, cap);
        const advancers = heatmapItems.filter((q) => (q.changePercent ?? 0) > 0).length;
        const decliners = heatmapItems.filter((q) => (q.changePercent ?? 0) < 0).length;
        const heatClass = (chg: number | null) => {
          if (chg == null) return "is-heat-flat";
          if (chg >= 3) return "is-heat-up-3";
          if (chg >= 1.5) return "is-heat-up-2";
          if (chg >= 0.35) return "is-heat-up-1";
          if (chg <= -3) return "is-heat-dn-3";
          if (chg <= -1.5) return "is-heat-dn-2";
          if (chg <= -0.35) return "is-heat-dn-1";
          return "is-heat-flat";
        };
        return (
          <>
            <div className="t-mini-bar">
              <div className="t-filter-pills" role="group" aria-label="Filter market heatmap">
                {([
                  ["all", "All"],
                  ["stocks", "Stocks"],
                  ["crypto", "Crypto"],
                  ["commodities", "Cmd"],
                  ["forex", "FX"],
                ] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={heatmapFilter === key} onClick={() => setHeatmapFilter(key)}>
                    {label}
                  </button>
                ))}
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                {heatmapItems.length > 0 && (
                  <span className="t-mini-metric" title="Market breadth: advancing vs declining">
                    <b className="is-positive">{advancers}▲</b> <b className="is-negative">{decliners}▼</b>
                  </span>
                )}
                {(heatmapItems.length > cap || showAll) && (
                  <button type="button" className="t-more-btn" onClick={() => toggleShowAll("heatmap")}>
                    {showAll ? "Compact" : `+${heatmapItems.length - cap}`}
                  </button>
                )}
              </div>
            </div>
            {tiles.length > 0 ? (
              <div className="t-heatmap-grid">
                {tiles.map((q) => (
                  <button
                    key={q.symbol}
                    type="button"
                    className={`t-heat-tile ${heatClass(q.changePercent)}${activeSymbol === q.symbol ? " is-selected" : ""}`}
                    title={`${q.name} (${formatMarketNumber(q)}) — click to ${hasSymbolChart ? "chart" : "inspect"}, double-click for DES`}
                    onClick={() => handleQuoteClick(q)}
                    onDoubleClick={() => setInspectedQuote(q)}
                  >
                    <strong>{q.displaySymbol}</strong>
                    <span>{q.changePercent == null ? "—" : formatPercent(q.changePercent)}</span>
                    {(wideGrid || isExpanded) && <small>{formatMarketNumber(q)}</small>}
                  </button>
                ))}
              </div>
            ) : terminalLoading ? (
              <div className="t-heatmap-grid">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="t-heat-tile t-skeleton-box" aria-hidden="true" />
                ))}
              </div>
            ) : (
              <p className="t-muted-note">Market quotes syncing…</p>
            )}
          </>
        );
      }

      case "forex": {
        const fxCap = showAll || isExpanded || forexFilter !== "all" ? filteredForex.length : wideGrid ? 12 : 4;
        const visibleFx = filteredForex.slice(0, fxCap);
        const matrixCodes = (wideGrid || isExpanded
          ? ["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "CAD"]
          : ["USD", "EUR", "GBP", "JPY", "CHF"]) as readonly string[];
        const fxHeatClass = (chg: number | null) => {
          if (chg == null) return "is-heat-flat";
          if (chg >= 0.75) return "is-heat-up-3";
          if (chg >= 0.25) return "is-heat-up-2";
          if (chg > 0.03) return "is-heat-up-1";
          if (chg <= -0.75) return "is-heat-dn-3";
          if (chg <= -0.25) return "is-heat-dn-2";
          if (chg < -0.03) return "is-heat-dn-1";
          return "is-heat-flat";
        };
        const formatFxPips = (q: TerminalMarketQuote): string | null => {
          const prev =
            q.previousClose && q.previousClose > 0
              ? q.previousClose
              : q.changePercent != null
                ? q.price / (1 + q.changePercent / 100)
                : null;
          if (prev == null || !Number.isFinite(prev)) return null;
          const diff = q.price - prev;
          const isJpyOrLarge = q.displaySymbol.includes("JPY") || q.price >= 20;
          if (isJpyOrLarge) {
            const pips = diff * (q.price >= 500 ? 1 : 100);
            return `${pips >= 0 ? "+" : ""}${Math.round(pips)}${q.price >= 500 ? "" : "p"}`;
          }
          const pips = Math.round(diff * 10_000);
          return `${pips >= 0 ? "+" : ""}${pips}p`;
        };
        const hasMatrixData = Object.keys(fxUsdRates.map).length >= 3;
        return (
          <>
            <div className="t-mini-bar">
              <div className="t-filter-pills" role="group" aria-label="Filter forex pairs">
                {([
                  ["matrix", "Matrix"],
                  ["major", "Majors"],
                  ["cross", "Cross"],
                  ["latam", "LatAm"],
                  ["all", `All (${forexPairs.length})`],
                ] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={forexFilter === key} onClick={() => setForexFilter(key)}>
                    {label}
                  </button>
                ))}
              </div>
              {forexFilter !== "matrix" && (filteredForex.length > fxCap || showAll) && (
                <button type="button" className="t-more-btn" onClick={() => toggleShowAll("forex")}>
                  {showAll ? "Compact" : `+${filteredForex.length - fxCap}`}
                </button>
              )}
            </div>
            {forexFilter === "matrix" ? (
              hasMatrixData ? (
                <div
                  className="t-fx-matrix"
                  style={{ "--fx-cols": String(matrixCodes.length) } as CSSProperties}
                  role="grid"
                  aria-label="Forex cross-rates heatmap matrix"
                >
                  <div className="t-fx-corner" aria-hidden="true">FX</div>
                  {matrixCodes.map((quoteCode) => (
                    <div key={`h-${quoteCode}`} className="t-fx-hdr" role="columnheader">{quoteCode}</div>
                  ))}
                  {matrixCodes.map((baseCode) => (
                    <div key={`r-${baseCode}`} className="t-fx-row-wrap" role="row">
                      <div className="t-fx-hdr" role="rowheader">{baseCode}</div>
                      {matrixCodes.map((quoteCode) => {
                        if (baseCode === quoteCode) {
                          return (
                            <div key={`${baseCode}-${quoteCode}`} className="t-fx-cell is-diag" aria-hidden="true">
                              {baseCode}
                            </div>
                          );
                        }
                        const pairLabel = `${baseCode}/${quoteCode}`;
                        const direct = fxUsdRates.bySym.get(pairLabel);
                        const baseR = fxUsdRates.map[baseCode];
                        const quoteR = fxUsdRates.map[quoteCode];
                        const rate = direct?.price ?? (baseR && quoteR ? baseR.now / quoteR.now : null);
                        const chg =
                          direct?.changePercent ??
                          (baseR && quoteR && baseR.prev > 0 && quoteR.prev > 0
                            ? Number((((baseR.now / quoteR.now - baseR.prev / quoteR.prev) / (baseR.prev / quoteR.prev)) * 100).toFixed(2))
                            : null);
                        const yahooSym = `${baseCode}${quoteCode}=X`;
                        const rateStr =
                          rate == null
                            ? "—"
                            : rate >= 50
                              ? rate.toFixed(wideGrid || isExpanded ? 2 : 1)
                              : rate.toFixed(wideGrid || isExpanded ? 4 : 3);
                        const syntheticQuote: TerminalMarketQuote = direct ?? {
                          symbol: yahooSym,
                          displaySymbol: pairLabel,
                          name: `${baseCode} / ${quoteCode} Cross`,
                          category: "forex",
                          subCategory: "cross",
                          sector: "Forex",
                          price: rate ?? 0,
                          changePercent: chg,
                          currency: "FX",
                          delayed: true,
                        };
                        return (
                          <button
                            key={pairLabel}
                            type="button"
                            className={`t-fx-cell ${fxHeatClass(chg)}${activeSymbol === yahooSym ? " is-selected" : ""}`}
                            title={`${pairLabel}: ${rate != null ? (rate >= 50 ? rate.toFixed(2) : rate.toFixed(4)) : "—"} (${chg != null ? formatPercent(chg) : "—"}) — Click to ${hasSymbolChart ? "chart" : "inspect"}, dbl-click for DES`}
                            onClick={() => handleQuoteClick(syntheticQuote)}
                            onDoubleClick={() => setInspectedQuote(syntheticQuote)}
                          >
                            <strong>{rateStr}</strong>
                            <span>{chg == null ? "—" : `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`}</span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ) : terminalLoading ? (
                <div className="t-skeleton-rows" aria-hidden="true"><i /><i /><i /><i /></div>
              ) : (
                <p className="t-muted-note">Forex matrix syncing…</p>
              )
            ) : (
              <div className="t-quote-list">
                {visibleFx.length ? visibleFx.map((q) => {
                  const pips = formatFxPips(q);
                  const hasRange = q.dayLow != null && q.dayHigh != null && q.dayHigh > q.dayLow;
                  const rangePos = hasRange
                    ? Math.max(0, Math.min(100, ((q.price - q.dayLow!) / (q.dayHigh! - q.dayLow!)) * 100))
                    : null;
                  return (
                    <button
                      key={q.symbol}
                      type="button"
                      className="t-quote-row t-quote-row--btn t-quote-row--fx"
                      onClick={() => handleQuoteClick(q)}
                      onDoubleClick={() => setInspectedQuote(q)}
                      title={`${q.name}${hasRange ? ` · Day ${q.dayLow!.toFixed(q.price >= 50 ? 2 : 4)}–${q.dayHigh!.toFixed(q.price >= 50 ? 2 : 4)}` : ""} — click to ${hasSymbolChart ? "chart" : "inspect"}, double-click for DES`}
                    >
                      <span className="t-quote-row__sym">{q.displaySymbol}</span>
                      {hasRange && (wideGrid || isExpanded) ? (
                        <span className="t-fx-range" aria-hidden="true">
                          <small>{q.dayLow!.toFixed(q.price >= 50 ? 2 : 4)}</small>
                          <span className="t-fx-range__bar"><i style={{ left: `${rangePos}%` }} /></span>
                          <small>{q.dayHigh!.toFixed(q.price >= 50 ? 2 : 4)}</small>
                        </span>
                      ) : (
                        <span className="t-quote-row__name">{pips ? `${pips} · ${q.name}` : q.name}</span>
                      )}
                      <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                      <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                        {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                      </span>
                    </button>
                  );
                }) : terminalLoading ? (
                  <div className="t-skeleton-rows" aria-hidden="true"><i /><i /><i /><i /></div>
                ) : <p className="t-muted-note">Forex quotes unavailable</p>}
              </div>
            )}
          </>
        );
      }

      case "calendars": {
        const earnings = terminal?.calendars?.earnings ?? [];
        const ipos = terminal?.calendars?.ipos ?? [];
        const earnCap = showAll ? earnings.length : isExpanded ? 12 : 4;
        const ipoCap = showAll ? ipos.length : isExpanded ? 12 : 4;
        const activeLen = calendarTab === "earnings" ? earnings.length : ipos.length;
        const activeCap = calendarTab === "earnings" ? earnCap : ipoCap;
        return (
          <>
            <div className="t-mini-bar">
              <div className="t-filter-pills" role="group" aria-label="Switch calendar view">
                <button type="button" aria-pressed={calendarTab === "earnings"} onClick={() => setCalendarTab("earnings")}>
                  Earnings ({earnings.length})
                </button>
                <button type="button" aria-pressed={calendarTab === "ipos"} onClick={() => setCalendarTab("ipos")}>
                  IPOs ({ipos.length})
                </button>
              </div>
              {(activeLen > activeCap || showAll) && (
                <button type="button" className="t-more-btn" onClick={() => toggleShowAll("calendars")}>
                  {showAll ? "Compact" : `+${activeLen - activeCap}`}
                </button>
              )}
            </div>
            {calendarTab === "earnings" ? (
              earnings.length > 0 ? (
                <div className="t-country-table">
                  <div className="t-country-table__head t-cal-cols">
                    <span>Ticker / Company</span>
                    <span>Date</span>
                    <span>Time</span>
                    <span>EPS</span>
                  </div>
                  <div className="t-country-table__rows">
                    {earnings.slice(0, earnCap).map((e) => (
                      <button
                        key={`${e.symbol}-${e.date}`}
                        type="button"
                        className="t-country-row t-cal-cols t-country-row--btn"
                        onClick={() => {
                          selectSymbol(e.symbol);
                          if (!hasSymbolChart) jumpToPanel("symbol-chart");
                          else {
                            setChartPulse(true);
                            window.setTimeout(() => setChartPulse(false), 750);
                          }
                        }}
                        title={`Click to chart ${e.symbol}`}
                      >
                        <span className="t-country-row__name">
                          <strong style={{ color: "var(--accent)" }}>{e.symbol}</strong>
                          <small>{e.name}</small>
                        </span>
                        <span className="t-country-row__num">{e.date.slice(5)}</span>
                        <span className="t-country-row__num">{e.time}</span>
                        <span className="t-country-row__num">{e.epsForecast ?? "—"}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="t-muted-note">{terminalLoading ? "Loading Nasdaq earnings calendar…" : "No upcoming earnings in window."}</p>
              )
            ) : ipos.length > 0 ? (
              <div className="t-country-table">
                <div className="t-country-table__head t-cal-cols">
                  <span>IPO / Company</span>
                  <span>Date</span>
                  <span>Range</span>
                  <span>Status</span>
                </div>
                <div className="t-country-table__rows">
                  {ipos.slice(0, ipoCap).map((ipo, i) => (
                    <button
                      key={`${ipo.symbol}-${i}`}
                      type="button"
                      className="t-country-row t-cal-cols t-country-row--btn"
                      onClick={() => {
                        if (ipo.symbol !== "IPO") selectSymbol(ipo.symbol);
                      }}
                    >
                      <span className="t-country-row__name">
                        <strong style={{ color: "var(--accent)" }}>{ipo.symbol}</strong>
                        <small>{ipo.name}</small>
                      </span>
                      <span className="t-country-row__num">{ipo.expectedDate}</span>
                      <span className="t-country-row__num">{ipo.priceRange ?? "—"}</span>
                      <span className={`t-country-row__num ${ipo.status === "priced" ? "is-positive" : "is-warn"}`}>
                        {ipo.status.slice(0, 4).toUpperCase()}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <p className="t-muted-note">{terminalLoading ? "Loading Nasdaq IPO calendar…" : "No IPO listings in current window."}</p>
            )}
          </>
        );
      }

      case "order-flow": {
        const ob = flow?.orderBook;
        const maxBid = Math.max(...(ob?.bids.map((b) => b.size) ?? [1]), 0.0001);
        const maxAsk = Math.max(...(ob?.asks.map((a) => a.size) ?? [1]), 0.0001);
        const depthLevels = isExpanded ? 6 : 3;
        const tapeLimit = isExpanded ? 14 : 6;
        const displayedTrades = tapePaused ? pausedTrades : (flow?.trades ?? []);
        return (
          <>
            <div className="t-premium-bar">
              <span>CB Premium</span>
              {flow?.coinbasePremiumUsd != null ? (
                <strong className={flow.coinbasePremiumUsd >= 0 ? "is-positive" : "is-negative"}>
                  {flow.coinbasePremiumUsd >= 0 ? "+" : "-"}${Math.abs(flow.coinbasePremiumUsd).toFixed(2)} ({flow.coinbasePremiumPercent != null ? `${flow.coinbasePremiumPercent >= 0 ? "+" : ""}${flow.coinbasePremiumPercent.toFixed(2)}%` : ""})
                </strong>
              ) : (
                <span className="t-muted-note">Single venue</span>
              )}
            </div>
            {ob && (
              <div className="t-imbalance">
                <div className="t-gdp-row__top">
                  <span className="is-positive">Bids {ob.bidRatioPercent}%</span>
                  <span className="is-negative">Asks {100 - ob.bidRatioPercent}%</span>
                </div>
                <div className="t-imbalance__track">
                  <div className="t-imbalance__bid" style={{ width: `${ob.bidRatioPercent}%` }} />
                  <div className="t-imbalance__ask" style={{ width: `${100 - ob.bidRatioPercent}%` }} />
                </div>
              </div>
            )}
            <div className="t-flow-split">
              <div className="t-book-col">
                <h4>Depth</h4>
                {ob ? (
                  <div className="t-book-rows">
                    {ob.asks.slice(0, depthLevels).reverse().map((a, i) => (
                      <div key={`a-${i}`} className="t-book-row t-book-row--ask">
                        <div className="t-book-row__fill" style={{ width: `${Math.min(100, (a.size / maxAsk) * 100)}%` }} />
                        <span>${a.price.toLocaleString("en-US", { maximumFractionDigits: 0 })}</span>
                        <span>{a.size.toFixed(2)}</span>
                      </div>
                    ))}
                    {ob.spreadUsd != null && (
                      <div className="t-book-spread" title="Best ask minus best bid spread">
                        <span>Spread</span>
                        <strong>
                          ${ob.spreadUsd.toFixed(2)}
                          {ob.bids[0]?.price ? ` · ${((ob.spreadUsd / ob.bids[0].price) * 10_000).toFixed(1)}bp` : ""}
                        </strong>
                      </div>
                    )}
                    {ob.bids.slice(0, depthLevels).map((b, i) => (
                      <div key={`b-${i}`} className="t-book-row t-book-row--bid">
                        <div className="t-book-row__fill" style={{ width: `${Math.min(100, (b.size / maxBid) * 100)}%` }} />
                        <span>${b.price.toLocaleString("en-US", { maximumFractionDigits: 0 })}</span>
                        <span>{b.size.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="t-muted-note">Loading book…</p>
                )}
              </div>
              <div className="t-tape-col">
                <div className="t-tape-col__head">
                  <h4>Tape (≥$25k)</h4>
                  <button
                    type="button"
                    className="t-more-btn"
                    aria-pressed={tapePaused}
                    title={tapePaused ? "Resume live whale tape" : "Pause whale tape to inspect prints"}
                    onClick={() => {
                      if (!tapePaused) setPausedTrades(flow?.trades ?? []);
                      setTapePaused((v) => !v);
                    }}
                  >
                    {tapePaused ? "▶" : "⏸"}
                  </button>
                </div>
                {displayedTrades.length ? (
                  <div className="t-tape-list">
                    {displayedTrades.slice(0, tapeLimit).map((t) => (
                      <div key={t.id} className={`t-tape-row${t.isWhale ? " is-whale" : ""}`}>
                        <span className={t.side === "buy" ? "is-positive" : "is-negative"}>
                          {t.side === "buy" ? "B" : "S"}
                        </span>
                        <span>${t.price.toLocaleString("en-US", { maximumFractionDigits: 0 })}</span>
                        <span>{t.size.toFixed(2)}</span>
                        <span>{formatCompactMoney(t.usdValue)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="t-muted-note">Loading tape…</p>
                )}
              </div>
            </div>
          </>
        );
      }

      case "predictions": {
        const pmCap = showAll ? filteredPredictions.length : isExpanded ? 9 : totalGridRows >= 4 ? 2 : 3;
        const visiblePredictions = filteredPredictions.slice(0, pmCap);
        return (
          <>
            <div className="t-mini-bar">
              <div className="t-filter-pills" role="group" aria-label="Filter prediction markets">
                {([
                  ["all", "All"],
                  ["crypto", "Crypto"],
                  ["macro", "Macro"],
                  ["geopolitics", "Geo"],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={pmFilter === key}
                    onClick={() => setPmFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {filteredPredictions.length > pmCap || showAll ? (
                <button type="button" className="t-more-btn" onClick={() => toggleShowAll("predictions")}>
                  {showAll ? "Compact" : `+${filteredPredictions.length - pmCap}`}
                </button>
              ) : (
                <span className="t-mini-metric">{predictionMarkets.length} live</span>
              )}
            </div>
            {visiblePredictions.length > 0 ? (
              <div className="t-pm-list">
                {visiblePredictions.map((m) => {
                  const tone = m.yesPercent >= 60 ? "is-positive" : m.yesPercent <= 35 ? "is-negative" : "is-warn";
                  return (
                    <a
                      key={m.id}
                      href={m.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="t-pm-card"
                      title={m.question}
                    >
                      <div className="t-pm-card__top">
                        <strong>{m.question}</strong>
                        <span className={`t-pm-odds ${tone}`}>YES {m.yesPercent}%</span>
                      </div>
                      <div className="t-pm-bar" aria-hidden="true">
                        <i className={tone} style={{ width: `${Math.max(2, Math.min(100, m.yesPercent))}%` }} />
                      </div>
                      <div className="t-pm-card__meta">
                        <span>Vol {formatCompactMoney(m.volume24hUsd)}</span>
                        <span>Liq {formatCompactMoney(m.liquidityUsd)}</span>
                        <span>{m.category.toUpperCase()}</span>
                      </div>
                    </a>
                  );
                })}
              </div>
            ) : (
              <p className="t-muted-note">
                {terminalLoading ? "Loading Polymarket live odds…" : "No active markets matching this filter."}
              </p>
            )}
          </>
        );
      }

      case "treasuries": {
        const tr = terminal?.treasuries;
        const allCompanies = tr?.companies ?? [];
        const companyCap = showAll ? allCompanies.length : isExpanded ? 12 : 4;
        const visibleCompanies = allCompanies.slice(0, companyCap);
        return (
          <>
            {isExpanded && (
              <div className="t-stat-grid">
                <div className="t-stat">
                  <span>Public Companies BTC</span>
                  <strong style={{ color: "var(--accent)" }}>
                    {tr ? `${tr.totalHoldingsBtc.toLocaleString("en-US")} BTC` : "—"}
                  </strong>
                  <small>{tr ? `${tr.percentOfSupply}% of 21M cap` : "CoinGecko Public Treasury"}</small>
                </div>
                <div className="t-stat">
                  <span>Treasury Value ({quoteUnit.toUpperCase()})</span>
                  <strong>{formatCompactMoney(tr?.totalValueUsd)}</strong>
                  <small>{tr ? `${tr.companies.length} public entities tracked` : "Live BTC valuation"}</small>
                </div>
              </div>
            )}
            <div className="t-mini-bar">
              <div className="t-filter-pills" role="group" aria-label="Switch treasuries view">
                <button type="button" aria-pressed={treasuryTab === "companies"} onClick={() => setTreasuryTab("companies")}>
                  Corps ({allCompanies.length})
                </button>
                <button type="button" aria-pressed={treasuryTab === "etfs"} onClick={() => setTreasuryTab("etfs")}>
                  ETFs ({spotEtfs.length})
                </button>
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                {!isExpanded && tr && (
                  <span className="t-mini-metric">
                    <strong style={{ color: "var(--accent)" }}>{(tr.totalHoldingsBtc / 1e6).toFixed(2)}M</strong> BTC · {tr.percentOfSupply}%
                  </span>
                )}
                {treasuryTab === "companies" && (allCompanies.length > companyCap || showAll) && (
                  <button type="button" className="t-more-btn" onClick={() => toggleShowAll("treasuries")}>
                    {showAll ? "Compact" : `+${allCompanies.length - companyCap}`}
                  </button>
                )}
              </div>
            </div>
            {treasuryTab === "companies" ? (
              visibleCompanies.length ? (
                <div className="t-country-table">
                  <div className="t-country-table__head">
                    <span>Entity</span>
                    <span>BTC</span>
                    <span>Value</span>
                    <span>% 21M</span>
                  </div>
                  <div className="t-country-table__rows">
                    {visibleCompanies.map((c) => (
                      <div key={`${c.name}-${c.symbol}`} className="t-country-row">
                        <span className="t-country-row__name" title={`${c.name} (${c.symbol})`}>
                          <strong>{c.name}</strong>
                          {c.symbol && <small>{c.symbol}</small>}
                        </span>
                        <span className="t-country-row__num">{c.totalHoldingsBtc.toLocaleString("en-US")}</span>
                        <span className="t-country-row__num">{formatCompactMoney(c.currentValueUsd)}</span>
                        <span className="t-country-row__num">{c.percentOfSupply.toFixed(2)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="t-muted-note">{terminalLoading ? "Loading public Bitcoin treasuries…" : "Treasury feed unavailable"}</p>
              )
            ) : (
              <div className="t-quote-list">
                {spotEtfs.length ? spotEtfs.map((q) => (
                  <button
                    key={q.symbol}
                    type="button"
                    className="t-quote-row t-quote-row--btn"
                    onClick={() => handleQuoteClick(q)}
                    onDoubleClick={() => setInspectedQuote(q)}
                    title={`${q.name} — click to ${hasSymbolChart ? "chart" : "inspect"}, double-click for DES`}
                  >
                    <span className="t-quote-row__sym">{q.displaySymbol}</span>
                    <span className="t-quote-row__name">{q.name}</span>
                    <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                    <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                      {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                    </span>
                  </button>
                )) : terminalLoading ? (
                  <div className="t-skeleton-rows" aria-hidden="true"><i /><i /><i /><i /></div>
                ) : <p className="t-muted-note">ETF quotes unavailable</p>}
              </div>
            )}
          </>
        );
      }

      case "indices": {
        const idxAndRates = [...indices, ...rates];
        return (
          <div className="t-quote-list">
            {idxAndRates.length ? idxAndRates.map((q) => (
              <button
                key={q.symbol}
                type="button"
                className={`t-quote-row t-quote-row--btn${activeSymbol === q.symbol ? " is-selected" : ""}`}
                onClick={() => handleQuoteClick(q)}
                onDoubleClick={() => setInspectedQuote(q)}
                title={`${q.name} — click to ${hasSymbolChart ? "chart" : "inspect"}, double-click for DES`}
              >
                <span className="t-quote-row__sym">{q.displaySymbol}</span>
                <span className="t-quote-row__name">{q.name}</span>
                <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                  {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                </span>
              </button>
            )) : terminalLoading ? (
              <div className="t-skeleton-rows" aria-hidden="true"><i /><i /><i /><i /></div>
            ) : <p className="t-muted-note">Indices unavailable</p>}
          </div>
        );
      }

      case "geopolitics": {
        const showRoutes = isExpanded || geoView === "routes";
        const showWire = isExpanded || geoView === "wire";
        return (
          <>
            <div className="t-mini-bar">
              {!isExpanded ? (
                <div className="t-filter-pills" role="group" aria-label="Switch geopolitics view">
                  <button type="button" aria-pressed={geoView === "routes"} onClick={() => setGeoView("routes")}>
                    Routes ({chokepoints.length})
                  </button>
                  <button type="button" aria-pressed={geoView === "wire"} onClick={() => setGeoView("wire")}>
                    Wire ({filteredGeoHeadlines.length})
                  </button>
                </div>
              ) : (
                <span className="t-mini-metric">Global Maritime Chokepoints</span>
              )}
              <strong className={`t-mini-metric ${disruptedRoutesCount > 0 ? "is-negative" : watchRoutesCount > 0 ? "is-warn" : "is-positive"}`}>
                {disruptedRoutesCount > 0
                  ? `${disruptedRoutesCount} DISRUPT${watchRoutesCount > 0 ? ` · ${watchRoutesCount} WATCH` : ""}`
                  : watchRoutesCount > 0
                    ? `${watchRoutesCount} WATCH`
                    : `${chokepoints.length}/${chokepoints.length} CLEAR`}
              </strong>
            </div>
            {showRoutes && (
              <div className="t-chokepoint-grid" aria-label="Global maritime trade routes monitor">
                {chokepoints.map((cp) => (
                  <article key={cp.id} className={`t-chokepoint-card is-${cp.status}`}>
                    <div className="t-chokepoint-card__top">
                      <strong title={cp.name}>{cp.name.replace(/^Strait of /, "").replace(/ \/ .*$/, "")}</strong>
                      <span className={`t-status-pill is-${cp.status}`}>
                        {cp.status === "disrupted" ? "ALERT" : cp.status === "watch" ? "WATCH" : "OPEN"}
                      </span>
                    </div>
                    {isExpanded ? (
                      <>
                        <div className="t-chokepoint-card__meta">
                          <span>{cp.region}</span>
                          <span>{cp.shareLabel}</span>
                        </div>
                        <div className="t-chokepoint-card__goods">{cp.keyGoods}</div>
                        {cp.latestHeadline ? (
                          <a
                            href={cp.latestHeadline.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="t-chokepoint-card__evidence"
                          >
                            <span>{cp.latestHeadline.title}</span>
                            <em>{cp.latestHeadline.source}{cp.latestHeadline.publishedAt ? ` · ${formatRelativeTime(cp.latestHeadline.publishedAt)}` : ""}</em>
                          </a>
                        ) : (
                          <span className="t-chokepoint-card__clear">No disruption headlines in RSS feeds</span>
                        )}
                      </>
                    ) : cp.latestHeadline ? (
                      <a
                        href={cp.latestHeadline.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="t-chokepoint-card__evidence"
                        title={cp.latestHeadline.title}
                      >
                        <span>{cp.latestHeadline.title}</span>
                      </a>
                    ) : (
                      <span className="t-chokepoint-card__clear">{cp.shareLabel}</span>
                    )}
                  </article>
                ))}
              </div>
            )}
            {showWire && (
              <>
                {isExpanded && (
                  <div className="t-filter-pills" role="group" aria-label="Filter geopolitical headlines">
                    {(["all", "maritime", "geopolitics"] as const).map((topic) => (
                      <button
                        key={topic}
                        type="button"
                        aria-pressed={geoTopic === topic}
                        onClick={() => setGeoTopic(topic)}
                      >
                        {topic === "all" ? "All Wire" : topic === "maritime" ? "Maritime / Trade" : "Geopolitics"}
                      </button>
                    ))}
                  </div>
                )}
                {filteredGeoHeadlines.length > 0 ? (
                  <div className="t-news-list t-news-list--compact">
                    {filteredGeoHeadlines.slice(0, isExpanded ? 8 : 3).map((item, idx) => (
                      <a key={`${item.url}-${idx}`} href={item.url} target="_blank" rel="noopener noreferrer" className="t-news-item" title={item.title}>
                        <strong>{item.title}</strong>
                        <span>{item.source}{item.publishedAt ? ` · ${formatRelativeTime(item.publishedAt)}` : ""}</span>
                      </a>
                    ))}
                  </div>
                ) : (
                  <p className="t-muted-note">{terminalLoading ? "Loading maritime & geopolitical wire…" : "No headlines right now."}</p>
                )}
              </>
            )}
          </>
        );
      }

      case "security": {
        const secCap = showAll ? filteredSecurityAlerts.length : isExpanded ? 9 : totalGridRows >= 4 ? 2 : 3;
        const visibleAlerts = filteredSecurityAlerts.slice(0, secCap);
        return (
          <>
            <div className="t-mini-bar">
              <div className="t-filter-pills" role="group" aria-label="Filter security threats by category">
                {([
                  ["all", "All"],
                  ["ai-threat", "AI"],
                  ["crypto-hack", "Hacks"],
                  ["zero-day", "CVE"],
                  ["breach", "Breach"],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={secFilter === key}
                    onClick={() => setSecFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                {securityCounts && (
                  <strong className={`t-mini-metric ${securityCounts.critical > 0 ? "is-negative" : "is-positive"}`}>
                    {securityCounts.critical}C
                  </strong>
                )}
                {(filteredSecurityAlerts.length > secCap || showAll) && (
                  <button type="button" className="t-more-btn" onClick={() => toggleShowAll("security")}>
                    {showAll ? "Compact" : `+${filteredSecurityAlerts.length - secCap}`}
                  </button>
                )}
              </div>
            </div>
            {visibleAlerts.length > 0 ? (
              <div className="t-sec-list">
                {visibleAlerts.map((alert) => (
                  <a
                    key={alert.id}
                    href={alert.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`t-sec-item is-${alert.severity}`}
                    title={alert.title}
                  >
                    <div className="t-sec-item__top">
                      <span className={`t-sec-badge is-${alert.severity}`}>
                        {alert.severity === "critical" ? "CRIT" : alert.severity === "high" ? "HIGH" : "INFO"}
                      </span>
                      <span className="t-sec-cat">
                        {alert.category === "ai-threat"
                          ? "AI"
                          : alert.category === "crypto-hack"
                            ? "HACK"
                            : alert.category === "zero-day"
                              ? "CVE"
                              : "BREACH"}
                      </span>
                      {alert.cveId && <span className="t-sec-cve">{alert.cveId}</span>}
                      <span className="t-sec-src">
                        {alert.source}{alert.publishedAt ? ` · ${formatRelativeTime(alert.publishedAt)}` : ""}
                      </span>
                    </div>
                    <strong>{alert.title}</strong>
                  </a>
                ))}
              </div>
            ) : (
              <p className="t-muted-note">
                {terminalLoading ? "Loading security feeds…" : "No alerts matching this category."}
              </p>
            )}
          </>
        );
      }

      case "commodities": {
        const commCap = showAll || isExpanded || commodityFilter !== "all" ? filteredCommodities.length : wideGrid ? 10 : 5;
        const visibleCommodities = filteredCommodities.slice(0, commCap);
        return (
          <>
            <div className="t-mini-bar">
              <div className="t-filter-pills" role="group" aria-label="Filter commodities by category">
                {([
                  ["all", "All"],
                  ["metal", "Met"],
                  ["energy", "Enrg"],
                  ["agriculture", "Agri"],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={commodityFilter === key}
                    onClick={() => setCommodityFilter(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                {terminal?.btcInGoldOz != null && (
                  <span className="t-mini-metric">
                    <strong style={{ color: "var(--accent)" }}>{terminal.btcInGoldOz}</strong>oz XAU
                  </span>
                )}
                {(filteredCommodities.length > commCap || showAll) && (
                  <button type="button" className="t-more-btn" onClick={() => toggleShowAll("commodities")}>
                    {showAll ? "Compact" : `+${filteredCommodities.length - commCap}`}
                  </button>
                )}
              </div>
            </div>
            <div className="t-quote-list">
              {visibleCommodities.length ? visibleCommodities.map((q) => (
                <button
                  key={q.symbol}
                  type="button"
                  className={`t-quote-row t-quote-row--btn${activeSymbol === q.symbol ? " is-selected" : ""}`}
                  onClick={() => handleQuoteClick(q)}
                  onDoubleClick={() => setInspectedQuote(q)}
                  title={`${q.name} — click to ${hasSymbolChart ? "chart" : "inspect"}, double-click for DES`}
                >
                  <span className="t-quote-row__sym">{q.displaySymbol}</span>
                  <span className="t-quote-row__name">{q.name}</span>
                  <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                  <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                    {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                  </span>
                </button>
              )) : terminalLoading ? (
                <div className="t-skeleton-rows" aria-hidden="true"><i /><i /><i /><i /></div>
              ) : <p className="t-muted-note">Commodities unavailable</p>}
            </div>
          </>
        );
      }

      case "stocks": {
        const baseList =
          stockTab === "watchlist"
            ? watchlistQuotes
            : stockTab === "tech"
              ? stocks.filter((s) => s.subCategory === "tech")
              : stockTab === "crypto"
                ? stocks.filter((s) => s.subCategory === "crypto")
                : stocks;
        const stockCap = showAll || isExpanded ? baseList.length : wideGrid ? 8 : 4;
        const visibleStocks = baseList.slice(0, stockCap);
        return (
          <>
            <div className="t-mini-bar">
              <div className="t-filter-pills" role="group" aria-label="Filter stocks and watchlist">
                {([
                  ["watchlist", `★ (${watchlist.length})`],
                  ["all", "All"],
                  ["tech", "Tech"],
                  ["crypto", "Crypto"],
                ] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={stockTab === key} onClick={() => setStockTab(key)}>
                    {label}
                  </button>
                ))}
              </div>
              {(baseList.length > stockCap || showAll) && (
                <button type="button" className="t-more-btn" onClick={() => toggleShowAll("stocks")}>
                  {showAll ? "Compact" : `+${baseList.length - stockCap}`}
                </button>
              )}
            </div>
            {(stockTab === "watchlist" || isExpanded) && (
              <form
                className="t-chart-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const sym = watchInput.trim().toUpperCase();
                  if (/^[A-Z0-9^.=/-]{1,16}$/.test(sym)) {
                    if (!watchlist.includes(sym)) toggleWatch(sym);
                    selectSymbol(sym);
                    setWatchInput("");
                  }
                }}
              >
                <input
                  type="text"
                  list="terminal-symbol-list"
                  className="t-country-search"
                  aria-label="Add stock to watchlist"
                  placeholder="+ Follow ticker (SPY, MELI, AMD…)"
                  value={watchInput}
                  onChange={(e) => setWatchInput(e.target.value.toUpperCase())}
                />
                <button type="submit" className="t-more-btn">+ Watch</button>
              </form>
            )}
            <div className="t-quote-list">
              {visibleStocks.length ? visibleStocks.map((q) => {
                const isStarred = watchlist.includes(q.displaySymbol.toUpperCase()) || watchlist.includes(q.symbol.toUpperCase());
                const failedLookup = Boolean(customQuoteFailed[q.displaySymbol.toUpperCase()]);
                return (
                  <div key={q.symbol} className={`t-quote-row t-quote-row--watch${activeSymbol === q.symbol ? " is-selected" : ""}`}>
                    <button
                      type="button"
                      className={`t-star-btn${isStarred ? " is-watched" : ""}`}
                      aria-label={isStarred ? `Unwatch ${q.displaySymbol}` : `Watch ${q.displaySymbol}`}
                      onClick={() => toggleWatch(q.displaySymbol)}
                    >
                      {isStarred ? "★" : "☆"}
                    </button>
                    <button
                      type="button"
                      className="t-quote-row__hit"
                      onClick={() => handleQuoteClick(q)}
                      onDoubleClick={() => setInspectedQuote(q)}
                      title={`${q.name} — click to ${hasSymbolChart ? "chart" : "inspect"}, double-click for DES`}
                    >
                      <span className="t-quote-row__sym">{q.displaySymbol}</span>
                      <span className="t-quote-row__name">{failedLookup ? "Ticker not found" : q.name}</span>
                      <span className="t-quote-row__price">
                        {Number.isFinite(q.price) ? formatMarketNumber(q) : failedLookup ? "N/A" : "…"}
                      </span>
                      <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                        {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                      </span>
                    </button>
                  </div>
                );
              }) : terminalLoading ? (
                <div className="t-skeleton-rows" aria-hidden="true"><i /><i /><i /><i /></div>
              ) : <p className="t-muted-note">Add any ticker above to follow.</p>}
            </div>
          </>
        );
      }

      case "derivatives": {
        const d = terminal?.derivatives;
        return d ? (
          <>
            <div className="t-stat-grid">
              <div className="t-stat">
                <span>Funding (8h)</span>
                <strong className={d.fundingRate >= 0 ? "is-positive" : "is-negative"}>
                  {(d.fundingRate * 100).toFixed(4)}%
                </strong>
                <small>{new Date(d.nextFundingTime).toISOString().slice(11, 16)} UTC</small>
              </div>
              <div className="t-stat">
                <span>Open Interest</span>
                <strong>{formatCompactMoney(d.openInterestUsd)}</strong>
                <small>{d.openInterestBtc != null ? `${d.openInterestBtc.toLocaleString("en-US")} BTC` : "—"}</small>
              </div>
              <div className="t-stat">
                <span>Perp–Spot Basis</span>
                <strong className={d.basisUsd >= 0 ? "is-positive" : "is-negative"}>
                  {d.basisUsd >= 0 ? "+" : "-"}${Math.abs(d.basisUsd).toFixed(2)}
                </strong>
                <small>{d.basisPercent >= 0 ? "+" : ""}{d.basisPercent.toFixed(3)}%</small>
              </div>
              <div className="t-stat">
                <span>Accounts L / S</span>
                <strong>{d.longPercent != null ? `${d.longPercent}% / ${d.shortPercent}%` : "—"}</strong>
                <small>BTCUSDT perp</small>
              </div>
            </div>
            {d.longPercent != null && d.shortPercent != null && (
              <div className="t-imbalance">
                <div className="t-imbalance__track">
                  <div className="t-imbalance__bid" style={{ width: `${d.longPercent}%` }} />
                  <div className="t-imbalance__ask" style={{ width: `${d.shortPercent}%` }} />
                </div>
              </div>
            )}
          </>
        ) : (
          <p className="t-muted-note">{terminalLoading ? "Loading Binance Futures…" : "Derivatives unavailable"}</p>
        );
      }

      case "onchain": {
        const n = terminal?.network;
        return n ? (
          <div className="t-stat-grid">
            <div className="t-stat">
              <span>Block Height</span>
              <strong>#{n.blockHeight.toLocaleString("en-US")}</strong>
              <small>{n.supply.percentMined}% of 21M</small>
            </div>
            <div className="t-stat">
              <span>Fastest Fee</span>
              <strong>{n.fees.fastest} sat/vB</strong>
              <small>30m:{n.fees.halfHour} · 1h:{n.fees.hour}</small>
            </div>
            <div className="t-stat">
              <span>Hashrate</span>
              <strong>{n.hashrateEh != null ? `${n.hashrateEh} EH/s` : "—"}</strong>
              <small>
                {n.difficulty ? `Diff ${n.difficulty.difficultyChange >= 0 ? "+" : ""}${n.difficulty.difficultyChange}%` : "mempool.space"}
              </small>
            </div>
            <div className="t-stat">
              <span>Next Halving</span>
              <strong>{n.supply.blocksToHalving.toLocaleString("en-US")} blk</strong>
              <small>≈ {n.supply.estHalvingDays.toLocaleString("en-US")}d</small>
            </div>
          </div>
        ) : (
          <p className="t-muted-note">{terminalLoading ? "Loading mempool.space…" : "On-chain unavailable"}</p>
        );
      }

      case "macro-gdp": {
        const searchingCountries = countryQuery.trim().length > 0 || countryRegion !== "all";
        const countryCap = showAll || searchingCountries ? filteredCountries.length : isExpanded ? 14 : 4;
        const visibleCountries = filteredCountries.slice(0, countryCap);
        return (
          <>
            {isExpanded && (
              <div className="t-stat-grid">
                <div className="t-stat">
                  <span>Fear &amp; Greed</span>
                  <strong className={terminal?.sentiment ? (terminal.sentiment.value >= 55 ? "is-positive" : terminal.sentiment.value <= 40 ? "is-negative" : "") : ""}>
                    {terminal?.sentiment ? `${terminal.sentiment.value} / 100` : "—"}
                  </strong>
                  <small>{terminal?.sentiment?.label ?? "alternative.me"}</small>
                </div>
                <div className="t-stat">
                  <span>US Treasuries</span>
                  <strong>{rates[0] ? `${rates[0].displaySymbol} ${rates[0].price.toFixed(2)}%` : "—"}</strong>
                  <small>{rates[1] ? `${rates[1].displaySymbol} ${rates[1].price.toFixed(2)}%` : "Benchmark yields"}</small>
                </div>
                <div className="t-stat">
                  <span>Countries Indexed</span>
                  <strong>{allCountries.length || "—"}</strong>
                  <small>World Bank Open Data</small>
                </div>
                <div className="t-stat">
                  <span>BTC vs Nations</span>
                  <strong style={{ color: "var(--accent)" }}>{btcNationRank ? `#${btcNationRank}` : "—"}</strong>
                  <small>{formatCompactMoney(terminal?.btcMarketCapUsd)} live mcap</small>
                </div>
              </div>
            )}

            <div className="t-country-controls">
              <input
                type="search"
                className="t-country-search"
                placeholder="Search 190+ nations…"
                aria-label="Search world economies"
                value={countryQuery}
                onChange={(e) => setCountryQuery(e.target.value)}
              />
              <div className="t-filter-pills" role="group" aria-label="Sort countries by indicator">
                {([
                  ["gdp", "GDP"],
                  ["inflation", "CPI"],
                  ["growth", "Grw"],
                ] as const).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={countrySort === key}
                    onClick={() => setCountrySort(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {(filteredCountries.length > countryCap || showAll) && !searchingCountries && (
                <button type="button" className="t-more-btn" onClick={() => toggleShowAll("macro-gdp")}>
                  {showAll ? "Top 4" : `All ${filteredCountries.length}`}
                </button>
              )}
            </div>

            {isExpanded && (
              <div className="t-filter-pills" role="group" aria-label="Filter countries by region">
                {REGION_FILTERS.map((reg) => (
                  <button
                    key={reg.id}
                    type="button"
                    aria-pressed={countryRegion === reg.id}
                    onClick={() => setCountryRegion(reg.id)}
                  >
                    {reg.label}
                  </button>
                ))}
              </div>
            )}

            {visibleCountries.length ? (
              <div className="t-country-table" role="region" aria-label="World Bank country macroeconomic table">
                <div className="t-country-table__head">
                  <span>
                    Country ({filteredCountries.length})
                    {!isExpanded && btcNationRank ? ` · BTC #${btcNationRank}` : ""}
                  </span>
                  <span>GDP</span>
                  <span>CPI</span>
                  <span>Grw</span>
                </div>
                <div className="t-country-table__rows">
                  {visibleCountries.map((row) => (
                    <div key={row.code} className={`t-country-row${row.isBtc ? " is-btc" : ""}`}>
                      <span className="t-country-row__name" title={row.country}>
                        <strong>{row.country}</strong>
                        <small>{row.code}</small>
                      </span>
                      <span className="t-country-row__num">{formatCompactMoney(row.gdpUsd)}</span>
                      <span className={`t-country-row__num${row.inflationPercent != null && row.inflationPercent >= 10 ? " is-negative" : ""}`}>
                        {row.inflationPercent != null ? `${row.inflationPercent.toFixed(1)}%` : "—"}
                      </span>
                      <span className={`t-country-row__num${row.gdpGrowthPercent == null ? "" : row.gdpGrowthPercent >= 0 ? " is-positive" : " is-negative"}`}>
                        {row.gdpGrowthPercent != null ? `${row.gdpGrowthPercent >= 0 ? "+" : ""}${row.gdpGrowthPercent.toFixed(1)}%` : "—"}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <p className="t-muted-note">
                {terminalLoading ? "Loading World Bank data…" : "No matching countries."}
              </p>
            )}
          </>
        );
      }

      case "live-tv":
        return (
          <>
            <div className="t-tv-channels" role="group" aria-label="Select live financial TV channel">
              {TV_CHANNELS.map((ch) => (
                <button
                  key={ch.id}
                  type="button"
                  aria-pressed={!customTvEmbed && tvChannel === ch.id}
                  onClick={() => {
                    setCustomTvEmbed(null);
                    setTvChannel(ch.id);
                    setTvActive(true);
                  }}
                >
                  {ch.label.replace(/ TV| News| Finance/, "")}
                </button>
              ))}
              {!customTvEmbed && (
                <button
                  type="button"
                  className="t-tv-util"
                  title="Re-resolve live YouTube stream link"
                  aria-label={`Refresh ${selectedTv.label} live stream`}
                  onClick={() => {
                    setTvActive(true);
                    refreshTvStream();
                  }}
                >
                  ↻
                </button>
              )}
              <a
                className="t-tv-util"
                href={activeTvWatchUrl}
                target="_blank"
                rel="noopener noreferrer"
                title={`Open ${selectedTv.label} on YouTube`}
                aria-label={`Open ${selectedTv.label} on YouTube`}
              >
                ↗
              </a>
            </div>
            <div className="t-tv-stage">
              {tvActive ? (
                tvResolving ? (
                  <div className="t-tv-poster">
                    <strong>{selectedTv.label} · Connecting…</strong>
                    <p>Resolving current live broadcast URL…</p>
                  </div>
                ) : (
                  <iframe
                    key={activeTvSrc}
                    src={activeTvSrc}
                    title={resolvedTv?.title ? `${selectedTv.label}: ${resolvedTv.title}` : `${selectedTv.label} live stream`}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                  />
                )
              ) : (
                <div className="t-tv-poster">
                  <strong>{selectedTv.label} · Live</strong>
                  <p>
                    {resolvedTv?.title ?? "Official YouTube privacy-enhanced embed loads on demand (muted by default)."}
                  </p>
                  <button type="button" className="t-tv-play" onClick={() => setTvActive(true)}>
                    ▶ Watch Live
                  </button>
                </div>
              )}
            </div>
            {isExpanded && (
              <form
                className="t-tv-custom"
                onSubmit={(e) => {
                  e.preventDefault();
                  const parsed = parseYoutubeCustom(customTvInput);
                  if (parsed) {
                    setCustomTvEmbed(parsed);
                    setTvActive(true);
                  }
                }}
              >
                <input
                  type="text"
                  placeholder="Or paste any YouTube Live URL / video ID…"
                  aria-label="Custom YouTube Live URL"
                  value={customTvInput}
                  onChange={(e) => setCustomTvInput(e.target.value)}
                />
                <button type="submit" className="terminal-btn">Load</button>
              </form>
            )}
          </>
        );

      case "news-wire": {
        const newsCap = showAll ? filteredNews.length : isExpanded ? 12 : totalGridRows >= 4 ? 3 : 4;
        const visibleNews = filteredNews.slice(0, newsCap);
        return (
          <>
            <div className="t-mini-bar">
              <div className="t-filter-pills" role="group" aria-label="Filter financial newswires">
                {([
                  ["all", "All"],
                  ["benzinga", "BZ"],
                  ["fool", "Fool"],
                  ["marketwatch", "MW"],
                  ["cnbc", "CNBC"],
                  ["yahoo", "Yahoo"],
                  ["crypto", "Crypto"],
                ] as const).map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={newsSourceFilter === key} onClick={() => setNewsSourceFilter(key)}>
                    {label}
                  </button>
                ))}
              </div>
              {(filteredNews.length > newsCap || showAll) && (
                <button type="button" className="t-more-btn" onClick={() => toggleShowAll("news-wire")}>
                  {showAll ? "Compact" : `+${filteredNews.length - newsCap}`}
                </button>
              )}
            </div>
            {visibleNews.length ? (
              <div className="t-news-list">
                {visibleNews.map((item, idx) => (
                  <a key={`${item.url}-${idx}`} href={item.url} target="_blank" rel="noopener noreferrer" className="t-news-item" title={item.title}>
                    <strong>{item.title}</strong>
                    <span>{item.source}{item.publishedAt ? ` · ${formatRelativeTime(item.publishedAt)}` : ""}</span>
                  </a>
                ))}
              </div>
            ) : (
              <p className="t-muted-note">{terminalLoading ? "Loading Benzinga, Motley Fool & newswires…" : "No headlines for this wire right now."}</p>
            )}
          </>
        );
      }

      case "digital-credit": {
        const all = terminal?.digitalCredit ?? [];
        const filtered =
          dcFilter === "preferred"
            ? all.filter((i) => i.kind !== "equity")
            : dcFilter === "equity"
              ? all.filter((i) => i.kind === "equity")
              : all;
        const cap = expandedPanels["digital-credit"] ? filtered.length : 6;
        const visible = filtered.slice(0, cap);
        const hiddenCount = Math.max(0, filtered.length - visible.length);
        return (
          <>
            <div className="t-chip-bar" role="group" aria-label="Filter digital credit instruments">
              {([
                ["all", `All (${all.length})`],
                ["preferred", "BTC Prefs"],
                ["equity", "Treasuries"],
              ] as const).map(([key, label]) => (
                <button key={key} type="button" aria-pressed={dcFilter === key} onClick={() => setDcFilter(key)}>
                  {label}
                </button>
              ))}
            </div>
            {visible.length > 0 ? (
              <div className="t-table-wrap">
                <table className="t-table">
                  <thead>
                    <tr>
                      <th>Ticker</th>
                      <th>Price</th>
                      <th>24h</th>
                      <th>Yield / Par</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((item) => {
                      const matchingQuote = (terminal?.markets ?? []).find((m) => m.displaySymbol.toUpperCase() === item.symbol);
                      return (
                        <tr
                          key={item.symbol}
                          className="is-clickable"
                          tabIndex={0}
                          role="button"
                          title={`Click to chart ${item.symbol} · ${item.name} (${item.dividendFreq ?? item.kind})`}
                          onClick={() => {
                            if (matchingQuote) handleQuoteClick(matchingQuote);
                            else {
                              selectSymbol(item.symbol);
                              jumpToPanel("symbol-chart");
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              if (matchingQuote) handleQuoteClick(matchingQuote);
                              else {
                                selectSymbol(item.symbol);
                                jumpToPanel("symbol-chart");
                              }
                            }
                          }}
                          onDoubleClick={() => matchingQuote && setInspectedQuote(matchingQuote)}
                        >
                          <td>
                            <strong>{item.symbol}</strong>
                            <span className="t-sub">{item.kind === "equity" ? item.issuer : `${item.statedCouponPercent}% ${item.dividendFreq ?? "Pref"}`}</span>
                          </td>
                          <td>
                            {matchingQuote
                              ? formatMarketNumber(matchingQuote)
                              : `$${item.price.toFixed(2)}`}
                          </td>
                          <td className={item.changePercent == null ? "" : item.changePercent >= 0 ? "is-positive" : "is-negative"}>
                            {item.changePercent == null ? "—" : formatPercent(item.changePercent)}
                          </td>
                          <td>
                            {item.effectiveYieldPercent != null ? (
                              <>
                                <strong className="is-positive">{item.effectiveYieldPercent.toFixed(2)}%</strong>
                                {item.parSpreadPercent != null && (
                                  <span className="t-sub">
                                    {item.parSpreadPercent >= 0 ? "+" : ""}{item.parSpreadPercent.toFixed(1)}% par
                                  </span>
                                )}
                              </>
                            ) : (
                              <span className="t-sub">Equity</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="t-muted-note">{terminalLoading ? "Loading BTC Digital Credit quotes…" : "Digital Credit quotes syncing…"}</p>
            )}
            {hiddenCount > 0 && (
              <button type="button" className="t-more-btn" onClick={() => toggleShowAll("digital-credit")}>
                Show all {filtered.length} instruments (+{hiddenCount})
              </button>
            )}
          </>
        );
      }

      case "sec-filings": {
        const all = terminal?.secFilings?.filings ?? [];
        const filtered =
          secFilingFilter === "btc-treasury"
            ? all.filter((f) => f.group === "btc-treasury")
            : secFilingFilter === "big-tech"
              ? all.filter((f) => f.group === "big-tech")
              : secFilingFilter === "8-K"
                ? all.filter((f) => f.form.startsWith("8-K"))
                : all;
        const cap = expandedPanels["sec-filings"] ? filtered.length : 6;
        const visible = filtered.slice(0, cap);
        const hiddenCount = Math.max(0, filtered.length - visible.length);
        return (
          <>
            <div className="t-chip-bar" role="group" aria-label="Filter SEC EDGAR filings">
              {([
                ["all", "All"],
                ["btc-treasury", "BTC Cos"],
                ["8-K", "8-K"],
                ["big-tech", "Big Tech"],
              ] as const).map(([key, label]) => (
                <button key={key} type="button" aria-pressed={secFilingFilter === key} onClick={() => setSecFilingFilter(key)}>
                  {label}
                </button>
              ))}
            </div>
            {visible.length > 0 ? (
              <ul className="t-news-list">
                {visible.map((f) => (
                  <li key={f.id}>
                    <a href={f.url} target="_blank" rel="noopener noreferrer">
                      <span className="t-filing-head">
                        <strong className="t-filing-ticker">{f.ticker}</strong>
                        <span className={`t-pill ${f.form.startsWith("8-K") ? "is-warn" : "is-info"}`}>{f.form}</span>
                        <span className="t-filing-date">{f.filingDate}</span>
                      </span>
                      <span className="t-news-title">{f.company} — {f.description}</span>
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="t-muted-note">{terminalLoading ? "Loading official SEC EDGAR filings…" : "SEC EDGAR filings temporarily unavailable"}</p>
            )}
            {hiddenCount > 0 && (
              <button type="button" className="t-more-btn" onClick={() => toggleShowAll("sec-filings")}>
                Show all {filtered.length} filings (+{hiddenCount})
              </button>
            )}
          </>
        );
      }

      case "us-macro": {
        const indicators = terminal?.usMacro?.indicators ?? [];
        const fomcList = terminal?.usMacro?.nextFomc ?? [];
        const fedPolymarkets = (terminal?.predictions?.markets ?? []).filter(
          (m) => m.category === "macro" && /\b(fed|fomc|rate|cut|hike|powell|cpi|recession)\b/i.test(m.question),
        );
        return (
          <>
            <div className="t-chip-bar" role="group" aria-label="US Macro view">
              <button type="button" aria-pressed={macroTab === "fred"} onClick={() => setMacroTab("fred")}>
                FRED Series
              </button>
              <button type="button" aria-pressed={macroTab === "fomc"} onClick={() => setMacroTab("fomc")}>
                FOMC &amp; Fed Odds
              </button>
            </div>
            {macroTab === "fred" ? (
              indicators.length > 0 ? (
                <div className="t-stat-grid t-stat-grid--3">
                  {indicators.map((ind) => {
                    const fmtVal =
                      ind.unit === "$T"
                        ? `$${ind.value.toFixed(2)}T`
                        : ind.unit === "bps"
                          ? `${ind.value >= 0 ? "+" : ""}${ind.value} bps`
                          : `${ind.value.toFixed(2)}%`;
                    const tone =
                      ind.id === "T10Y2Y"
                        ? (ind.value < 0 ? "is-negative" : "is-positive")
                        : ind.delta != null && ind.id === "M2SL"
                          ? (ind.delta >= 0 ? "is-positive" : "is-negative")
                          : "";
                    return (
                      <div key={ind.id} className="t-stat" title={`${ind.label} (${ind.observationDate})`}>
                        <span>{ind.shortLabel}</span>
                        <strong className={tone}>{fmtVal}</strong>
                        <small>{ind.note ?? ind.observationDate.slice(0, 7)}</small>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="t-muted-note">{terminalLoading ? "Loading FRED US macro series…" : "FRED macro series syncing…"}</p>
              )
            ) : (
              <div className="t-fomc-wrap">
                {fomcList.length > 0 && (
                  <div className="t-fomc-dates">
                    {fomcList.slice(0, 3).map((ev) => (
                      <div key={ev.date} className="t-fomc-row">
                        <span className="t-pill is-warn">{ev.type}</span>
                        <strong>{ev.date}</strong>
                        <span>{ev.label}</span>
                      </div>
                    ))}
                  </div>
                )}
                {fedPolymarkets.length > 0 ? (
                  <div className="t-pm-list">
                    {fedPolymarkets.slice(0, 3).map((m) => (
                      <a key={m.id} href={m.url} target="_blank" rel="noopener noreferrer" className="t-pm-card">
                        <div className="t-pm-card__top">
                          <strong>{m.question}</strong>
                          <span className="is-positive">YES {m.yesPercent}%</span>
                        </div>
                        <div className="t-pm-bar">
                          <i className="is-positive" style={{ width: `${Math.max(2, Math.min(100, m.yesPercent))}%` }} />
                        </div>
                      </a>
                    ))}
                  </div>
                ) : (
                  <p className="t-muted-note">Live Fed rate probabilities sync from Polymarket macro markets.</p>
                )}
              </div>
            )}
          </>
        );
      }

      case "options-venues": {
        const ov = terminal?.optionsVenues;
        const opt = ov?.options;
        const venues = ov?.venues ?? [];
        return (
          <>
            {opt ? (
              <div className="t-stat-grid t-stat-grid--4">
                <div className="t-stat">
                  <span>Options OI</span>
                  <strong>{formatCompactMoney(opt.totalOiUsd)}</strong>
                  <small>{opt.totalOiBtc.toLocaleString("en-US")} BTC</small>
                </div>
                <div className="t-stat">
                  <span>Put / Call</span>
                  <strong className={opt.putCallRatio > 0.7 ? "is-negative" : "is-positive"}>{opt.putCallRatio.toFixed(2)}</strong>
                  <small>C:{opt.callsOiBtc.toLocaleString("en-US")} P:{opt.putsOiBtc.toLocaleString("en-US")}</small>
                </div>
                <div className="t-stat">
                  <span>Mark IV</span>
                  <strong>{opt.avgMarkIvPercent != null ? `${opt.avgMarkIvPercent}%` : "—"}</strong>
                  <small>Deribit 24h: {opt.volume24hBtc.toLocaleString("en-US")}₿</small>
                </div>
                <div className="t-stat">
                  <span>Max Pain</span>
                  <strong>{opt.maxPainUsd != null ? `$${opt.maxPainUsd.toLocaleString("en-US")}` : "—"}</strong>
                  <small>{opt.topExpiry ?? "Top expiry"}</small>
                </div>
              </div>
            ) : (
              <p className="t-muted-note">{terminalLoading ? "Loading Deribit BTC options…" : "Deribit options syncing…"}</p>
            )}
            {venues.length > 0 && (
              <>
                <div className="t-premium-bar">
                  <span>XBBO Cross-Venue Spread</span>
                  <strong>
                    {ov?.maxSpreadUsd != null ? `$${ov.maxSpreadUsd.toFixed(2)}` : "—"}
                    {ov?.maxSpreadBps != null ? ` (${ov.maxSpreadBps.toFixed(1)} bps)` : ""}
                  </strong>
                </div>
                <div className="t-table-wrap">
                  <table className="t-table">
                    <thead>
                      <tr>
                        <th>Venue</th>
                        <th>Spot</th>
                        <th>vs Index</th>
                      </tr>
                    </thead>
                    <tbody>
                      {venues.map((v) => (
                        <tr key={v.venue}>
                          <td>
                            <strong>{v.venue}</strong>
                            <span className="t-sub">{v.pair}</span>
                          </td>
                          <td>${v.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                          <td className={v.deltaVsIndexUsd == null ? "" : v.deltaVsIndexUsd >= 0 ? "is-positive" : "is-negative"}>
                            {v.deltaVsIndexUsd == null
                              ? "—"
                              : `${v.deltaVsIndexUsd >= 0 ? "+" : "-"}$${Math.abs(v.deltaVsIndexUsd).toFixed(2)} (${v.deltaVsIndexBps != null ? `${v.deltaVsIndexBps >= 0 ? "+" : ""}${v.deltaVsIndexBps}bp` : ""})`}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </>
        );
      }

      case "converter":
        return (
          <>
            <BtcConverter price={numericPrice} currency={currency} />
            <div className="t-converter-foot">
              <span className="t-muted-note">Local alerts</span>
              <PriceAlertControl currentPrice={numericPrice} currency={currency} />
            </div>
          </>
        );
    }
  };

  const syncClockLabel = useMemo(() => {
    if (!terminal?.updatedAt) return null;
    const d = new Date(terminal.updatedAt);
    if (!Number.isFinite(d.getTime())) return null;
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }, [terminal?.updatedAt]);

  const symbolSuggestions = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ symbol: string; label: string }> = [];
    for (const q of terminal?.markets ?? []) {
      if (seen.has(q.symbol)) continue;
      seen.add(q.symbol);
      out.push({ symbol: q.symbol, label: `${q.displaySymbol} — ${q.name}` });
    }
    for (const [sym, label] of [
      ["BTC-USD", "BTC — Bitcoin USD"],
      ["ETH-USD", "ETH — Ethereum USD"],
      ["SOL-USD", "SOL — Solana USD"],
      ["SPY", "SPY — SPDR S&P 500 ETF"],
      ["QQQ", "QQQ — Invesco Nasdaq-100 ETF"],
      ["MELI", "MELI — MercadoLibre"],
    ] as const) {
      if (!seen.has(sym)) out.push({ symbol: sym, label });
    }
    return out;
  }, [terminal?.markets]);

  return (
    <div
      className="public-site terminal-shell"
      data-terminal-skin={skin}
      data-viewport-fit={totalGridRows <= 4 && !drawerOpen ? "true" : "false"}
      data-grid-rows={String(totalGridRows)}
      data-zen={zenMode ? "true" : "false"}
    >
      <a className="skip-link" href="#terminal-grid">Skip to terminal</a>
      {!zenMode && <SiteHeader />}

      {/* Mobile / Standalone PWA Sleek App Bar (replaces 5 stacked desktop bars on <=780px) */}
      <header className="pwa-topbar" aria-label="PRICEB.TC Terminal app bar">
        <div className="pwa-topbar__left">
          <a href="/" className="pwa-brand" translate="no">
            <span className="pwa-brand__mark" aria-hidden="true">₿</span>
            <strong>PRICEB.TC</strong>
          </a>
          <span className={`pwa-status-dot${live ? " is-live" : ""}`} title={live ? "Live SSE feed" : "Syncing"} />
          <button
            type="button"
            className="pwa-desk-pill"
            onClick={() => setDesksOpen(true)}
            aria-label="Open Workspace Desks"
          >
            {MOBILE_TABS.find((t) => t.id === mobileTab)?.label ?? "Pulse"} ▾
          </button>
        </div>
        <div className="pwa-topbar__right">
          <button
            type="button"
            className={`pwa-unit-pill${quoteUnit !== "usd" ? " is-accent" : ""}`}
            onClick={cycleQuoteUnit}
            aria-label={`Denomination unit ${quoteUnit.toUpperCase()} — tap to switch`}
          >
            {quoteUnit.toUpperCase()}
          </button>
          <button
            type="button"
            className="pwa-icon-btn"
            onClick={() => { setCmdOpen(true); setCmdQuery(""); setCmdIndex(0); }}
            aria-label="Search tickers and commands"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
          </button>
          <button
            type="button"
            className={`pwa-icon-btn${mobileMenuOpen ? " is-active" : ""}`}
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-expanded={mobileMenuOpen}
            aria-label="Open menu and settings"
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        </div>
      </header>

      {/* Top Live Ticker Tape (Interactive 1-click navigation + Pinned World Market Clocks) */}
      <div className="terminal-ribbon" aria-label="Live market ticker ribbon">
        <div className="terminal-ribbon__inner">
          <div className="terminal-ribbon__tape">
            <button type="button" className="ribbon-item ribbon-item--accent ribbon-item--btn" onClick={() => jumpToPanel("btc-chart")} title="Jump to BTC Live Market">
            <span>BTC/{currency}</span>
            <strong>{price ? formatPrice(price.price, currency) : "—"}</strong>
            {price && <em className={price.change24h >= 0 ? "is-positive" : "is-negative"}>{formatPercent(price.change24h)}</em>}
          </button>
          <i className="ribbon-sep" aria-hidden="true" />
          <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => jumpToPanel("macro-gdp")} title="Compare BTC Market Cap vs World Economies">
            <span>MCAP</span>
            <strong>{formatCompactMoney(terminal?.btcMarketCapUsd)}</strong>
          </button>
          <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => jumpToPanel("onchain")} title="Jump to Bitcoin On-Chain & Mempool">
            <span>FEES</span>
            <strong>{terminal?.network ? `${terminal.network.fees.fastest} sat/vB` : "—"}</strong>
          </button>
          <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => jumpToPanel("onchain")} title="Jump to Bitcoin Block Height">
            <span>BLOCK</span>
            <strong>{terminal?.network ? `#${terminal.network.blockHeight.toLocaleString("en-US")}` : "—"}</strong>
          </button>
          <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => jumpToPanel("derivatives")} title="Jump to Perpetual Funding & Open Interest">
            <span>FUNDING</span>
            <strong className={terminal?.derivatives ? (terminal.derivatives.fundingRate >= 0 ? "is-positive" : "is-negative") : ""}>
              {terminal?.derivatives ? `${(terminal.derivatives.fundingRate * 100).toFixed(4)}%` : "—"}
            </strong>
          </button>
          <i className="ribbon-sep" aria-hidden="true" />
          {spx && (
            <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => handleQuoteClick(spx)} title="Click to chart / inspect S&P 500">
              <span>SPX</span>
              <strong>{formatMarketNumber(spx)}</strong>
              {spx.changePercent != null && <em className={spx.changePercent >= 0 ? "is-positive" : "is-negative"}>{formatPercent(spx.changePercent)}</em>}
            </button>
          )}
          {gold && (
            <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => handleQuoteClick(gold)} title="Click to chart / inspect Gold Futures">
              <span>GOLD</span>
              <strong>{formatMarketNumber(gold)}</strong>
            </button>
          )}
          {wti && (
            <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => handleQuoteClick(wti)} title="Click to chart / inspect WTI Crude">
              <span>WTI</span>
              <strong>{formatMarketNumber(wti)}</strong>
            </button>
          )}
          {wheat && (
            <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => handleQuoteClick(wheat)} title="Click to chart / inspect Wheat">
              <span>WHEAT</span>
              <strong>{formatMarketNumber(wheat)}</strong>
            </button>
          )}
          {dxy && (
            <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => handleQuoteClick(dxy)} title="Click to chart / inspect DXY">
              <span>DXY</span>
              <strong>{dxy.price.toFixed(2)}</strong>
            </button>
          )}
          {us10y && (
            <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => handleQuoteClick(us10y)} title="Click to chart / inspect US 10Y Treasury Yield">
              <span>US10Y</span>
              <strong>{us10y.price.toFixed(2)}%</strong>
            </button>
          )}
          {chokepoints.length > 0 && (
            <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => jumpToPanel("geopolitics")} title="Jump to Maritime Trade Chokepoints">
              <span>ROUTES</span>
              <strong className={disruptedRoutesCount > 0 ? "is-negative" : watchRoutesCount > 0 ? "is-warn" : "is-positive"}>
                {disruptedRoutesCount > 0
                  ? `${disruptedRoutesCount} ALERT${disruptedRoutesCount > 1 ? "S" : ""}`
                  : watchRoutesCount > 0
                    ? `${watchRoutesCount} WATCH`
                    : `${chokepoints.length}/${chokepoints.length} CLEAR`}
              </strong>
            </button>
          )}
          {securityCounts && (
            <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => jumpToPanel("security")} title="Jump to Cyber, AI Threats & Hacks">
              <span>SEC</span>
              <strong className={securityCounts.critical > 0 ? "is-negative" : "is-positive"}>
                {securityCounts.critical} CRIT · {securityCounts.aiThreat} AI
              </strong>
            </button>
          )}
          {terminal?.sentiment && (
            <button type="button" className="ribbon-item ribbon-item--btn" onClick={() => jumpToPanel("macro-gdp")} title="Jump to Macro & Fear & Greed">
              <span>F&amp;G</span>
              <strong>{terminal.sentiment.value} {terminal.sentiment.label}</strong>
            </button>
          )}
          </div>
          <div className="ribbon-clocks" aria-label="World market sessions">
            {worldClocks.map((clk) => (
              <span key={clk.id} className={`ribbon-clock is-${clk.session.toLowerCase().replace("/", "")}`} title={`${clk.label} — ${clk.session}`}>
                <b>{clk.code}</b>
                <span>{clk.time}</span>
                <em>{clk.session}</em>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Workspace Controls — streamlined single-row on desktop, compact collapsible bar on mobile */}
      <div className="terminal-bar">
        <div className="terminal-bar__inner">
          <div className="terminal-bar__left">
            <h1 className="terminal-title">
              <span className="terminal-title__brand">PRICEB.TC </span>Terminal
            </h1>
            <span className="terminal-badge" title={syncClockLabel ? `Last feed sync ${syncClockLabel}` : "Live SSE feed"}>
              {live ? "● LIVE" : "SYNC"}
            </span>
            {!IS_STATIC_BUILD && (
              topSponsor ? (
                <a
                  className="terminal-sponsor-chip"
                  href={topSponsor.url}
                  target="_blank"
                  rel="sponsored ugc noopener noreferrer"
                  title={`Sponsored by ${topSponsor.name}`}
                >
                  <span>SPONSOR</span>
                  <strong>{topSponsor.name} ↗</strong>
                </a>
              ) : (
                <a className="terminal-sponsor-chip terminal-sponsor-chip--open" href="/sponsors" title="Sponsor PRICEB.TC across / and /terminal">
                  <span>SPONSOR #01</span>
                  <strong>Claim →</strong>
                </a>
              )
            )}
            <div className="terminal-presets" role="group" aria-label="Workspace presets">
              {QUICK_BAR_PRESETS.map(({ id: key, shortLabel }, idx) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={preset === key}
                  title={`${PRESETS[key].label}: ${PRESETS[key].description} (key ${idx + 1})`}
                  onClick={() => applyPreset(key)}
                >
                  {shortLabel}
                </button>
              ))}
              <button
                type="button"
                className="terminal-presets__gallery"
                aria-expanded={desksOpen}
                title="Browse all 8 predefined workspace Desks & your saved layouts"
                onClick={() => setDesksOpen((v) => !v)}
              >
                Desks ({Object.keys(PRESETS).length}{customDesks.length > 0 ? `+${customDesks.length}` : ""}) ▾
              </button>
            </div>
            <button
              type="button"
              className="terminal-btn terminal-mobile-tools-btn"
              aria-expanded={mobileToolsOpen}
              onClick={() => setMobileToolsOpen((v) => !v)}
              title="Toggle units, themes & layout tools"
            >
              ⚙
            </button>
          </div>

          <div className={`terminal-bar__right${mobileToolsOpen ? " is-open" : ""}`}>
            <button
              type="button"
              className="terminal-cmd-trigger"
              onClick={() => { setCmdOpen(true); setCmdQuery(""); setCmdIndex(0); }}
              title="Open keyboard-first Command Line (Ctrl+K or `)"
            >
              <span>&gt;_</span>
              <kbd>⌘K</kbd>
            </button>
            <div className="terminal-unit-toggle" role="group" aria-label="Quote denomination unit">
              {([
                ["usd", "USD"],
                ["btc", "BTC"],
                ["sats", "SATS"],
              ] as const).map(([unitKey, label]) => (
                <button
                  key={unitKey}
                  type="button"
                  aria-pressed={quoteUnit === unitKey}
                  onClick={() => setQuoteUnit(unitKey)}
                  title={`Price global markets, charts, commodities & world GDP in ${label}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <label className="terminal-skin-select" title="Switch terminal visual skin">
              <span className="sr-only">Terminal theme</span>
              <select
                aria-label="Terminal visual skin"
                value={skin}
                onChange={(e) => setSkin(e.target.value as TerminalSkin)}
              >
                {SKIN_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className={`terminal-btn${zenMode ? " terminal-btn--accent" : ""}`}
              aria-pressed={zenMode}
              onClick={() => setZenMode((v) => !v)}
              title="Zen Fullscreen Mode — hide site navbar for maximum chart area (F)"
            >
              {zenMode ? "Exit Zen" : "Zen"}
            </button>
            <button
              type="button"
              className="terminal-btn"
              onClick={() => void refreshTerminal()}
              title={syncClockLabel ? `Refresh market feeds (last sync ${syncClockLabel} · key R)` : "Refresh market feeds (R)"}
              aria-label="Refresh market feeds"
            >
              ↻{syncClockLabel ? ` ${syncClockLabel}` : ""}
            </button>
            <button
              type="button"
              className={`terminal-btn${autoFit ? " terminal-btn--accent" : ""}`}
              aria-pressed={autoFit}
              onClick={() => setAutoFit((v) => !v)}
              title="Automatically pack and fit Bento panels so every row fills 100% with zero dead gaps"
            >
              Fit
            </button>
            <button
              type="button"
              className="terminal-btn terminal-btn--accent"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((v) => !v)}
            >
              + Panels ({panels.length}/{ALL_PANEL_IDS.length})
            </button>
            <button type="button" className="terminal-btn" onClick={() => void shareLayout()} title="Copy shareable layout URL">
              {sharedCopied ? "Copied ✓" : "Share"}
            </button>
            <button type="button" className="terminal-btn" onClick={() => applyPreset("full")} title="Reset workspace to Full Bento">
              Reset
            </button>
            <button
              type="button"
              className="terminal-btn"
              onClick={() => setHelpOpen((v) => !v)}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
            >
              ?
            </button>
          </div>
        </div>

        {drawerOpen && (
          <div className="terminal-drawer" role="region" aria-label="Customize visible terminal panels">
            <span className="terminal-drawer__label">Toggle panels (drag headers to reorder, drag right edge to resize):</span>
            {ALL_PANEL_IDS.map((id) => {
              const active = panels.some((p) => p.id === id);
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => togglePanel(id)}
                >
                  {active ? "✓ " : "+ "}{PANEL_META[id].title}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Mobile PWA Contextual Section Dock */}
      <nav className="terminal-mobile-dock" aria-label="Jump to terminal panel">
        {visiblePanels.map((item) => {
          const meta = PANEL_META[item.id];
          return (
            <button
              key={`mob-${item.id}`}
              type="button"
              className={focusedPanel === item.id ? "is-active" : undefined}
              onClick={() => jumpToPanel(item.id)}
            >
              <span className="dock-code">{meta.mnemonic}</span>
              <span>{PANEL_SHORT_LABELS[item.id]}</span>
            </button>
          );
        })}
      </nav>

      {/* Draggable Modular Auto-Fit Grid */}
      <main
        id="terminal-grid"
        className="terminal-main"
        onTouchStart={handleMainTouchStart}
        onTouchEnd={handleMainTouchEnd}
        onTouchCancel={handleMainTouchCancel}
      >
        <div
          ref={gridRef}
          className={`terminal-grid${isMobileViewport ? " is-pwa-tab" : ""}`}
          data-mobile-tab={isMobileViewport ? mobileTab : undefined}
          data-lead-row={useLeadTallRow ? "tall" : undefined}
          style={{ "--bento-rows": String(Math.min(4, Math.max(2, totalGridRows))) } as CSSProperties}
        >
          {visiblePanels.map((item, idx) => {
            const meta = PANEL_META[item.id];
            const isMax = maximized === item.id;
            const panelStyle = {
              "--panel-col-start": String(item.colStart),
              "--panel-row-start": String(item.rowStart),
              "--panel-cols": String(item.effectiveCols),
              "--panel-rows": String(item.rows),
            } as CSSProperties;
            return (
              <section
                id={`panel-${item.id}`}
                key={item.id}
                style={panelStyle}
                className={`t-panel${item.rows === 2 ? " is-tall" : ""}${focusedPanel === item.id || (item.id === "symbol-chart" && chartPulse) ? " is-focused" : ""}${dragId === item.id ? " is-dragging" : ""}${dropTargetId === item.id ? " is-drop-target" : ""}${resizingId === item.id ? " is-resizing" : ""}${isMax ? " is-maximized" : ""}`}
                aria-label={meta.title}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (dragId && dragId !== item.id) {
                    setDropTargetId(item.id);
                    const now = Date.now();
                    if (now - lastLiveSwapAt.current > 140) {
                      lastLiveSwapAt.current = now;
                      movePanel(dragId, item.id);
                    }
                  }
                }}
                onDragLeave={() => {
                  if (dropTargetId === item.id) setDropTargetId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (dragId && dragId !== item.id) movePanel(dragId, item.id);
                  setDragId(null);
                  setDropTargetId(null);
                }}
              >
                <header
                  className="t-panel__head"
                  draggable={!isMax}
                  onDragStart={(e) => {
                    setDragId(item.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", item.id);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setDropTargetId(null);
                  }}
                  title="Drag to reorder — neighboring windows auto-fit automatically"
                >
                  <div className="t-panel__title-wrap">
                    <span className="t-panel__grip" aria-hidden="true">⋮⋮</span>
                    <span className="t-panel__code">{meta.mnemonic}</span>
                    <h2 className="t-panel__title">{meta.title}</h2>
                    <span className="t-panel__tag">{meta.tag}</span>
                  </div>
                  <div className="t-panel__actions">
                    <span className="t-panel__actions-extra">
                      <button type="button" data-desktop-only="true" onClick={() => nudgePanel(item.id, -1)} disabled={idx === 0} title="Move earlier" aria-label={`Move ${meta.title} up`}>↑</button>
                      <button type="button" data-desktop-only="true" onClick={() => nudgePanel(item.id, 1)} disabled={idx === computedPanels.length - 1} title="Move later" aria-label={`Move ${meta.title} down`}>↓</button>
                      <button type="button" data-desktop-only="true" onClick={() => cycleSize(item.id)} title="Cycle panel width (4 / 6 / 8 / 12 cols)" aria-label={`Resize width of ${meta.title}`}>
                        {item.effectiveCols}/12
                      </button>
                      <button type="button" data-desktop-only="true" onClick={() => toggleHeight(item.id)} title="Toggle Bento height (1x normal / 2x tall)" aria-label={`Toggle height of ${meta.title}`}>
                        {item.rows}H
                      </button>
                      {getPanelStudioHref(item.id) && (
                        <a
                          className="t-panel__obs-link"
                          data-desktop-only="true"
                          href={getPanelStudioHref(item.id)!}
                          title={`Open ${meta.title} in OBS / Embed Studio`}
                          aria-label={`Export ${meta.title} as OBS overlay or embed`}
                        >
                          OBS
                        </a>
                      )}
                    </span>
                    <button type="button" onClick={() => setMaximized(isMax ? null : item.id)} title={isMax ? "Restore panel" : "Maximize panel"} aria-label={isMax ? `Restore ${meta.title}` : `Maximize ${meta.title}`}>
                      {isMax ? "⤡" : "⤢"}
                    </button>
                    {computedPanels.length > 1 && (
                      <button type="button" data-desktop-only="true" onClick={() => togglePanel(item.id)} title="Hide panel" aria-label={`Hide ${meta.title}`}>×</button>
                    )}
                  </div>
                </header>
                <div className="t-panel__body">
                  {renderPanelContent(item.id, item.rows === 2 || isMax, item.effectiveCols)}
                </div>
                {!isMax && (
                  <div
                    className="t-panel__resize-handle"
                    role="separator"
                    aria-orientation="vertical"
                    aria-label={`Drag to resize ${meta.title}`}
                    title="Drag edge to resize — sibling panels auto-adjust"
                    onPointerDown={(e) => startResize(item.id, item.effectiveCols, e)}
                  />
                )}
              </section>
            );
          })}
        </div>

        <details className="terminal-about" aria-labelledby="terminal-about-heading">
          <summary className="terminal-about__summary">
            <span className="terminal-about__summary-text">
              <strong>PRICEB.TC Terminal</strong> · {ALL_PANEL_IDS.length} live modules · ⌘K commands · F Zen · ? shortcuts · FAQ ▾
            </span>
            <span className="terminal-about__summary-links">
              <a href="/bitcoin-bloomberg-terminal" onClick={(e) => e.stopPropagation()}>Guide</a>
              <a href="/api/terminal" onClick={(e) => e.stopPropagation()}>JSON API</a>
              <a href="/terminal.md" onClick={(e) => e.stopPropagation()}>/terminal.md</a>
              <a href="/methodology" onClick={(e) => e.stopPropagation()}>Methodology</a>
            </span>
          </summary>
          <div className="terminal-about__content">
            <div className="terminal-about__head">
              <h2 id="terminal-about-heading">Free Bitcoin Bloomberg Terminal &amp; Crypto Finance Dashboard</h2>
              <p>Drag panel headers to rearrange or drag any right edge to resize — Auto-fit keeps every row balanced with zero gaps.</p>
            </div>
            <div className="terminal-about__faq">
              {TERMINAL_FAQ.map((item) => (
                <details key={item.q}>
                  <summary>{item.q}</summary>
                  <p>{item.a}</p>
                </details>
              ))}
            </div>
            <nav className="terminal-about__links" aria-label="Terminal resources">
              <a href="/bitcoin-bloomberg-terminal">About this free Bitcoin Bloomberg Terminal →</a>
              <a href="/api/terminal">Terminal JSON API</a>
              <a href="/api/terminal/flow">Order Flow JSON</a>
              <a href="/terminal.md">Markdown Snapshot (/terminal.md)</a>
              <a href="/methodology">Price Methodology</a>
              <a href="/studio">Free OBS Overlays &amp; Widgets</a>
            </nav>
          </div>
        </details>
      </main>

      {/* Keyboard-First Command Line (Ctrl+K or `) */}
      {cmdOpen && (
        <div className="t-modal-backdrop" role="dialog" aria-modal="true" aria-label="Terminal command palette" onClick={() => setCmdOpen(false)}>
          <div className="t-cmd-modal" onClick={(e) => e.stopPropagation()}>
            <form
              className="t-cmd-form"
              onSubmit={(e) => {
                e.preventDefault();
                const safeIdx = Math.min(cmdIndex, Math.max(0, commandItems.length - 1));
                const selected = commandItems[safeIdx];
                if (selected) {
                  selected.run();
                  setCmdOpen(false);
                }
              }}
            >
              <span className="t-cmd-prompt">&gt;_</span>
              <input
                ref={cmdInputRef}
                type="text"
                className="t-cmd-input"
                placeholder="Type mnemonic or ticker (PM, BTCT, GEO, SEC, SATS, BLOOM, DES XAU, WHEAT)…"
                value={cmdQuery}
                onChange={(e) => {
                  setCmdQuery(e.target.value);
                  setCmdIndex(0);
                }}
                onKeyDown={(e) => {
                  if (!commandItems.length) return;
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setCmdIndex((curr) => (curr + 1) % commandItems.length);
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setCmdIndex((curr) => (curr - 1 + commandItems.length) % commandItems.length);
                  }
                }}
              />
              <button type="button" className="terminal-btn" onClick={() => setCmdOpen(false)}>ESC</button>
            </form>
            <div className="t-cmd-list" role="listbox" aria-label="Matching terminal commands">
              {commandItems.length > 0 ? commandItems.map((cmd, idx) => {
                const isActive = idx === Math.min(cmdIndex, commandItems.length - 1);
                return (
                  <button
                    key={`${cmd.code}-${cmd.label}`}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    className={`t-cmd-row${isActive ? " is-active" : ""}`}
                    onMouseEnter={() => setCmdIndex(idx)}
                    onClick={() => {
                      cmd.run();
                      setCmdOpen(false);
                    }}
                  >
                    <kbd className="t-cmd-code">{cmd.code}</kbd>
                    <span className="t-cmd-label">{cmd.label}</span>
                    <span className="t-cmd-hint">{cmd.hint}</span>
                  </button>
                );
              }) : <p className="t-muted-note" style={{ padding: "10px 12px" }}>No matching command or ticker.</p>}
            </div>
          </div>
        </div>
      )}

      {/* DES Quick Asset Inspector (Triple USD / BTC / SATS denomination) */}
      {inspectedQuote && (
        <div className="t-modal-backdrop" role="dialog" aria-modal="true" aria-label={`Inspect ${inspectedQuote.displaySymbol}`} onClick={() => setInspectedQuote(null)}>
          <div className="t-des-modal" onClick={(e) => e.stopPropagation()}>
            <header className="t-des-head">
              <div>
                <span className="t-panel__code">DES</span>
                <strong>{inspectedQuote.displaySymbol}</strong>
                <span>{inspectedQuote.name}</span>
              </div>
              <div className="t-des-actions">
                <button
                  type="button"
                  className="terminal-btn terminal-btn--accent"
                  onClick={() => {
                    selectSymbol(inspectedQuote.symbol);
                    setInspectedQuote(null);
                    jumpToPanel("symbol-chart");
                  }}
                >
                  📈 Open in Chart
                </button>
                <button
                  type="button"
                  className="terminal-btn"
                  onClick={() => toggleWatch(inspectedQuote.displaySymbol)}
                >
                  {watchlist.includes(inspectedQuote.displaySymbol.toUpperCase()) || watchlist.includes(inspectedQuote.symbol.toUpperCase())
                    ? "★ Watching"
                    : "☆ Watch"}
                </button>
                <button type="button" className="terminal-btn" onClick={() => setInspectedQuote(null)}>Close ×</button>
              </div>
            </header>
            <div className="t-des-grid">
              <div className="t-stat">
                <span>Native / USD</span>
                <strong>{formatMarketQuoteInUnit(inspectedQuote, "usd", btcPriceUsd)}</strong>
                <small>{inspectedQuote.delayed ? "Indicative / delayed quote" : "Live quote"}</small>
              </div>
              <div className="t-stat">
                <span>In Bitcoin (BTC)</span>
                <strong style={{ color: "var(--accent)" }}>{formatMarketQuoteInUnit(inspectedQuote, "btc", btcPriceUsd)}</strong>
                <small>BTC Standard</small>
              </div>
              <div className="t-stat">
                <span>In Satoshis</span>
                <strong>{formatMarketQuoteInUnit(inspectedQuote, "sats", btcPriceUsd)}</strong>
                <small>1 BTC = 100M sats</small>
              </div>
              <div className="t-stat">
                <span>24h Change</span>
                <strong className={inspectedQuote.changePercent == null ? "" : inspectedQuote.changePercent >= 0 ? "is-positive" : "is-negative"}>
                  {inspectedQuote.changePercent == null ? "—" : formatPercent(inspectedQuote.changePercent)}
                </strong>
                <small>{inspectedQuote.category.toUpperCase()}</small>
              </div>
            </div>
            {btcPriceUsd && (inspectedQuote.currency === "USD" || inspectedQuote.currency === "USX") && inspectedQuote.price > 0 && (
              <div className="t-premium-bar">
                <span>Purchasing power of 1 BTC</span>
                <strong style={{ color: "var(--accent)" }}>
                  {(btcPriceUsd / (inspectedQuote.currency === "USX" ? inspectedQuote.price / 100 : inspectedQuote.price)).toLocaleString("en-US", { maximumFractionDigits: 2 })}{" "}
                  {inspectedQuote.unit ? inspectedQuote.unit.replace(/^¢?\//, "") : "units"} of {inspectedQuote.displaySymbol}
                </strong>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Predefined Desks & Custom Saved Layouts Gallery Modal */}
      {desksOpen && (
        <div className="t-modal-backdrop" role="dialog" aria-modal="true" aria-label="Workspace Desks & Predefined Layouts" onClick={() => setDesksOpen(false)}>
          <div className="t-desks-modal" onClick={(e) => e.stopPropagation()}>
            <header className="t-des-head">
              <div>
                <span className="t-panel__code">DESKS</span>
                <strong>Predefined Workspace Layouts ({Object.keys(PRESETS).length})</strong>
                <span>Pick a ready-made desk so you never start from scratch</span>
              </div>
              <button type="button" className="terminal-btn" onClick={() => setDesksOpen(false)}>Close ×</button>
            </header>
            <div className="t-desks-grid">
              {(Object.keys(PRESETS) as PresetId[]).map((key, idx) => {
                const spec = PRESETS[key];
                const isActive = preset === key;
                return (
                  <button
                    key={key}
                    type="button"
                    className={`t-desk-card${isActive ? " is-active" : ""}`}
                    onClick={() => applyPreset(key, true)}
                  >
                    <div className="t-desk-card__top">
                      <span className="t-panel__code">{spec.code}</span>
                      <strong>{spec.label}</strong>
                      <kbd>{idx + 1}</kbd>
                    </div>
                    <p>{spec.description}</p>
                    <div className="t-desk-card__tags">
                      {spec.panels.slice(0, 6).map((p) => (
                        <span key={p.id}>{PANEL_META[p.id].mnemonic}</span>
                      ))}
                      {spec.panels.length > 6 && <span>+{spec.panels.length - 6}</span>}
                      {spec.recommendedUnit && <em className="is-unit">{spec.recommendedUnit.toUpperCase()}</em>}
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="t-desks-saved">
              <div className="t-desks-saved__head">
                <strong>My Saved Desks ({customDesks.length}/4)</strong>
                <form
                  className="t-desks-save-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveCurrentDesk();
                  }}
                >
                  <input
                    type="text"
                    value={newDeskName}
                    maxLength={28}
                    placeholder="Name current layout (e.g. Morning Desk)…"
                    onChange={(e) => setNewDeskName(e.target.value)}
                  />
                  <button type="submit" className="terminal-btn terminal-btn--accent">+ Save current</button>
                </form>
              </div>
              {customDesks.length > 0 ? (
                <div className="t-desks-saved__list">
                  {customDesks.map((d) => (
                    <div key={d.id} className="t-saved-desk-chip">
                      <button type="button" onClick={() => loadCustomDesk(d)}>
                        <strong>{d.name}</strong>
                        <span>{d.panels.length} panels · {d.unit.toUpperCase()} · {d.skin}</span>
                      </button>
                      <button type="button" className="t-saved-desk-del" aria-label={`Delete ${d.name}`} onClick={() => deleteCustomDesk(d.id)}>×</button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="t-muted-note">Customize any desk (drag, resize, toggle panels) and save up to 4 personal desks locally — zero account required.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Keyboard Shortcuts Cheat-Sheet Modal (?) */}
      {helpOpen && (
        <div className="t-modal-backdrop" role="dialog" aria-modal="true" aria-label="Terminal keyboard shortcuts" onClick={() => setHelpOpen(false)}>
          <div className="t-des-modal" onClick={(e) => e.stopPropagation()}>
            <header className="t-des-head">
              <div>
                <span className="t-panel__code">KEYS</span>
                <strong>Keyboard Shortcuts &amp; Tips</strong>
              </div>
              <button type="button" className="terminal-btn" onClick={() => setHelpOpen(false)}>Close ×</button>
            </header>
            <div className="t-shortcuts-grid">
              <div><kbd>⌘K</kbd> / <kbd>`</kbd> / <kbd>/</kbd><span>Open Command Palette (mnemonics, DES, CHART, skins)</span></div>
              <div><kbd>1</kbd> – <kbd>8</kbd><span>Switch predefined Desks (Full, BTC Std, Wall St, Trader, Macro, TV, Intel, Minimal)</span></div>
              <div><kbd>F</kbd><span>Toggle Zen Fullscreen Mode (hide site header)</span></div>
              <div><kbd>R</kbd><span>Refresh all live terminal market feeds</span></div>
              <div><kbd>?</kbd><span>Toggle this shortcuts reference</span></div>
              <div><kbd>Esc</kbd><span>Close modal, restore maximized panel, or exit Zen</span></div>
              <div><kbd>Click</kbd><span>Load any stock, FX, commodity, ETF or heatmap tile into CHART</span></div>
              <div><kbd>Dbl-Click</kbd><span>Open DES triple-unit (USD / BTC / SATS) asset inspector</span></div>
            </div>
          </div>
        </div>
      )}

      {/* Undo Toast when hiding a panel */}
      {hiddenUndo && (
        <div className="t-undo-toast" role="status" aria-live="polite">
          <span>Hidden <strong>{PANEL_META[hiddenUndo.item.id].title}</strong></span>
          <button type="button" className="terminal-btn terminal-btn--accent" onClick={undoHidePanel}>Undo</button>
          <button type="button" className="t-undo-toast__close" aria-label="Dismiss" onClick={() => setHiddenUndo(null)}>×</button>
        </div>
      )}

      {/* Mobile / PWA Native Frosted Bottom Tab Bar */}
      <nav className="pwa-tabbar" aria-label="Primary terminal sections">
        {MOBILE_TABS.map((tab) => {
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              className={`pwa-tabbar__btn${active ? " is-active" : ""}`}
              aria-current={active ? "page" : undefined}
              onClick={() => {
                setMaximized(null);
                setMobileTab(tab.id);
                window.scrollTo({ top: 0, behavior: "instant" });
              }}
            >
              {tab.id === "pulse" && (
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 12h4l3-7 4 14 3-7h4" />
                </svg>
              )}
              {tab.id === "markets" && (
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
              )}
              {tab.id === "crypto" && (
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M7 17 17 7M7 7h10v10" />
                </svg>
              )}
              {tab.id === "macro" && (
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
                </svg>
              )}
              {tab.id === "intel" && (
                <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16" />
                  <circle cx="5" cy="19" r="1.5" fill="currentColor" />
                </svg>
              )}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile / PWA Slide-Up Settings & Navigation Sheet */}
      {mobileMenuOpen && (
        <div className="pwa-sheet-backdrop" role="dialog" aria-modal="true" aria-label="Terminal menu and settings" onClick={() => setMobileMenuOpen(false)}>
          <div className="pwa-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="pwa-sheet__handle" aria-hidden="true" />
            <div className="pwa-sheet__head">
              <strong>PRICEB.TC Terminal</strong>
              <button type="button" className="terminal-btn" onClick={() => setMobileMenuOpen(false)}>Done</button>
            </div>
            <div className="pwa-sheet__section">
              <span className="pwa-sheet__label">Denomination</span>
              <div className="pwa-sheet__pills pwa-sheet__pills--3">
                {(["usd", "btc", "sats"] as const).map((u) => (
                  <button key={u} type="button" aria-pressed={quoteUnit === u} onClick={() => setQuoteUnit(u)}>
                    {u.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
            <div className="pwa-sheet__section">
              <span className="pwa-sheet__label">Terminal Skin</span>
              <div className="pwa-sheet__pills">
                {SKIN_OPTIONS.map((opt) => (
                  <button key={opt.id} type="button" aria-pressed={skin === opt.id} onClick={() => setSkin(opt.id)}>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="pwa-sheet__section">
              <span className="pwa-sheet__label">Navigate</span>
              <div className="pwa-sheet__links">
                <a href="/">BTC Spot &amp; Top 21 Sponsors</a>
                <a href="/studio?mode=overlay">OBS &amp; Embed Studio</a>
                <a href="/price-history">Daily BTC Price History</a>
                <a href="/sponsors#claim">Claim Sponsor Spot</a>
                <a href="/api">Free JSON API Docs</a>
              </div>
            </div>
            <div className="pwa-sheet__actions">
              <button type="button" className="terminal-btn terminal-btn--accent" onClick={() => { setMobileMenuOpen(false); setDesksOpen(true); }}>
                Workspace Desks
              </button>
              <button type="button" className="terminal-btn" onClick={() => { void refreshTerminal(); setMobileMenuOpen(false); }}>
                ↻ Refresh
              </button>
              <button type="button" className="terminal-btn" onClick={() => { void shareLayout(); setMobileMenuOpen(false); }}>
                {sharedCopied ? "Copied ✓" : "Share"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shared ticker autocomplete list for CHART and Watchlist inputs */}
      <datalist id="terminal-symbol-list">
        {symbolSuggestions.map((item) => (
          <option key={item.symbol} value={item.symbol}>{item.label}</option>
        ))}
      </datalist>
    </div>
  );
}

export default TerminalPage;
