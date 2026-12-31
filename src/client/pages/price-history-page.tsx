import { SiteHeader } from "../components/site-header.js";
import { CurrencyChips } from "../components/currency-chips.js";
import { useCurrencies } from "../hooks/use-market.js";
import { formatPercent, formatPrice as formatCurrencyPrice } from "../lib/format.js";
import { useEffect, useState, useMemo } from "react";

interface DailyCandle {
  date: string;
  open: string;
  high: string;
  low: string;
  close: string;
  avg: string | null;
  source: string;
  method: string;
  degraded: boolean;
}

type RangeOption = "7d" | "30d" | "launch";

const LAUNCH_DATE = "2026-08-25";

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PriceHistoryPage() {
  const [currency, setCurrency] = useState("USD");
  const { currencies } = useCurrencies();
  const [candles, setCandles] = useState<DailyCandle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<RangeOption>("launch");
  const [fromDate, setFromDate] = useState(LAUNCH_DATE);
  const [toDate, setToDate] = useState(new Date().toISOString().split("T")[0]);
  const [searchFrom, setSearchFrom] = useState(LAUNCH_DATE);
  const [searchTo, setSearchTo] = useState(new Date().toISOString().split("T")[0]);

  const launchDate = LAUNCH_DATE;
  const today = new Date().toISOString().split("T")[0];

  useEffect(() => {
    let active = true;
    async function fetchHistory() {
      setLoading(true);
      setError(null);

      try {
        const response = await fetch(
          `/api/history?currency=${encodeURIComponent(currency)}&granularity=1d&since=launch`
        );

        if (!response.ok) {
          throw new Error(`Failed to fetch history: ${response.status}`);
        }

        const data = await response.json();
        if (active) setCandles(data.points || []);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Failed to load history");
      } finally {
        if (active) setLoading(false);
      }
    }

    void fetchHistory();
    return () => { active = false; };
  }, [currency]);

  const filteredCandles = useMemo(() => {
    if (!candles.length) return [];

    let filtered = candles;

    if (range === "7d") {
      const sevenDaysAgo = new Date();
      sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
      const cutoff = sevenDaysAgo.toISOString().split("T")[0];
      filtered = candles.filter((c) => c.date >= cutoff);
    } else if (range === "30d") {
      const thirtyDaysAgo = new Date();
      thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
      const cutoff = thirtyDaysAgo.toISOString().split("T")[0];
      filtered = candles.filter((c) => c.date >= cutoff);
    } else {
      filtered = candles.filter((c) => c.date >= fromDate && c.date <= toDate);
    }

    return filtered;
  }, [candles, range, fromDate, toDate]);

  const windowStats = useMemo(() => {
    if (!filteredCandles.length) return null;
    const highs = filteredCandles.map((c) => Number(c.high)).filter(Number.isFinite);
    const lows = filteredCandles.map((c) => Number(c.low)).filter(Number.isFinite);
    const closes = filteredCandles.map((c) => Number(c.close)).filter(Number.isFinite);
    if (!highs.length || !lows.length || !closes.length) return null;
    const firstOpen = Number(filteredCandles[0]!.open);
    const lastClose = closes[closes.length - 1]!;
    const periodHigh = Math.max(...highs);
    const periodLow = Math.min(...lows);
    const avgClose = closes.reduce((sum, val) => sum + val, 0) / closes.length;
    const changePct = firstOpen > 0 ? ((lastClose - firstOpen) / firstOpen) * 100 : null;
    return { periodHigh, periodLow, avgClose, changePct };
  }, [filteredCandles]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setFromDate(searchFrom);
    setToDate(searchTo);
    setRange("launch");
  };

  const handleRangeChange = (newRange: RangeOption) => {
    setRange(newRange);
    if (newRange === "launch") {
      setFromDate(launchDate);
      setToDate(today);
    }
  };

  const formatCellPrice = (value: string) => formatCurrencyPrice(value, currency);

  const exportCsv = () => {
    if (!filteredCandles.length) return;
    const header = "date,open,high,low,close,avg,currency,source,method,degraded";
    const rows = filteredCandles.map((c) =>
      [c.date, c.open, c.high, c.low, c.close, c.avg ?? "", currency, c.source, c.method, c.degraded].join(",")
    );
    downloadText(`pricebtc-daily-${currency.toLowerCase()}.csv`, `${header}\n${rows.join("\n")}\n`, "text/csv;charset=utf-8");
  };

  const exportJson = () => {
    if (!filteredCandles.length) return;
    downloadText(
      `pricebtc-daily-${currency.toLowerCase()}.json`,
      JSON.stringify({ currency, granularity: "1d", count: filteredCandles.length, points: filteredCandles }, null, 2),
      "application/json;charset=utf-8"
    );
  };

  const getRangeLabel = () => {
    if (range === "7d") return "Range: last 7 days";
    if (range === "30d") return "Range: last 30 days";
    return `Range: since launch (${launchDate} → ${today})`;
  };

  return (
    <div className="public-site">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main-content" className="public-main price-history-page">
        <div className="shell">
          <p className="home-hint">
            ← <a href="/#market">Price history</a> on Home (1h / 24h / 7d) · this page
            = daily since launch
          </p>

          <div className="page-head">
            <div>
              <h1>Price history since launch</h1>
              <p className="page-sub">
                Daily BTC/{currency} OHLC from <strong>{launchDate} UTC</strong> → today.
                Hover the chart to inspect any day, filter date ranges, or export data.
              </p>
            </div>
            <div className="chip-row">
              <CurrencyChips value={currency} onChange={setCurrency} currencies={currencies} />
              <span className="disclose" title="Methodology">
                <span className="dot" />
                Coinbase backfill + live rollup
              </span>
            </div>
          </div>

          {windowStats && (
            <div className="history-kpis" aria-label="Selected period summary">
              <div className="history-kpi">
                <span>Period High</span>
                <strong>{formatCurrencyPrice(String(windowStats.periodHigh), currency)}</strong>
              </div>
              <div className="history-kpi">
                <span>Period Low</span>
                <strong>{formatCurrencyPrice(String(windowStats.periodLow), currency)}</strong>
              </div>
              <div className="history-kpi">
                <span>Avg Close</span>
                <strong>{formatCurrencyPrice(String(windowStats.avgClose), currency)}</strong>
              </div>
              <div className="history-kpi">
                <span>Period Return</span>
                <strong className={windowStats.changePct == null ? "" : windowStats.changePct >= 0 ? "is-positive" : "is-negative"}>
                  {windowStats.changePct == null ? "—" : formatPercent(windowStats.changePct)}
                </strong>
              </div>
            </div>
          )}

          <section className="panel" aria-label="Daily OHLC chart">
            <div className="panel-bar">
              <div>
                <h2>Daily high–low · close</h2>
                <div className="panel-meta">
                  {loading
                    ? "Loading..."
                    : error
                    ? "Error loading data"
                    : `${filteredCandles.length} candles · ${currency}`}
                </div>
              </div>
              <div className="pills" role="group" aria-label="Chart range">
                <button
                  type="button"
                  data-range="7d"
                  aria-pressed={range === "7d"}
                  onClick={() => handleRangeChange("7d")}
                >
                  7d
                </button>
                <button
                  type="button"
                  data-range="30d"
                  aria-pressed={range === "30d"}
                  onClick={() => handleRangeChange("30d")}
                >
                  30d
                </button>
                <button
                  type="button"
                  data-range="launch"
                  aria-pressed={range === "launch"}
                  onClick={() => handleRangeChange("launch")}
                >
                  Since launch
                </button>
              </div>
            </div>
            <div className="chart chart--interactive" id="ohlc-chart">
              {loading ? (
                <div className="chart-loading">Loading chart...</div>
              ) : error ? (
                <div className="chart-error">Failed to load chart data</div>
              ) : (
                <InteractiveDailyChart candles={filteredCandles} currency={currency} />
              )}
            </div>
            <div className="chart-legend">
              <span>
                <i className="legend-band" /> Daily high–low band
              </span>
              <span>
                <i className="legend-close" /> Daily close
              </span>
              <span id="range-label">{getRangeLabel()}</span>
            </div>
          </section>

          <section className="panel" aria-label="Date search">
            <div className="panel-bar">
              <h2>Date search</h2>
              <span className="panel-meta">
                UTC calendar days · from ≥ launch
              </span>
            </div>
            <form className="search-row" onSubmit={handleSearch}>
              <label>
                From
                <input
                  type="date"
                  name="from"
                  value={searchFrom}
                  min={launchDate}
                  max={today}
                  onChange={(e) => setSearchFrom(e.target.value)}
                />
              </label>
              <label>
                To
                <input
                  type="date"
                  name="to"
                  value={searchTo}
                  min={launchDate}
                  max={today}
                  onChange={(e) => setSearchTo(e.target.value)}
                />
              </label>
              <button type="submit" className="btn-search">
                Search
              </button>
              <p className="search-hint">
                Filters table and chart window to the selected UTC dates. Launch floor: {launchDate}.
              </p>
            </form>
          </section>

          <section className="panel" aria-label="Daily OHLC table">
            <div className="panel-bar">
              <div>
                <h2>Daily candles</h2>
                <span className="panel-meta">
                  {loading
                    ? "Loading..."
                    : `Showing ${filteredCandles.length} rows · ${currency}`}
                </span>
              </div>
              <div className="history-export-actions">
                <button type="button" className="btn-export" onClick={exportCsv} disabled={!filteredCandles.length}>
                  Export CSV
                </button>
                <button type="button" className="btn-export" onClick={exportJson} disabled={!filteredCandles.length}>
                  Export JSON
                </button>
              </div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date (UTC)</th>
                    <th className="num">Open</th>
                    <th className="num">High</th>
                    <th className="num">Low</th>
                    <th className="num">Close</th>
                    <th className="num">Day %</th>
                    <th className="num">Avg</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={7}>Loading...</td>
                    </tr>
                  ) : error ? (
                    <tr>
                      <td colSpan={7}>{error}</td>
                    </tr>
                  ) : filteredCandles.length === 0 ? (
                    <tr>
                      <td colSpan={7}>No data available for this range</td>
                    </tr>
                  ) : (
                    filteredCandles
                      .slice()
                      .reverse()
                      .map((candle) => {
                        const openVal = Number(candle.open);
                        const closeVal = Number(candle.close);
                        const dayPct = openVal > 0 && Number.isFinite(closeVal) ? ((closeVal - openVal) / openVal) * 100 : null;
                        return (
                          <tr key={candle.date}>
                            <td>{candle.date}</td>
                            <td className="num">{formatCellPrice(candle.open)}</td>
                            <td className="num">{formatCellPrice(candle.high)}</td>
                            <td className="num">{formatCellPrice(candle.low)}</td>
                            <td className="num">{formatCellPrice(candle.close)}</td>
                            <td className={`num${dayPct == null ? "" : dayPct >= 0 ? " is-positive" : " is-negative"}`}>
                              {dayPct == null ? "—" : formatPercent(dayPct)}
                            </td>
                            <td className="num">
                              {candle.avg ? formatCellPrice(candle.avg) : "—"}
                            </td>
                          </tr>
                        );
                      })
                  )}
                </tbody>
              </table>
            </div>
            {!loading && !error && filteredCandles.length > 0 && (
              <p className="table-foot">
                Showing {filteredCandles.length} daily rows (launch → today). Never
                invents prices.
              </p>
            )}
          </section>

          <aside className="callout" aria-label="Methodology">
            <h2>Methodology · honest disclosure</h2>
            <p>
              <strong>Backfill</strong> for pre- and early post-launch days uses{" "}
              <strong>Coinbase daily candles only</strong>. That is <em>not</em> a
              historical multi-venue VWAP index. Live site PRICE_INDEX (vwap env)
              applies to the current observation — not to this backfilled series.
            </p>
            <p>
              <strong>Ongoing rollup</strong> after launch stores PRICEB.TC-owned
              daily OHLC (+ optional avg) from the live feed / snapshot pipeline.
              When a day is degraded or source differs, the API exposes{" "}
              <code>source</code> / <code>method</code> / <code>degraded</code>.
            </p>
            <p>
              Full write-up:{" "}
              <a href="/methodology">
                /methodology
              </a>{" "}
              (Coinbase backfill ≠ multi-venue historical index).
            </p>
          </aside>
        </div>
      </main>
      <footer className="public-footer">
        <a href="/methodology">Methodology</a>
        <a href="/api">API</a>
        <a href="/price#market">Home</a>
      </footer>
    </div>
  );
}

function InteractiveDailyChart({ candles, currency }: { candles: DailyCandle[]; currency: string }) {
  const [cursor, setCursor] = useState<number | null>(null);

  useEffect(() => {
    setCursor(null);
  }, [candles.length]);

  const geometry = useMemo(() => {
    if (!candles.length) return null;
    const width = 600;
    const height = 200;
    const padX = 8;
    const padY = 12;
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;

    const highs = candles.map((c) => Number(c.high));
    const lows = candles.map((c) => Number(c.low));
    const closes = candles.map((c) => Number(c.close));
    const maxPrice = Math.max(...highs);
    const minPrice = Math.min(...lows);
    const spread = maxPrice - minPrice || Math.max(Math.abs(maxPrice) * 0.01, 1);

    const toX = (i: number) => padX + (candles.length === 1 ? usableW / 2 : (i / (candles.length - 1)) * usableW);
    const toY = (price: number) => padY + (1 - (price - minPrice) / spread) * usableH;

    const highPts = highs.map((h, i) => `${toX(i).toFixed(2)},${toY(h).toFixed(2)}`).join(" ");
    const lowPts = lows
      .slice()
      .reverse()
      .map((l, i) => `${toX(candles.length - 1 - i).toFixed(2)},${toY(l).toFixed(2)}`)
      .join(" ");
    const closeLine = closes
      .map((c, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(2)},${toY(c).toFixed(2)}`)
      .join(" ");

    const samples = candles.map((candle, i) => ({
      x: toX(i),
      y: toY(closes[i]!),
      candle,
    }));
    const ticks = Array.from({ length: 5 }, (_, i) => ({
      y: padY + (usableH * i) / 4,
      price: minPrice + spread * (1 - i / 4),
    }));

    return { width, height, padX, highPts, lowPts, closeLine, samples, ticks };
  }, [candles]);

  if (!geometry) {
    return <div className="chart-empty">No data to display</div>;
  }

  const last = geometry.samples.length - 1;
  const activeIdx = cursor !== null ? Math.min(cursor, last) : last;
  const active = geometry.samples[activeIdx]!;
  const leftPct = (active.x / geometry.width) * 100;
  const topPct = (active.y / geometry.height) * 100;
  const openNum = Number(active.candle.open);
  const closeNum = Number(active.candle.close);
  const dayChange = openNum > 0 && Number.isFinite(closeNum) ? ((closeNum - openNum) / openNum) * 100 : null;

  const formatTick = (price: number) =>
    price.toLocaleString("en-US", {
      notation: price >= 1e7 ? "compact" : "standard",
      maximumFractionDigits: price >= 1e7 ? 3 : 0,
    });

  const handlePointer = (event: React.PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width) * geometry.width;
    const idx = Math.round(((x - geometry.padX) / (geometry.width - geometry.padX * 2)) * last);
    setCursor(Math.min(last, Math.max(0, idx)));
  };

  return (
    <div className="daily-chart-stage">
      <div
        className="chart-scale"
        role="slider"
        tabIndex={0}
        aria-label="Inspect daily Bitcoin price history"
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={activeIdx}
        aria-valuetext={`${active.candle.date}, close ${formatCurrencyPrice(active.candle.close, currency)}`}
        onPointerDown={handlePointer}
        onPointerMove={handlePointer}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") setCursor(null); }}
        onBlur={() => setCursor(null)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setCursor(null);
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          const next = activeIdx + (e.key === "ArrowLeft" ? -1 : 1);
          setCursor(e.key === "Home" ? 0 : e.key === "End" ? last : Math.min(last, Math.max(0, next)));
        }}
      >
        {geometry.ticks.map(({ y, price }) => (
          <div key={y} className="chart-tick" style={{ top: `${(y / geometry.height) * 100}%` }}>
            {Math.abs(y - active.y) > 12 && <span>{formatTick(price)}</span>}
          </div>
        ))}
        {[0, 1, 2, 3, 4].map((i) => {
          const sample = geometry.samples[Math.round((i * last) / 4)]!;
          return (
            <div key={i} className={`chart-time${i % 2 ? " chart-time--minor" : ""}`} style={{ left: `${(sample.x / geometry.width) * 100}%` }}>
              <span>{sample.candle.date.slice(5)}</span>
            </div>
          );
        })}
        <div className="chart-guide" style={{ top: `${topPct}%` }}>
          <b>{formatTick(closeNum)}</b>
        </div>
        <i className="chart-dot" style={{ top: `${topPct}%`, left: `${leftPct}%` }} />
        {cursor !== null && (
          <>
            <div className="chart-crosshair" style={{ left: `${leftPct}%` }} />
            <div className="chart-readout" style={leftPct > 50 ? { left: 8 } : { right: 8 }}>
              <span>{active.candle.date} UTC</span>
              <strong>
                {formatCurrencyPrice(active.candle.close, currency)}
                {dayChange !== null && (
                  <em className={dayChange >= 0 ? "is-positive" : "is-negative"}>
                    {" "}{formatPercent(dayChange)}
                  </em>
                )}
              </strong>
              <span className="chart-readout__ohlc">
                O {formatTick(openNum)} · H {formatTick(Number(active.candle.high))} · L {formatTick(Number(active.candle.low))}
              </span>
            </div>
          </>
        )}
      </div>
      <svg
        viewBox={`0 0 ${geometry.width} ${geometry.height}`}
        preserveAspectRatio="none"
        className="price-chart-svg"
        role="img"
        aria-label="Daily Bitcoin price history chart"
      >
        <defs>
          <linearGradient id="dailyBandFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#F7931A" stopOpacity="0.30" />
            <stop offset="100%" stopColor="#F7931A" stopOpacity="0.05" />
          </linearGradient>
        </defs>
        <polygon fill="url(#dailyBandFill)" stroke="none" points={`${geometry.highPts} ${geometry.lowPts}`} />
        <path
          fill="none"
          stroke="#F7931A"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
          strokeLinecap="round"
          d={geometry.closeLine}
        />
      </svg>
    </div>
  );
}
