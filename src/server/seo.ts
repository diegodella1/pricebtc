import type { PricePayload } from "../shared/contracts.js";
import type { TerminalSnapshot } from "../shared/terminal-contracts.js";

export function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function formatMoney(value: number, currency: string, minDigits = 0, maxDigits = 2): string {
  if (!Number.isFinite(value)) return "—";
  try {
    return value.toLocaleString("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
    });
  } catch {
    return `${value.toLocaleString("en-US", { minimumFractionDigits: minDigits, maximumFractionDigits: maxDigits })} ${currency}`;
  }
}

export function injectOgMeta(
  html: string,
  price: PricePayload | null,
  currency: string = "USD",
  mode: "spot" | "terminal" = "spot",
): string {
  if (!price) return html;

  const priceNum = Number(price.price);
  const priceFormatted = formatMoney(priceNum, currency, 0, 2);
  const change24h = price.change24h >= 0 ? `+${price.change24h.toFixed(2)}%` : `${price.change24h.toFixed(2)}%`;

  if (mode === "terminal") {
    const title = `BTC ${priceFormatted} (${change24h}) — Free Bitcoin Bloomberg Terminal | PRICEB.TC`;
    return html
      .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`)
      .replace(/<meta property="og:title" content="[^"]*"/, () => `<meta property="og:title" content="${escapeHtml(title)}"`)
      .replace(/<meta name="twitter:title" content="[^"]*"/, () => `<meta name="twitter:title" content="${escapeHtml(title)}"`);
  }

  const venueName = price.method === "vwap" && !price.degraded ? "Coinbase + Binance Index" : "Coinbase";
  const title = `Bitcoin ${priceFormatted} ${change24h} (24h) | PRICEB.TC`;
  const description = `Bitcoin (BTC) is trading at ${priceFormatted} on ${venueName}, ${change24h} in the last 24 hours. Live market data updated ${price.status === "live" ? "now" : "recently"}.`;

  const priceDollars = Number.isFinite(priceNum) ? Math.floor(priceNum) : 0;
  const parsedTime = new Date(price.marketTimestamp).getTime();
  const timestampBucket = Number.isFinite(parsedTime) ? Math.floor(parsedTime / 1000 / 60) * 60 : 0;
  const ogImageUrl = `https://priceb.tc/og-image.png?currency=${encodeURIComponent(currency)}&p=${priceDollars}&t=${timestampBucket}`;

  return html
    .replace(/<meta property="og:title" content="[^"]*"/, () => `<meta property="og:title" content="${escapeHtml(title)}"`)
    .replace(/<meta property="og:description" content="[^"]*"/, () => `<meta property="og:description" content="${escapeHtml(description)}"`)
    .replace(/<meta property="og:image" content="[^"]*"/, () => `<meta property="og:image" content="${ogImageUrl}"`)
    .replace(/<meta name="twitter:title" content="[^"]*"/, () => `<meta name="twitter:title" content="${escapeHtml(title)}"`)
    .replace(/<meta name="twitter:description" content="[^"]*"/, () => `<meta name="twitter:description" content="${escapeHtml(description)}"`)
    .replace(/<meta name="twitter:image" content="[^"]*"/, () => `<meta name="twitter:image" content="${ogImageUrl}"`)
    .replace(/<title>[^<]*<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
}

/** A timestamped observation shared by visitors and crawlers, never a build-time quote. */
export function renderPriceSnapshot(price: PricePayload | null): string {
  if (!price) return '<p role="status">Price unavailable. Waiting for market data.</p>';
  const currency = price.currency || "USD";
  const formatted = escapeHtml(formatMoney(Number(price.price), currency, 2, 2));
  const serialized = escapeHtml(JSON.stringify(price));
  const priceUsdNum = Number(price.priceUsd);
  const sats =
    Number.isFinite(priceUsdNum) && priceUsdNum > 0
      ? Math.round(100_000_000 / priceUsdNum).toLocaleString("en-US")
      : "—";
  const timestamp = escapeHtml(price.marketTimestamp);
  const status = price.status === "live" ? "Live" : "Stale";

  // Format relative time for SSR
  const now = Date.now();
  const priceTime = new Date(price.marketTimestamp).getTime();
  const seconds = Number.isFinite(priceTime) ? Math.floor((now - priceTime) / 1000) : 0;
  let relativeTime = "just now";
  if (seconds >= 60) {
    const minutes = Math.floor(seconds / 60);
    if (minutes >= 60) {
      const hours = Math.floor(minutes / 60);
      relativeTime = hours >= 24 ? `${Math.floor(hours / 24)}d ago` : `${hours}h ago`;
    } else {
      relativeTime = `${minutes}m ago`;
    }
  } else if (seconds > 0) {
    relativeTime = `${seconds}s ago`;
  }

  // Format KPIs using the active display currency
  const high = price.high24h ? escapeHtml(formatMoney(Number(price.high24h), currency, 0, 2)) : "—";
  const low = price.low24h ? escapeHtml(formatMoney(Number(price.low24h), currency, 0, 2)) : "—";
  const volume = price.volume24h ? `${Number(price.volume24h).toLocaleString("en-US", { maximumFractionDigits: 0 })} BTC` : "—";
  const safeCurrency = escapeHtml(currency);

  return `<div class="quote-label"><span>BTC / ${safeCurrency}</span><span>Coinbase Exchange</span></div><p class="hero__price">${formatted}</p><div class="quote-context"><span>${price.change24h.toFixed(2)}% <small>24h</small></span><span>1 USD = <strong>${sats}</strong> sats</span></div><label class="currency-field" for="home-currency"><span class="currency-field__label">Display currency</span><span class="currency-field__control"><select id="home-currency" disabled><option>${safeCurrency}</option></select><span aria-hidden="true">⌄</span></span></label><div class="kpi-strip"><div class="kpi-item"><span class="kpi-label">High 24h</span><strong class="kpi-value">${high}</strong></div><div class="kpi-item"><span class="kpi-label">Low 24h</span><strong class="kpi-value">${low}</strong></div><div class="kpi-item"><span class="kpi-label">Volume 24h</span><strong class="kpi-value">${volume}</strong></div></div><p class="market-source"><span class="feed-state${price.status === "live" ? " is-live" : ""}"><i aria-hidden="true"></i>${status}</span> · Updated <span title="${timestamp}">${relativeTime}</span> · Coinbase BTC-USD</p><template id="initial-price" data-price="${serialized}"></template>`;
}

export function renderTerminalSnapshot(
  price: PricePayload | null,
  snap: TerminalSnapshot | null,
): string {
  const parts: string[] = [];
  if (price) {
    const usd = formatMoney(Number(price.priceUsd), "USD", 2, 2);
    const chg = `${price.change24h >= 0 ? "+" : ""}${price.change24h.toFixed(2)}%`;
    parts.push(`<li><strong>BTC/USD:</strong> ${escapeHtml(usd)} (${escapeHtml(chg)} 24h) · Updated ${escapeHtml(price.marketTimestamp)}</li>`);
  }
  if (snap?.btcInGoldOz != null) {
    parts.push(`<li><strong>1 BTC in Gold (XAU):</strong> ${escapeHtml(String(snap.btcInGoldOz))} oz</li>`);
  }
  if (snap?.treasuries) {
    parts.push(
      `<li><strong>Public Corporate BTC Treasuries:</strong> ${escapeHtml(snap.treasuries.totalHoldingsBtc.toLocaleString("en-US"))} BTC (${escapeHtml(String(snap.treasuries.percentOfSupply))}% of 21M cap)</li>`,
    );
  }
  if (snap?.predictions?.markets?.length) {
    const topPm = snap.predictions.markets
      .slice(0, 3)
      .map((m) => `${escapeHtml(m.question)} (YES ${escapeHtml(String(m.yesPercent))}%)`)
      .join(" · ");
    parts.push(`<li><strong>Polymarket Top Odds:</strong> ${topPm}</li>`);
  }
  if (snap?.geopolitics?.chokepoints?.length) {
    const alerts = snap.geopolitics.chokepoints.filter((c) => c.status !== "normal");
    const geoSummary = alerts.length
      ? alerts.map((c) => `${escapeHtml(c.name)}: ${escapeHtml(c.status.toUpperCase())}`).join(" · ")
      : `All ${snap.geopolitics.chokepoints.length} monitored maritime chokepoints clear`;
    parts.push(`<li><strong>Global Maritime Chokepoints:</strong> ${geoSummary}</li>`);
  }
  if (snap?.security?.alerts?.length) {
    parts.push(
      `<li><strong>Cyber, AI &amp; Crypto Security:</strong> ${snap.security.counts.critical} critical · ${snap.security.counts.aiThreat} AI · ${snap.security.counts.cryptoHack} crypto hacks</li>`,
    );
  }
  if (snap?.calendars?.earnings?.length) {
    const earnList = snap.calendars.earnings
      .slice(0, 4)
      .map((e) => `${escapeHtml(e.symbol)} (${escapeHtml(e.date)} ${escapeHtml(e.time)})`)
      .join(", ");
    parts.push(`<li><strong>Upcoming Nasdaq Earnings:</strong> ${earnList}</li>`);
  }
  if (!parts.length) return "";
  return `<section aria-label="Live Terminal Snapshot"><h2>Live Market &amp; Terminal Snapshot</h2><ul>${parts.join("")}</ul></section>`;
}

export function renderPriceMarkdown(price: PricePayload | null): string {
  if (!price) return "# Bitcoin Price Now\n\nBitcoin (BTC), USD observation unavailable.\nStatus: unavailable\n\nAPI: https://priceb.tc/api/price?currency=USD\nProvider: PRICEB.TC — https://priceb.tc/\n";
  return `# Bitcoin Price Now

Bitcoin (BTC): ${price.price} USD

Market: BTC-USD
Source: Coinbase Exchange
Market timestamp: ${price.marketTimestamp}
Received at: ${price.receivedAt}
Status: ${price.status}
24h change: ${price.change24h}%

This is one exchange observation, not a single global Bitcoin price. Check the market timestamp before quoting it.

API: https://priceb.tc/api/price?currency=USD
Documentation: https://priceb.tc/api
Provider: PRICEB.TC
https://priceb.tc/
`;
}
