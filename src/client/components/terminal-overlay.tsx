import { useMemo, type CSSProperties } from "react";
import type { PricePayload } from "../../shared/contracts.js";
import type { TerminalMarketQuote } from "../../shared/terminal-contracts.js";
import { WIDGET_MODULE_META, type WidgetConfig, type WidgetMode } from "../../shared/widget-config.js";
import { useSymbolChart, useTerminalData, useTerminalFlow } from "../hooks/use-terminal.js";
import { formatPercent, formatPrice, formatRelativeTime } from "../lib/format.js";
import {
  formatChartPriceInUnit,
  formatMarketQuoteInUnit,
  formatMoneyInUnit,
} from "../lib/terminal-layout.js";
import { SymbolChartCanvas } from "./symbol-chart.js";
import "../overlay.css";

interface TerminalOverlayProps {
  config: WidgetConfig;
  mode: WidgetMode;
  price: PricePayload | null;
}

type OverlayStyle = CSSProperties & Record<`--${string}`, string>;

function getHeatClass(chg: number | null, tight = false): string {
  if (chg == null) return "is-heat-flat";
  const [hi, mid, lo] = tight ? [0.75, 0.25, 0.03] : [3, 1.5, 0.35];
  if (chg >= hi) return "is-heat-up-3";
  if (chg >= mid) return "is-heat-up-2";
  if (chg >= lo) return "is-heat-up-1";
  if (chg <= -hi) return "is-heat-dn-3";
  if (chg <= -mid) return "is-heat-dn-2";
  if (chg <= -lo) return "is-heat-dn-1";
  return "is-heat-flat";
}

export function TerminalOverlay({ config, mode, price }: TerminalOverlayProps) {
  const needsTerminal = config.module !== "order-flow";
  const needsFlow = config.module === "order-flow";
  const needsSymbolChart = config.module === "symbol-chart";

  const { data: terminal, loading: terminalLoading } = useTerminalData(needsTerminal);
  const { flow } = useTerminalFlow(needsFlow);
  const { chart: symbolChart, loading: symbolChartLoading } = useSymbolChart(
    config.symbol,
    config.chartRange,
    needsSymbolChart,
  );

  const meta = WIDGET_MODULE_META[config.module];
  const btcPriceUsd =
    price && Number.isFinite(Number(price.priceUsd)) && Number(price.priceUsd) > 0
      ? Number(price.priceUsd)
      : null;

  const fmtMoney = (v: number | null | undefined) => formatMoneyInUnit(v, config.unit, btcPriceUsd);
  const fmtQuote = (q: TerminalMarketQuote) => formatMarketQuoteInUnit(q, config.unit, btcPriceUsd);

  const markets = useMemo(() => terminal?.markets ?? [], [terminal?.markets]);
  const forexPairs = useMemo(() => markets.filter((m) => m.category === "forex"), [markets]);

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
    const map: Record<string, { now: number; prev: number }> = {};
    for (const c of ["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "CAD"] as const) {
      const r = getUsdPer(c);
      if (r) map[c] = r;
    }
    return { map, bySym };
  }, [forexPairs]);

  const alpha = config.surfaceMode === "transparent" ? 0 : Math.max(0, Math.min(1, config.opacity / 100));
  const cardAlpha =
    config.surfaceMode === "transparent"
      ? Math.max(0.18, Math.min(0.75, config.opacity / 100))
      : config.surfaceMode === "glass"
        ? Math.max(0.28, Math.min(0.85, (config.opacity / 100) * 0.78))
        : 0.92;

  const rootStyle: OverlayStyle = {
    "--ov-scale": String(config.scale / 100),
    "--ov-alpha": String(alpha),
    "--ov-card-alpha": String(cardAlpha),
  };

  const renderQuoteList = (items: TerminalMarketQuote[], emptyText: string) => {
    const sliced = items.slice(0, config.limit);
    if (!sliced.length) return <p className="ov-empty">{terminalLoading ? "Syncing live data…" : emptyText}</p>;
    return (
      <div className="ov-list">
        {sliced.map((q) => (
          <div key={q.symbol} className="ov-row">
            <span className="ov-sym">{q.displaySymbol}</span>
            <span className="ov-name">{q.name}</span>
            <span className="ov-val">{fmtQuote(q)}</span>
            <span className={`ov-chg${q.changePercent == null ? "" : q.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
              {q.changePercent == null ? "—" : formatPercent(q.changePercent)}
            </span>
          </div>
        ))}
      </div>
    );
  };

  const renderContent = () => {
    switch (config.module) {
      case "ribbon": {
        const spx = markets.find((m) => m.displaySymbol === "SPX");
        const ndx = markets.find((m) => m.displaySymbol === "NDX");
        const gold = markets.find((m) => m.displaySymbol === "XAU");
        const wti = markets.find((m) => m.displaySymbol === "WTI");
        const dxy = markets.find((m) => m.displaySymbol === "DXY");
        const us10y = markets.find((m) => m.displaySymbol === "US10Y");
        const eurusd = markets.find((m) => m.displaySymbol === "EUR/USD");
        const nvda = markets.find((m) => m.displaySymbol === "NVDA");
        const mstr = markets.find((m) => m.displaySymbol === "MSTR");
        const items: Array<{ label: string; value: string; chg?: number | null; tone?: "positive" | "negative"; accent?: boolean }> = [
          {
            label: `BTC/${config.currency}`,
            value: price ? formatPrice(price.price, config.currency) : "—",
            chg: price?.change24h ?? null,
            accent: true,
          },
          ...(terminal?.network ? [{ label: "BLOCK", value: `#${terminal.network.blockHeight.toLocaleString("en-US")}` }] : []),
          ...(terminal?.network ? [{ label: "FEES", value: `${terminal.network.fees.fastest} sat/vB` }] : []),
          ...(terminal?.derivatives
            ? [{ label: "FUNDING", value: `${terminal.derivatives.fundingRate >= 0 ? "+" : ""}${(terminal.derivatives.fundingRate * 100).toFixed(4)}%`, tone: (terminal.derivatives.fundingRate >= 0 ? "positive" : "negative") as "positive" | "negative" }]
            : []),
          ...(spx ? [{ label: "SPX", value: fmtQuote(spx), chg: spx.changePercent }] : []),
          ...(ndx ? [{ label: "NDX", value: fmtQuote(ndx), chg: ndx.changePercent }] : []),
          ...(gold ? [{ label: "GOLD", value: fmtQuote(gold), chg: gold.changePercent }] : []),
          ...(wti ? [{ label: "WTI", value: fmtQuote(wti), chg: wti.changePercent }] : []),
          ...(eurusd ? [{ label: "EUR/USD", value: fmtQuote(eurusd), chg: eurusd.changePercent }] : []),
          ...(dxy ? [{ label: "DXY", value: dxy.price.toFixed(2), chg: dxy.changePercent }] : []),
          ...(us10y ? [{ label: "US10Y", value: `${us10y.price.toFixed(2)}%`, chg: us10y.changePercent }] : []),
          ...(nvda ? [{ label: "NVDA", value: fmtQuote(nvda), chg: nvda.changePercent }] : []),
          ...(mstr ? [{ label: "MSTR", value: fmtQuote(mstr), chg: mstr.changePercent }] : []),
          ...(terminal?.sentiment ? [{ label: "F&G", value: `${terminal.sentiment.value} ${terminal.sentiment.label}` }] : []),
        ];
        const track = (keyPrefix: string) =>
          items.map((item, idx) => (
            <span key={`${keyPrefix}-${idx}`} className={`ov-tape-item${item.accent ? " is-accent" : ""}`}>
              <span className="ov-tape-lbl">{item.label}</span>
              <strong className={item.tone === "positive" ? "is-positive" : item.tone === "negative" ? "is-negative" : undefined}>{item.value}</strong>
              {item.chg != null && (
                <em className={item.chg >= 0 ? "is-positive" : "is-negative"}>
                  {formatPercent(item.chg)}
                </em>
              )}
              <i className="ov-tape-dot" aria-hidden="true">·</i>
            </span>
          ));
        return (
          <div className={`ov-ribbon${config.motion === "none" ? " is-static" : ""}`}>
            <div className="ov-ribbon__badge">PRICEB.TC LIVE</div>
            <div className="ov-ribbon__viewport">
              <div className="ov-ribbon__track">
                {track("a")}
                {config.motion !== "none" && track("b")}
              </div>
            </div>
          </div>
        );
      }

      case "heatmap": {
        const all = markets.filter((m) => m.category !== "rate");
        const priority = ["NVDA", "AAPL", "MSFT", "TSLA", "MSTR", "COIN", "IBIT", "XAU", "WTI", "SPX", "NDX", "GOOGL", "AMZN", "META", "AMD", "XAG", "EUR/USD", "BRENT"];
        const rankOf = (sym: string) => {
          const i = priority.indexOf(sym);
          return i === -1 ? 999 : i;
        };
        const filtered =
          config.filter === "stocks"
            ? all.filter((m) => m.category === "stock" && m.subCategory !== "etf" && m.subCategory !== "crypto")
            : config.filter === "crypto"
              ? all.filter((m) => m.subCategory === "crypto" || m.subCategory === "etf")
              : config.filter === "commodities"
                ? all.filter((m) => m.category === "commodity")
                : config.filter === "forex"
                  ? all.filter((m) => m.category === "forex")
                  : [...all]
                      .filter((m) => m.category === "stock" || m.category === "commodity" || m.category === "index" || m.displaySymbol === "EUR/USD")
                      .sort((a, b) => rankOf(a.displaySymbol) - rankOf(b.displaySymbol));
        const tiles = filtered.slice(0, Math.max(6, config.limit));
        if (!tiles.length) return <p className="ov-empty">{terminalLoading ? "Loading market heatmap…" : "Quotes syncing…"}</p>;
        return (
          <div className="ov-heat-grid" style={{ "--ov-heat-cols": String(tiles.length <= 6 ? 3 : tiles.length <= 12 ? 4 : 6) } as CSSProperties}>
            {tiles.map((q) => (
              <div key={q.symbol} className={`ov-heat-tile ${getHeatClass(q.changePercent)}`}>
                <strong>{q.displaySymbol}</strong>
                <span>{q.changePercent == null ? "—" : formatPercent(q.changePercent)}</span>
                <small>{fmtQuote(q)}</small>
              </div>
            ))}
          </div>
        );
      }

      case "forex-matrix": {
        if (config.filter === "major" || config.filter === "latam") {
          const subset = forexPairs.filter((f) => f.subCategory === config.filter);
          return renderQuoteList(subset, "Forex quotes syncing…");
        }
        const codes =
          config.filter === "7x7"
            ? (["USD", "EUR", "GBP", "JPY", "CHF", "AUD", "CAD"] as const)
            : (["USD", "EUR", "GBP", "JPY", "CHF"] as const);
        if (Object.keys(fxUsdRates.map).length < 3) {
          return <p className="ov-empty">{terminalLoading ? "Syncing FX cross-rates…" : "FX rates unavailable"}</p>;
        }
        return (
          <div className="ov-fx-matrix" style={{ "--ov-fx-cols": String(codes.length) } as CSSProperties}>
            <div className="ov-fx-corner">FX</div>
            {codes.map((c) => <div key={`h-${c}`} className="ov-fx-hdr">{c}</div>)}
            {codes.map((base) => (
              <div key={`r-${base}`} className="ov-fx-row">
                <div className="ov-fx-hdr">{base}</div>
                {codes.map((quote) => {
                  if (base === quote) {
                    return <div key={`${base}-${quote}`} className="ov-fx-cell is-diag">{base}</div>;
                  }
                  const pair = `${base}/${quote}`;
                  const direct = fxUsdRates.bySym.get(pair);
                  const b = fxUsdRates.map[base];
                  const q = fxUsdRates.map[quote];
                  const rate = direct?.price ?? (b && q ? b.now / q.now : null);
                  const chg =
                    direct?.changePercent ??
                    (b && q && b.prev > 0 && q.prev > 0
                      ? Number((((b.now / q.now - b.prev / q.prev) / (b.prev / q.prev)) * 100).toFixed(2))
                      : null);
                  const rateStr = rate == null ? "—" : rate >= 50 ? rate.toFixed(2) : rate.toFixed(4);
                  return (
                    <div key={pair} className={`ov-fx-cell ${getHeatClass(chg, true)}`}>
                      <strong>{rateStr}</strong>
                      <span>{chg == null ? "—" : `${chg >= 0 ? "+" : ""}${chg.toFixed(2)}%`}</span>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        );
      }

      case "symbol-chart": {
        const quoteMatch = markets.find(
          (m) => m.symbol.toUpperCase() === config.symbol.toUpperCase() || m.displaySymbol.toUpperCase() === config.symbol.toUpperCase(),
        );
        const prettySym =
          quoteMatch?.displaySymbol ??
          (/^[A-Z]{6}=X$/.test(config.symbol) ? `${config.symbol.slice(0, 3)}/${config.symbol.slice(3, 6)}` : symbolChart?.symbol ?? config.symbol);
        const displayPrice = symbolChart?.price ?? quoteMatch?.price ?? null;
        const displayChange = config.chartRange === "1d" && quoteMatch?.changePercent != null
          ? quoteMatch.changePercent
          : symbolChart?.changePercent ?? quoteMatch?.changePercent ?? null;
        const displayCurrency = symbolChart?.currency ?? quoteMatch?.currency ?? "USD";
        const positive = (displayChange ?? 0) >= 0;
        return (
          <div className="ov-chart-wrap">
            <div className="ov-chart-head">
              <div>
                <strong>{prettySym}</strong>
                <span>{symbolChart?.name ?? quoteMatch?.name ?? ""}</span>
              </div>
              <div className="ov-chart-price">
                <strong>{displayPrice != null ? formatChartPriceInUnit(displayPrice, displayCurrency, config.unit, btcPriceUsd) : "—"}</strong>
                {displayChange != null && (
                  <em className={positive ? "is-positive" : "is-negative"}>
                    {formatPercent(displayChange)} <small>{config.chartRange.toUpperCase()}</small>
                  </em>
                )}
              </div>
            </div>
            {symbolChart && symbolChart.points.length >= 2 ? (
              <SymbolChartCanvas
                points={symbolChart.points}
                mode={config.chartMode}
                positive={positive}
                currency={displayCurrency}
                range={config.chartRange}
                previousClose={symbolChart.previousClose}
                quoteUnit={config.unit}
                btcPriceUsd={btcPriceUsd}
              />
            ) : (
              <p className="ov-empty">{symbolChartLoading ? `Loading ${prettySym} chart…` : `No chart data for ${prettySym}`}</p>
            )}
          </div>
        );
      }

      case "order-flow": {
        const ob = flow?.orderBook;
        const maxBid = Math.max(...(ob?.bids.map((b) => b.size) ?? [1]), 0.0001);
        const maxAsk = Math.max(...(ob?.asks.map((a) => a.size) ?? [1]), 0.0001);
        return (
          <div className="ov-flow">
            <div className="ov-bar-row">
              <span>CB Premium</span>
              <strong className={flow?.coinbasePremiumUsd != null ? (flow.coinbasePremiumUsd >= 0 ? "is-positive" : "is-negative") : ""}>
                {flow?.coinbasePremiumUsd != null
                  ? `${flow.coinbasePremiumUsd >= 0 ? "+" : "-"}$${Math.abs(flow.coinbasePremiumUsd).toFixed(2)}`
                  : "—"}
              </strong>
              {ob && (
                <span>
                  <b className="is-positive">Bids {ob.bidRatioPercent}%</b> / <b className="is-negative">Asks {100 - ob.bidRatioPercent}%</b>
                </span>
              )}
            </div>
            {ob && (
              <div className="ov-imbalance">
                <i className="is-bid" style={{ width: `${ob.bidRatioPercent}%` }} />
                <i className="is-ask" style={{ width: `${100 - ob.bidRatioPercent}%` }} />
              </div>
            )}
            <div className="ov-flow-cols">
              <div className="ov-book">
                {(ob?.asks ?? []).slice(0, 4).reverse().map((a, i) => (
                  <div key={`a-${i}`} className="ov-book-row is-ask">
                    <i style={{ width: `${Math.min(100, (a.size / maxAsk) * 100)}%` }} />
                    <span>${a.price.toLocaleString("en-US", { maximumFractionDigits: 0 })}</span>
                    <span>{a.size.toFixed(2)}</span>
                  </div>
                ))}
                {ob?.spreadUsd != null && (
                  <div className="ov-spread">Spread ${ob.spreadUsd.toFixed(2)}</div>
                )}
                {(ob?.bids ?? []).slice(0, 4).map((b, i) => (
                  <div key={`b-${i}`} className="ov-book-row is-bid">
                    <i style={{ width: `${Math.min(100, (b.size / maxBid) * 100)}%` }} />
                    <span>${b.price.toLocaleString("en-US", { maximumFractionDigits: 0 })}</span>
                    <span>{b.size.toFixed(2)}</span>
                  </div>
                ))}
              </div>
              <div className="ov-tape">
                {(flow?.trades ?? []).slice(0, Math.min(8, config.limit + 2)).map((t) => (
                  <div key={t.id} className={`ov-tape-row${t.isWhale ? " is-whale" : ""}`}>
                    <span className={t.side === "buy" ? "is-positive" : "is-negative"}>{t.side === "buy" ? "B" : "S"}</span>
                    <span>${t.price.toLocaleString("en-US", { maximumFractionDigits: 0 })}</span>
                    <strong>{fmtMoney(t.usdValue)}</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      }

      case "digital-credit": {
        const all = terminal?.digitalCredit ?? [];
        const filtered =
          config.filter === "preferred"
            ? all.filter((i) => i.kind !== "equity")
            : config.filter === "equity"
              ? all.filter((i) => i.kind === "equity")
              : all;
        const visible = filtered.slice(0, config.limit);
        if (!visible.length) return <p className="ov-empty">{terminalLoading ? "Loading BTC Digital Credit…" : "Digital Credit syncing…"}</p>;
        return (
          <div className="ov-list">
            {visible.map((item) => {
              const matchingQuote = markets.find((m) => m.displaySymbol.toUpperCase() === item.symbol);
              return (
                <div key={item.symbol} className="ov-row">
                  <span className="ov-sym">{item.symbol}</span>
                  <span className="ov-name">
                    {item.effectiveYieldPercent != null
                      ? `${item.effectiveYieldPercent.toFixed(2)}% yld · ${item.statedCouponPercent}% ${item.dividendFreq ?? "Pref"}`
                      : item.name}
                  </span>
                  <span className="ov-val">{matchingQuote ? fmtQuote(matchingQuote) : `$${item.price.toFixed(2)}`}</span>
                  <span className={`ov-chg${item.changePercent == null ? "" : item.changePercent >= 0 ? " is-positive" : " is-negative"}`}>
                    {item.changePercent == null ? "—" : formatPercent(item.changePercent)}
                  </span>
                </div>
              );
            })}
          </div>
        );
      }

      case "sec-filings": {
        const all = terminal?.secFilings?.filings ?? [];
        const filtered =
          config.filter === "btc-treasury"
            ? all.filter((f) => f.group === "btc-treasury")
            : config.filter === "big-tech"
              ? all.filter((f) => f.group === "big-tech")
              : config.filter === "8-k"
                ? all.filter((f) => f.form.startsWith("8-K"))
                : all;
        const visible = filtered.slice(0, Math.min(config.limit, 6));
        if (!visible.length) return <p className="ov-empty">{terminalLoading ? "Loading SEC EDGAR filings…" : "No SEC filings available"}</p>;
        return (
          <div className="ov-list">
            {visible.map((f) => (
              <div key={f.id} className={`ov-news${f.form.startsWith("8-K") ? " is-high" : ""}`}>
                <strong>{f.ticker} · {f.form} — {f.company}</strong>
                <span>{f.description} · {f.filingDate}</span>
              </div>
            ))}
          </div>
        );
      }

      case "us-macro": {
        if (config.filter === "fomc") {
          const fomc = terminal?.usMacro?.nextFomc ?? [];
          if (!fomc.length) return <p className="ov-empty">FOMC schedule loading…</p>;
          return (
            <div className="ov-list">
              {fomc.map((ev) => (
                <div key={ev.date} className="ov-row">
                  <span className="ov-sym">{ev.type}</span>
                  <span className="ov-name">{ev.label}</span>
                  <span className="ov-val">{ev.date}</span>
                  <span className="ov-chg">FED</span>
                </div>
              ))}
            </div>
          );
        }
        const indicators = terminal?.usMacro?.indicators ?? [];
        if (!indicators.length) return <p className="ov-empty">{terminalLoading ? "Loading FRED US Macro…" : "FRED series syncing…"}</p>;
        return (
          <div className="ov-stats">
            {indicators.slice(0, 6).map((ind) => (
              <div key={ind.id} className="ov-stat">
                <span>{ind.shortLabel}</span>
                <strong className={ind.id === "T10Y2Y" ? (ind.value < 0 ? "is-negative" : "is-positive") : ""}>
                  {ind.unit === "$T"
                    ? `$${ind.value.toFixed(2)}T`
                    : ind.unit === "bps"
                      ? `${ind.value >= 0 ? "+" : ""}${ind.value}bp`
                      : `${ind.value.toFixed(2)}%`}
                </strong>
                <small>{ind.note ?? ind.observationDate.slice(0, 7)}</small>
              </div>
            ))}
          </div>
        );
      }

      case "options-venues": {
        const ov = terminal?.optionsVenues;
        const opt = ov?.options;
        const venues = ov?.venues ?? [];
        if (!opt && !venues.length) return <p className="ov-empty">{terminalLoading ? "Loading Deribit Options & XBBO…" : "Options & venue data syncing…"}</p>;
        return (
          <div className="ov-flow">
            {opt && (
              <div className="ov-bar-row">
                <span>OI <b>{fmtMoney(opt.totalOiUsd)}</b></span>
                <span>P/C <b className={opt.putCallRatio > 0.7 ? "is-negative" : "is-positive"}>{opt.putCallRatio.toFixed(2)}</b></span>
                <span>IV <b>{opt.avgMarkIvPercent != null ? `${opt.avgMarkIvPercent}%` : "—"}</b></span>
                {opt.maxPainUsd != null && <span>MP <b>${(opt.maxPainUsd / 1000).toFixed(0)}k</b></span>}
              </div>
            )}
            <div className="ov-list">
              {venues.slice(0, Math.min(config.limit, 5)).map((v) => (
                <div key={v.venue} className="ov-row">
                  <span className="ov-sym">{v.venue}</span>
                  <span className="ov-name">{v.pair}</span>
                  <span className="ov-val">${v.price.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                  <span className={`ov-chg${v.deltaVsIndexBps == null ? "" : v.deltaVsIndexBps >= 0 ? " is-positive" : " is-negative"}`}>
                    {v.deltaVsIndexBps == null ? "—" : `${v.deltaVsIndexBps >= 0 ? "+" : ""}${v.deltaVsIndexBps}bp`}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      }

      case "stocks": {
        const list = markets.filter(
          (m) =>
            m.category === "stock" &&
            m.subCategory !== "etf" &&
            (config.filter === "all" || m.subCategory === config.filter),
        );
        return renderQuoteList(list, "Equities syncing…");
      }

      case "commodities": {
        const list = markets.filter(
          (m) => m.category === "commodity" && (config.filter === "all" || m.subCategory === config.filter),
        );
        return renderQuoteList(list, "Commodities syncing…");
      }

      case "indices": {
        const list = markets.filter((m) => m.category === "index" || m.category === "rate");
        return renderQuoteList(list, "Indices & yields syncing…");
      }

      case "predictions": {
        const all = terminal?.predictions?.markets ?? [];
        const filtered = config.filter === "all" ? all : all.filter((m) => m.category === config.filter);
        const visible = filtered.slice(0, Math.min(config.limit, 6));
        if (!visible.length) return <p className="ov-empty">{terminalLoading ? "Loading Polymarket odds…" : "No active markets"}</p>;
        return (
          <div className="ov-list">
            {visible.map((m) => {
              const tone = m.yesPercent >= 60 ? "is-positive" : m.yesPercent <= 35 ? "is-negative" : "is-warn";
              return (
                <div key={m.id} className="ov-pm">
                  <div className="ov-pm__top">
                    <strong>{m.question}</strong>
                    <span className={tone}>YES {m.yesPercent}%</span>
                  </div>
                  <div className="ov-pm__bar"><i className={tone} style={{ width: `${Math.max(2, Math.min(100, m.yesPercent))}%` }} /></div>
                  <div className="ov-pm__meta">
                    <span>Vol {fmtMoney(m.volume24hUsd)}</span>
                    <span>Liq {fmtMoney(m.liquidityUsd)}</span>
                    <span>{m.category.toUpperCase()}</span>
                  </div>
                </div>
              );
            })}
          </div>
        );
      }

      case "treasuries": {
        if (config.filter === "etfs") {
          return renderQuoteList(markets.filter((m) => m.category === "stock" && m.subCategory === "etf"), "ETFs syncing…");
        }
        const companies = (terminal?.treasuries?.companies ?? []).slice(0, config.limit);
        if (!companies.length) return <p className="ov-empty">{terminalLoading ? "Loading BTC treasuries…" : "Treasury feed unavailable"}</p>;
        return (
          <div className="ov-list">
            {companies.map((c) => (
              <div key={`${c.name}-${c.symbol}`} className="ov-row">
                <span className="ov-sym">{c.symbol || c.name.slice(0, 4)}</span>
                <span className="ov-name">{c.name}</span>
                <span className="ov-val">{c.totalHoldingsBtc.toLocaleString("en-US")} BTC</span>
                <span className="ov-chg">{c.percentOfSupply.toFixed(2)}%</span>
              </div>
            ))}
          </div>
        );
      }

      case "derivatives": {
        const d = terminal?.derivatives;
        if (!d) return <p className="ov-empty">{terminalLoading ? "Loading Binance Futures…" : "Derivatives unavailable"}</p>;
        return (
          <div className="ov-stats">
            <div className="ov-stat">
              <span>Funding (8h)</span>
              <strong className={d.fundingRate >= 0 ? "is-positive" : "is-negative"}>{(d.fundingRate * 100).toFixed(4)}%</strong>
              <small>{new Date(d.nextFundingTime).toISOString().slice(11, 16)} UTC</small>
            </div>
            <div className="ov-stat">
              <span>Open Interest</span>
              <strong>{fmtMoney(d.openInterestUsd)}</strong>
              <small>{d.openInterestBtc != null ? `${d.openInterestBtc.toLocaleString("en-US")} BTC` : "—"}</small>
            </div>
            <div className="ov-stat">
              <span>Perp–Spot Basis</span>
              <strong className={d.basisUsd >= 0 ? "is-positive" : "is-negative"}>
                {d.basisUsd >= 0 ? "+" : "-"}${Math.abs(d.basisUsd).toFixed(2)}
              </strong>
              <small>{d.basisPercent >= 0 ? "+" : ""}{d.basisPercent.toFixed(3)}%</small>
            </div>
            <div className="ov-stat">
              <span>Accounts L / S</span>
              <strong>{d.longPercent != null ? `${d.longPercent}% / ${d.shortPercent}%` : "—"}</strong>
              <small>BTCUSDT Perp</small>
            </div>
          </div>
        );
      }

      case "onchain": {
        const n = terminal?.network;
        if (!n) return <p className="ov-empty">{terminalLoading ? "Loading mempool.space…" : "On-chain unavailable"}</p>;
        return (
          <div className="ov-stats">
            <div className="ov-stat">
              <span>Block Height</span>
              <strong>#{n.blockHeight.toLocaleString("en-US")}</strong>
              <small>{n.supply.percentMined}% mined</small>
            </div>
            <div className="ov-stat">
              <span>Fastest Fee</span>
              <strong>{n.fees.fastest} sat/vB</strong>
              <small>30m:{n.fees.halfHour} · 1h:{n.fees.hour}</small>
            </div>
            <div className="ov-stat">
              <span>Hashrate</span>
              <strong>{n.hashrateEh != null ? `${n.hashrateEh} EH/s` : "—"}</strong>
              <small>{n.difficulty ? `Diff ${n.difficulty.difficultyChange >= 0 ? "+" : ""}${n.difficulty.difficultyChange}%` : "mempool.space"}</small>
            </div>
            <div className="ov-stat">
              <span>Next Halving</span>
              <strong>{n.supply.blocksToHalving.toLocaleString("en-US")} blk</strong>
              <small>≈ {n.supply.estHalvingDays.toLocaleString("en-US")}d</small>
            </div>
          </div>
        );
      }

      case "geopolitics": {
        const routes = terminal?.geopolitics?.chokepoints ?? [];
        if (!routes.length) return <p className="ov-empty">{terminalLoading ? "Loading maritime corridors…" : "Routes unavailable"}</p>;
        return (
          <div className="ov-geo-grid">
            {routes.map((cp) => (
              <div key={cp.id} className={`ov-geo-card is-${cp.status}`}>
                <div className="ov-geo-top">
                  <strong>{cp.name.replace(/^Strait of /, "").replace(/ \/ .*$/, "")}</strong>
                  <span className={`ov-pill is-${cp.status}`}>
                    {cp.status === "disrupted" ? "ALERT" : cp.status === "watch" ? "WATCH" : "OPEN"}
                  </span>
                </div>
                <small>{cp.latestHeadline ? cp.latestHeadline.title : cp.shareLabel}</small>
              </div>
            ))}
          </div>
        );
      }

      case "security": {
        const all = terminal?.security?.alerts ?? [];
        const filtered = config.filter === "all" ? all : all.filter((a) => a.category === config.filter);
        const visible = filtered.slice(0, Math.min(config.limit, 6));
        if (!visible.length) return <p className="ov-empty">{terminalLoading ? "Loading security feeds…" : "No alerts"}</p>;
        return (
          <div className="ov-list">
            {visible.map((a) => (
              <div key={a.id} className={`ov-news is-${a.severity}`}>
                <strong>{a.title}</strong>
                <span>{a.severity.toUpperCase()} · {a.category.toUpperCase()} · {a.source}</span>
              </div>
            ))}
          </div>
        );
      }

      case "calendars": {
        const isIpo = config.filter === "ipos";
        if (isIpo) {
          const ipos = (terminal?.calendars?.ipos ?? []).slice(0, config.limit);
          if (!ipos.length) return <p className="ov-empty">{terminalLoading ? "Loading Nasdaq IPOs…" : "No IPOs"}</p>;
          return (
            <div className="ov-list">
              {ipos.map((ipo, i) => (
                <div key={`${ipo.symbol}-${i}`} className="ov-row">
                  <span className="ov-sym">{ipo.symbol}</span>
                  <span className="ov-name">{ipo.name}</span>
                  <span className="ov-val">{ipo.priceRange ?? "—"}</span>
                  <span className="ov-chg">{ipo.expectedDate}</span>
                </div>
              ))}
            </div>
          );
        }
        const earnings = (terminal?.calendars?.earnings ?? []).slice(0, config.limit);
        if (!earnings.length) return <p className="ov-empty">{terminalLoading ? "Loading Nasdaq earnings…" : "No upcoming earnings"}</p>;
        return (
          <div className="ov-list">
            {earnings.map((e) => (
              <div key={`${e.symbol}-${e.date}`} className="ov-row">
                <span className="ov-sym">{e.symbol}</span>
                <span className="ov-name">{e.name}</span>
                <span className="ov-val">{e.epsForecast ?? "—"}</span>
                <span className="ov-chg">{e.date.slice(5)} {e.time}</span>
              </div>
            ))}
          </div>
        );
      }

      case "news-wire": {
        const all = terminal?.news ?? [];
        const filtered =
          config.filter === "all"
            ? all
            : config.filter === "crypto"
              ? all.filter((n) => /coindesk|cointelegraph|bitcoin/i.test(n.source))
              : all.filter((n) => n.source.toLowerCase().includes(config.filter));
        const visible = filtered.slice(0, Math.min(config.limit, 6));
        if (!visible.length) return <p className="ov-empty">{terminalLoading ? "Loading financial newswires…" : "No headlines"}</p>;
        return (
          <div className="ov-list">
            {visible.map((n, idx) => (
              <div key={`${n.url}-${idx}`} className="ov-news">
                <strong>{n.title}</strong>
                <span>{n.source}{n.publishedAt ? ` · ${formatRelativeTime(n.publishedAt)}` : ""}</span>
              </div>
            ))}
          </div>
        );
      }

      default:
        return null;
    }
  };

  const isRibbon = config.module === "ribbon";

  return (
    <article
      className={`ov-shell ov-shell--${mode} ov-surface--${config.surfaceMode}${config.legibilityShadow ? " has-shadow" : ""}${isRibbon ? " is-ribbon" : ""}`}
      data-ov-skin={config.skin}
      style={rootStyle}
      aria-label={`PRICEB.TC ${meta.label} overlay`}
    >
      {!isRibbon && config.showHeader && (
        <header className="ov-head">
          <div className="ov-head__left">
            <span className="ov-code">{meta.code}</span>
            <strong className="ov-title">{meta.label}</strong>
          </div>
          <div className="ov-head__right">
            {meta.supportsUnit && <span className="ov-unit">{config.unit.toUpperCase()}</span>}
            <span className="ov-brand" translate="no">PRICEB.TC</span>
          </div>
        </header>
      )}
      <div className="ov-body">{renderContent()}</div>
    </article>
  );
}
