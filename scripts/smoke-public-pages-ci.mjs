// Exercise the deployment browser contract against the built frontend and real
// HTTP routes, using local market fixtures instead of external exchange services.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { buildApp } from "../src/server/app.ts";
import { PlausibleService } from "../src/server/services/plausible.ts";
import { verifyPublicPages } from "./smoke-public-pages.mjs";

process.env.PRICEBTC_FRONTEND_DIR = resolve(process.argv[2] ?? "dist/client");
const directory = await mkdtemp(join(tmpdir(), "pricebtc-browser-ci-"));
const timestamp = () => new Date().toISOString();
const terminalFixture = {
  getSnapshot: async () => ({
    updatedAt: timestamp(),
    btcMarketCapUsd: 1_800_000_000_000,
    btcInGoldOz: 34.5,
    network: {
      blockHeight: 890_000,
      fees: { fastest: 8, halfHour: 6, hour: 4, economy: 2, fastestUsd: 1.01 },
      difficulty: { progressPercent: 45.2, difficultyChange: 1.4, remainingBlocks: 1100 },
      hashrateEh: 760.5,
      supply: { circulating: 19_843_750, max: 21_000_000, percentMined: 94.49, nextHalvingBlock: 1_050_000, blocksToHalving: 160_000, estHalvingDays: 1111 },
      source: "mempool.space",
      updatedAt: timestamp(),
    },
    derivatives: null,
    sentiment: { value: 62, label: "Greed", source: "alternative.me", updatedAt: timestamp() },
    markets: [
      { symbol: "^GSPC", displaySymbol: "SPX", name: "S&P 500", category: "index", sector: "Indices", price: 6000, changePercent: 0.4, currency: "USD", delayed: true },
      { symbol: "GC=F", displaySymbol: "XAU", name: "Gold Futures", category: "commodity", subCategory: "metal", sector: "Metals", price: 2650, changePercent: 0.2, currency: "USD", unit: "/oz", delayed: true },
      { symbol: "ZW=F", displaySymbol: "WHEAT", name: "Wheat (CBOT)", category: "commodity", subCategory: "agriculture", sector: "Agri", price: 540, changePercent: -0.3, currency: "USX", unit: "¢/bu", delayed: true },
      { symbol: "EURUSD=X", displaySymbol: "EUR/USD", name: "Euro / US Dollar", category: "forex", subCategory: "major", sector: "Forex", price: 1.0842, changePercent: 0.15, currency: "FX", delayed: true },
      { symbol: "NVDA", displaySymbol: "NVDA", name: "NVIDIA", category: "stock", subCategory: "tech", sector: "Tech", price: 145.5, changePercent: 3.2, currency: "USD", delayed: true },
      { symbol: "MSTR", displaySymbol: "MSTR", name: "Strategy", category: "stock", subCategory: "crypto", sector: "Crypto", price: 380, changePercent: 4.5, currency: "USD", delayed: true },
    ],
    gdp: [{ code: "USA", country: "United States", gdpUsd: 29_000_000_000_000, year: "2024" }],
    countries: [{ code: "USA", iso2: "US", country: "United States", region: "North America", gdpUsd: 29_000_000_000_000, gdpYear: "2024", inflationPercent: 2.9, inflationYear: "2024", gdpGrowthPercent: 2.8, growthYear: "2024" }],
    geopolitics: {
      chokepoints: [{ id: "hormuz", name: "Strait of Hormuz", region: "Persian Gulf", shareLabel: "~20% global oil & LNG", keyGoods: "Crude oil, LNG", status: "normal", headlineCount: 0, latestHeadline: null }],
      headlines: [],
      updatedAt: timestamp(),
    },
    security: {
      alerts: [{ id: "cisa-cve-2026-0001", title: "CVE-2026-0001 — Sample Actively Exploited Flaw", url: "https://nvd.nist.gov/vuln/detail/CVE-2026-0001", source: "CISA KEV", category: "zero-day", severity: "critical", cveId: "CVE-2026-0001", publishedAt: timestamp() }],
      counts: { critical: 1, aiThreat: 0, cryptoHack: 0, zeroDay: 1 },
      updatedAt: timestamp(),
    },
    predictions: {
      markets: [{ id: "pm-1", question: "Will Bitcoin reach $150k this year?", url: "https://polymarket.com/event/btc-150k", yesPercent: 42.5, volume24hUsd: 1_250_000, liquidityUsd: 450_000, category: "crypto", endDate: null }],
      source: "polymarket",
      updatedAt: timestamp(),
    },
    treasuries: {
      totalHoldingsBtc: 550_000,
      totalValueUsd: 49_500_000_000,
      percentOfSupply: 2.62,
      companies: [{ name: "Strategy", symbol: "MSTR", country: "US", totalHoldingsBtc: 450_000, entryValueUsd: 28_000_000_000, currentValueUsd: 40_500_000_000, percentOfSupply: 2.143 }],
      source: "coingecko",
      updatedAt: timestamp(),
    },
    calendars: {
      earnings: [{ symbol: "NVDA", name: "NVIDIA Corp", date: "2026-12-28", time: "AMC", epsForecast: "$0.89", marketCap: "$3.4T", fiscalQuarter: "Q4" }],
      ipos: [{ symbol: "ACME", name: "Acme AI Inc.", exchange: "NASDAQ", priceRange: "$18-$20", shares: "10M", expectedDate: "12/30/2026", status: "upcoming" }],
      source: "nasdaq",
      updatedAt: timestamp(),
    },
    news: [{ title: "Benzinga: Bitcoin & Tech Stocks Rally Into Year-End", url: "https://www.benzinga.com", source: "Benzinga", publishedAt: timestamp() }],
    digitalCredit: [
      { symbol: "STRF", name: "Strategy 10% Perpetual Strife", issuer: "Strategy", kind: "preferred", parValueUsd: 100, statedCouponPercent: 10, dividendFreq: "Quarterly", price: 96.5, changePercent: 0.8, effectiveYieldPercent: 10.36, parSpreadPercent: -3.5 },
      { symbol: "STRK", name: "Strategy 8% Perpetual Strike", issuer: "Strategy", kind: "convertible", parValueUsd: 100, statedCouponPercent: 8, dividendFreq: "Quarterly", price: 92.0, changePercent: 1.2, effectiveYieldPercent: 8.7, parSpreadPercent: -8.0 },
    ],
    secFilings: {
      filings: [{ id: "MSTR-1", ticker: "MSTR", company: "Strategy Inc.", group: "btc-treasury", form: "8-K", filingDate: "2026-12-29", reportDate: "2026-12-29", description: "Current Report (Bitcoin Treasury Update)", url: "https://www.sec.gov/Archives/edgar/data/1050446/sample.htm" }],
      source: "sec-edgar",
      updatedAt: timestamp(),
    },
    usMacro: {
      indicators: [
        { id: "FEDFUNDS", label: "Fed Funds Effective Rate", shortLabel: "FED FUNDS", value: 4.33, previousValue: 4.58, delta: -0.25, unit: "%", observationDate: "2026-12-01", note: "FOMC Policy" },
        { id: "T10Y2Y", label: "10Y-2Y Yield Curve", shortLabel: "10Y-2Y", value: 32, previousValue: 28, delta: 4, unit: "bps", observationDate: "2026-12-29", note: "NORMAL" },
      ],
      nextFomc: [{ date: "2027-01-27", label: "FOMC Rate Decision", type: "FOMC" }],
      source: "fred",
      updatedAt: timestamp(),
    },
    optionsVenues: {
      venues: [
        { venue: "Coinbase", pair: "BTC-USD", price: 90015, bid: 90010, ask: 90020, deltaVsIndexUsd: 15, deltaVsIndexBps: 1.7 },
        { venue: "Kraken", pair: "XBT/USD", price: 89995, bid: 89990, ask: 90000, deltaVsIndexUsd: -5, deltaVsIndexBps: -0.6 },
      ],
      maxSpreadUsd: 20,
      maxSpreadBps: 2.2,
      options: { totalOiBtc: 215000, totalOiUsd: 19_350_000_000, callsOiBtc: 140000, putsOiBtc: 75000, putCallRatio: 0.54, avgMarkIvPercent: 56.2, volume24hBtc: 18500, topExpiry: "26MAR27", maxPainUsd: 92000, source: "deribit" },
      updatedAt: timestamp(),
    },
  }),
  getSymbolChart: async (symbol, range) => ({
    symbol,
    name: symbol,
    currency: "USD",
    exchange: "NASDAQ",
    price: 145.5,
    previousClose: 141.0,
    changePercent: 3.19,
    dayHigh: 146.2,
    dayLow: 140.5,
    fiftyTwoWeekHigh: 155,
    fiftyTwoWeekLow: 80,
    volume: 42_000_000,
    range,
    points: [
      { timestamp: new Date(Date.now() - 86_400_000).toISOString(), price: 141, open: 140, high: 142, low: 139.5, close: 141, volume: 35_000_000 },
      { timestamp: timestamp(), price: 145.5, open: 141.5, high: 146.2, low: 141, close: 145.5, volume: 42_000_000 },
    ],
    updatedAt: timestamp(),
  }),
  getFlow: async () => ({
    updatedAt: timestamp(),
    source: "coinbase",
    coinbasePremiumUsd: 12.5,
    coinbasePremiumPercent: 0.0139,
    orderBook: {
      bids: [{ price: 89995, size: 1.2, total: 1.2 }],
      asks: [{ price: 90005, size: 0.8, total: 0.8 }],
      bidTotalBtc: 1.2,
      askTotalBtc: 0.8,
      bidRatioPercent: 60,
      spreadUsd: 10,
    },
    trades: [],
  }),
};

const app = buildApp({
  market: {
    getState: () => "live",
    getSnapshot: () => ({ priceUsd: "90000", change24h: 1, high24h: "91000", low24h: "89000", volume24h: "100", sequence: 1, marketTimestamp: timestamp(), receivedAt: timestamp() }),
  },
  fx: {
    supportsCurrency: () => true, convertUsd: price => price,
    getCurrencies: () => ["USD", "ARS", "EUR"].map(code => ({ code, name: code, symbol: code })),
    getStatus: () => ({ state: "live", updatedAt: timestamp() }),
  },
  history: { getHistory: async range => ({ range, source: "coinbase", cachedAt: timestamp(), high24h: "91000", low24h: "89000", volume24h: "100", points: [
    { timestamp: new Date(Date.now() - 300_000).toISOString(), price: "89000", volume: "10" },
    { timestamp: timestamp(), price: "90000", volume: "20" },
  ] }) },
  streams: { getClientCount: () => 0, open: (_request, reply) => reply.code(503).send({ code: "CI_STREAM_DISABLED" }) },
  terminal: terminalFixture,
  plausible: new PlausibleService(), dataDir: directory, logger: false,
});

try {
  const base = await app.listen({ host: "127.0.0.1", port: 0 });
  await verifyPublicPages(base, { offline: true });
} finally {
  await app.close();
  await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
