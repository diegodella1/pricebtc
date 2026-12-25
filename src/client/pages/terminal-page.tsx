import { useCallback, useEffect, useMemo, useState } from "react";
import { SiteHeader } from "../components/site-header.js";
import { MarketChart } from "../components/market-chart.js";
import { BtcConverter } from "../components/btc-converter.js";
import { PriceAlertControl } from "../components/price-alert-control.js";
import { CurrencyChips } from "../components/currency-chips.js";
import { useCurrencies, useLivePrice, usePriceHistory } from "../hooks/use-market.js";
import { useTerminalData, useTerminalFlow } from "../hooks/use-terminal.js";
import { formatPercent, formatPrice, formatRelativeTime } from "../lib/format.js";
import { getMarketTelemetry } from "../lib/market-telemetry.js";
import type { HistoryRange } from "../../shared/widget-config.js";
import type { TerminalMarketQuote } from "../../shared/terminal-contracts.js";
import "../terminal.css";

type PanelId =
  | "btc-chart"
  | "order-flow"
  | "indices"
  | "commodities"
  | "stocks"
  | "derivatives"
  | "onchain"
  | "macro-gdp"
  | "live-tv"
  | "news-wire"
  | "converter";

type PanelSize = "sm" | "md" | "lg" | "full";
type PresetId = "full" | "trader" | "macro" | "core";

interface PanelLayoutItem {
  id: PanelId;
  size: PanelSize;
}

const PANEL_META: Record<PanelId, { title: string; tag: string; defaultSize: PanelSize }> = {
  "btc-chart": { title: "BTC Live Market", tag: "LIVE SSE", defaultSize: "lg" },
  "order-flow": { title: "Order Book & Whale Tape", tag: "FLOW", defaultSize: "sm" },
  indices: { title: "Global Indices & FX", tag: "MACRO", defaultSize: "sm" },
  commodities: { title: "Metals & Commodities", tag: "XAU / OIL", defaultSize: "sm" },
  stocks: { title: "BTC Proxies & Tech", tag: "EQUITIES", defaultSize: "sm" },
  derivatives: { title: "Derivatives & Leverage", tag: "PERPS", defaultSize: "sm" },
  onchain: { title: "Bitcoin On-Chain & Fees", tag: "MEMPOOL", defaultSize: "sm" },
  "macro-gdp": { title: "Macro, Sentiment & GDP (PBI)", tag: "WORLD BANK", defaultSize: "sm" },
  "live-tv": { title: "Live Financial TV", tag: "YOUTUBE", defaultSize: "md" },
  "news-wire": { title: "Market News Wire", tag: "RSS", defaultSize: "md" },
  converter: { title: "Converter & Alerts", tag: "TOOLS", defaultSize: "md" },
};

const ALL_PANEL_IDS = Object.keys(PANEL_META) as PanelId[];

const PRESETS: Record<PresetId, { label: string; panels: PanelLayoutItem[] }> = {
  full: {
    label: "Full Terminal",
    panels: [
      { id: "btc-chart", size: "lg" },
      { id: "order-flow", size: "sm" },
      { id: "indices", size: "sm" },
      { id: "commodities", size: "sm" },
      { id: "stocks", size: "sm" },
      { id: "derivatives", size: "sm" },
      { id: "onchain", size: "sm" },
      { id: "macro-gdp", size: "sm" },
      { id: "live-tv", size: "md" },
      { id: "news-wire", size: "md" },
      { id: "converter", size: "full" },
    ],
  },
  trader: {
    label: "Trader Desk",
    panels: [
      { id: "btc-chart", size: "lg" },
      { id: "order-flow", size: "sm" },
      { id: "derivatives", size: "md" },
      { id: "onchain", size: "md" },
      { id: "converter", size: "md" },
      { id: "news-wire", size: "md" },
    ],
  },
  macro: {
    label: "Macro & TV",
    panels: [
      { id: "btc-chart", size: "md" },
      { id: "live-tv", size: "md" },
      { id: "indices", size: "sm" },
      { id: "commodities", size: "sm" },
      { id: "macro-gdp", size: "sm" },
      { id: "stocks", size: "md" },
      { id: "news-wire", size: "md" },
    ],
  },
  core: {
    label: "Bitcoin Core",
    panels: [
      { id: "btc-chart", size: "lg" },
      { id: "onchain", size: "sm" },
      { id: "converter", size: "md" },
      { id: "derivatives", size: "md" },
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

const STORAGE_KEY = "pricebtc:terminal:layout:v1";
const SIZE_ORDER: PanelSize[] = ["sm", "md", "lg", "full"];

function parseInitialLayout(): { preset: PresetId | "custom"; panels: PanelLayoutItem[] } {
  if (typeof window !== "undefined") {
    const params = new URLSearchParams(window.location.search);
    const presetParam = params.get("preset") as PresetId | null;
    if (presetParam && presetParam in PRESETS) {
      return { preset: presetParam, panels: PRESETS[presetParam].panels };
    }
    const panelsParam = params.get("panels");
    if (panelsParam) {
      const parsed = panelsParam
        .split(",")
        .map((chunk) => {
          const [id, size] = chunk.split(":");
          if (!id || !(id in PANEL_META)) return null;
          const validSize = SIZE_ORDER.includes(size as PanelSize) ? (size as PanelSize) : PANEL_META[id as PanelId].defaultSize;
          return { id: id as PanelId, size: validSize };
        })
        .filter((item): item is PanelLayoutItem => item !== null);
      if (parsed.length > 0) return { preset: "custom", panels: parsed };
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as { preset?: PresetId | "custom"; panels?: PanelLayoutItem[] };
        if (Array.isArray(stored.panels) && stored.panels.length > 0) {
          const valid = stored.panels.filter((p) => p && p.id in PANEL_META && SIZE_ORDER.includes(p.size));
          if (valid.length > 0) return { preset: stored.preset ?? "custom", panels: valid };
        }
      }
    } catch {
      /* Fallback to default preset */
    }
  }
  return { preset: "full", panels: PRESETS.full.panels };
}

function formatCompactMoney(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(value);
}

function formatMarketNumber(quote: TerminalMarketQuote): string {
  if (quote.category === "rate") return `${quote.price.toFixed(2)}%`;
  const prefix = quote.category !== "index" && quote.currency === "USD" ? "$" : "";
  const formatted = quote.price.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${prefix}${formatted}${quote.unit ?? ""}`;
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
  const [panels, setPanels] = useState<PanelLayoutItem[]>(initial.panels);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [maximized, setMaximized] = useState<PanelId | null>(null);
  const [dragId, setDragId] = useState<PanelId | null>(null);
  const [dropTargetId, setDropTargetId] = useState<PanelId | null>(null);
  const [sharedCopied, setSharedCopied] = useState(false);

  const [currency, setCurrency] = useState("USD");
  const [range, setRange] = useState<HistoryRange>("24h");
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

  const live = connectionState === "live" && price?.status === "live";
  const numericPrice = price && Number.isFinite(Number(price.price)) ? Number(price.price) : null;
  const displayedPoints = useMemo(
    () => (!price || !points.length ? points : [...points, { timestamp: price.marketTimestamp, price: price.price }]),
    [points, price],
  );
  const telemetry = useMemo(() => getMarketTelemetry(displayedPoints), [displayedPoints]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ preset, panels }));
    } catch {
      /* Storage optional */
    }
  }, [preset, panels]);

  useEffect(() => {
    if (!price) return;
    document.title = `${formatPrice(price.price, currency)} (${formatPercent(price.change24h)}) · Terminal | PRICEB.TC`;
    return () => {
      document.title = "PRICEB.TC Terminal — Free Bitcoin & Macro Dashboard";
    };
  }, [price, currency]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable)) {
        return;
      }
      if (event.key === "1") setRange("1h");
      else if (event.key === "2") setRange("24h");
      else if (event.key === "3") setRange("7d");
      else if (event.key === "Escape" && maximized) setMaximized(null);
      else if (event.key.toLowerCase() === "r") void refreshTerminal();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [maximized, refreshTerminal]);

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
      return [...prev, { id, size: PANEL_META[id].defaultSize }];
    });
  }, []);

  const cycleSize = useCallback((id: PanelId) => {
    setPreset("custom");
    setPanels((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextIdx = (SIZE_ORDER.indexOf(item.size) + 1) % SIZE_ORDER.length;
        return { ...item, size: SIZE_ORDER[nextIdx]! };
      }),
    );
  }, []);

  const movePanel = useCallback((fromId: PanelId, toId: PanelId) => {
    if (fromId === toId) return;
    setPreset("custom");
    setPanels((prev) => {
      const fromIdx = prev.findIndex((p) => p.id === fromId);
      const toIdx = prev.findIndex((p) => p.id === toId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved!);
      return copy;
    });
  }, []);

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
    const encoded = panels.map((p) => `${p.id}:${p.size}`).join(",");
    const url = `${window.location.origin}/terminal?panels=${encodeURIComponent(encoded)}`;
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
  const stocks = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "stock"), [terminal?.markets]);
  const rates = useMemo(() => (terminal?.markets ?? []).filter((m) => m.category === "rate"), [terminal?.markets]);
  const spx = indices.find((i) => i.displaySymbol === "SPX");
  const dxy = indices.find((i) => i.displaySymbol === "DXY");
  const gold = commodities.find((c) => c.displaySymbol === "XAU");
  const wti = commodities.find((c) => c.displaySymbol === "WTI");

  const gdpComparison = useMemo(() => {
    const rows = (terminal?.gdp ?? []).map((g) => ({
      code: g.code,
      label: `${g.country} (${g.year})`,
      value: g.gdpUsd,
      isBtc: false,
    }));
    if (terminal?.btcMarketCapUsd) {
      rows.push({
        code: "BTC",
        label: "Bitcoin Market Cap (Live)",
        value: terminal.btcMarketCapUsd,
        isBtc: true,
      });
    }
    return rows.sort((a, b) => b.value - a.value);
  }, [terminal?.gdp, terminal?.btcMarketCapUsd]);

  const maxGdp = gdpComparison[0]?.value ?? 1;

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
                <div className="t-btc-price">{price ? formatPrice(price.price, currency) : "—"}</div>
                <div className="t-btc-meta">
                  <span className={price && price.change24h >= 0 ? "is-positive" : "is-negative"}>
                    {price ? `${formatPercent(price.change24h)} 24h` : "—"}
                  </span>
                  <span>
                    1 USD = <strong>{price && Number(price.priceUsd) > 0 ? Math.round(100_000_000 / Number(price.priceUsd)).toLocaleString("en-US") : "—"}</strong> sats
                  </span>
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

      case "indices":
        return (
          <>
            <div className="t-quote-list">
              {indices.length ? indices.map((q) => (
                <div key={q.symbol} className="t-quote-row">
                  <span className="t-quote-row__sym">{q.displaySymbol}</span>
                  <span className="t-quote-row__name">{q.name}</span>
                  <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                  <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                    {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                  </span>
                </div>
              )) : <p className="t-muted-note">{terminalLoading ? "Loading global indices…" : "Indices temporarily unavailable"}</p>}
            </div>
            <p className="t-muted-note">Indicative / delayed public market quotes · Switch BTC currency in BTC panel for 160+ FX pairs.</p>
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
            <div className="t-quote-list">
              {commodities.length ? commodities.map((q) => (
                <div key={q.symbol} className="t-quote-row">
                  <span className="t-quote-row__sym">{q.displaySymbol}</span>
                  <span className="t-quote-row__name">{q.name}</span>
                  <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                  <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                    {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                  </span>
                </div>
              )) : <p className="t-muted-note">{terminalLoading ? "Loading metals & energy…" : "Commodities temporarily unavailable"}</p>}
            </div>
          </>
        );

      case "stocks":
        return (
          <div className="t-quote-list">
            {stocks.length ? stocks.map((q) => (
              <div key={q.symbol} className="t-quote-row">
                <span className="t-quote-row__sym">{q.displaySymbol}</span>
                <span className="t-quote-row__name">{q.name}</span>
                <span className="t-quote-row__price">{formatMarketNumber(q)}</span>
                <span className={`t-quote-row__chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                  {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
                </span>
              </div>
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
            </div>
            <div className="t-gdp-list" aria-label="World GDP and Bitcoin Market Cap comparison">
              {gdpComparison.length ? gdpComparison.slice(0, 8).map((row) => (
                <div key={row.code} className={`t-gdp-row${row.isBtc ? " is-btc" : ""}`}>
                  <div className="t-gdp-row__top">
                    <span>{row.label}</span>
                    <strong>{formatCompactMoney(row.value)}</strong>
                  </div>
                  <div className="t-gdp-row__bar">
                    <i style={{ width: `${Math.max(3, Math.round((row.value / maxGdp) * 100))}%` }} />
                  </div>
                </div>
              )) : <p className="t-muted-note">{terminalLoading ? "Loading World Bank GDP…" : "GDP dataset temporarily unavailable"}</p>}
            </div>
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
    <div className="public-site terminal-shell">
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
              <strong>{spx.price.toLocaleString("en-US", { maximumFractionDigits: 0 })}</strong>
              {spx.changePercent != null && <em className={spx.changePercent >= 0 ? "is-positive" : "is-negative"}>{formatPercent(spx.changePercent)}</em>}
            </span>
          )}
          {gold && (
            <span className="ribbon-item">
              <span>GOLD</span>
              <strong>${gold.price.toLocaleString("en-US", { maximumFractionDigits: 0 })}</strong>
            </span>
          )}
          {wti && (
            <span className="ribbon-item">
              <span>WTI</span>
              <strong>${wti.price.toFixed(2)}</strong>
            </span>
          )}
          {dxy && (
            <span className="ribbon-item">
              <span>DXY</span>
              <strong>{dxy.price.toFixed(2)}</strong>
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
            <span className="terminal-drawer__label">Toggle panels (drag headers to reorder):</span>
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

      {/* Draggable Modular Grid */}
      <main id="terminal-grid" className="terminal-main">
        <div className="terminal-grid">
          {panels.map((item, idx) => {
            const meta = PANEL_META[item.id];
            const isMax = maximized === item.id;
            return (
              <section
                key={item.id}
                className={`t-panel t-panel--${item.size}${dragId === item.id ? " is-dragging" : ""}${dropTargetId === item.id ? " is-drop-target" : ""}${isMax ? " is-maximized" : ""}`}
                aria-label={meta.title}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragId && dragId !== item.id) setDropTargetId(item.id);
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
                  title="Drag to reorder panel"
                >
                  <div className="t-panel__title-wrap">
                    <span className="t-panel__grip" aria-hidden="true">⋮⋮</span>
                    <h2 className="t-panel__title">{meta.title}</h2>
                    <span className="t-panel__tag">{meta.tag}</span>
                  </div>
                  <div className="t-panel__actions">
                    <button type="button" onClick={() => nudgePanel(item.id, -1)} disabled={idx === 0} title="Move earlier" aria-label={`Move ${meta.title} up`}>↑</button>
                    <button type="button" onClick={() => nudgePanel(item.id, 1)} disabled={idx === panels.length - 1} title="Move later" aria-label={`Move ${meta.title} down`}>↓</button>
                    <button type="button" onClick={() => cycleSize(item.id)} title="Cycle panel width (S / M / L / Full)" aria-label={`Resize ${meta.title}`}>
                      {item.size.toUpperCase()}
                    </button>
                    <button type="button" onClick={() => setMaximized(isMax ? null : item.id)} title={isMax ? "Restore panel" : "Maximize panel"} aria-label={isMax ? `Restore ${meta.title}` : `Maximize ${meta.title}`}>
                      {isMax ? "⤡" : "⤢"}
                    </button>
                    {panels.length > 1 && (
                      <button type="button" onClick={() => togglePanel(item.id)} title="Hide panel" aria-label={`Hide ${meta.title}`}>×</button>
                    )}
                  </div>
                </header>
                <div className="t-panel__body">
                  {renderPanelContent(item.id)}
                </div>
              </section>
            );
          })}
        </div>
      </main>
    </div>
  );
}

export default TerminalPage;
