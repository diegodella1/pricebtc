import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { SiteHeader } from "../components/site-header.js";
import { MarketChart } from "../components/market-chart.js";
import { BtcConverter } from "../components/btc-converter.js";
import { PriceAlertControl } from "../components/price-alert-control.js";
import { CurrencyChips } from "../components/currency-chips.js";
import { useCurrencies, useLivePrice, usePriceHistory } from "../hooks/use-market.js";
import { useTerminalData, useTerminalFlow } from "../hooks/use-terminal.js";
import { formatPercent, formatPrice, formatRelativeTime } from "../lib/format.js";
import { getMarketTelemetry } from "../lib/market-telemetry.js";
import {
  clampCols,
  computeAutoFitLayout,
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
import type { TerminalMarketQuote } from "../../shared/terminal-contracts.js";
import "../terminal.css";

type PresetId = "full" | "trader" | "macro" | "core";

const PANEL_META: Record<PanelId, { title: string; tag: string; mnemonic: string; defaultCols: number; defaultRows: PanelRows }> = {
  "btc-chart": { title: "BTC Live Market", tag: "LIVE SSE", mnemonic: "BTCX", defaultCols: 8, defaultRows: 2 },
  "order-flow": { title: "Order Book & Whale Tape", tag: "FLOW", mnemonic: "FLOW", defaultCols: 4, defaultRows: 1 },
  predictions: { title: "Prediction Markets", tag: "PM · POLYMARKET", mnemonic: "PM", defaultCols: 6, defaultRows: 2 },
  treasuries: { title: "BTC Treasuries & Spot ETFs", tag: "BTCT / BETF", mnemonic: "BTCT", defaultCols: 6, defaultRows: 2 },
  geopolitics: { title: "Geopolitics & Trade Routes", tag: "CHOKEPOINTS", mnemonic: "GEO", defaultCols: 6, defaultRows: 2 },
  "macro-gdp": { title: "World Economies (190+ Countries)", tag: "WORLD BANK", mnemonic: "GDP", defaultCols: 6, defaultRows: 2 },
  security: { title: "Cyber, AI Threats & Hacks", tag: "CISA / SEC", mnemonic: "SEC", defaultCols: 6, defaultRows: 2 },
  indices: { title: "Global Indices & FX", tag: "MACRO", mnemonic: "IDX", defaultCols: 6, defaultRows: 1 },
  commodities: { title: "Metals, Energy & Grains", tag: "XAU / OIL / WHEAT", mnemonic: "CMD", defaultCols: 6, defaultRows: 2 },
  stocks: { title: "BTC Proxies & Tech", tag: "EQUITIES", mnemonic: "EQ", defaultCols: 6, defaultRows: 1 },
  derivatives: { title: "Derivatives & Leverage", tag: "PERPS", mnemonic: "PERP", defaultCols: 4, defaultRows: 1 },
  onchain: { title: "Bitcoin On-Chain & Fees", tag: "MEMPOOL", mnemonic: "MEMP", defaultCols: 4, defaultRows: 1 },
  "live-tv": { title: "Live Financial TV", tag: "YOUTUBE", mnemonic: "TV", defaultCols: 6, defaultRows: 2 },
  "news-wire": { title: "Market News Wire", tag: "RSS", mnemonic: "NEWS", defaultCols: 4, defaultRows: 1 },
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

const PRESETS: Record<PresetId, { label: string; panels: PanelLayoutItem[] }> = {
  full: {
    label: "Full Bento",
    panels: [
      { id: "btc-chart", cols: 8, rows: 2 },
      { id: "order-flow", cols: 4, rows: 1 },
      { id: "onchain", cols: 4, rows: 1 },
      { id: "predictions", cols: 6, rows: 2 },
      { id: "treasuries", cols: 6, rows: 2 },
      { id: "geopolitics", cols: 6, rows: 2 },
      { id: "macro-gdp", cols: 6, rows: 2 },
      { id: "security", cols: 6, rows: 2 },
      { id: "commodities", cols: 6, rows: 2 },
      { id: "live-tv", cols: 6, rows: 2 },
      { id: "indices", cols: 6, rows: 1 },
      { id: "stocks", cols: 6, rows: 1 },
      { id: "derivatives", cols: 4, rows: 1 },
      { id: "converter", cols: 4, rows: 1 },
      { id: "news-wire", cols: 4, rows: 1 },
    ],
  },
  trader: {
    label: "Trader Desk",
    panels: [
      { id: "btc-chart", cols: 8, rows: 2 },
      { id: "order-flow", cols: 4, rows: 1 },
      { id: "derivatives", cols: 4, rows: 1 },
      { id: "predictions", cols: 6, rows: 2 },
      { id: "treasuries", cols: 6, rows: 2 },
      { id: "onchain", cols: 4, rows: 1 },
      { id: "security", cols: 4, rows: 1 },
      { id: "converter", cols: 4, rows: 1 },
    ],
  },
  macro: {
    label: "Macro & Risk",
    panels: [
      { id: "btc-chart", cols: 6, rows: 2 },
      { id: "live-tv", cols: 6, rows: 1 },
      { id: "indices", cols: 6, rows: 1 },
      { id: "predictions", cols: 6, rows: 2 },
      { id: "geopolitics", cols: 6, rows: 2 },
      { id: "security", cols: 6, rows: 2 },
      { id: "macro-gdp", cols: 6, rows: 2 },
      { id: "commodities", cols: 6, rows: 2 },
      { id: "treasuries", cols: 6, rows: 2 },
    ],
  },
  core: {
    label: "Bitcoin Core",
    panels: [
      { id: "btc-chart", cols: 8, rows: 2 },
      { id: "onchain", cols: 4, rows: 1 },
      { id: "derivatives", cols: 4, rows: 1 },
      { id: "treasuries", cols: 6, rows: 2 },
      { id: "security", cols: 6, rows: 1 },
      { id: "converter", cols: 6, rows: 1 },
    ],
  },
};

const TV_CHANNELS = [
  { id: "bloomberg", label: "Bloomberg TV", channelId: "UCIALMKvObZNtJ6AmdCLP7Lg" },
  { id: "yahoo", label: "Yahoo Finance", channelId: "UCEAZeUIeJs0IjQiqTCdVSIg" },
  { id: "dw", label: "DW News", channelId: "UCknLrEdhRCp1aegoMqRaCZg" },
  { id: "france24", label: "France 24", channelId: "UCQfwfsi5VrQ8yKZ-UWmAEFg" },
  { id: "aljazeera", label: "Al Jazeera", channelId: "UCNye-wNBqNL5ZzHSJj3l8Bg" },
] as const;

const TERMINAL_FAQ = [
  {
    q: "What is PRICEB.TC Terminal?",
    a: "PRICEB.TC Terminal is a free, browser-based Bitcoin Bloomberg Terminal and global crypto finance terminal. It combines live BTC/USD market data, order book depth, Coinbase Premium, mempool fees, derivatives funding, global indices (S&P 500, Nasdaq, DXY), metals, oil, agricultural grains (wheat, corn, soybeans, coffee, sugar), World Bank macro data for 190+ countries (GDP, inflation, growth), geopolitics & maritime trade chokepoints, news wire, and on-demand live financial TV.",
  },
  {
    q: "Is this Bitcoin finance terminal really free with no account?",
    a: "Yes. All 13 terminal panels (including Cyber/AI Threats & Hacks, Geopolitics & Trade Routes, and 190+ Countries Macro), custom drag-and-drop Bento layouts, USD/BTC/SATS quoting, presets, price alerts, and the underlying JSON endpoints (/api/terminal and /api/terminal/flow) are free with no sign-up or paywall.",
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

const STORAGE_KEY = "pricebtc:terminal:layout:v6";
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
    const presetParam = params.get("preset") as PresetId | null;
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
      return { preset: "full", autoFit: true, quoteUnit: parseQuoteUnit(urlUnit), skin: parseSkin(urlSkin), panels: PRESETS.full.panels };
    }
  }
  return { preset: "full", autoFit: true, quoteUnit: "usd", skin: "dark", panels: PRESETS.full.panels };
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
  const [cmdOpen, setCmdOpen] = useState(false);
  const [cmdQuery, setCmdQuery] = useState("");
  const [cmdIndex, setCmdIndex] = useState(0);
  const [focusedPanel, setFocusedPanel] = useState<PanelId | null>(null);
  const [inspectedQuote, setInspectedQuote] = useState<TerminalMarketQuote | null>(null);
  const [maximized, setMaximized] = useState<PanelId | null>(null);
  const [dragId, setDragId] = useState<PanelId | null>(null);
  const [dropTargetId, setDropTargetId] = useState<PanelId | null>(null);
  const [resizingId, setResizingId] = useState<PanelId | null>(null);
  const [sharedCopied, setSharedCopied] = useState(false);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const cmdInputRef = useRef<HTMLInputElement | null>(null);
  const lastLiveSwapAt = useRef<number>(0);

  const [currency, setCurrency] = useState("USD");
  const [range, setRange] = useState<HistoryRange>("24h");
  const [commodityFilter, setCommodityFilter] = useState<"all" | "metal" | "energy" | "agriculture">("all");
  const [countryQuery, setCountryQuery] = useState("");
  const [countryRegion, setCountryRegion] = useState<(typeof REGION_FILTERS)[number]["id"]>("all");
  const [countrySort, setCountrySort] = useState<"gdp" | "inflation" | "growth">("gdp");
  const [geoTopic, setGeoTopic] = useState<"all" | "maritime" | "geopolitics">("all");
  const [secFilter, setSecFilter] = useState<"all" | "ai-threat" | "crypto-hack" | "zero-day" | "breach">("all");
  const [pmFilter, setPmFilter] = useState<"all" | "crypto" | "macro" | "geopolitics">("all");
  const [treasuryTab, setTreasuryTab] = useState<"companies" | "etfs">("companies");
  const [tvChannel, setTvChannel] = useState<string>("bloomberg");
  const [tvActive, setTvActive] = useState(false);
  const [customTvInput, setCustomTvInput] = useState("");
  const [customTvEmbed, setCustomTvEmbed] = useState<string | null>(null);

  const { currencies } = useCurrencies();
  const { price, connectionState } = useLivePrice(currency);
  const { points, loading: historyLoading, error: historyError } = usePriceHistory(currency, range);
  const { data: terminal, loading: terminalLoading, refresh: refreshTerminal } = useTerminalData(true);
  const hasFlowPanel = panels.some((p) => p.id === "order-flow");
  const { flow } = useTerminalFlow(hasFlowPanel);

  const computedPanels = useMemo(() => computeAutoFitLayout(panels, autoFit), [panels, autoFit]);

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
    if (cmdOpen) {
      window.setTimeout(() => cmdInputRef.current?.focus(), 10);
    }
  }, [cmdOpen]);

  useEffect(() => {
    if (!price) return;
    document.title = `${formatPrice(price.price, currency)} (${formatPercent(price.change24h)}) · Free Bitcoin Bloomberg Terminal | PRICEB.TC`;
    return () => {
      document.title = "Free Bitcoin Bloomberg Terminal — Live Crypto Finance Terminal | PRICEB.TC";
    };
  }, [price, currency]);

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
        if (inspectedQuote) { setInspectedQuote(null); return; }
        if (maximized) { setMaximized(null); return; }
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
      if (event.key === "1") setRange("1h");
      else if (event.key === "2") setRange("24h");
      else if (event.key === "3") setRange("7d");
      else if (event.key.toLowerCase() === "r") void refreshTerminal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cmdOpen, inspectedQuote, maximized, refreshTerminal]);

  const jumpToPanel = useCallback((id: PanelId) => {
    setPanels((prev) => {
      if (prev.some((p) => p.id === id)) return prev;
      setPreset("custom");
      return [...prev, { id, cols: PANEL_META[id].defaultCols, rows: PANEL_META[id].defaultRows }];
    });
    setFocusedPanel(id);
    window.setTimeout(() => {
      const el = document.getElementById(`panel-${id}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 50);
    window.setTimeout(() => setFocusedPanel((curr) => (curr === id ? null : curr)), 1800);
  }, []);

  const applyPreset = useCallback((id: PresetId) => {
    setPreset(id);
    setPanels(PRESETS[id].panels);
    setMaximized(null);
  }, []);

  const togglePanel = useCallback((id: PanelId) => {
    setPreset("custom");
    setPanels((prev) => {
      if (prev.some((p) => p.id === id)) {
        if (prev.length === 1) return prev;
        return prev.filter((p) => p.id !== id);
      }
      return [...prev, { id, cols: PANEL_META[id].defaultCols, rows: PANEL_META[id].defaultRows }];
    });
  }, []);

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
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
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
    const url = `${window.location.origin}/terminal?panels=${encodeURIComponent(encoded)}&unit=${quoteUnit}&skin=${skin}`;
    try {
      await navigator.clipboard.writeText(url);
      setSharedCopied(true);
      window.setTimeout(() => setSharedCopied(false), 1800);
    } catch {
      /* Clipboard optional */
    }
  };

  const indices = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "index"), [terminal?.markets]);
  const commodities = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "commodity"), [terminal?.markets]);
  const filteredCommodities = useMemo(
    () => (commodityFilter === "all" ? commodities : commodities.filter((c) => c.subCategory === commodityFilter)),
    [commodities, commodityFilter],
  );
  const stocks = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "stock" && m.subCategory !== "etf"), [terminal?.markets]);
  const spotEtfs = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "stock" && m.subCategory === "etf"), [terminal?.markets]);
  const rates = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "rate"), [terminal?.markets]);
  const spx = indices.find((i) => i.displaySymbol === "SPX");
  const dxy = indices.find((i) => i.displaySymbol === "DXY");
  const gold = commodities.find((c) => c.displaySymbol === "XAU");
  const wti = commodities.find((c) => c.displaySymbol === "WTI");
  const wheat = commodities.find((c) => c.displaySymbol === "WHEAT");

  const predictionMarkets = useMemo(() => terminal?.predictions?.markets ?? [], [terminal?.predictions?.markets]);
  const filteredPredictions = useMemo(
    () => (pmFilter === "all" ? predictionMarkets : predictionMarkets.filter((m) => m.category === pmFilter)),
    [predictionMarkets, pmFilter],
  );

  const commandItems = useMemo(() => {
    type CmdItem = { code: string; label: string; hint: string; run: () => void };
    const list: CmdItem[] = [
      ...ALL_PANEL_IDS.map((id) => ({
        code: PANEL_META[id].mnemonic,
        label: PANEL_META[id].title,
        hint: "Jump / Open panel",
        run: () => jumpToPanel(id),
      })),
      { code: "SATS", label: "Price everything in Satoshis", hint: "Unit", run: () => setQuoteUnit("sats") },
      { code: "BTC", label: "Price everything in Bitcoin (BTC)", hint: "Unit", run: () => setQuoteUnit("btc") },
      { code: "USD", label: "Price everything in US Dollars", hint: "Unit", run: () => setQuoteUnit("usd") },
      ...SKIN_OPTIONS.map((s) => ({
        code: s.cmd,
        label: `${s.label} Terminal Skin`,
        hint: "Theme",
        run: () => setSkin(s.id),
      })),
      { code: "FULL", label: "Preset: Full Bento (15 panels)", hint: "Layout", run: () => applyPreset("full") },
      { code: "TRADER", label: "Preset: Trader Desk", hint: "Layout", run: () => applyPreset("trader") },
      { code: "MACRO", label: "Preset: Macro & Risk", hint: "Layout", run: () => applyPreset("macro") },
      { code: "CORE", label: "Preset: Bitcoin Core", hint: "Layout", run: () => applyPreset("core") },
      { code: "BENTO", label: "Toggle Bento Auto-Fit ON/OFF", hint: "Layout", run: () => setAutoFit((v) => !v) },
      { code: "RESET", label: "Reset default workspace", hint: "Layout", run: () => applyPreset("full") },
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
  }, [applyPreset, cmdQuery, formatMarketNumber, jumpToPanel, terminal?.markets]);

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
  const activeTvSrc =
    customTvEmbed ??
    `https://www.youtube-nocookie.com/embed/live_stream?channel=${selectedTv.channelId}&autoplay=1&mute=1`;

  const renderPanelContent = (id: PanelId) => {
    switch (id) {
      case "btc-chart":
        return (
          <>
            <div className="t-btc-head">
              <div>
                <div className="t-btc-price">
                  {quoteUnit === "sats" && satsPerUsd
                    ? `${satsPerUsd.toLocaleString("en-US")} sats / $1`
                    : price
                      ? formatPrice(price.price, currency)
                      : "—"}
                </div>
                <div className="t-btc-meta">
                  <span className={price && price.change24h >= 0 ? "is-positive" : "is-negative"}>
                    {price ? `${formatPercent(price.change24h)} 24h` : "—"}
                  </span>
                  {quoteUnit === "sats" ? (
                    <span>1 BTC = <strong>{price ? formatPrice(price.price, currency) : "—"}</strong></span>
                  ) : (
                    <span>
                      1 USD = <strong>{satsPerUsd ? satsPerUsd.toLocaleString("en-US") : "—"}</strong> sats
                    </span>
                  )}
                  {price?.high24h && <span>H {formatPrice(price.high24h, currency)}</span>}
                  {price?.low24h && <span>L {formatPrice(price.low24h, currency)}</span>}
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

      case "order-flow": {
        const ob = flow?.orderBook;
        const maxBid = Math.max(...(ob?.bids.map((b) => b.size) ?? [1]), 0.0001);
        const maxAsk = Math.max(...(ob?.asks.map((a) => a.size) ?? [1]), 0.0001);
        return (
          <>
            <div className="t-premium-bar">
              <span>Coinbase Premium</span>
              {flow?.coinbasePremiumUsd != null ? (
                <strong className={flow.coinbasePremiumUsd >= 0 ? "is-positive" : "is-negative"}>
                  {flow.coinbasePremiumUsd >= 0 ? "+" : ""}${flow.coinbasePremiumUsd.toFixed(2)} ({flow.coinbasePremiumPercent != null ? `${flow.coinbasePremiumPercent >= 0 ? "+" : ""}${flow.coinbasePremiumPercent.toFixed(3)}%` : ""})
                </strong>
              ) : (
                <span className="t-muted-note">Single venue</span>
              )}
            </div>
            {ob && (
              <div className="t-imbalance">
                <div className="t-gdp-row__top">
                  <span className="is-positive">Bids {ob.bidRatioPercent}% ({ob.bidTotalBtc} BTC)</span>
                  <span className="is-negative">Asks {100 - ob.bidRatioPercent}% ({ob.askTotalBtc} BTC)</span>
                </div>
                <div className="t-imbalance__track">
                  <div className="t-imbalance__bid" style={{ width: `${ob.bidRatioPercent}%` }} />
                  <div className="t-imbalance__ask" style={{ width: `${100 - ob.bidRatioPercent}%` }} />
                </div>
              </div>
            )}
            <div className="t-flow-split">
              <div className="t-book-col">
                <h4>Top Depth (Coinbase)</h4>
                {ob ? (
                  <div className="t-book-rows">
                    {ob.asks.slice(0, 6).reverse().map((a, i) => (
                      <div key={`a-${i}`} className="t-book-row t-book-row--ask">
                        <div className="t-book-row__fill" style={{ width: `${Math.min(100, (a.size / maxAsk) * 100)}%` }} />
                        <span>${a.price.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span>
                        <span>{a.size.toFixed(3)}</span>
                      </div>
                    ))}
                    {ob.bids.slice(0, 6).map((b, i) => (
                      <div key={`b-${i}`} className="t-book-row t-book-row--bid">
                        <div className="t-book-row__fill" style={{ width: `${Math.min(100, (b.size / maxBid) * 100)}%` }} />
                        <span>${b.price.toLocaleString("en-US", { minimumFractionDigits: 2 })}</span>
                        <span>{b.size.toFixed(3)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="t-muted-note">Loading live order book…</p>
                )}
              </div>
              <div className="t-tape-col">
                <h4>Live Tape (Whales ≥ $25k)</h4>
                {flow?.trades?.length ? (
                  <div className="t-tape-list">
                    {flow.trades.slice(0, 14).map((t) => (
                      <div key={t.id} className={`t-tape-row${t.isWhale ? " is-whale" : ""}`}>
                        <span className={t.side === "buy" ? "is-positive" : "is-negative"}>
                          {t.side === "buy" ? "BUY" : "SELL"}
                        </span>
                        <span>${t.price.toLocaleString("en-US", { maximumFractionDigits: 1 })}</span>
                        <span>{t.size.toFixed(3)}</span>
                        <span>{formatCompactMoney(t.usdValue)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="t-muted-note">Loading live trades…</p>
                )}
              </div>
            </div>
          </>
        );
      }

      case "predictions":
        return (
          <>
            <div className="t-premium-bar">
              <span>Live Prediction Odds (Polymarket)</span>
              <strong>{predictionMarkets.length ? `${predictionMarkets.length} top 24h markets` : "Syncing…"}</strong>
            </div>
            <div className="t-filter-pills" role="group" aria-label="Filter prediction markets">
              {([
                ["all", "All"],
                ["crypto", "Crypto"],
                ["macro", "Macro / Fed"],
                ["geopolitics", "Geopolitics"],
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
            {filteredPredictions.length > 0 ? (
              <div className="t-pm-list">
                {filteredPredictions.map((m) => {
                  const tone = m.yesPercent >= 60 ? "is-positive" : m.yesPercent <= 35 ? "is-negative" : "is-warn";
                  return (
                    <a
                      key={m.id}
                      href={m.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="t-pm-card"
                    >
                      <div className="t-pm-card__top">
                        <strong>{m.question}</strong>
                        <span className={`t-pm-odds ${tone}`}>YES {m.yesPercent}%</span>
                      </div>
                      <div className="t-pm-bar" aria-hidden="true">
                        <i className={tone} style={{ width: `${Math.max(2, Math.min(100, m.yesPercent))}%` }} />
                      </div>
                      <div className="t-pm-card__meta">
                        <span>24h Vol: {formatCompactMoney(m.volume24hUsd)}</span>
                        <span>Liq: {formatCompactMoney(m.liquidityUsd)}</span>
                        <span>{m.category.toUpperCase()}</span>
                      </div>
                    </a>
                  );
                })}
              </div>
            ) : (
              <p className="t-muted-note">
                {terminalLoading ? "Loading Polymarket live odds…" : "No active markets matching this filter right now."}
              </p>
            )}
          </>
        );

      case "treasuries": {
        const tr = terminal?.treasuries;
        return (
          <>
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
            <div className="t-filter-pills" role="group" aria-label="Switch treasuries view">
              <button type="button" aria-pressed={treasuryTab === "companies"} onClick={() => setTreasuryTab("companies")}>
                Corporate Treasuries ({tr?.companies.length ?? 0})
              </button>
              <button type="button" aria-pressed={treasuryTab === "etfs"} onClick={() => setTreasuryTab("etfs")}>
                US Spot BTC ETFs ({spotEtfs.length})
              </button>
            </div>
            {treasuryTab === "companies" ? (
              tr?.companies.length ? (
                <div className="t-country-table">
                  <div className="t-country-table__head">
                    <span>Entity</span>
                    <span>BTC Held</span>
                    <span>Value</span>
                    <span>% 21M</span>
                  </div>
                  <div className="t-country-table__rows">
                    {tr.companies.map((c) => (
                      <div key={`${c.name}-${c.symbol}`} className="t-country-row">
                        <span className="t-country-row__name">
                          <strong>{c.name}</strong>
                          <small>{c.symbol || "PUBLIC"}{c.country ? ` · ${c.country}` : ""}</small>
                        </span>
                        <span className="t-country-row__num">{c.totalHoldingsBtc.toLocaleString("en-US")}</span>
                        <span className="t-country-row__num">{formatCompactMoney(c.currentValueUsd)}</span>
                        <span className="t-country-row__num">{c.percentOfSupply.toFixed(2)}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="t-muted-note">{terminalLoading ? "Loading public Bitcoin treasuries…" : "Treasury feed temporarily unavailable"}</p>
              )
            ) : (
              <div className="t-quote-list">
                {spotEtfs.length ? spotEtfs.map((q) => (
                  <button key={q.symbol} type="button" className="t-quote-row t-quote-row--btn" onClick={() => setInspectedQuote(q)}>
                    <span className="t-quote-row__sym">{q.displaySymbol}</span>
                    <span className="t-quote-row__name">{q.name}</span>
                    <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                    <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                      {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                    </span>
                  </button>
                )) : <p className="t-muted-note">{terminalLoading ? "Loading US Spot BTC ETFs…" : "ETF quotes temporarily unavailable"}</p>}
              </div>
            )}
          </>
        );
      }

      case "indices":
        return (
          <>
            <div className="t-quote-list">
              {indices.length ? indices.map((q) => (
                <button key={q.symbol} type="button" className="t-quote-row t-quote-row--btn" onClick={() => setInspectedQuote(q)}>
                  <span className="t-quote-row__sym">{q.displaySymbol}</span>
                  <span className="t-quote-row__name">{q.name}</span>
                  <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                  <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                    {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                  </span>
                </button>
              )) : <p className="t-muted-note">{terminalLoading ? "Loading global indices…" : "Indices temporarily unavailable"}</p>}
            </div>
            <p className="t-muted-note">Click any row for DES triple-unit breakdown · Indicative delayed public quotes.</p>
          </>
        );

      case "geopolitics":
        return (
          <>
            <div className="t-premium-bar">
              <span>Global Maritime Chokepoints</span>
              <strong className={disruptedRoutesCount > 0 ? "is-negative" : watchRoutesCount > 0 ? "is-warn" : "is-positive"}>
                {disruptedRoutesCount > 0
                  ? `${disruptedRoutesCount} disruption alert${disruptedRoutesCount > 1 ? "s" : ""} in live feeds`
                  : watchRoutesCount > 0
                    ? `${watchRoutesCount} corridor${watchRoutesCount > 1 ? "s" : ""} on watch`
                    : "No active disruption headlines"}
              </strong>
            </div>
            <div className="t-chokepoint-grid" aria-label="Global maritime trade routes monitor">
              {chokepoints.map((cp) => (
                <article key={cp.id} className={`t-chokepoint-card is-${cp.status}`}>
                  <div className="t-chokepoint-card__top">
                    <strong>{cp.name}</strong>
                    <span className={`t-status-pill is-${cp.status}`}>
                      {cp.status === "disrupted" ? "DISRUPTION" : cp.status === "watch" ? "WATCH" : "OPEN / CLEAR"}
                    </span>
                  </div>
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
                    <span className="t-chokepoint-card__clear">No disruption headlines in current maritime/world RSS feeds</span>
                  )}
                </article>
              ))}
            </div>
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
            {filteredGeoHeadlines.length > 0 ? (
              <div className="t-news-list t-news-list--compact">
                {filteredGeoHeadlines.slice(0, 8).map((item, idx) => (
                  <a key={`${item.url}-${idx}`} href={item.url} target="_blank" rel="noopener noreferrer" className="t-news-item">
                    <strong>{item.title}</strong>
                    <span>{item.source}{item.publishedAt ? ` · ${formatRelativeTime(item.publishedAt)}` : ""}</span>
                  </a>
                ))}
              </div>
            ) : (
              <p className="t-muted-note">{terminalLoading ? "Loading maritime & geopolitical wire…" : "No headlines matching this filter right now."}</p>
            )}
          </>
        );

      case "security":
        return (
          <>
            <div className="t-premium-bar">
              <span>Live Threat Intel (CISA KEV · BleepingComputer · THN · Rekt)</span>
              <strong className={securityCounts && securityCounts.critical > 0 ? "is-negative" : "is-positive"}>
                {securityCounts
                  ? `${securityCounts.critical} CRIT · ${securityCounts.aiThreat} AI · ${securityCounts.cryptoHack} HACKS`
                  : "Syncing feeds…"}
              </strong>
            </div>
            <div className="t-filter-pills" role="group" aria-label="Filter security threats by category">
              {([
                ["all", "All"],
                ["ai-threat", "AI Threats"],
                ["crypto-hack", "Crypto Hacks"],
                ["zero-day", "Zero-Days / CVE"],
                ["breach", "Breaches"],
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
            {filteredSecurityAlerts.length > 0 ? (
              <div className="t-sec-list">
                {filteredSecurityAlerts.map((alert) => (
                  <a
                    key={alert.id}
                    href={alert.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`t-sec-item is-${alert.severity}`}
                  >
                    <div className="t-sec-item__top">
                      <span className={`t-sec-badge is-${alert.severity}`}>
                        {alert.severity === "critical" ? "CRITICAL" : alert.severity === "high" ? "HIGH" : "INFO"}
                      </span>
                      <span className="t-sec-cat">
                        {alert.category === "ai-threat"
                          ? "AI THREAT"
                          : alert.category === "crypto-hack"
                            ? "CRYPTO HACK"
                            : alert.category === "zero-day"
                              ? "ZERO-DAY / CVE"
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
                {terminalLoading ? "Loading live cyber, AI & crypto security feeds…" : "No alerts matching this category right now."}
              </p>
            )}
          </>
        );

      case "commodities":
        return (
          <>
            {terminal?.btcInGoldOz != null && (
              <div className="t-premium-bar">
                <span>1 BTC in Gold (XAU)</span>
                <strong style={{ color: "var(--accent)" }}>{terminal.btcInGoldOz.toLocaleString("en-US")} oz</strong>
              </div>
            )}
            <div className="t-filter-pills" role="group" aria-label="Filter commodities by category">
              {([
                ["all", "All"],
                ["metal", "Metals"],
                ["energy", "Energy"],
                ["agriculture", "Agri / Grains"],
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
            <div className="t-quote-list">
              {filteredCommodities.length ? filteredCommodities.map((q) => (
                <button key={q.symbol} type="button" className="t-quote-row t-quote-row--btn" onClick={() => setInspectedQuote(q)}>
                  <span className="t-quote-row__sym">{q.displaySymbol}</span>
                  <span className="t-quote-row__name">{q.name}</span>
                  <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                  <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                    {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                  </span>
                </button>
              )) : <p className="t-muted-note">{terminalLoading ? "Loading metals, energy & grains…" : "Commodities temporarily unavailable"}</p>}
            </div>
          </>
        );

      case "stocks":
        return (
          <div className="t-quote-list">
            {stocks.length ? stocks.map((q) => (
              <button key={q.symbol} type="button" className="t-quote-row t-quote-row--btn" onClick={() => setInspectedQuote(q)}>
                <span className="t-quote-row__sym">{q.displaySymbol}</span>
                <span className="t-quote-row__name">{q.name}</span>
                <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                  {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                </span>
              </button>
            )) : <p className="t-muted-note">{terminalLoading ? "Loading stocks…" : "Equities temporarily unavailable"}</p>}
          </div>
        );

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
                <small>Next: {new Date(d.nextFundingTime).toISOString().slice(11, 16)} UTC</small>
              </div>
              <div className="t-stat">
                <span>Open Interest</span>
                <strong>{formatCompactMoney(d.openInterestUsd)}</strong>
                <small>{d.openInterestBtc != null ? `${d.openInterestBtc.toLocaleString("en-US")} BTC` : "—"}</small>
              </div>
              <div className="t-stat">
                <span>Perp–Spot Basis</span>
                <strong className={d.basisUsd >= 0 ? "is-positive" : "is-negative"}>
                  {d.basisUsd >= 0 ? "+" : ""}${d.basisUsd.toFixed(2)}
                </strong>
                <small>{d.basisPercent >= 0 ? "+" : ""}{d.basisPercent.toFixed(3)}%</small>
              </div>
              <div className="t-stat">
                <span>Accounts L / S</span>
                <strong>{d.longPercent != null ? `${d.longPercent}% / ${d.shortPercent}%` : "—"}</strong>
                <small>Binance BTCUSDT perp</small>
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
          <p className="t-muted-note">{terminalLoading ? "Loading Binance Futures…" : "Derivatives temporarily unavailable"}</p>
        );
      }

      case "onchain": {
        const n = terminal?.network;
        return n ? (
          <>
            <div className="t-stat-grid">
              <div className="t-stat">
                <span>Block Height</span>
                <strong>#{n.blockHeight.toLocaleString("en-US")}</strong>
                <small>{n.supply.percentMined}% of 21M mined</small>
              </div>
              <div className="t-stat">
                <span>Fastest Fee</span>
                <strong>{n.fees.fastest} sat/vB</strong>
                <small>
                  {n.fees.fastestUsd != null ? `≈ $${n.fees.fastestUsd.toFixed(2)}/tx · ` : ""}
                  30m: {n.fees.halfHour} · 1h: {n.fees.hour}
                </small>
              </div>
              <div className="t-stat">
                <span>Hashrate</span>
                <strong>{n.hashrateEh != null ? `${n.hashrateEh} EH/s` : "—"}</strong>
                <small>
                  {n.difficulty ? `Diff ${n.difficulty.difficultyChange >= 0 ? "+" : ""}${n.difficulty.difficultyChange}% (${n.difficulty.progressPercent}%)` : "mempool.space"}
                </small>
              </div>
              <div className="t-stat">
                <span>Next Halving</span>
                <strong>{n.supply.blocksToHalving.toLocaleString("en-US")} blk</strong>
                <small>≈ {n.supply.estHalvingDays.toLocaleString("en-US")} days · #{n.supply.nextHalvingBlock.toLocaleString("en-US")}</small>
              </div>
            </div>
          </>
        ) : (
          <p className="t-muted-note">{terminalLoading ? "Loading mempool.space…" : "On-chain data temporarily unavailable"}</p>
        );
      }

      case "macro-gdp":
        return (
          <>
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

            <div className="t-country-controls">
              <input
                type="search"
                className="t-country-search"
                placeholder="Search any country (USA, Argentina, China, Japan…)"
                aria-label="Search world economies"
                value={countryQuery}
                onChange={(e) => setCountryQuery(e.target.value)}
              />
              <div className="t-filter-pills" role="group" aria-label="Sort countries by indicator">
                {([
                  ["gdp", "GDP (PBI)"],
                  ["inflation", "Inflation"],
                  ["growth", "Growth"],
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
            </div>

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

            {filteredCountries.length ? (
              <div className="t-country-table" role="region" aria-label="World Bank country macroeconomic table">
                <div className="t-country-table__head">
                  <span>Country ({filteredCountries.length})</span>
                  <span>GDP (PBI)</span>
                  <span>CPI %</span>
                  <span>Growth</span>
                </div>
                <div className="t-country-table__rows">
                  {filteredCountries.map((row) => (
                    <div key={row.code} className={`t-country-row${row.isBtc ? " is-btc" : ""}`}>
                      <span className="t-country-row__name">
                        <strong>{row.country}</strong>
                        <small>{row.code}{row.gdpYear ? ` · ${row.gdpYear}` : ""}</small>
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
                {terminalLoading ? "Loading World Bank data for 190+ countries…" : "No matching countries for this filter."}
              </p>
            )}
          </>
        );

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
                  {ch.label}
                </button>
              ))}
            </div>
            <div className="t-tv-stage">
              {tvActive ? (
                <iframe
                  key={activeTvSrc}
                  src={activeTvSrc}
                  title={`${selectedTv.label} live stream`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              ) : (
                <div className="t-tv-poster">
                  <strong>{selectedTv.label} · Live Broadcast</strong>
                  <p>Official YouTube privacy-enhanced embed loads on demand (muted by default) to keep your terminal fast.</p>
                  <button type="button" className="t-tv-play" onClick={() => setTvActive(true)}>
                    ▶ Watch {selectedTv.label} Live
                  </button>
                </div>
              )}
            </div>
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
          </>
        );

      case "news-wire":
        return terminal?.news?.length ? (
          <div className="t-news-list">
            {terminal.news.map((item, idx) => (
              <a key={`${item.url}-${idx}`} href={item.url} target="_blank" rel="noopener noreferrer" className="t-news-item">
                <strong>{item.title}</strong>
                <span>{item.source}{item.publishedAt ? ` · ${formatRelativeTime(item.publishedAt)}` : ""}</span>
              </a>
            ))}
          </div>
        ) : (
          <p className="t-muted-note">{terminalLoading ? "Loading market headlines…" : "News wire temporarily unavailable"}</p>
        );

      case "converter":
        return (
          <>
            <BtcConverter price={numericPrice} currency={currency} />
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <span className="t-muted-note">Browser price alerts trigger locally with zero account required.</span>
              <PriceAlertControl currentPrice={numericPrice} currency={currency} />
            </div>
          </>
        );
    }
  };

  return (
    <div className="public-site terminal-shell" data-terminal-skin={skin}>
      <a className="skip-link" href="#terminal-grid">Skip to terminal</a>
      <SiteHeader />

      {/* Top Live Ticker Tape */}
      <div className="terminal-ribbon" aria-label="Live market ticker ribbon">
        <div className="terminal-ribbon__inner">
          <span className="ribbon-item ribbon-item--accent">
            <span>BTC/{currency}</span>
            <strong>{price ? formatPrice(price.price, currency) : "—"}</strong>
            {price && <em className={price.change24h >= 0 ? "is-positive" : "is-negative"}>{formatPercent(price.change24h)}</em>}
          </span>
          <i className="ribbon-sep" aria-hidden="true" />
          <span className="ribbon-item">
            <span>MCAP</span>
            <strong>{formatCompactMoney(terminal?.btcMarketCapUsd)}</strong>
          </span>
          <span className="ribbon-item">
            <span>FEES</span>
            <strong>{terminal?.network ? `${terminal.network.fees.fastest} sat/vB` : "—"}</strong>
          </span>
          <span className="ribbon-item">
            <span>BLOCK</span>
            <strong>{terminal?.network ? `#${terminal.network.blockHeight.toLocaleString("en-US")}` : "—"}</strong>
          </span>
          <span className="ribbon-item">
            <span>FUNDING</span>
            <strong className={terminal?.derivatives ? (terminal.derivatives.fundingRate >= 0 ? "is-positive" : "is-negative") : ""}>
              {terminal?.derivatives ? `${(terminal.derivatives.fundingRate * 100).toFixed(4)}%` : "—"}
            </strong>
          </span>
          <i className="ribbon-sep" aria-hidden="true" />
          {spx && (
            <span className="ribbon-item">
              <span>SPX</span>
              <strong>{formatMarketNumber(spx)}</strong>
              {spx.changePercent != null && <em className={spx.changePercent >= 0 ? "is-positive" : "is-negative"}>{formatPercent(spx.changePercent)}</em>}
            </span>
          )}
          {gold && (
            <span className="ribbon-item">
              <span>GOLD</span>
              <strong>{formatMarketNumber(gold)}</strong>
            </span>
          )}
          {wti && (
            <span className="ribbon-item">
              <span>WTI</span>
              <strong>{formatMarketNumber(wti)}</strong>
            </span>
          )}
          {wheat && (
            <span className="ribbon-item">
              <span>WHEAT</span>
              <strong>{formatMarketNumber(wheat)}</strong>
            </span>
          )}
          {dxy && (
            <span className="ribbon-item">
              <span>DXY</span>
              <strong>{dxy.price.toFixed(2)}</strong>
            </span>
          )}
          {chokepoints.length > 0 && (
            <span className="ribbon-item">
              <span>ROUTES</span>
              <strong className={disruptedRoutesCount > 0 ? "is-negative" : watchRoutesCount > 0 ? "is-warn" : "is-positive"}>
                {disruptedRoutesCount > 0
                  ? `${disruptedRoutesCount} ALERT${disruptedRoutesCount > 1 ? "S" : ""}`
                  : watchRoutesCount > 0
                    ? `${watchRoutesCount} WATCH`
                    : `${chokepoints.length}/${chokepoints.length} CLEAR`}
              </strong>
            </span>
          )}
          {securityCounts && (
            <span className="ribbon-item">
              <span>SEC</span>
              <strong className={securityCounts.critical > 0 ? "is-negative" : "is-positive"}>
                {securityCounts.critical} CRIT · {securityCounts.aiThreat} AI
              </strong>
            </span>
          )}
          {terminal?.sentiment && (
            <span className="ribbon-item">
              <span>F&amp;G</span>
              <strong>{terminal.sentiment.value} {terminal.sentiment.label}</strong>
            </span>
          )}
        </div>
      </div>

      {/* Workspace Controls */}
      <div className="terminal-bar">
        <div className="terminal-bar__inner">
          <div className="terminal-bar__left">
            <h1 className="terminal-title">PRICEB.TC Terminal</h1>
            <span className="terminal-badge">{live ? "● LIVE" : "SYNCING"}</span>
            <div className="terminal-presets" role="group" aria-label="Workspace presets">
              {(Object.keys(PRESETS) as PresetId[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={preset === key}
                  onClick={() => applyPreset(key)}
                >
                  {PRESETS[key].label}
                </button>
              ))}
            </div>
          </div>

          <div className="terminal-bar__right">
            <button
              type="button"
              className="terminal-cmd-trigger"
              onClick={() => { setCmdOpen(true); setCmdQuery(""); setCmdIndex(0); }}
              title="Open keyboard-first Command Line (Ctrl+K or `)"
            >
              <span>&gt;_ Cmd</span>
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
                  title={`Price global markets, commodities & world GDP in ${label}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="terminal-presets" role="group" aria-label="Terminal visual skin">
              {SKIN_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={skin === opt.id}
                  onClick={() => setSkin(opt.id)}
                  title={`Switch terminal theme to ${opt.label}`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`terminal-btn${autoFit ? " terminal-btn--accent" : ""}`}
              aria-pressed={autoFit}
              onClick={() => setAutoFit((v) => !v)}
              title="Automatically pack and fit Bento panels so every row fills 100% with zero dead gaps"
            >
              Bento Fit: {autoFit ? "ON" : "OFF"}
            </button>
            <button
              type="button"
              className="terminal-btn terminal-btn--accent"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen((v) => !v)}
            >
              + Panels ({panels.length}/{ALL_PANEL_IDS.length})
            </button>
            <button type="button" className="terminal-btn" onClick={() => void shareLayout()}>
              {sharedCopied ? "Layout URL copied ✓" : "Share layout"}
            </button>
            <button type="button" className="terminal-btn" onClick={() => applyPreset("full")}>
              Reset
            </button>
            <a className="terminal-sponsor-chip" href="/sponsors#claim">
              Sponsor Terminal · <strong>From $10 →</strong>
            </a>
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

      {/* Draggable Modular Auto-Fit Grid */}
      <main id="terminal-grid" className="terminal-main">
        <div ref={gridRef} className="terminal-grid">
          {computedPanels.map((item, idx) => {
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
                className={`t-panel${item.rows === 2 ? " is-tall" : ""}${focusedPanel === item.id ? " is-focused" : ""}${dragId === item.id ? " is-dragging" : ""}${dropTargetId === item.id ? " is-drop-target" : ""}${resizingId === item.id ? " is-resizing" : ""}${isMax ? " is-maximized" : ""}`}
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
                    <button type="button" onClick={() => nudgePanel(item.id, -1)} disabled={idx === 0} title="Move earlier" aria-label={`Move ${meta.title} up`}>↑</button>
                    <button type="button" onClick={() => nudgePanel(item.id, 1)} disabled={idx === computedPanels.length - 1} title="Move later" aria-label={`Move ${meta.title} down`}>↓</button>
                    <button type="button" onClick={() => cycleSize(item.id)} title="Cycle panel width (4 / 6 / 8 / 12 cols)" aria-label={`Resize width of ${meta.title}`}>
                      {item.effectiveCols}/12
                    </button>
                    <button type="button" onClick={() => toggleHeight(item.id)} title="Toggle Bento height (1x normal / 2x tall)" aria-label={`Toggle height of ${meta.title}`}>
                      {item.rows}H
                    </button>
                    <button type="button" onClick={() => setMaximized(isMax ? null : item.id)} title={isMax ? "Restore panel" : "Maximize panel"} aria-label={isMax ? `Restore ${meta.title}` : `Maximize ${meta.title}`}>
                      {isMax ? "⤡" : "⤢"}
                    </button>
                    {computedPanels.length > 1 && (
                      <button type="button" onClick={() => togglePanel(item.id)} title="Hide panel" aria-label={`Hide ${meta.title}`}>×</button>
                    )}
                  </div>
                </header>
                <div className="t-panel__body">
                  {renderPanelContent(item.id)}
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

        <section className="terminal-about" aria-labelledby="terminal-about-heading">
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
        </section>
      </main>

      {/* Bloomberg / Roxom TUI Keyboard-First Command Line (Ctrl+K or `) */}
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
              <button type="button" className="terminal-btn" onClick={() => setInspectedQuote(null)}>Close ×</button>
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
    </div>
  );
}

export default TerminalPage;
