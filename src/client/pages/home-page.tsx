import { useEffect, useMemo, useRef, useState } from "react";
import { SiteHeader } from "../components/site-header.js";
import { CurrencyChips } from "../components/currency-chips.js";
import { MarketChart } from "../components/market-chart.js";
import { BtcConverter } from "../components/btc-converter.js";
import { PriceAlertControl } from "../components/price-alert-control.js";
import { useCurrencies, useLivePrice, usePriceHistory } from "../hooks/use-market.js";
import { useAnalytics } from "../hooks/use-analytics.js";
import { IS_STATIC_BUILD } from "../lib/api.js";
import { bidApi } from "../sats-bid/api.js";
import { cryptoConfigEnabled } from "../sats-bid/crypto-config.js";
import {
  BidInventoryProvider,
  BidRailSlot,
  BidStripSlot,
  BidTopSlot,
} from "../sats-bid/home.js";
import { formatPercent, formatPrice, formatPriceVariants, formatRelativeTime, formatVolume } from "../lib/format.js";
import { formatUtcDate, formatUtcTime, getMarketTelemetry } from "../lib/market-telemetry.js";
import { type HistoryRange } from "../../shared/widget-config.js";
import siteContent from "../../shared/site-content.json";

const CURRENCY_STORAGE_KEY = "pricebtc:preferences:v1";

function getInitialCurrency(): string {
  const urlParams = new URLSearchParams(window.location.search);
  const urlCurrency = urlParams.get("currency");
  if (urlCurrency && /^[A-Z]{3}$/.test(urlCurrency.toUpperCase())) {
    return urlCurrency.toUpperCase();
  }
  try {
    const raw = localStorage.getItem(CURRENCY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { currency?: unknown };
      if (typeof parsed.currency === "string" && /^[A-Z]{3}$/.test(parsed.currency)) {
        return parsed.currency;
      }
    }
  } catch {
    /* Optional preference */
  }
  return "USD";
}

function formatCompactUsd(value: string | null | undefined): string | null {
  if (!value) return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(num);
}

export function HomePage() {
  const [currency, setCurrencyState] = useState(getInitialCurrency);
  const [wide, setWide] = useState(false);
  const [range, setRange] = useState<HistoryRange>("24h");
  const [cryptoEnabled, setCryptoEnabled] = useState(false);
  const [tickDirection, setTickDirection] = useState<"up" | "down" | null>(null);
  const prevPriceRef = useRef<number | null>(null);
  const { currencies } = useCurrencies();
  const { price, connectionState, error } = useLivePrice(currency);
  const { points, loading: historyLoading, error: historyError } = usePriceHistory(currency, range);
  const { stats } = useAnalytics();
  const live = connectionState === "live" && price?.status === "live";
  const numericPrice = price && Number.isFinite(Number(price.price)) ? Number(price.price) : null;
  const displayedPoints = useMemo(() => !price || !points.length ? points : [...points, { timestamp: price.marketTimestamp, price: price.price }], [points, price]);
  const telemetry = useMemo(() => getMarketTelemetry(displayedPoints), [displayedPoints]);
  const recordedVolume = useMemo(() => {
    const recorded = points.filter(point => point.buyVolume != null && point.sellVolume != null);
    if (!recorded.length) return null;
    const buyNum = recorded.reduce((sum, point) => sum + Number(point.buyVolume), 0);
    const sellNum = recorded.reduce((sum, point) => sum + Number(point.sellVolume), 0);
    const total = buyNum + sellNum;
    return {
      buy: buyNum.toLocaleString("en-US", { maximumFractionDigits: 4 }),
      sell: sellNum.toLocaleString("en-US", { maximumFractionDigits: 4 }),
      buyPercent: total > 0 ? Math.round((buyNum / total) * 100) : null,
      sellPercent: total > 0 ? Math.round((sellNum / total) * 100) : null,
    };
  }, [points]);
  const formatted = price ? formatPriceVariants(price.price, currency) : null;
  const status = live ? "Live" : connectionState === "connecting" ? "Connecting" : price ? "Stale" : "Unavailable";
  const relativeTime = price ? formatRelativeTime(price.marketTimestamp) : null;
  const satsPerDollar = price && Number(price.priceUsd) > 0 ? Math.round(100_000_000 / Number(price.priceUsd)).toLocaleString("en-US") : "—";
  const isIndicative = currencies.find((c) => c.code === currency)?.indicative ?? false;
  const volumeUsdLabel = currency === "USD" ? formatCompactUsd(price?.volume24hUsd) : null;

  const range24hPosition = useMemo(() => {
    if (!numericPrice || !price?.high24h || !price?.low24h) return null;
    const low = Number(price.low24h);
    const high = Number(price.high24h);
    if (!Number.isFinite(low) || !Number.isFinite(high) || high <= low) return null;
    return Math.min(100, Math.max(0, ((numericPrice - low) / (high - low)) * 100));
  }, [numericPrice, price?.high24h, price?.low24h]);

  const venueBreakdown = useMemo(() => {
    if (!price?.sources?.length) return null;
    const healthy = price.sources.filter((s) => s.ok && Number.isFinite(Number(s.price)));
    const prices = healthy.map((s) => Number(s.price));
    const spread = prices.length >= 2 ? Math.max(...prices) - Math.min(...prices) : null;
    return { sources: price.sources, spread };
  }, [price?.sources]);

  useEffect(() => {
    if (numericPrice === null) return;
    const previous = prevPriceRef.current;
    prevPriceRef.current = numericPrice;
    if (previous === null || previous === numericPrice) return;
    setTickDirection(numericPrice > previous ? "up" : "down");
    const timer = window.setTimeout(() => setTickDirection(null), 650);
    return () => window.clearTimeout(timer);
  }, [numericPrice]);

  useEffect(() => {
    prevPriceRef.current = null;
    setTickDirection(null);
  }, [currency]);

  useEffect(() => {
    if (!formatted || !price) return;
    const delta = formatPercent(price.change24h);
    document.title = `${formatted.exact} (${delta}) · BTC/${currency} | PRICEB.TC`;
  }, [formatted, price, currency]);

  useEffect(() => {
    return () => {
      document.title = siteContent.home.title;
    };
  }, []);

  const isIndexMode = price?.method === "vwap" || price?.method === "single-venue-fallback";
  const isFullIndex = price?.method === "vwap" && !price?.degraded;
  const isDegraded = price?.degraded === true;
  const coinbaseOnly = isDegraded && price?.sources?.some((s) => s.id === "coinbase" && s.ok);
  const binanceOnly = isDegraded && price?.sources?.some((s) => s.id === "binance" && s.ok);

  let quoteLabel = { primary: "BTC / USD", secondary: "Coinbase Exchange" };
  let venueFragment = "Coinbase BTC-USD";
  let marketSubtitle = "One exchange observation, not a global index.";
  let observationDesc = "PRICEB.TC provides a timestamped Bitcoin price sourced from Coinbase Exchange. The current observation is also available through the public JSON API.";
  let feedDetailsExplanation = siteContent.home.priceExplanation;

  if (isIndexMode) {
    feedDetailsExplanation = "The headline number is a last-price index of Coinbase BTC-USD and Binance BTCUSDT weighted by 24h volume when both feeds are healthy. If only one venue is healthy, we show that venue's last price and mark the index degraded. The card's 24h high/low/change/volume remain Coinbase stats. Non-USD currencies are indicative conversions; FX rates refresh daily.";
    
    if (isFullIndex) {
      quoteLabel = { primary: "BTC/USD index (Coinbase + Binance)", secondary: "" };
      venueFragment = "Coinbase BTC-USD + Binance BTCUSDT";
      marketSubtitle = "Volume-weighted index from two venues.";
      observationDesc = "PRICEB.TC shows a BTC/USD index from Coinbase Exchange (BTC-USD) and Binance (BTCUSDT, treated as USD), weighted by 24h volume. The same observation is available through the public JSON API.";
    } else if (coinbaseOnly) {
      quoteLabel = { primary: "BTC/USD · Coinbase only (index degraded)", secondary: "" };
      venueFragment = "Coinbase BTC-USD only";
      marketSubtitle = "Index degraded to single venue.";
      observationDesc = "PRICEB.TC shows a BTC/USD index from Coinbase Exchange (BTC-USD) and Binance (BTCUSDT, treated as USD), weighted by 24h volume. The same observation is available through the public JSON API.";
    } else if (binanceOnly) {
      quoteLabel = { primary: "BTC/USD · Binance only (index degraded)", secondary: "" };
      venueFragment = "Binance BTCUSDT only (USDT≈USD)";
      marketSubtitle = "Index degraded to single venue.";
      observationDesc = "PRICEB.TC shows a BTC/USD index from Coinbase Exchange (BTC-USD) and Binance (BTCUSDT, treated as USD), weighted by 24h volume. The same observation is available through the public JSON API.";
    }
  }

  function setCurrency(value: string) {
    setCurrencyState(value);
    const url = new URL(window.location.href);
    url.searchParams.set("currency", value);
    window.history.pushState({}, "", url.toString());
    try { localStorage.setItem(CURRENCY_STORAGE_KEY, JSON.stringify({ currency: value })); } catch { /* Optional preference. */ }
  }

  useEffect(() => {
    const handlePopState = () => {
      const urlParams = new URLSearchParams(window.location.search);
      const urlCurrency = urlParams.get("currency");
      if (urlCurrency && /^[A-Z]{3}$/.test(urlCurrency.toUpperCase())) {
        setCurrencyState(urlCurrency.toUpperCase());
      } else {
        setCurrencyState("USD");
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  useEffect(() => {
    if (IS_STATIC_BUILD) return;
    async function checkCryptoConfig() {
      try {
        const config = await bidApi<{ enabled?: boolean; assets?: { type: string }[] }>(
          "/crypto-sponsors/config",
          { method: "GET" }
        );
        setCryptoEnabled(cryptoConfigEnabled(config));
      } catch {
        setCryptoEnabled(false);
      }
    }
    void checkCryptoConfig();
  }, []);

  const page = <div className="public-site market-home">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <SiteHeader />
    <main id="main-content" className="public-main">
      <section id="market" className="price-section" aria-labelledby="hero-title">
        <div className="market-toolbar">
          <h1 id="hero-title">Bitcoin price now</h1>
          <div className="market-status">
            <span className={`feed-state${live ? " is-live" : ""}`} role="status"><i aria-hidden="true" />{status}</span>
            {relativeTime && <span className="market-time" title={price?.marketTimestamp}>Updated {relativeTime}</span>}
          </div>
          <div className="market-toolbar__controls">
            <PriceAlertControl currentPrice={numericPrice} currency={currency} />
            <CurrencyChips value={currency} onChange={setCurrency} currencies={currencies} />
          </div>
        </div>
        {isIndicative && (
          <p className="currency-disclaimer" role="note">
            {currency} prices use indicative exchange rates from USD. Not financial advice.
          </p>
        )}
        <div className="price-module">
          <div className={`price-sponsor-grid${wide || IS_STATIC_BUILD ? " is-wide" : ""}`}>
            <section className="instrument" aria-label="Bitcoin market">
              <div className="instrument-overview">
                <div className="instrument-quote">
                  <div className="quote-label">
                    <span>{currency === "USD" ? quoteLabel.primary : `BTC / ${currency}`}</span>
                    {quoteLabel.secondary && <span>{quoteLabel.secondary}</span>}
                  </div>
                  <p
                    className={`hero__price${formatted ? ` hero__price--${formatted.length}` : ""}${tickDirection ? ` hero__price--tick-${tickDirection}` : ""}`}
                    role="group"
                    aria-label={formatted ? `Bitcoin price ${formatted.exact}` : "Bitcoin price loading"}
                    title={formatted?.exact}
                  >
                    {formatted ? <><span className="hero__price-exact">{formatted.exact}</span><span className="hero__price-compact" aria-hidden="true">{formatted.compact}</span></> : "—"}
                  </p>
                  <div className="quote-context">
                    <span className={`quote-delta${price && live ? price.change24h >= 0 ? " is-positive" : " is-negative" : ""}`}>
                      {price ? formatPercent(price.change24h) : "—"} <small>24h</small>
                    </span>
                    <span>1 USD = <strong>{satsPerDollar}</strong> sats</span>
                    {isIndexMode && currency === "USD" && (
                      <a className="price-method-link" href="/methodology">How we price</a>
                    )}
                  </div>
                  {venueBreakdown && currency === "USD" && (
                    <div className="venue-strip" aria-label="Index venue breakdown">
                      {venueBreakdown.sources.map((src) => (
                        <span key={src.id} className={`venue-pill${src.excluded ? " is-excluded" : ""}`}>
                          <strong>{src.id === "coinbase" ? "Coinbase" : src.id === "binance" ? "Binance" : src.id}</strong>
                          <span>{formatPrice(src.price, "USD")}</span>
                          {src.weight != null && <em>{Math.round(src.weight * 100)}%</em>}
                          {src.excluded && <em>excluded</em>}
                        </span>
                      ))}
                      {venueBreakdown.spread !== null && (
                        <span className="venue-spread" title="Difference between active index venues">
                          Spread ${venueBreakdown.spread.toFixed(2)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
                <div className="kpis-stack">
                  <div className="kpis">
                    <div className="kpi"><span className="kpi-label">High 24h</span><strong className="kpi-value">{price?.high24h ? formatPrice(price.high24h, currency) : "—"}</strong></div>
                    <div className="kpi"><span className="kpi-label">Low 24h</span><strong className="kpi-value">{price?.low24h ? formatPrice(price.low24h, currency) : "—"}</strong></div>
                    <div className="kpi">
                      <span className="kpi-label">Vol 24h</span>
                      <strong className="kpi-value">{formatVolume(price?.volume24h ?? null)}</strong>
                      {volumeUsdLabel && <span className="kpi-sub">{volumeUsdLabel}</span>}
                    </div>
                  </div>
                  {range24hPosition !== null && (
                    <div className="range-gauge" title={`Spot sits at ${Math.round(range24hPosition)}% of the 24h range`}>
                      <div className="range-gauge__labels">
                        <span>24h range</span>
                        <strong>{Math.round(range24hPosition)}%</strong>
                      </div>
                      <div className="range-gauge__track" aria-hidden="true">
                        <div className="range-gauge__fill" style={{ width: `${range24hPosition}%` }} />
                        <span className="range-gauge__thumb" style={{ left: `${range24hPosition}%` }} />
                      </div>
                    </div>
                  )}
                </div>
              </div>
              {error && <p className="public-notice" role="status">{error}</p>}
              <div className="chart-block">
                <MarketChart currency={currency} range={range} onRange={setRange}
                  wide={wide} onExpand={IS_STATIC_BUILD ? undefined : () => setWide(!wide)}
                  points={displayedPoints} positive={(telemetry?.changePercent ?? 0) >= 0}
                  showVolume={currency === "USD"} loading={historyLoading} error={historyError} />
                {currency === "USD" && <div className="volume-legend" aria-label="Volume legend">
                  <span className="volume-legend__buy">Recorded buys: {recordedVolume ? `${recordedVolume.buy} BTC` : "—"}</span>
                  <span className="volume-legend__sell">Recorded sells: {recordedVolume ? `${recordedVolume.sell} BTC` : "—"}</span>
                  <span className="volume-legend__unknown">Unclassified</span>
                  {recordedVolume?.buyPercent != null && recordedVolume.sellPercent != null && (
                    <span className="volume-ratio" title={`Recorded buy/sell ratio: ${recordedVolume.buyPercent}% buy vs ${recordedVolume.sellPercent}% sell`}>
                      <span className="volume-ratio__bar" aria-hidden="true">
                        <i className="volume-ratio__buy" style={{ width: `${recordedVolume.buyPercent}%` }} />
                        <i className="volume-ratio__sell" style={{ width: `${recordedVolume.sellPercent}%` }} />
                      </span>
                      <em>{recordedVolume.buyPercent}% / {recordedVolume.sellPercent}%</em>
                    </span>
                  )}
                  <a href="/methodology" title="Coinbase volume by initiating side. Gray bars include trades with no recorded split.">Volume methodology</a>
                </div>}
                {historyError && points.length > 0 && <p className="public-notice" role="status">History updates delayed.</p>}
                <div className="history-summary"><span>{range.toUpperCase()} WINDOW</span><span>High <strong>{telemetry ? formatPrice(String(telemetry.high), currency) : "—"}</strong></span><span>Low <strong>{telemetry ? formatPrice(String(telemetry.low), currency) : "—"}</strong></span><span>Change <strong>{telemetry?.changePercent == null ? "—" : formatPercent(telemetry.changePercent)}</strong></span><a href="/price-history">Daily history since launch →</a></div>
                <details className="feed-details"><summary>About this price</summary><p>{venueFragment} · {marketSubtitle} <a href="/methodology">Source and methodology</a></p><p>BTC volume by initiating side on Coinbase. Grey volume has no recorded split. Older intervals and gaps may be incomplete.</p><p>{feedDetailsExplanation}{isIndexMode && <> Full rules: <a href="/methodology">How we price</a>.</>}</p><dl><div><dt>Connection</dt><dd>{connectionState}</dd></div><div><dt>Market update</dt><dd>{formatUtcTime(price?.marketTimestamp ?? null)}</dd></div><div><dt>Received</dt><dd>{formatUtcTime(price?.receivedAt ?? null)}</dd></div><div><dt>FX updated</dt><dd>{currency === "USD" ? "Direct USD price" : formatUtcDate(price?.fxUpdatedAt ?? null)}</dd></div></dl></details>
              </div>
            </section>
            <aside className="right-rail" aria-label="Sponsor inventory">
              <div id="bid-top-slot" aria-label="Sponsor space">{!IS_STATIC_BUILD && <BidTopSlot visitors={stats?.visitors ?? null} />}</div>
              <div id="bid-strip-slot" aria-label="Sponsor space #2">{!IS_STATIC_BUILD && <BidStripSlot />}</div>
            </aside>
          </div>
        </div>
        <BtcConverter price={numericPrice} currency={currency} />
        <section className="free-util" aria-label="Go deeper with Terminal or Creator Studio">
          <div className="free-util__content">
            <p className="free-util__eyebrow">Go deeper · zero account</p>
            <p className="free-util__title">Need more depth? Open the Terminal — or build a stream overlay</p>
            <p className="free-util__desc">Order book, Coinbase Premium, mempool fees, Polymarket odds, corporate BTC treasuries &amp; macro desks in /terminal — plus transparent OBS overlays and website embeds in /studio.</p>
          </div>
          <div className="free-util__links">
            <a className="btn-loop" href="/terminal">Open Terminal →</a>
            <a className="quiet" href="/studio?mode=overlay">Creator Studio</a>
            <a className="quiet" href="/api">Free API</a>
          </div>
        </section>
        <div className="logo-rail-head">
          <span>Top 21 Logo Rail · Spots #03–#07</span>
          <a href="/sponsors#claim">Claim from $10 →</a>
        </div>
        <div id="bid-logo-rail" className="bid-logo-rail" role="list" aria-label="Sponsor logo rail ranks 3 to 7">{!IS_STATIC_BUILD && <BidRailSlot />}</div>
        <p className="observation-description">{observationDesc} <a href="/api">Bitcoin Price API</a> · <a href="/methodology">Price source and methodology</a></p>
        <div className="market-ctas">
          {cryptoEnabled && (
            <span className="quiet-claim">
              <a href="/sponsors#claim">Claim a sponsor spot</a>
            </span>
          )}
          <a href="/api/price?currency=USD" className="market-cta market-cta--quiet">
            Get price as JSON
          </a>
        </div>
      </section>
      <section className="public-section faq-section" id="data" aria-labelledby="faq-title"><div className="section-intro"><div><p className="section-kicker">Good to know</p><h2 id="faq-title">Simple tools. Clear sources.</h2></div><p>Live Bitcoin prices for the people watching, building and broadcasting.</p></div>
        <details><summary>Is PRICEB.TC free?</summary><p>Yes. Live prices, charts, converter, API, and widgets are free without an account. Sponsorship is optional and separate.</p></details>
        <details><summary>Does it work with OBS and Streamlabs?</summary><p>Use the overlay URL as a Browser Source with a transparent background. Customize layout, theme, and currency in the <a href="/studio?mode=overlay">Widget Studio</a>.</p></details>
        <details><summary>Where does the Bitcoin price come from?</summary><p>When the multi-venue index is enabled, BTC/USD combines Coinbase Exchange (BTC-USD) and Binance (BTCUSDT) weighted by 24h volume; otherwise it tracks Coinbase BTC-USD directly. Other fiat currencies (ARS, BRL, MXN, EUR, and 160+ more) use indicative daily FX conversions from USD. This is not financial advice.</p></details>
        <details><summary>How do sponsors work?</summary><p>Five home placements: hero spot #1, strip #2, and logo rail ranks #3-7 below the chart, plus the Top 21 leaderboard. Ranked by cumulative USD. Crypto payments (BTC, USDT, USDC) add to your total. The highest totals take the spots until someone outbids. No daily resets. <a href="/sponsors#board">See leaderboard ↗</a></p></details>
      </section>
    </main>
    <footer className="public-footer"><div><a href="/" className="footer-wordmark">PRICEB.TC</a><p>Bitcoin price infrastructure.</p>{stats && Number.isFinite(stats.visitors) && <p className="footer-stats">{stats.visitors.toLocaleString()} visitors last 30 days</p>}</div><nav aria-label="Footer navigation"><a href="/sponsors#claim">Sponsors</a><a href="/price-history">History</a><a href="/api">API</a><a href="/methodology">Methodology</a><a href="/status">Status</a><a href="/terms">Terms</a><a href={`mailto:${siteContent.contactEmail}`}>Contact</a></nav><p>Indicative market data · Not financial advice · FX by <a href="https://www.exchangerate-api.com" target="_blank" rel="noreferrer">ExchangeRate-API</a></p></footer>
  </div>;

  return IS_STATIC_BUILD ? page : <BidInventoryProvider>{page}</BidInventoryProvider>;
}
