import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { MarketSnapshot, VenueSource } from "../../shared/contracts.js";
import {
  TERMINAL_TV_CHANNELS,
  type BtcOptionsSummary,
  type BtcTreasuryCompany,
  type DigitalCreditInstrument,
  type EarningsCalendarItem,
  type FomcEventItem,
  type IpoCalendarItem,
  type OrderBookLevel,
  type PredictionCategory,
  type PredictionMarketItem,
  type SecFilingItem,
  type SecurityCategory,
  type SecuritySeverity,
  type TapeTrade,
  type TerminalCalendarsData,
  type TerminalChartPoint,
  type TerminalChartRange,
  type TerminalCountryMacro,
  type TerminalDerivativesData,
  type TerminalFlowSnapshot,
  type TerminalGdpEntry,
  type TerminalGeopoliticsData,
  type TerminalMarketQuote,
  type TerminalNetworkData,
  type TerminalNewsItem,
  type TerminalOptionsVenuesData,
  type TerminalPredictionsData,
  type TerminalSecFilingsData,
  type TerminalSecurityAlert,
  type TerminalSecurityData,
  type TerminalSentimentData,
  type TerminalSnapshot,
  type TerminalSymbolChart,
  type TerminalTreasuriesData,
  type TerminalTvStream,
  type TerminalUsMacroData,
  type TradeChokepointStatus,
  type UsMacroIndicator,
  type VenueSpotQuote,
} from "../../shared/terminal-contracts.js";

type Fetcher = typeof fetch;

interface MarketSnapshotReader {
  getSnapshot(): (MarketSnapshot & { sources?: VenueSource[] }) | null;
}

interface TerminalServiceOptions {
  dataDir?: string;
  fetcher?: Fetcher;
  now?: () => number;
  getBtcSnapshot?: () => (MarketSnapshot & { sources?: VenueSource[] }) | null;
}

const SYMBOL_SPECS: Array<{
  symbol: string;
  displaySymbol: string;
  name: string;
  category: TerminalMarketQuote["category"];
  subCategory?: TerminalMarketQuote["subCategory"];
  sector?: string;
  currency: string;
  unit?: string;
}> = [
  // Global Indices
  { symbol: "^GSPC", displaySymbol: "SPX", name: "S&P 500", category: "index", sector: "Indices", currency: "USD" },
  { symbol: "^NDX", displaySymbol: "NDX", name: "Nasdaq 100", category: "index", sector: "Indices", currency: "USD" },
  { symbol: "^DJI", displaySymbol: "DJI", name: "Dow Jones", category: "index", sector: "Indices", currency: "USD" },
  { symbol: "^VIX", displaySymbol: "VIX", name: "CBOE Volatility", category: "index", sector: "Indices", currency: "PTS" },
  { symbol: "DX-Y.NYB", displaySymbol: "DXY", name: "US Dollar Index", category: "index", sector: "Indices", currency: "PTS" },
  // Global Commodities Futures — Metals
  { symbol: "GC=F", displaySymbol: "XAU", name: "Gold Futures", category: "commodity", subCategory: "metal", sector: "Metals", currency: "USD", unit: "/oz" },
  { symbol: "SI=F", displaySymbol: "XAG", name: "Silver Futures", category: "commodity", subCategory: "metal", sector: "Metals", currency: "USD", unit: "/oz" },
  { symbol: "HG=F", displaySymbol: "COPPER", name: "Copper Futures", category: "commodity", subCategory: "metal", sector: "Metals", currency: "USD", unit: "/lb" },
  { symbol: "PL=F", displaySymbol: "PLAT", name: "Platinum Futures", category: "commodity", subCategory: "metal", sector: "Metals", currency: "USD", unit: "/oz" },
  { symbol: "PA=F", displaySymbol: "PALL", name: "Palladium Futures", category: "commodity", subCategory: "metal", sector: "Metals", currency: "USD", unit: "/oz" },
  // Global Commodities Futures — Energy
  { symbol: "CL=F", displaySymbol: "WTI", name: "Crude Oil WTI", category: "commodity", subCategory: "energy", sector: "Energy", currency: "USD", unit: "/bbl" },
  { symbol: "BZ=F", displaySymbol: "BRENT", name: "Brent Crude", category: "commodity", subCategory: "energy", sector: "Energy", currency: "USD", unit: "/bbl" },
  { symbol: "NG=F", displaySymbol: "NATGAS", name: "Natural Gas", category: "commodity", subCategory: "energy", sector: "Energy", currency: "USD", unit: "/MMBtu" },
  { symbol: "RB=F", displaySymbol: "RBOB", name: "RBOB Gasoline", category: "commodity", subCategory: "energy", sector: "Energy", currency: "USD", unit: "/gal" },
  // Global Commodities Futures — Grains & Softs
  { symbol: "ZW=F", displaySymbol: "WHEAT", name: "Wheat (CBOT)", category: "commodity", subCategory: "agriculture", sector: "Agri", currency: "USX", unit: "¢/bu" },
  { symbol: "ZC=F", displaySymbol: "CORN", name: "Corn (CBOT)", category: "commodity", subCategory: "agriculture", sector: "Agri", currency: "USX", unit: "¢/bu" },
  { symbol: "ZS=F", displaySymbol: "SOY", name: "Soybeans", category: "commodity", subCategory: "agriculture", sector: "Agri", currency: "USX", unit: "¢/bu" },
  { symbol: "KC=F", displaySymbol: "COFFEE", name: "Coffee Arabica", category: "commodity", subCategory: "agriculture", sector: "Agri", currency: "USX", unit: "¢/lb" },
  { symbol: "SB=F", displaySymbol: "SUGAR", name: "Sugar #11", category: "commodity", subCategory: "agriculture", sector: "Agri", currency: "USX", unit: "¢/lb" },
  { symbol: "CC=F", displaySymbol: "COCOA", name: "Cocoa Futures", category: "commodity", subCategory: "agriculture", sector: "Agri", currency: "USD", unit: "/mt" },
  // Forex Pairs (Majors, Crosses & LatAm)
  { symbol: "EURUSD=X", displaySymbol: "EUR/USD", name: "Euro / US Dollar", category: "forex", subCategory: "major", sector: "Forex", currency: "FX" },
  { symbol: "GBPUSD=X", displaySymbol: "GBP/USD", name: "British Pound / USD", category: "forex", subCategory: "major", sector: "Forex", currency: "FX" },
  { symbol: "USDJPY=X", displaySymbol: "USD/JPY", name: "US Dollar / Yen", category: "forex", subCategory: "major", sector: "Forex", currency: "FX" },
  { symbol: "USDCHF=X", displaySymbol: "USD/CHF", name: "US Dollar / Franc", category: "forex", subCategory: "major", sector: "Forex", currency: "FX" },
  { symbol: "AUDUSD=X", displaySymbol: "AUD/USD", name: "Australian Dollar / USD", category: "forex", subCategory: "major", sector: "Forex", currency: "FX" },
  { symbol: "USDCAD=X", displaySymbol: "USD/CAD", name: "US Dollar / CAD", category: "forex", subCategory: "major", sector: "Forex", currency: "FX" },
  { symbol: "NZDUSD=X", displaySymbol: "NZD/USD", name: "New Zealand Dollar / USD", category: "forex", subCategory: "major", sector: "Forex", currency: "FX" },
  { symbol: "USDCNY=X", displaySymbol: "USD/CNY", name: "US Dollar / Yuan", category: "forex", subCategory: "major", sector: "Forex", currency: "FX" },
  { symbol: "EURGBP=X", displaySymbol: "EUR/GBP", name: "Euro / British Pound", category: "forex", subCategory: "cross", sector: "Forex", currency: "FX" },
  { symbol: "EURJPY=X", displaySymbol: "EUR/JPY", name: "Euro / Japanese Yen", category: "forex", subCategory: "cross", sector: "Forex", currency: "FX" },
  { symbol: "GBPJPY=X", displaySymbol: "GBP/JPY", name: "British Pound / Yen", category: "forex", subCategory: "cross", sector: "Forex", currency: "FX" },
  { symbol: "EURCHF=X", displaySymbol: "EUR/CHF", name: "Euro / Swiss Franc", category: "forex", subCategory: "cross", sector: "Forex", currency: "FX" },
  { symbol: "AUDJPY=X", displaySymbol: "AUD/JPY", name: "Australian Dollar / Yen", category: "forex", subCategory: "cross", sector: "Forex", currency: "FX" },
  { symbol: "USDBRL=X", displaySymbol: "USD/BRL", name: "US Dollar / Real", category: "forex", subCategory: "latam", sector: "Forex", currency: "FX" },
  { symbol: "USDMXN=X", displaySymbol: "USD/MXN", name: "US Dollar / Peso MX", category: "forex", subCategory: "latam", sector: "Forex", currency: "FX" },
  { symbol: "USDARS=X", displaySymbol: "USD/ARS", name: "US Dollar / Peso AR", category: "forex", subCategory: "latam", sector: "Forex", currency: "FX" },
  { symbol: "USDCLP=X", displaySymbol: "USD/CLP", name: "US Dollar / Peso CL", category: "forex", subCategory: "latam", sector: "Forex", currency: "FX" },
  { symbol: "USDCOP=X", displaySymbol: "USD/COP", name: "US Dollar / Peso CO", category: "forex", subCategory: "latam", sector: "Forex", currency: "FX" },
  // US Spot Bitcoin ETFs
  { symbol: "IBIT", displaySymbol: "IBIT", name: "iShares BTC ETF (BlackRock)", category: "stock", subCategory: "etf", sector: "BTC ETF", currency: "USD" },
  { symbol: "FBTC", displaySymbol: "FBTC", name: "Fidelity Wise Origin BTC", category: "stock", subCategory: "etf", sector: "BTC ETF", currency: "USD" },
  { symbol: "ARKB", displaySymbol: "ARKB", name: "ARK 21Shares BTC ETF", category: "stock", subCategory: "etf", sector: "BTC ETF", currency: "USD" },
  { symbol: "BITB", displaySymbol: "BITB", name: "Bitwise Bitcoin ETF", category: "stock", subCategory: "etf", sector: "BTC ETF", currency: "USD" },
  // Bitcoin Digital Credit & Preferreds (DC — BTC capital markets)
  { symbol: "STRK", displaySymbol: "STRK", name: "Strategy 8% Conv Pref", category: "stock", subCategory: "credit", sector: "Digital Credit", currency: "USD" },
  { symbol: "STRF", displaySymbol: "STRF", name: "Strategy 10% Senior Pref", category: "stock", subCategory: "credit", sector: "Digital Credit", currency: "USD" },
  { symbol: "STRD", displaySymbol: "STRD", name: "Strategy 10% Stride Pref", category: "stock", subCategory: "credit", sector: "Digital Credit", currency: "USD" },
  { symbol: "STRC", displaySymbol: "STRC", name: "Strategy Variable Pref", category: "stock", subCategory: "credit", sector: "Digital Credit", currency: "USD" },
  { symbol: "SATA", displaySymbol: "SATA", name: "Strive BTC Digital Credit", category: "stock", subCategory: "credit", sector: "Digital Credit", currency: "USD" },
  // Crypto Equities & Bitcoin Proxies
  { symbol: "MSTR", displaySymbol: "MSTR", name: "Strategy", category: "stock", subCategory: "crypto", sector: "Crypto", currency: "USD" },
  { symbol: "COIN", displaySymbol: "COIN", name: "Coinbase", category: "stock", subCategory: "crypto", sector: "Crypto", currency: "USD" },
  { symbol: "MARA", displaySymbol: "MARA", name: "MARA Holdings", category: "stock", subCategory: "crypto", sector: "Crypto", currency: "USD" },
  { symbol: "RIOT", displaySymbol: "RIOT", name: "Riot Platforms", category: "stock", subCategory: "crypto", sector: "Crypto", currency: "USD" },
  { symbol: "SMLR", displaySymbol: "SMLR", name: "Semler Scientific", category: "stock", subCategory: "crypto", sector: "Crypto", currency: "USD" },
  { symbol: "HOOD", displaySymbol: "HOOD", name: "Robinhood", category: "stock", subCategory: "crypto", sector: "Crypto", currency: "USD" },
  // Big Tech & AI Stocks (Heatmap & Watchlist Universe)
  { symbol: "NVDA", displaySymbol: "NVDA", name: "NVIDIA", category: "stock", subCategory: "tech", sector: "Tech", currency: "USD" },
  { symbol: "AAPL", displaySymbol: "AAPL", name: "Apple", category: "stock", subCategory: "tech", sector: "Tech", currency: "USD" },
  { symbol: "MSFT", displaySymbol: "MSFT", name: "Microsoft", category: "stock", subCategory: "tech", sector: "Tech", currency: "USD" },
  { symbol: "AMZN", displaySymbol: "AMZN", name: "Amazon", category: "stock", subCategory: "tech", sector: "Tech", currency: "USD" },
  { symbol: "GOOGL", displaySymbol: "GOOGL", name: "Alphabet", category: "stock", subCategory: "tech", sector: "Tech", currency: "USD" },
  { symbol: "META", displaySymbol: "META", name: "Meta Platforms", category: "stock", subCategory: "tech", sector: "Tech", currency: "USD" },
  { symbol: "TSLA", displaySymbol: "TSLA", name: "Tesla", category: "stock", subCategory: "tech", sector: "Tech", currency: "USD" },
  { symbol: "AMD", displaySymbol: "AMD", name: "AMD", category: "stock", subCategory: "tech", sector: "Tech", currency: "USD" },
  { symbol: "PLTR", displaySymbol: "PLTR", name: "Palantir", category: "stock", subCategory: "tech", sector: "Tech", currency: "USD" },
  // Financials, Energy & Healthcare Leaders
  { symbol: "JPM", displaySymbol: "JPM", name: "JPMorgan Chase", category: "stock", subCategory: "finance", sector: "Finance", currency: "USD" },
  { symbol: "GS", displaySymbol: "GS", name: "Goldman Sachs", category: "stock", subCategory: "finance", sector: "Finance", currency: "USD" },
  { symbol: "V", displaySymbol: "V", name: "Visa", category: "stock", subCategory: "finance", sector: "Finance", currency: "USD" },
  { symbol: "XOM", displaySymbol: "XOM", name: "Exxon Mobil", category: "stock", subCategory: "energy", sector: "Energy", currency: "USD" },
  { symbol: "LLY", displaySymbol: "LLY", name: "Eli Lilly", category: "stock", subCategory: "health", sector: "Health", currency: "USD" },
  { symbol: "WMT", displaySymbol: "WMT", name: "Walmart", category: "stock", subCategory: "consumer", sector: "Consumer", currency: "USD" },
  // Treasury Rates
  { symbol: "^TNX", displaySymbol: "US10Y", name: "US 10Y Treasury", category: "rate", sector: "Rates", currency: "%", unit: "%" },
  { symbol: "^FVX", displaySymbol: "US5Y", name: "US 5Y Treasury", category: "rate", sector: "Rates", currency: "%", unit: "%" },
];

const MARKET_RSS_FEEDS = [
  { source: "Benzinga", url: "https://www.benzinga.com/feed", topic: "markets" as const },
  { source: "Motley Fool", url: "https://www.fool.com/feeds/index.aspx", topic: "markets" as const },
  { source: "MarketWatch", url: "https://feeds.content.dowjones.io/public/rss/mw_topstories", topic: "markets" as const },
  { source: "CNBC", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258", topic: "markets" as const },
  { source: "Yahoo Finance", url: "https://feeds.finance.yahoo.com/rss/2.0/headline?s=^GSPC,BTC-USD,NVDA&region=US&lang=en-US", topic: "markets" as const },
  { source: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/", topic: "markets" as const },
  { source: "Cointelegraph", url: "https://cointelegraph.com/rss", topic: "markets" as const },
];

const GEOPOLITICS_RSS_FEEDS = [
  { source: "gCaptain Maritime", url: "https://gcaptain.com/feed/", topic: "maritime" as const },
  { source: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml", topic: "geopolitics" as const },
  { source: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml", topic: "geopolitics" as const },
];

const SECURITY_RSS_FEEDS = [
  { source: "BleepingComputer", url: "https://www.bleepingcomputer.com/feed/" },
  { source: "The Hacker News", url: "https://feeds.feedburner.com/TheHackersNews" },
  { source: "Cointelegraph Hacks", url: "https://cointelegraph.com/rss/tag/hacks" },
  { source: "Rekt News", url: "https://rekt.news/rss/feed.xml" },
];

const AI_THREAT_PATTERN =
  /\b(ai\b|llm|chatgpt|claude|gemini|openai|anthropic|deepfake|prompt injection|model poisoning|agentic|copilot|ai-powered|voice cloning|mcp server|artificial intelligence)\b/i;
const CRYPTO_HACK_PATTERN =
  /\b(crypto|bitcoin|btc|eth|ethereum|defi|wallet|drain|drainer|bridge|exchange|ledger|trezor|seed phrase|smart contract|rekt|solana|usdt|usdc|protocol|stolen|launder|lazarus|north korea|rug pull|exploit)\b/i;
const ZERODAY_PATTERN =
  /\b(cve-\d{4}-\d+|zero-day|0-day|0day|rce|remote code execution|actively exploited|cisa|kev|patch tuesday|critical flaw|privilege escalation|unpatched)\b/i;
const CRITICAL_SIGNAL =
  /\b(zero-day|0-day|0day|actively exploited|rce|remote code execution|drained|million stolen|\$\d+m|critical|emergency patch|mass exploit|supply chain attack|backdoor|worm)\b/i;
const HIGH_SIGNAL =
  /\b(hack|hacked|breach|ransomware|malware|phishing|vulnerability|cve-\d{4}|exploit|flaw|leak|leaked|prompt injection|deepfake|trojan|infostealer|botnet|attack)\b/i;

export function classifySecurityItem(
  title: string,
  source: string,
): { category: SecurityCategory; severity: SecuritySeverity; cveId?: string } {
  const cveMatch = /\b(CVE-\d{4}-\d{4,7})\b/i.exec(title);
  const cveId = cveMatch?.[1]?.toUpperCase();

  let category: SecurityCategory = "breach";
  if (AI_THREAT_PATTERN.test(title)) {
    category = "ai-threat";
  } else if (source === "Rekt News" || source === "Cointelegraph Hacks" || CRYPTO_HACK_PATTERN.test(title)) {
    category = "crypto-hack";
  } else if (cveId || ZERODAY_PATTERN.test(title)) {
    category = "zero-day";
  }

  const severity: SecuritySeverity =
    source === "CISA KEV" || CRITICAL_SIGNAL.test(title)
      ? "critical"
      : HIGH_SIGNAL.test(title) || category === "ai-threat" || category === "crypto-hack"
        ? "high"
        : "info";

  return { category, severity, ...(cveId ? { cveId } : {}) };
}

const CHOKEPOINT_DEFS = [
  {
    id: "hormuz",
    name: "Strait of Hormuz",
    region: "Persian Gulf",
    shareLabel: "~20% global oil & LNG",
    keyGoods: "Crude oil, LNG, petrochemicals",
    pattern: /\b(hormuz|persian gulf|iran(?:ian)?\s+(?:navy|tanker|strait|blockade|seiz))\b/i,
  },
  {
    id: "red-sea",
    name: "Bab el-Mandeb / Red Sea",
    region: "Horn of Africa · Yemen",
    shareLabel: "~12% global seaborne trade",
    keyGoods: "Containers, oil, Asia–Europe freight",
    pattern: /\b(red sea|bab el-mandeb|bab al-mandab|houthi|gulf of aden|yemen.*ship)\b/i,
  },
  {
    id: "suez",
    name: "Suez Canal",
    region: "Egypt · Mediterranean",
    shareLabel: "~30% global container volume",
    keyGoods: "Containers, crude, refined fuels, grain",
    pattern: /\b(suez canal|suez\s+(?:transit|traffic|revenue|ship|block))\b/i,
  },
  {
    id: "panama",
    name: "Panama Canal",
    region: "Central America",
    shareLabel: "~5% global maritime trade",
    keyGoods: "US grains (corn/soy), LNG, containers",
    pattern: /\b(panama canal|gatun|panama\s+(?:transit|draft|drought|shipping))\b/i,
  },
  {
    id: "malacca",
    name: "Strait of Malacca",
    region: "SE Asia · Singapore",
    shareLabel: "~25% global traded goods",
    keyGoods: "Asia-bound oil, semiconductors, LNG",
    pattern: /\b(malacca|south china sea|taiwan strait|singapore strait)\b/i,
  },
  {
    id: "black-sea",
    name: "Black Sea / Bosporus",
    region: "Eastern Europe · Turkey",
    shareLabel: "Key global wheat & corn corridor",
    keyGoods: "Wheat, corn, sunflower oil, fertilizers",
    pattern: /\b(black sea|bosporus|bosphorus|odessa|odesa|grain corridor|ukraine.*port|danube.*grain)\b/i,
  },
] as const;

const DISRUPTION_SIGNAL =
  /\b(blockad|blocked|closed|closure|shut|suspend|halt|attack|strike|missile|drone|seiz|hijack|drought|restrict|divert|rerout|mined|sunk|fire|sanction|clash|warship)\b/i;

export function assessTradeChokepoints(headlines: TerminalNewsItem[]): TradeChokepointStatus[] {
  return CHOKEPOINT_DEFS.map((def) => {
    const matched = headlines.filter((item) => def.pattern.test(item.title));
    const hasDisruption = matched.some((item) => DISRUPTION_SIGNAL.test(item.title));
    const status: TradeChokepointStatus["status"] =
      matched.length === 0 ? "normal" : hasDisruption ? "disrupted" : "watch";
    return {
      id: def.id,
      name: def.name,
      region: def.region,
      shareLabel: def.shareLabel,
      keyGoods: def.keyGoods,
      status,
      headlineCount: matched.length,
      latestHeadline: matched[0] ?? null,
    };
  });
}

const SPORTS_NOISE_PATTERN =
  /\b(fc|afc|cf|sc|nba|nfl|nhl|mlb|ufc|f1|premier league|champions league|la liga|serie a|bundesliga|super bowl|world cup|playoffs|lakers|celtics|arsenal|chelsea|liverpool|manchester|aston villa|everton|leeds|hull city|barcelona|real madrid|win on 202\d)\b/i;

export function classifyPredictionTopic(question: string): PredictionCategory {
  if (/\b(bitcoin|btc|crypto|ethereum|eth|solana|sol|microstrategy|strategy|etf|stablecoin|memecoin|satoshi|coinbase|binance)\b/i.test(question)) {
    return "crypto";
  }
  if (/\b(fed|fomc|interest rate|rate cut|rate hike|bps|recession|inflation|cpi|gdp|tariff|s&p|nasdaq|dow jones|gold|oil|treasury|dollar|powell|unemployment|yield|default|stock|ipo|bankruptcy|economy|economic|ai compan)\b/i.test(question)) {
    return "macro";
  }
  if (/\b(war|ceasefire|iran|iranian|israel|ukraine|russia|china|taiwan|nato|trump|election|president|senate|congress|sanction|strait|hormuz|gaza|cuba|cuban|strike|invade|regime|mandeb|suez|military|nuclear)\b/i.test(question)) {
    return "geopolitics";
  }
  return "other";
}

export function parseNasdaqEarnings(payload: unknown, dateIso: string): EarningsCalendarItem[] {
  const rows = (payload as { data?: { rows?: Array<Record<string, unknown>> } } | null)?.data?.rows;
  if (!Array.isArray(rows)) return [];
  const items: EarningsCalendarItem[] = [];
  for (const row of rows) {
    const symbol = typeof row.symbol === "string" ? row.symbol.trim().toUpperCase() : "";
    const name = typeof row.name === "string" ? row.name.trim() : "";
    if (!symbol || !name) continue;
    const rawTime = typeof row.time === "string" ? row.time.toLowerCase() : "";
    const time = rawTime.includes("pre-market")
      ? "BMO"
      : rawTime.includes("after-hours")
        ? "AMC"
        : "TNS";
    items.push({
      symbol,
      name,
      date: dateIso,
      time,
      epsForecast: typeof row.epsForecast === "string" && row.epsForecast.trim() && row.epsForecast.trim() !== "N/A" ? row.epsForecast.trim() : null,
      marketCap: typeof row.marketCap === "string" && row.marketCap.trim() ? row.marketCap.trim() : null,
      fiscalQuarter: typeof row.fiscalQuarterEnding === "string" && row.fiscalQuarterEnding.trim() ? row.fiscalQuarterEnding.trim() : null,
    });
  }
  return items;
}

export function parseNasdaqIpos(payload: unknown): IpoCalendarItem[] {
  const data = (payload as {
    data?: {
      upcoming?: { upcomingTable?: { rows?: Array<Record<string, unknown>> } };
      priced?: { rows?: Array<Record<string, unknown>> };
      filed?: { rows?: Array<Record<string, unknown>> };
    };
  } | null)?.data;
  if (!data) return [];

  const buckets: Array<{ status: IpoCalendarItem["status"]; rows: Array<Record<string, unknown>> | undefined }> = [
    { status: "upcoming", rows: data.upcoming?.upcomingTable?.rows },
    { status: "priced", rows: data.priced?.rows },
    { status: "filed", rows: data.filed?.rows },
  ];
  const out: IpoCalendarItem[] = [];
  for (const bucket of buckets) {
    if (!Array.isArray(bucket.rows)) continue;
    for (const row of bucket.rows) {
      const symbol = typeof row.proposedTickerSymbol === "string" ? row.proposedTickerSymbol.trim().toUpperCase() : "";
      const name = typeof row.companyName === "string" ? row.companyName.trim() : "";
      if (!name) continue;
      const expectedDate =
        (typeof row.expectedPriceDate === "string" && row.expectedPriceDate.trim()) ||
        (typeof row.pricedDate === "string" && row.pricedDate.trim()) ||
        (typeof row.filedDate === "string" && row.filedDate.trim()) ||
        "TBA";
      out.push({
        symbol: symbol || "IPO",
        name,
        exchange: typeof row.proposedExchange === "string" && row.proposedExchange.trim() ? row.proposedExchange.trim() : "US",
        priceRange: typeof row.proposedSharePrice === "string" && row.proposedSharePrice.trim() ? row.proposedSharePrice.trim() : null,
        shares: typeof row.sharesOffered === "string" && row.sharesOffered.trim() ? row.sharesOffered.trim() : null,
        expectedDate,
        status: bucket.status,
      });
    }
  }
  return out.slice(0, 18);
}

const DIGITAL_CREDIT_SPECS: ReadonlyArray<{
  symbol: string;
  name: string;
  issuer: string;
  kind: DigitalCreditInstrument["kind"];
  parValueUsd: number | null;
  statedCouponPercent: number | null;
  dividendFreq: string | null;
}> = [
  { symbol: "STRK", name: "Strategy 8% Perpetual Strike", issuer: "Strategy", kind: "convertible", parValueUsd: 100, statedCouponPercent: 8.0, dividendFreq: "Quarterly" },
  { symbol: "STRF", name: "Strategy 10% Perpetual Strife", issuer: "Strategy", kind: "preferred", parValueUsd: 100, statedCouponPercent: 10.0, dividendFreq: "Quarterly" },
  { symbol: "STRD", name: "Strategy 10% Perpetual Stride", issuer: "Strategy", kind: "preferred", parValueUsd: 100, statedCouponPercent: 10.0, dividendFreq: "Quarterly" },
  { symbol: "STRC", name: "Strategy Variable Stretch Pref", issuer: "Strategy", kind: "preferred", parValueUsd: 100, statedCouponPercent: 9.0, dividendFreq: "Monthly" },
  { symbol: "SATA", name: "Strive Perpetual BTC Pref", issuer: "Strive", kind: "preferred", parValueUsd: 100, statedCouponPercent: 12.0, dividendFreq: "Monthly" },
  { symbol: "MSTR", name: "Strategy Common (BTC Treasury)", issuer: "Strategy", kind: "equity", parValueUsd: null, statedCouponPercent: null, dividendFreq: null },
  { symbol: "SMLR", name: "Semler Scientific (BTC Treasury)", issuer: "Semler", kind: "equity", parValueUsd: null, statedCouponPercent: null, dividendFreq: null },
  { symbol: "MARA", name: "MARA Holdings (BTC Miner/Treas)", issuer: "MARA", kind: "equity", parValueUsd: null, statedCouponPercent: null, dividendFreq: null },
  { symbol: "RIOT", name: "Riot Platforms (BTC Miner)", issuer: "Riot", kind: "equity", parValueUsd: null, statedCouponPercent: null, dividendFreq: null },
];

export function buildDigitalCreditInstruments(markets: TerminalMarketQuote[]): DigitalCreditInstrument[] {
  const bySymbol = new Map(markets.map((m) => [m.displaySymbol.toUpperCase(), m]));
  const items: DigitalCreditInstrument[] = [];
  for (const spec of DIGITAL_CREDIT_SPECS) {
    const q = bySymbol.get(spec.symbol);
    if (!q || !Number.isFinite(q.price) || q.price <= 0) continue;
    const effectiveYieldPercent =
      spec.parValueUsd != null && spec.statedCouponPercent != null
        ? Number((((spec.parValueUsd * spec.statedCouponPercent) / 100 / q.price) * 100).toFixed(2))
        : null;
    const parSpreadPercent =
      spec.parValueUsd != null
        ? Number((((q.price - spec.parValueUsd) / spec.parValueUsd) * 100).toFixed(2))
        : null;
    items.push({
      symbol: spec.symbol,
      name: spec.name,
      issuer: spec.issuer,
      kind: spec.kind,
      parValueUsd: spec.parValueUsd,
      statedCouponPercent: spec.statedCouponPercent,
      dividendFreq: spec.dividendFreq,
      price: q.price,
      changePercent: q.changePercent,
      effectiveYieldPercent,
      parSpreadPercent,
    });
  }
  return items;
}

export interface SecIssuerSpec {
  ticker: string;
  company: string;
  cik: string;
  group: SecFilingItem["group"];
}

const SEC_ISSUERS: ReadonlyArray<SecIssuerSpec> = [
  { ticker: "MSTR", company: "Strategy Inc.", cik: "0001050446", group: "btc-treasury" },
  { ticker: "COIN", company: "Coinbase Global", cik: "0001679788", group: "btc-treasury" },
  { ticker: "MARA", company: "MARA Holdings", cik: "0001507605", group: "btc-treasury" },
  { ticker: "RIOT", company: "Riot Platforms", cik: "0001167419", group: "btc-treasury" },
  { ticker: "SMLR", company: "Semler Scientific", cik: "0001554859", group: "btc-treasury" },
  { ticker: "IBIT", company: "iShares Bitcoin Trust", cik: "0001980994", group: "btc-treasury" },
  { ticker: "NVDA", company: "NVIDIA Corp", cik: "0001045810", group: "big-tech" },
  { ticker: "AAPL", company: "Apple Inc.", cik: "0000320193", group: "big-tech" },
  { ticker: "TSLA", company: "Tesla Inc.", cik: "0001318605", group: "big-tech" },
];

const SEC_ALLOWED_FORMS = new Set(["8-K", "8-K/A", "10-Q", "10-K", "S-3", "S-3ASR", "S-1", "424B5", "13F-HR", "SC 13G", "SC 13D"]);

export function parseSecSubmissions(payload: unknown, spec: SecIssuerSpec, limit = 4): SecFilingItem[] {
  const recent = (payload as {
    filings?: {
      recent?: {
        accessionNumber?: string[];
        filingDate?: string[];
        reportDate?: string[];
        form?: string[];
        primaryDocument?: string[];
        primaryDocDescription?: string[];
      };
    };
  } | null)?.filings?.recent;
  if (!recent || !Array.isArray(recent.form) || !Array.isArray(recent.accessionNumber)) return [];

  const cikNum = String(Number(spec.cik));
  const out: SecFilingItem[] = [];
  for (let i = 0; i < recent.form.length && out.length < limit; i += 1) {
    const form = String(recent.form[i] ?? "").trim().toUpperCase();
    if (!SEC_ALLOWED_FORMS.has(form)) continue;
    const acc = String(recent.accessionNumber[i] ?? "").trim();
    const filingDate = String(recent.filingDate?.[i] ?? "").trim();
    const primaryDoc = String(recent.primaryDocument?.[i] ?? "").trim();
    if (!acc || !filingDate || !primaryDoc) continue;
    const accNoDash = acc.replaceAll("-", "");
    const rawDesc = String(recent.primaryDocDescription?.[i] ?? "").trim();
    const description =
      rawDesc && rawDesc.toUpperCase() !== form
        ? rawDesc
        : form.startsWith("8-K")
          ? "Current Report (Material Event / Holdings)"
          : form === "10-Q"
            ? "Quarterly Financial Report"
            : form === "10-K"
              ? "Annual Financial Report"
              : form.startsWith("424B") || form.startsWith("S-3")
                ? "Capital Raise / Shelf Prospectus"
                : `${form} Filing`;
    out.push({
      id: `${spec.ticker}-${acc}`,
      ticker: spec.ticker,
      company: spec.company,
      group: spec.group,
      form,
      filingDate,
      reportDate: recent.reportDate?.[i] ? String(recent.reportDate[i]).trim() || null : null,
      description,
      url: `https://www.sec.gov/Archives/edgar/data/${cikNum}/${accNoDash}/${primaryDoc}`,
    });
  }
  return out;
}

export interface FredSeriesSpec {
  id: string;
  label: string;
  shortLabel: string;
  unit: UsMacroIndicator["unit"];
  mode: "latest" | "yoy" | "trillions-yoy" | "bps";
  note?: string;
}

const FRED_SERIES: ReadonlyArray<FredSeriesSpec> = [
  { id: "FEDFUNDS", label: "Fed Funds Effective Rate", shortLabel: "FED FUNDS", unit: "%", mode: "latest", note: "FOMC Policy" },
  { id: "CPIAUCSL", label: "US CPI Inflation (YoY)", shortLabel: "US CPI YoY", unit: "%", mode: "yoy", note: "Headline CPI" },
  { id: "M2SL", label: "US M2 Money Supply", shortLabel: "US M2", unit: "$T", mode: "trillions-yoy", note: "Liquidity" },
  { id: "T10Y2Y", label: "10Y–2Y Yield Curve", shortLabel: "10Y–2Y", unit: "bps", mode: "bps", note: "Curve Spread" },
  { id: "UNRATE", label: "US Unemployment Rate", shortLabel: "UNEMP", unit: "%", mode: "latest", note: "Labor" },
  { id: "DGS2", label: "US 2-Year Treasury", shortLabel: "US 2Y", unit: "%", mode: "latest", note: "Short Rate" },
];

export function parseFredCsvSeries(csv: string, spec: FredSeriesSpec): UsMacroIndicator | null {
  const rows: Array<{ date: string; value: number }> = [];
  for (const line of csv.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("DATE") || trimmed.startsWith("observation_date")) continue;
    const [date, rawVal] = trimmed.split(",");
    if (!date || !rawVal || rawVal === ".") continue;
    const val = Number(rawVal);
    if (!Number.isFinite(val)) continue;
    rows.push({ date: date.trim(), value: val });
  }
  if (rows.length === 0) return null;
  const last = rows[rows.length - 1]!;
  const prev = rows.length >= 2 ? rows[rows.length - 2]! : null;

  if (spec.mode === "yoy") {
    const yearAgo = rows.length >= 13 ? rows[rows.length - 13]! : null;
    if (!yearAgo || yearAgo.value <= 0) return null;
    const yoy = Number((((last.value - yearAgo.value) / yearAgo.value) * 100).toFixed(2));
    const prevYearAgo = rows.length >= 14 ? rows[rows.length - 14]! : null;
    const prevYoy =
      prev && prevYearAgo && prevYearAgo.value > 0
        ? Number((((prev.value - prevYearAgo.value) / prevYearAgo.value) * 100).toFixed(2))
        : null;
    return {
      id: spec.id,
      label: spec.label,
      shortLabel: spec.shortLabel,
      value: yoy,
      previousValue: prevYoy,
      delta: prevYoy != null ? Number((yoy - prevYoy).toFixed(2)) : null,
      unit: "%",
      observationDate: last.date,
      note: spec.note,
    };
  }

  if (spec.mode === "trillions-yoy") {
    const trillions = Number((last.value / 1000).toFixed(2));
    const yearAgo = rows.length >= 13 ? rows[rows.length - 13]! : null;
    const yoy = yearAgo && yearAgo.value > 0 ? Number((((last.value - yearAgo.value) / yearAgo.value) * 100).toFixed(2)) : null;
    return {
      id: spec.id,
      label: spec.label,
      shortLabel: spec.shortLabel,
      value: trillions,
      previousValue: prev ? Number((prev.value / 1000).toFixed(2)) : null,
      delta: yoy,
      unit: "$T",
      observationDate: last.date,
      note: yoy != null ? `${yoy >= 0 ? "+" : ""}${yoy}% YoY` : spec.note,
    };
  }

  if (spec.mode === "bps") {
    const bps = Math.round(last.value * 100);
    const prevBps = prev ? Math.round(prev.value * 100) : null;
    return {
      id: spec.id,
      label: spec.label,
      shortLabel: spec.shortLabel,
      value: bps,
      previousValue: prevBps,
      delta: prevBps != null ? bps - prevBps : null,
      unit: "bps",
      observationDate: last.date,
      note: bps < 0 ? "INVERTED" : "NORMAL",
    };
  }

  const value = Number(last.value.toFixed(2));
  const previousValue = prev ? Number(prev.value.toFixed(2)) : null;
  return {
    id: spec.id,
    label: spec.label,
    shortLabel: spec.shortLabel,
    value,
    previousValue,
    delta: previousValue != null ? Number((value - previousValue).toFixed(2)) : null,
    unit: spec.unit,
    observationDate: last.date,
    note: spec.note,
  };
}

const FOMC_CALENDAR: ReadonlyArray<FomcEventItem> = [
  { date: "2026-01-28", label: "FOMC Rate Decision", type: "FOMC" },
  { date: "2026-03-18", label: "FOMC Decision + Dot Plot", type: "FOMC" },
  { date: "2026-04-29", label: "FOMC Rate Decision", type: "FOMC" },
  { date: "2026-06-17", label: "FOMC Decision + Dot Plot", type: "FOMC" },
  { date: "2026-07-29", label: "FOMC Rate Decision", type: "FOMC" },
  { date: "2026-09-16", label: "FOMC Decision + Dot Plot", type: "FOMC" },
  { date: "2026-10-28", label: "FOMC Rate Decision", type: "FOMC" },
  { date: "2026-12-09", label: "FOMC Decision + Dot Plot", type: "FOMC" },
  { date: "2027-01-27", label: "FOMC Rate Decision", type: "FOMC" },
  { date: "2027-03-17", label: "FOMC Decision + Dot Plot", type: "FOMC" },
  { date: "2027-04-28", label: "FOMC Rate Decision", type: "FOMC" },
  { date: "2027-06-16", label: "FOMC Decision + Dot Plot", type: "FOMC" },
  { date: "2027-07-28", label: "FOMC Rate Decision", type: "FOMC" },
  { date: "2027-09-15", label: "FOMC Decision + Dot Plot", type: "FOMC" },
];

export function upcomingFomcEvents(nowMs: number): FomcEventItem[] {
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const upcoming = FOMC_CALENDAR.filter((e) => e.date >= todayIso);
  return (upcoming.length > 0 ? upcoming : FOMC_CALENDAR.slice(-3)).slice(0, 4);
}

export function parseDeribitOptionsSummary(payload: unknown, btcPriceUsd: number | null): BtcOptionsSummary | null {
  const rows = (payload as {
    result?: Array<{
      instrument_name?: string;
      open_interest?: number;
      volume?: number;
      mark_iv?: number;
    }>;
  } | null)?.result;
  if (!Array.isArray(rows) || rows.length === 0) return null;

  let callsOi = 0;
  let putsOi = 0;
  let vol24h = 0;
  let ivWeightedSum = 0;
  let ivWeight = 0;
  const expiryOi = new Map<string, number>();
  const strikeByExpiry = new Map<string, Map<number, { calls: number; puts: number }>>();

  for (const row of rows) {
    const name = typeof row.instrument_name === "string" ? row.instrument_name : "";
    const parts = name.split("-");
    if (parts.length !== 4) continue;
    const expiry = parts[1]!;
    const strike = Number(parts[2]);
    const kind = parts[3];
    const oi = typeof row.open_interest === "number" && Number.isFinite(row.open_interest) ? row.open_interest : 0;
    const vol = typeof row.volume === "number" && Number.isFinite(row.volume) ? row.volume : 0;
    const iv = typeof row.mark_iv === "number" && Number.isFinite(row.mark_iv) && row.mark_iv > 0 ? row.mark_iv : null;

    vol24h += vol;
    if (kind === "C") callsOi += oi;
    else if (kind === "P") putsOi += oi;
    else continue;

    if (oi > 0) {
      expiryOi.set(expiry, (expiryOi.get(expiry) ?? 0) + oi);
      if (iv != null && iv < 300) {
        ivWeightedSum += iv * oi;
        ivWeight += oi;
      }
      if (Number.isFinite(strike) && strike > 0) {
        let strikeMap = strikeByExpiry.get(expiry);
        if (!strikeMap) {
          strikeMap = new Map();
          strikeByExpiry.set(expiry, strikeMap);
        }
        const curr = strikeMap.get(strike) ?? { calls: 0, puts: 0 };
        if (kind === "C") curr.calls += oi;
        else curr.puts += oi;
        strikeMap.set(strike, curr);
      }
    }
  }

  const totalOi = callsOi + putsOi;
  if (totalOi <= 0) return null;

  let topExpiry: string | null = null;
  let topExpiryOi = -1;
  for (const [exp, oi] of expiryOi) {
    if (oi > topExpiryOi) {
      topExpiryOi = oi;
      topExpiry = exp;
    }
  }

  // Compute Max Pain on the top expiry by OI
  let maxPainUsd: number | null = null;
  if (topExpiry) {
    const strikesMap = strikeByExpiry.get(topExpiry);
    if (strikesMap && strikesMap.size > 0) {
      const entries = [...strikesMap.entries()];
      let minPain = Number.POSITIVE_INFINITY;
      for (const [candidate] of entries) {
        let pain = 0;
        for (const [strike, { calls, puts }] of entries) {
          if (candidate > strike) pain += (candidate - strike) * calls;
          if (candidate < strike) pain += (strike - candidate) * puts;
        }
        if (pain < minPain) {
          minPain = pain;
          maxPainUsd = candidate;
        }
      }
    }
  }

  return {
    totalOiBtc: Math.round(totalOi),
    totalOiUsd: btcPriceUsd && btcPriceUsd > 0 ? Math.round(totalOi * btcPriceUsd) : null,
    callsOiBtc: Math.round(callsOi),
    putsOiBtc: Math.round(putsOi),
    putCallRatio: callsOi > 0 ? Number((putsOi / callsOi).toFixed(2)) : 0,
    avgMarkIvPercent: ivWeight > 0 ? Number((ivWeightedSum / ivWeight).toFixed(1)) : null,
    volume24hBtc: Math.round(vol24h),
    topExpiry,
    maxPainUsd,
    source: "deribit",
  };
}

export function estimateCirculatingBtc(blockHeight: number): number {
  const HALVING_INTERVAL = 210_000;
  let remaining = Math.max(0, Math.floor(blockHeight));
  let reward = 50;
  let supply = 0;
  while (remaining > 0 && reward >= 0.00000001) {
    const blocksInEra = Math.min(remaining, HALVING_INTERVAL);
    supply += blocksInEra * reward;
    remaining -= blocksInEra;
    reward /= 2;
  }
  return Math.min(21_000_000, Math.round(supply));
}

function decodeXmlEntities(text: string): string {
  return text
    .replaceAll("<![CDATA[", "")
    .replaceAll("]]>", "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replaceAll("&amp;", "&")
    .replace(/<[^>]+>/g, "")
    .trim();
}

function sanitizeHttpsUrl(raw: string): string | null {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function parseRssHeadlines(
  xml: string,
  source: string,
  limit = 6,
  topic?: TerminalNewsItem["topic"],
): TerminalNewsItem[] {
  const items: TerminalNewsItem[] = [];
  const itemMatches = xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
  for (const match of itemMatches) {
    if (items.length >= limit) break;
    const block = match[1] ?? "";
    const titleRaw = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(block)?.[1];
    const linkRaw = /<link\b[^>]*>([\s\S]*?)<\/link>/i.exec(block)?.[1];
    const dateRaw = /<pubDate\b[^>]*>([\s\S]*?)<\/pubDate>/i.exec(block)?.[1];
    if (!titleRaw || !linkRaw) continue;
    const title = decodeXmlEntities(titleRaw);
    const url = sanitizeHttpsUrl(decodeXmlEntities(linkRaw));
    if (!title || !url) continue;
    let publishedAt: string | null = null;
    if (dateRaw) {
      const parsedDate = Date.parse(decodeXmlEntities(dateRaw));
      if (Number.isFinite(parsedDate)) publishedAt = new Date(parsedDate).toISOString();
    }
    items.push({ title, url, source, publishedAt, ...(topic ? { topic } : {}) });
  }
  return items;
}

export function parseYoutubeLiveHtml(
  html: string,
  channel: (typeof TERMINAL_TV_CHANNELS)[number],
  resolvedAt = new Date().toISOString(),
): TerminalTvStream {
  const canonicalMatch = /<link\s+rel="canonical"\s+href="https:\/\/www\.youtube\.com\/watch\?v=([a-zA-Z0-9_-]{11})"/i.exec(html);
  const detailsMatch = /"videoDetails":\{"videoId":"([a-zA-Z0-9_-]{11})"/.exec(html);
  const candidateId = canonicalMatch?.[1] ?? detailsMatch?.[1] ?? null;

  const statusMatch = /"playabilityStatus":\{"status":"([A-Z_]+)"/.exec(html);
  const playabilityStatus = statusMatch?.[1] ?? null;
  const blockedStatuses = new Set(["ERROR", "UNPLAYABLE", "LOGIN_REQUIRED", "LIVE_STREAM_OFFLINE"]);
  const statusOk = playabilityStatus == null || !blockedStatuses.has(playabilityStatus);
  const playableInEmbed = !/"playableInEmbed":false/.test(html);
  const isLive = /"isLive":true/.test(html) || /"isLiveNow":true/.test(html) || /"isLiveContent":true/.test(html);

  const rawTitle = /<title>([\s\S]*?)<\/title>/i.exec(html)?.[1];
  const cleanedTitle = rawTitle
    ? decodeXmlEntities(rawTitle).replace(/\s*-\s*YouTube\s*$/i, "").trim() || null
    : null;

  const canDirectEmbed = Boolean(candidateId && statusOk && playableInEmbed);
  const videoId = canDirectEmbed ? candidateId : null;

  return {
    id: channel.id,
    label: channel.label,
    channelId: channel.channelId,
    videoId,
    embedUrl: videoId
      ? `https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&mute=1`
      : `https://www.youtube-nocookie.com/embed/live_stream?channel=${channel.channelId}&autoplay=1&mute=1`,
    watchUrl: candidateId
      ? `https://www.youtube.com/watch?v=${candidateId}`
      : `https://www.youtube.com/channel/${channel.channelId}/live`,
    title: candidateId ? cleanedTitle : null,
    isLive: Boolean(candidateId && isLive && statusOk),
    playableInEmbed,
    resolvedAt,
  };
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  hasValue?: boolean;
  inflight?: Promise<T>;
}

export class TerminalService {
  private readonly fetcher: Fetcher;
  private readonly now: () => number;
  private readonly dataDir?: string;
  private readonly getBtcSnapshot: () => (MarketSnapshot & { sources?: VenueSource[] }) | null;

  private networkCache: CacheEntry<TerminalNetworkData | null> | null = null;
  private derivativesCache: CacheEntry<TerminalDerivativesData | null> | null = null;
  private sentimentCache: CacheEntry<TerminalSentimentData | null> | null = null;
  private marketsCache: CacheEntry<TerminalMarketQuote[]> | null = null;
  private countriesCache: CacheEntry<TerminalCountryMacro[]> | null = null;
  private geopoliticsCache: CacheEntry<TerminalGeopoliticsData> | null = null;
  private securityCache: CacheEntry<TerminalSecurityData> | null = null;
  private predictionsCache: CacheEntry<TerminalPredictionsData> | null = null;
  private treasuriesCache: CacheEntry<TerminalTreasuriesData | null> | null = null;
  private calendarsCache: CacheEntry<TerminalCalendarsData> | null = null;
  private secFilingsCache: CacheEntry<TerminalSecFilingsData> | null = null;
  private usMacroCache: CacheEntry<TerminalUsMacroData> | null = null;
  private optionsVenuesCache: CacheEntry<TerminalOptionsVenuesData> | null = null;
  private symbolChartCache = new Map<string, CacheEntry<TerminalSymbolChart | null>>();
  private symbolChartInflight = new Map<string, Promise<TerminalSymbolChart | null>>();
  private tvStreamCache = new Map<string, CacheEntry<TerminalTvStream>>();
  private newsCache: CacheEntry<TerminalNewsItem[]> | null = null;
  private flowCache: CacheEntry<TerminalFlowSnapshot> | null = null;

  constructor(options: TerminalServiceOptions = {}) {
    this.fetcher = options.fetcher ?? fetch;
    this.now = options.now ?? Date.now;
    this.dataDir = options.dataDir;
    this.getBtcSnapshot = options.getBtcSnapshot ?? (() => null);
  }

  async getSnapshot(): Promise<TerminalSnapshot> {
    const btcSnapshot = this.getBtcSnapshot();
    const btcPriceUsd = btcSnapshot ? Number(btcSnapshot.priceUsd) : null;

    const [network, derivatives, sentiment, markets, countries, geopolitics, security, predictions, treasuries, calendars, news, secFilings, usMacro, optionsVenues] = await Promise.all([
      this.getNetwork(btcPriceUsd),
      this.getDerivatives(),
      this.getSentiment(),
      this.getMarkets(),
      this.getCountriesMacro(),
      this.getGeopolitics(),
      this.getSecurity(),
      this.getPredictions(),
      this.getTreasuries(btcPriceUsd),
      this.getCalendars(),
      this.getNews(),
      this.getSecFilings(),
      this.getUsMacro(),
      this.getOptionsVenues(btcPriceUsd, btcSnapshot),
    ]);

    const digitalCredit = buildDigitalCreditInstruments(markets);

    const circulating = network?.supply.circulating ?? estimateCirculatingBtc(890_000);
    const btcMarketCapUsd = btcPriceUsd && btcPriceUsd > 0 ? Math.round(btcPriceUsd * circulating) : null;
    const goldQuote = markets.find((m) => m.displaySymbol === "XAU");
    const btcInGoldOz =
      btcPriceUsd && goldQuote && goldQuote.price > 0
        ? Number((btcPriceUsd / goldQuote.price).toFixed(2))
        : null;

    const gdp: TerminalGdpEntry[] = countries
      .filter((c) => c.gdpUsd != null && c.gdpYear != null)
      .slice(0, 12)
      .map((c) => ({
        code: c.code,
        country: c.country,
        gdpUsd: c.gdpUsd!,
        year: c.gdpYear!,
      }));

    return {
      updatedAt: new Date(this.now()).toISOString(),
      btcMarketCapUsd,
      btcInGoldOz,
      network,
      derivatives,
      sentiment,
      markets,
      gdp,
      countries,
      geopolitics,
      security,
      predictions,
      treasuries,
      calendars,
      news,
      digitalCredit,
      secFilings,
      usMacro,
      optionsVenues,
    };
  }

  async resolveTvStream(channelKeyOrId: string, forceRefresh = false): Promise<TerminalTvStream | null> {
    const normalized = channelKeyOrId.trim();
    const channel = TERMINAL_TV_CHANNELS.find(
      (c) => c.id === normalized.toLowerCase() || c.channelId === normalized,
    );
    if (!channel) return null;

    const nowMs = this.now();
    const existing = this.tvStreamCache.get(channel.id);
    if (existing) {
      const resolvedMs = Date.parse(existing.value.resolvedAt);
      const cooldownActive = Number.isFinite(resolvedMs) && nowMs - resolvedMs < 15_000;
      if ((!forceRefresh && existing.expiresAt > nowMs) || (forceRefresh && cooldownActive)) {
        return existing.value;
      }
      if (existing.inflight) return existing.inflight;
    }

    const fallback = (resolvedAt: string): TerminalTvStream => ({
      id: channel.id,
      label: channel.label,
      channelId: channel.channelId,
      videoId: null,
      embedUrl: `https://www.youtube-nocookie.com/embed/live_stream?channel=${channel.channelId}&autoplay=1&mute=1`,
      watchUrl: `https://www.youtube.com/channel/${channel.channelId}/live`,
      title: null,
      isLive: false,
      playableInEmbed: true,
      resolvedAt,
    });

    const inflight = (async (): Promise<TerminalTvStream> => {
      try {
        const response = await this.fetcher(`https://www.youtube.com/channel/${channel.channelId}/live`, {
          headers: {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "Accept-Language": "en-US,en;q=0.9",
          },
          signal: AbortSignal.timeout(5_000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const html = await response.text();
        const resolvedAt = new Date(this.now()).toISOString();
        const stream = parseYoutubeLiveHtml(html, channel, resolvedAt);
        const ttlMs = stream.videoId ? 300_000 : 60_000;
        this.tvStreamCache.set(channel.id, { value: stream, expiresAt: this.now() + ttlMs });
        return stream;
      } catch {
        if (existing) {
          this.tvStreamCache.set(channel.id, { value: existing.value, expiresAt: this.now() + 60_000 });
          return existing.value;
        }
        const value = fallback(new Date(this.now()).toISOString());
        this.tvStreamCache.set(channel.id, { value, expiresAt: this.now() + 60_000 });
        return value;
      }
    })();

    if (existing) {
      this.tvStreamCache.set(channel.id, { ...existing, inflight });
    } else {
      this.tvStreamCache.set(channel.id, { value: fallback(new Date(nowMs).toISOString()), expiresAt: 0, inflight });
    }

    return inflight;
  }

  async getSymbolChart(rawSymbol: string, rawRange: TerminalChartRange = "1mo"): Promise<TerminalSymbolChart | null> {
    const symbol = rawSymbol.trim().toUpperCase();
    if (!/^[A-Z0-9^.=-]{1,16}$/.test(symbol)) return null;
    const intervalByRange: Record<TerminalChartRange, string> = {
      "1d": "5m",
      "5d": "30m",
      "1mo": "1d",
      "6mo": "1d",
      "1y": "1wk",
    };
    const range: TerminalChartRange = rawRange in intervalByRange ? rawRange : "1mo";
    const cacheKey = `${symbol}:${range}`;
    const existing = this.symbolChartCache.get(cacheKey);
    if (existing && existing.expiresAt > this.now()) {
      return existing.value;
    }

    const pending = this.symbolChartInflight.get(cacheKey);
    if (pending) return pending;

    const promise = (async (): Promise<TerminalSymbolChart | null> => {
      try {
        const encoded = encodeURIComponent(symbol);
        const interval = intervalByRange[range];
        const payload = await this.fetchJson<{
          chart?: {
            result?: Array<{
              meta?: {
                symbol?: string;
                shortName?: string;
                longName?: string;
                currency?: string;
                exchangeName?: string;
                regularMarketPrice?: number;
                chartPreviousClose?: number;
                previousClose?: number;
                regularMarketDayHigh?: number;
                regularMarketDayLow?: number;
                fiftyTwoWeekHigh?: number;
                fiftyTwoWeekLow?: number;
                regularMarketVolume?: number;
              };
              timestamp?: number[];
              indicators?: {
                quote?: Array<{
                  open?: Array<number | null>;
                  high?: Array<number | null>;
                  low?: Array<number | null>;
                  close?: Array<number | null>;
                  volume?: Array<number | null>;
                }>;
              };
            }>;
          };
        }>(
          `https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?range=${range}&interval=${interval}`,
          6_000,
        );

        const res = payload.chart?.result?.[0];
        const meta = res?.meta;
        const timestamps = res?.timestamp ?? [];
        const quote = res?.indicators?.quote?.[0];
        if (!meta || typeof meta.regularMarketPrice !== "number" || !Number.isFinite(meta.regularMarketPrice)) {
          this.setSymbolChartCache(cacheKey, null, 5 * 60_000);
          return null;
        }

        const points: TerminalChartPoint[] = [];
        for (let i = 0; i < timestamps.length; i += 1) {
          const ts = timestamps[i];
          const close = quote?.close?.[i];
          if (typeof ts !== "number" || typeof close !== "number" || !Number.isFinite(close)) continue;
          const open = typeof quote?.open?.[i] === "number" && Number.isFinite(quote.open[i]!) ? quote.open[i]! : close;
          const high = typeof quote?.high?.[i] === "number" && Number.isFinite(quote.high[i]!) ? quote.high[i]! : Math.max(open, close);
          const low = typeof quote?.low?.[i] === "number" && Number.isFinite(quote.low[i]!) ? quote.low[i]! : Math.min(open, close);
          const volume = typeof quote?.volume?.[i] === "number" && Number.isFinite(quote.volume[i]!) ? quote.volume[i]! : null;
          points.push({
            timestamp: new Date(ts * 1000).toISOString(),
            price: Number(close.toFixed(4)),
            open: Number(open.toFixed(4)),
            high: Number(high.toFixed(4)),
            low: Number(low.toFixed(4)),
            close: Number(close.toFixed(4)),
            volume,
          });
        }

        const prev = meta.chartPreviousClose ?? meta.previousClose ?? null;
        const changePercent =
          typeof prev === "number" && Number.isFinite(prev) && prev > 0
            ? Number((((meta.regularMarketPrice - prev) / prev) * 100).toFixed(2))
            : null;

        const chart: TerminalSymbolChart = {
          symbol: meta.symbol ?? symbol,
          name: meta.shortName ?? meta.longName ?? symbol,
          currency: meta.currency ?? "USD",
          exchange: meta.exchangeName ?? null,
          price: meta.regularMarketPrice,
          previousClose: typeof prev === "number" && Number.isFinite(prev) ? prev : null,
          changePercent,
          dayHigh: typeof meta.regularMarketDayHigh === "number" ? meta.regularMarketDayHigh : null,
          dayLow: typeof meta.regularMarketDayLow === "number" ? meta.regularMarketDayLow : null,
          fiftyTwoWeekHigh: typeof meta.fiftyTwoWeekHigh === "number" ? meta.fiftyTwoWeekHigh : null,
          fiftyTwoWeekLow: typeof meta.fiftyTwoWeekLow === "number" ? meta.fiftyTwoWeekLow : null,
          volume: typeof meta.regularMarketVolume === "number" ? meta.regularMarketVolume : null,
          range,
          points: points.slice(-140),
          updatedAt: new Date(this.now()).toISOString(),
        };

        this.setSymbolChartCache(cacheKey, chart, 60_000);
        return chart;
      } catch {
        if (existing?.value) return existing.value;
        this.setSymbolChartCache(cacheKey, null, 60_000);
        return null;
      }
    })().finally(() => {
      this.symbolChartInflight.delete(cacheKey);
    });

    this.symbolChartInflight.set(cacheKey, promise);
    return promise;
  }

  private setSymbolChartCache(key: string, value: TerminalSymbolChart | null, ttlMs: number): void {
    if (this.symbolChartCache.size >= 64) {
      const oldestKey = this.symbolChartCache.keys().next().value;
      if (oldestKey) this.symbolChartCache.delete(oldestKey);
    }
    this.symbolChartCache.set(key, { value, expiresAt: this.now() + ttlMs });
  }

  async getFlow(): Promise<TerminalFlowSnapshot> {
    return this.cached(
      () => this.flowCache,
      (next) => { this.flowCache = next; },
      3_000,
      async () => {
        const snapshot = this.getBtcSnapshot();
        const cbSource = snapshot?.sources?.find((s) => s.id === "coinbase" && s.ok);
        const bnSource = snapshot?.sources?.find((s) => s.id === "binance" && s.ok);
        let coinbasePremiumUsd: number | null = null;
        let coinbasePremiumPercent: number | null = null;
        if (cbSource && bnSource) {
          const cb = Number(cbSource.price);
          const bn = Number(bnSource.price);
          if (Number.isFinite(cb) && Number.isFinite(bn) && bn > 0) {
            coinbasePremiumUsd = Number((cb - bn).toFixed(2));
            coinbasePremiumPercent = Number((((cb - bn) / bn) * 100).toFixed(4));
          }
        }

        const [orderBook, trades] = await Promise.all([
          this.fetchCoinbaseOrderBook(),
          this.fetchCoinbaseTrades(),
        ]);

        return {
          updatedAt: new Date(this.now()).toISOString(),
          source: "coinbase",
          coinbasePremiumUsd,
          coinbasePremiumPercent,
          orderBook,
          trades,
        };
      },
    );
  }

  private async cached<T>(
    getEntry: () => CacheEntry<T> | null,
    setEntry: (entry: CacheEntry<T>) => void,
    ttlMs: number,
    loader: () => Promise<T>,
  ): Promise<T> {
    const current = getEntry();
    const t = this.now();
    if (current && current.hasValue !== false && t < current.expiresAt) return current.value;

    // Stale-while-revalidate: if we already have a cached value, return it immediately and refresh in background
    if (current && current.hasValue !== false) {
      if (!current.inflight) {
        const refresh = loader()
          .then((value) => {
            setEntry({ value, expiresAt: this.now() + ttlMs, hasValue: true });
            return value;
          })
          .catch(() => {
            setEntry({ value: current.value, expiresAt: this.now() + Math.min(ttlMs, 30_000), hasValue: true });
            return current.value;
          });
        setEntry({
          value: current.value,
          expiresAt: current.expiresAt,
          hasValue: true,
          inflight: refresh,
        });
      }
      return current.value;
    }

    if (current?.inflight) return current.inflight;

    const promise = loader()
      .then((value) => {
        setEntry({ value, expiresAt: this.now() + ttlMs, hasValue: true });
        return value;
      })
      .catch(() => {
        setEntry({ value: undefined as unknown as T, expiresAt: 0, hasValue: false });
        throw new Error("Upstream unavailable");
      });

    setEntry({
      value: undefined as unknown as T,
      expiresAt: 0,
      hasValue: false,
      inflight: promise,
    });
    return promise;
  }

  private async fetchJson<T>(url: string, timeoutMs = 6_000): Promise<T> {
    const response = await this.fetcher(url, {
      headers: { Accept: "application/json", "User-Agent": "priceb.tc/1.0" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
    return response.json() as Promise<T>;
  }

  private async getNetwork(btcPriceUsd: number | null): Promise<TerminalNetworkData | null> {
    try {
      return await this.cached(
        () => this.networkCache,
        (next) => { this.networkCache = next; },
        60_000,
        async () => {
          const [tipRes, fees, difficulty, hashrate] = await Promise.all([
            this.fetcher("https://mempool.space/api/blocks/tip/height", {
              headers: { "User-Agent": "priceb.tc/1.0" },
              signal: AbortSignal.timeout(6_000),
            }).then((r) => {
              if (!r.ok) throw new Error(`mempool tip ${r.status}`);
              return r.text();
            }),
            this.fetchJson<{ fastestFee: number; halfHourFee: number; hourFee: number; economyFee: number }>(
              "https://mempool.space/api/v1/fees/recommended",
            ),
            this.fetchJson<{ progressPercent: number; difficultyChange: number; remainingBlocks: number }>(
              "https://mempool.space/api/v1/difficulty-adjustment",
            ).catch(() => null),
            this.fetchJson<{ currentHashrate?: number }>(
              "https://mempool.space/api/v1/mining/hashrate/3d",
            ).catch(() => null),
          ]);

          const blockHeight = Number(tipRes.trim());
          if (!Number.isFinite(blockHeight) || blockHeight <= 0) return null;

          const circulating = estimateCirculatingBtc(blockHeight);
          const nextHalvingBlock = (Math.floor(blockHeight / 210_000) + 1) * 210_000;
          const blocksToHalving = Math.max(0, nextHalvingBlock - blockHeight);
          const estHalvingDays = Math.round((blocksToHalving * 10) / 1440);
          const fastestUsd =
            btcPriceUsd && btcPriceUsd > 0
              ? Number((((fees.fastestFee * 140) / 100_000_000) * btcPriceUsd).toFixed(2))
              : null;

          const hashrateEh =
            hashrate?.currentHashrate && Number.isFinite(hashrate.currentHashrate)
              ? Number((hashrate.currentHashrate / 1e18).toFixed(1))
              : null;

          return {
            blockHeight,
            fees: {
              fastest: fees.fastestFee,
              halfHour: fees.halfHourFee,
              hour: fees.hourFee,
              economy: fees.economyFee,
              fastestUsd,
            },
            difficulty: difficulty
              ? {
                  progressPercent: Number(difficulty.progressPercent.toFixed(1)),
                  difficultyChange: Number(difficulty.difficultyChange.toFixed(2)),
                  remainingBlocks: difficulty.remainingBlocks,
                }
              : null,
            hashrateEh,
            supply: {
              circulating,
              max: 21_000_000,
              percentMined: Number(((circulating / 21_000_000) * 100).toFixed(2)),
              nextHalvingBlock,
              blocksToHalving,
              estHalvingDays,
            },
            source: "mempool.space",
            updatedAt: new Date(this.now()).toISOString(),
          };
        },
      );
    } catch {
      return this.networkCache?.value ?? null;
    }
  }

  private async getDerivatives(): Promise<TerminalDerivativesData | null> {
    try {
      return await this.cached(
        () => this.derivativesCache,
        (next) => { this.derivativesCache = next; },
        30_000,
        async () => {
          const [premium, oi, ratio] = await Promise.all([
            this.fetchJson<{
              markPrice: string;
              indexPrice: string;
              lastFundingRate: string;
              nextFundingTime: number;
            }>("https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT"),
            this.fetchJson<{ openInterest: string }>(
              "https://fapi.binance.com/fapi/v1/openInterest?symbol=BTCUSDT",
            ).catch(() => null),
            this.fetchJson<Array<{ longAccount: string; shortAccount: string }>>(
              "https://fapi.binance.com/futures/data/globalLongShortAccountRatio?symbol=BTCUSDT&period=5m&limit=1",
            ).catch(() => null),
          ]);

          const markPrice = Number(premium.markPrice);
          const indexPrice = Number(premium.indexPrice);
          const fundingRate = Number(premium.lastFundingRate);
          if (!Number.isFinite(markPrice) || !Number.isFinite(indexPrice) || indexPrice <= 0) return null;

          const openInterestBtc = oi && Number.isFinite(Number(oi.openInterest)) ? Number(oi.openInterest) : null;
          const openInterestUsd = openInterestBtc != null ? Math.round(openInterestBtc * markPrice) : null;
          const latestRatio = Array.isArray(ratio) ? ratio[0] : null;
          const longAcc = latestRatio ? Number(latestRatio.longAccount) : Number.NaN;
          const shortAcc = latestRatio ? Number(latestRatio.shortAccount) : Number.NaN;

          return {
            markPrice,
            indexPrice,
            basisUsd: Number((markPrice - indexPrice).toFixed(2)),
            basisPercent: Number((((markPrice - indexPrice) / indexPrice) * 100).toFixed(4)),
            fundingRate,
            nextFundingTime: new Date(premium.nextFundingTime).toISOString(),
            openInterestBtc: openInterestBtc != null ? Number(openInterestBtc.toFixed(1)) : null,
            openInterestUsd,
            longPercent: Number.isFinite(longAcc) ? Number((longAcc * 100).toFixed(1)) : null,
            shortPercent: Number.isFinite(shortAcc) ? Number((shortAcc * 100).toFixed(1)) : null,
            source: "binance-futures",
            updatedAt: new Date(this.now()).toISOString(),
          };
        },
      );
    } catch {
      return this.derivativesCache?.value ?? null;
    }
  }

  private async getSentiment(): Promise<TerminalSentimentData | null> {
    try {
      return await this.cached(
        () => this.sentimentCache,
        (next) => { this.sentimentCache = next; },
        30 * 60_000,
        async () => {
          const payload = await this.fetchJson<{
            data?: Array<{ value: string; value_classification: string; timestamp: string }>;
          }>("https://api.alternative.me/fng/?limit=1");
          const item = payload.data?.[0];
          const value = item ? Number(item.value) : Number.NaN;
          if (!item || !Number.isFinite(value)) return null;
          return {
            value,
            label: item.value_classification,
            source: "alternative.me",
            updatedAt: new Date(Number(item.timestamp) * 1000 || this.now()).toISOString(),
          };
        },
      );
    } catch {
      return this.sentimentCache?.value ?? null;
    }
  }

  private async getMarkets(): Promise<TerminalMarketQuote[]> {
    try {
      return await this.cached(
        () => this.marketsCache,
        (next) => { this.marketsCache = next; },
        3 * 60_000,
        async () => {
          const quotes: TerminalMarketQuote[] = [];
          const chunkSize = 12;
          for (let i = 0; i < SYMBOL_SPECS.length; i += chunkSize) {
            const chunk = SYMBOL_SPECS.slice(i, i + chunkSize);
            const results = await Promise.all(
              chunk.map(async (spec) => {
                try {
                  const encoded = encodeURIComponent(spec.symbol);
                  const data = await this.fetchJson<{
                    chart?: {
                      result?: Array<{
                        meta?: {
                          regularMarketPrice?: number;
                          chartPreviousClose?: number;
                          previousClose?: number;
                          regularMarketDayHigh?: number;
                          regularMarketDayLow?: number;
                        };
                      }>;
                    };
                  }>(`https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?interval=1d&range=2d`, 4_000);
                  const meta = data.chart?.result?.[0]?.meta;
                  const price = meta?.regularMarketPrice;
                  if (typeof price !== "number" || !Number.isFinite(price)) return null;
                  const prev = meta?.chartPreviousClose ?? meta?.previousClose;
                  const changePercent =
                    typeof prev === "number" && Number.isFinite(prev) && prev > 0
                      ? Number((((price - prev) / prev) * 100).toFixed(2))
                      : null;
                  const dayHigh =
                    typeof meta?.regularMarketDayHigh === "number" && Number.isFinite(meta.regularMarketDayHigh)
                      ? meta.regularMarketDayHigh
                      : null;
                  const dayLow =
                    typeof meta?.regularMarketDayLow === "number" && Number.isFinite(meta.regularMarketDayLow)
                      ? meta.regularMarketDayLow
                      : null;
                  return {
                    symbol: spec.symbol,
                    displaySymbol: spec.displaySymbol,
                    name: spec.name,
                    category: spec.category,
                    subCategory: spec.subCategory,
                    sector: spec.sector,
                    price,
                    changePercent,
                    previousClose: typeof prev === "number" && Number.isFinite(prev) ? prev : null,
                    dayHigh,
                    dayLow,
                    currency: spec.currency,
                    unit: spec.unit,
                    delayed: true,
                  } satisfies TerminalMarketQuote;
                } catch {
                  return null;
                }
              }),
            );
            for (const q of results) if (q) quotes.push(q);
          }
          return quotes;
        },
      );
    } catch {
      return this.marketsCache?.value ?? [];
    }
  }

  private async getCountriesMacro(): Promise<TerminalCountryMacro[]> {
    try {
      return await this.cached(
        () => this.countriesCache,
        (next) => { this.countriesCache = next; },
        24 * 60 * 60_000,
        async () => {
          const disk = await this.loadDiskCache<TerminalCountryMacro[]>("terminal-world-macro.json", 7 * 24 * 60 * 60_000);
          try {
            type WbCountryRow = { id: string; iso2Code: string; name: string; region?: { id: string; value: string } };
            type WbIndicatorRow = { countryiso3code: string; value: number | null; date: string };

            const [countriesPayload, gdpPayload, cpiPayload, growthPayload] = await Promise.all([
              this.fetchJson<[unknown, WbCountryRow[]]>("https://api.worldbank.org/v2/country?format=json&per_page=350", 9_000),
              this.fetchJson<[unknown, WbIndicatorRow[]]>("https://api.worldbank.org/v2/country/all/indicator/NY.GDP.MKTP.CD?format=json&mrv=1&per_page=350", 9_000),
              this.fetchJson<[unknown, WbIndicatorRow[]]>("https://api.worldbank.org/v2/country/all/indicator/FP.CPI.TOTL.ZG?format=json&mrv=1&per_page=350", 9_000).catch(() => [null, []] as [null, WbIndicatorRow[]]),
              this.fetchJson<[unknown, WbIndicatorRow[]]>("https://api.worldbank.org/v2/country/all/indicator/NY.GDP.MKTP.KD.ZG?format=json&mrv=1&per_page=350", 9_000).catch(() => [null, []] as [null, WbIndicatorRow[]]),
            ]);

            const sovereign = (Array.isArray(countriesPayload?.[1]) ? countriesPayload[1] : []).filter(
              (c) => c.region && c.region.id !== "NA" && /^[A-Z]{3}$/.test(c.id),
            );

            const gdpMap = new Map<string, { value: number; year: string }>();
            for (const row of Array.isArray(gdpPayload?.[1]) ? gdpPayload[1] : []) {
              if (row.countryiso3code && typeof row.value === "number" && Number.isFinite(row.value) && row.value > 0) {
                gdpMap.set(row.countryiso3code, { value: Math.round(row.value), year: row.date });
              }
            }

            const cpiMap = new Map<string, { value: number; year: string }>();
            for (const row of Array.isArray(cpiPayload?.[1]) ? cpiPayload[1] : []) {
              if (row.countryiso3code && typeof row.value === "number" && Number.isFinite(row.value)) {
                cpiMap.set(row.countryiso3code, { value: Number(row.value.toFixed(2)), year: row.date });
              }
            }

            const growthMap = new Map<string, { value: number; year: string }>();
            for (const row of Array.isArray(growthPayload?.[1]) ? growthPayload[1] : []) {
              if (row.countryiso3code && typeof row.value === "number" && Number.isFinite(row.value)) {
                growthMap.set(row.countryiso3code, { value: Number(row.value.toFixed(2)), year: row.date });
              }
            }

            const merged: TerminalCountryMacro[] = sovereign
              .map((c) => {
                const gdp = gdpMap.get(c.id);
                const cpi = cpiMap.get(c.id);
                const growth = growthMap.get(c.id);
                return {
                  code: c.id,
                  iso2: c.iso2Code,
                  country: c.name,
                  region: c.region?.value ?? "Global",
                  gdpUsd: gdp?.value ?? null,
                  gdpYear: gdp?.year ?? null,
                  inflationPercent: cpi?.value ?? null,
                  inflationYear: cpi?.year ?? null,
                  gdpGrowthPercent: growth?.value ?? null,
                  growthYear: growth?.year ?? null,
                };
              })
              .filter((c) => c.gdpUsd != null || c.inflationPercent != null || c.gdpGrowthPercent != null)
              .sort((a, b) => (b.gdpUsd ?? 0) - (a.gdpUsd ?? 0));

            if (merged.length > 0) {
              await this.saveDiskCache("terminal-world-macro.json", merged);
              return merged;
            }
          } catch {
            if (disk) return disk;
          }
          return disk ?? [];
        },
      );
    } catch {
      return this.countriesCache?.value ?? [];
    }
  }

  private async getGeopolitics(): Promise<TerminalGeopoliticsData> {
    try {
      return await this.cached(
        () => this.geopoliticsCache,
        (next) => { this.geopoliticsCache = next; },
        5 * 60_000,
        async () => {
          const lists = await Promise.all(
            GEOPOLITICS_RSS_FEEDS.map(async (feed) => {
              try {
                const res = await this.fetcher(feed.url, {
                  headers: { Accept: "application/rss+xml, application/xml, text/xml", "User-Agent": "priceb.tc/1.0" },
                  signal: AbortSignal.timeout(5_000),
                });
                if (!res.ok) return [];
                const xml = await res.text();
                return parseRssHeadlines(xml, feed.source, 12, feed.topic);
              } catch {
                return [];
              }
            }),
          );
          const headlines = lists
            .flat()
            .sort((a, b) => (Date.parse(b.publishedAt ?? "") || 0) - (Date.parse(a.publishedAt ?? "") || 0));

          return {
            chokepoints: assessTradeChokepoints(headlines),
            headlines: headlines.slice(0, 18),
            updatedAt: new Date(this.now()).toISOString(),
          };
        },
      );
    } catch {
      return (
        this.geopoliticsCache?.value ?? {
          chokepoints: assessTradeChokepoints([]),
          headlines: [],
          updatedAt: new Date(this.now()).toISOString(),
        }
      );
    }
  }

  private async getSecurity(): Promise<TerminalSecurityData> {
    try {
      return await this.cached(
        () => this.securityCache,
        (next) => { this.securityCache = next; },
        5 * 60_000,
        async () => {
          const [kevAlerts, rssLists] = await Promise.all([
            this.fetchJson<{
              vulnerabilities?: Array<{
                cveID?: string;
                vendorProject?: string;
                product?: string;
                vulnerabilityName?: string;
                dateAdded?: string;
              }>;
            }>("https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json", 6_000)
              .then((payload) => {
                const list = Array.isArray(payload.vulnerabilities) ? payload.vulnerabilities : [];
                return list
                  .filter((v) => v.cveID && v.vulnerabilityName)
                  .sort((a, b) => (b.dateAdded ?? "").localeCompare(a.dateAdded ?? ""))
                  .slice(0, 6)
                  .map((v): TerminalSecurityAlert => {
                    const cveId = String(v.cveID).toUpperCase();
                    const label = [v.vendorProject, v.product].filter(Boolean).join(" ");
                    const title = `${cveId} — ${label ? `${label}: ` : ""}${v.vulnerabilityName}`;
                    const publishedAt = v.dateAdded && Number.isFinite(Date.parse(v.dateAdded))
                      ? new Date(Date.parse(v.dateAdded)).toISOString()
                      : null;
                    return {
                      id: `cisa-${cveId}`,
                      title,
                      url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(cveId)}`,
                      source: "CISA KEV",
                      category: AI_THREAT_PATTERN.test(title) ? "ai-threat" : "zero-day",
                      severity: "critical",
                      cveId,
                      publishedAt,
                    };
                  });
              })
              .catch(() => [] as TerminalSecurityAlert[]),
            Promise.all(
              SECURITY_RSS_FEEDS.map(async (feed) => {
                try {
                  const res = await this.fetcher(feed.url, {
                    headers: { Accept: "application/rss+xml, application/xml, text/xml", "User-Agent": "priceb.tc/1.0" },
                    signal: AbortSignal.timeout(5_000),
                  });
                  if (!res.ok) return [] as TerminalSecurityAlert[];
                  const xml = await res.text();
                  return parseRssHeadlines(xml, feed.source, 8).map((item, idx): TerminalSecurityAlert => {
                    const meta = classifySecurityItem(item.title, item.source);
                    return {
                      id: `${feed.source.toLowerCase().replace(/\s+/g, "-")}-${idx}-${item.url.slice(-16)}`,
                      title: item.title,
                      url: item.url,
                      source: item.source,
                      category: meta.category,
                      severity: meta.severity,
                      ...(meta.cveId ? { cveId: meta.cveId } : {}),
                      publishedAt: item.publishedAt,
                    };
                  });
                } catch {
                  return [] as TerminalSecurityAlert[];
                }
              }),
            ),
          ]);

          const combined = [...kevAlerts, ...rssLists.flat()];
          const seen = new Set<string>();
          const deduped = combined.filter((item) => {
            const key = item.url.toLowerCase();
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          });

          deduped.sort((a, b) => (Date.parse(b.publishedAt ?? "") || 0) - (Date.parse(a.publishedAt ?? "") || 0));
          const alerts = deduped.slice(0, 24);

          return {
            alerts,
            counts: {
              critical: alerts.filter((a) => a.severity === "critical").length,
              aiThreat: alerts.filter((a) => a.category === "ai-threat").length,
              cryptoHack: alerts.filter((a) => a.category === "crypto-hack").length,
              zeroDay: alerts.filter((a) => a.category === "zero-day").length,
            },
            updatedAt: new Date(this.now()).toISOString(),
          };
        },
      );
    } catch {
      return (
        this.securityCache?.value ?? {
          alerts: [],
          counts: { critical: 0, aiThreat: 0, cryptoHack: 0, zeroDay: 0 },
          updatedAt: new Date(this.now()).toISOString(),
        }
      );
    }
  }

  private async getPredictions(): Promise<TerminalPredictionsData> {
    try {
      return await this.cached(
        () => this.predictionsCache,
        (next) => { this.predictionsCache = next; },
        3 * 60_000,
        async () => {
          type GammaMarket = {
            id?: string;
            question?: string;
            slug?: string;
            outcomes?: string | string[];
            outcomePrices?: string | string[];
            volume24hr?: number | string;
            liquidityNum?: number | string;
            liquidity?: number | string;
            endDate?: string;
            events?: Array<{ slug?: string }>;
          };
          type GammaEvent = {
            slug?: string;
            markets?: GammaMarket[];
          };
          const tagSpecs: Array<{ tag: string; fallbackCategory: PredictionCategory }> = [
            { tag: "economy", fallbackCategory: "macro" },
            { tag: "finance", fallbackCategory: "macro" },
            { tag: "crypto", fallbackCategory: "crypto" },
            { tag: "geopolitics", fallbackCategory: "geopolitics" },
          ];
          const parseMarketRow = (
            row: GammaMarket,
            parentSlug?: string,
            fallbackCategory?: PredictionCategory,
          ): PredictionMarketItem | null => {
            if (!row.question || !row.id) return null;
            if (SPORTS_NOISE_PATTERN.test(row.question)) return null;
            let outcomes: unknown = row.outcomes;
            if (typeof outcomes === "string") {
              try {
                outcomes = JSON.parse(outcomes);
              } catch {
                outcomes = null;
              }
            }
            let yesIndex = 0;
            if (Array.isArray(outcomes) && outcomes.length > 0) {
              const foundIdx = outcomes.findIndex(
                (label) => typeof label === "string" && label.trim().toLowerCase() === "yes",
              );
              if (foundIdx === -1) return null;
              yesIndex = foundIdx;
            }
            let prices: unknown = row.outcomePrices;
            if (typeof prices === "string") {
              try {
                prices = JSON.parse(prices);
              } catch {
                prices = null;
              }
            }
            const rawYes = Array.isArray(prices) ? Number(prices[yesIndex]) : Number.NaN;
            if (!Number.isFinite(rawYes) || rawYes < 0 || rawYes > 1) return null;
            const yesPercent = Number((rawYes * 100).toFixed(1));
            const volume24hUsd = Number(row.volume24hr ?? 0);
            const liquidityUsd = Number(row.liquidityNum ?? row.liquidity ?? 0);
            const eventSlug = parentSlug || row.events?.[0]?.slug || row.slug;
            const url = eventSlug
              ? `https://polymarket.com/event/${encodeURIComponent(eventSlug)}`
              : "https://polymarket.com";
            const detected = classifyPredictionTopic(row.question);
            return {
              id: String(row.id),
              question: row.question.trim(),
              url,
              yesPercent,
              volume24hUsd: Number.isFinite(volume24hUsd) ? Math.round(volume24hUsd) : 0,
              liquidityUsd: Number.isFinite(liquidityUsd) ? Math.round(liquidityUsd) : 0,
              category: detected === "other" && fallbackCategory ? fallbackCategory : detected,
              endDate: row.endDate ?? null,
            };
          };

          const tagResults = await Promise.all(
            tagSpecs.map(async ({ tag, fallbackCategory }) => {
              try {
                const payload = await this.fetchJson<Array<GammaEvent & GammaMarket>>(
                  `https://gamma-api.polymarket.com/events?active=true&closed=false&limit=8&order=volume24hr&ascending=false&tag_slug=${tag}`,
                  5_000,
                );
                if (!Array.isArray(payload)) return [] as PredictionMarketItem[];
                const picked: PredictionMarketItem[] = [];
                for (const entry of payload) {
                  if (Array.isArray(entry.markets) && entry.markets.length > 0) {
                    const parsed = entry.markets
                      .map((m) => parseMarketRow(m, entry.slug, fallbackCategory))
                      .filter((m): m is PredictionMarketItem => m !== null);
                    const live = parsed
                      .filter((m) => m.yesPercent > 1 && m.yesPercent < 99)
                      .sort((a, b) => b.volume24hUsd - a.volume24hUsd);
                    const best = live[0] ?? parsed.sort((a, b) => b.volume24hUsd - a.volume24hUsd)[0];
                    if (best) picked.push(best);
                  } else {
                    const direct = parseMarketRow(entry, undefined, fallbackCategory);
                    if (direct) picked.push(direct);
                  }
                }
                return picked;
              } catch {
                return [] as PredictionMarketItem[];
              }
            }),
          );

          const seen = new Set<string>();
          const deduped: PredictionMarketItem[] = [];
          const pushUnique = (item: PredictionMarketItem) => {
            if (seen.has(item.id)) return;
            seen.add(item.id);
            deduped.push(item);
          };

          // Interleave categories so All view shows balanced Macro, Crypto & Geopolitics
          const maxLen = Math.max(...tagResults.map((arr) => arr.length), 0);
          for (let i = 0; i < maxLen; i += 1) {
            for (const group of tagResults) {
              if (group[i]) pushUnique(group[i]!);
            }
          }

          if (deduped.length === 0) {
            const rows = await this.fetchJson<GammaMarket[]>(
              "https://gamma-api.polymarket.com/markets?active=true&closed=false&order=volume24hr&ascending=false&limit=40",
              5_000,
            );
            for (const row of Array.isArray(rows) ? rows : []) {
              const item = parseMarketRow(row);
              if (item) pushUnique(item);
            }
          }

          return {
            markets: deduped.slice(0, 18),
            source: "polymarket",
            updatedAt: new Date(this.now()).toISOString(),
          };
        },
      );
    } catch {
      return (
        this.predictionsCache?.value ?? {
          markets: [],
          source: "polymarket",
          updatedAt: new Date(this.now()).toISOString(),
        }
      );
    }
  }

  private async getTreasuries(btcPriceUsd: number | null): Promise<TerminalTreasuriesData | null> {
    try {
      const base = await this.cached(
        () => this.treasuriesCache,
        (next) => { this.treasuriesCache = next; },
        6 * 60 * 60_000,
        async () => {
          const disk = await this.loadDiskCache<TerminalTreasuriesData>("terminal-btc-treasuries.json", 7 * 24 * 60 * 60_000);
          try {
            type CgTreasury = {
              total_holdings?: number;
              total_value_usd?: number;
              companies?: Array<{
                name?: string;
                symbol?: string;
                country?: string;
                total_holdings?: number;
                total_entry_value_usd?: number;
                total_current_value_usd?: number;
                percentage_of_total_supply?: number;
              }>;
            };
            const payload = await this.fetchJson<CgTreasury>(
              "https://api.coingecko.com/api/v3/companies/public_treasury/bitcoin",
              6_000,
            );
            const companies: BtcTreasuryCompany[] = (Array.isArray(payload.companies) ? payload.companies : [])
              .filter((c) => c.name && typeof c.total_holdings === "number" && c.total_holdings > 0)
              .slice(0, 15)
              .map((c) => {
                const holdings = Math.round(c.total_holdings!);
                return {
                  name: c.name!,
                  symbol: c.symbol ?? "",
                  country: c.country ?? "",
                  totalHoldingsBtc: holdings,
                  entryValueUsd: typeof c.total_entry_value_usd === "number" && c.total_entry_value_usd > 0 ? Math.round(c.total_entry_value_usd) : null,
                  currentValueUsd: typeof c.total_current_value_usd === "number" && c.total_current_value_usd > 0 ? Math.round(c.total_current_value_usd) : null,
                  percentOfSupply: Number(((holdings / 21_000_000) * 100).toFixed(3)),
                };
              });
            if (companies.length > 0) {
              const totalHoldingsBtc = Math.round(
                typeof payload.total_holdings === "number" && payload.total_holdings > 0
                  ? payload.total_holdings
                  : companies.reduce((sum, c) => sum + c.totalHoldingsBtc, 0),
              );
              const data: TerminalTreasuriesData = {
                totalHoldingsBtc,
                totalValueUsd: typeof payload.total_value_usd === "number" ? Math.round(payload.total_value_usd) : null,
                percentOfSupply: Number(((totalHoldingsBtc / 21_000_000) * 100).toFixed(2)),
                companies,
                source: "coingecko",
                updatedAt: new Date(this.now()).toISOString(),
              };
              await this.saveDiskCache("terminal-btc-treasuries.json", data);
              return data;
            }
          } catch {
            if (disk) return disk;
          }
          return disk ?? null;
        },
      );
      if (!base) return null;
      if (!btcPriceUsd || btcPriceUsd <= 0) return base;
      return {
        ...base,
        totalValueUsd: Math.round(base.totalHoldingsBtc * btcPriceUsd),
        companies: base.companies.map((c) => ({
          ...c,
          currentValueUsd: Math.round(c.totalHoldingsBtc * btcPriceUsd),
        })),
      };
    } catch {
      return this.treasuriesCache?.value ?? null;
    }
  }

  private async getCalendars(): Promise<TerminalCalendarsData> {
    try {
      return await this.cached(
        () => this.calendarsCache,
        (next) => { this.calendarsCache = next; },
        3 * 60 * 60_000,
        async () => {
          const disk = await this.loadDiskCache<TerminalCalendarsData>("terminal-calendars.json", 3 * 24 * 60 * 60_000);
          const headers = {
            Accept: "application/json, text/plain, */*",
            "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
            Origin: "https://www.nasdaq.com",
            Referer: "https://www.nasdaq.com/",
          };
          const baseDate = new Date(this.now());
          const dayDates = [0, 1, 2].map((offset) => {
            const d = new Date(baseDate.getTime() + offset * 86_400_000);
            return d.toISOString().slice(0, 10);
          });
          const monthIso = baseDate.toISOString().slice(0, 7);

          const [earningsGroups, ipoResult] = await Promise.all([
            Promise.all(
              dayDates.map(async (dateIso) => {
                try {
                  const res = await this.fetcher(
                    `https://api.nasdaq.com/api/calendar/earnings?date=${dateIso}`,
                    { headers, signal: AbortSignal.timeout(5_000) },
                  );
                  if (!res.ok) return [];
                  const json = await res.json();
                  return parseNasdaqEarnings(json, dateIso);
                } catch {
                  return [];
                }
              }),
            ),
            (async () => {
              try {
                const res = await this.fetcher(
                  `https://api.nasdaq.com/api/ipo/calendar?date=${monthIso}`,
                  { headers, signal: AbortSignal.timeout(5_000) },
                );
                if (!res.ok) return [];
                const json = await res.json();
                return parseNasdaqIpos(json);
              } catch {
                return [];
              }
            })(),
          ]);

          const seenEarn = new Set<string>();
          const earnings: EarningsCalendarItem[] = [];
          for (const item of earningsGroups.flat()) {
            const key = `${item.symbol}:${item.date}`;
            if (seenEarn.has(key)) continue;
            seenEarn.add(key);
            earnings.push(item);
          }

          if (earnings.length > 0 || ipoResult.length > 0) {
            const data: TerminalCalendarsData = {
              earnings: earnings.slice(0, 20),
              ipos: ipoResult.slice(0, 18),
              source: "nasdaq",
              updatedAt: new Date(this.now()).toISOString(),
            };
            await this.saveDiskCache("terminal-calendars.json", data);
            return data;
          }
          if (disk) return disk;
          return {
            earnings: [],
            ipos: [],
            source: "nasdaq",
            updatedAt: new Date(this.now()).toISOString(),
          };
        },
      );
    } catch {
      return (
        this.calendarsCache?.value ?? {
          earnings: [],
          ipos: [],
          source: "nasdaq",
          updatedAt: new Date(this.now()).toISOString(),
        }
      );
    }
  }

  private async getSecFilings(): Promise<TerminalSecFilingsData> {
    try {
      return await this.cached(
        () => this.secFilingsCache,
        (next) => { this.secFilingsCache = next; },
        2 * 60 * 60_000,
        async () => {
          const disk = await this.loadDiskCache<TerminalSecFilingsData>("terminal-sec-filings.json", 3 * 24 * 60 * 60_000);
          const headers = {
            Accept: "application/json",
            "User-Agent": "PRICEB.TC Terminal contact@foreign.rodeo",
          };
          const groups: SecFilingItem[][] = [];
          const chunkSize = 3;
          for (let i = 0; i < SEC_ISSUERS.length; i += chunkSize) {
            const chunk = SEC_ISSUERS.slice(i, i + chunkSize);
            const batch = await Promise.all(
              chunk.map(async (spec) => {
                try {
                  const res = await this.fetcher(`https://data.sec.gov/submissions/CIK${spec.cik}.json`, {
                    headers,
                    signal: AbortSignal.timeout(5_500),
                  });
                  if (!res.ok) return [] as SecFilingItem[];
                  const json = await res.json();
                  return parseSecSubmissions(json, spec, 4);
                } catch {
                  return [] as SecFilingItem[];
                }
              }),
            );
            groups.push(...batch);
          }
          const filings = groups
            .flat()
            .sort((a, b) => b.filingDate.localeCompare(a.filingDate))
            .slice(0, 28);
          if (filings.length > 0) {
            const data: TerminalSecFilingsData = {
              filings,
              source: "sec-edgar",
              updatedAt: new Date(this.now()).toISOString(),
            };
            await this.saveDiskCache("terminal-sec-filings.json", data);
            return data;
          }
          return (
            disk ?? {
              filings: [],
              source: "sec-edgar",
              updatedAt: new Date(this.now()).toISOString(),
            }
          );
        },
      );
    } catch {
      return (
        this.secFilingsCache?.value ?? {
          filings: [],
          source: "sec-edgar",
          updatedAt: new Date(this.now()).toISOString(),
        }
      );
    }
  }

  private async getUsMacro(): Promise<TerminalUsMacroData> {
    try {
      return await this.cached(
        () => this.usMacroCache,
        (next) => { this.usMacroCache = next; },
        6 * 60 * 60_000,
        async () => {
          const disk = await this.loadDiskCache<TerminalUsMacroData>("terminal-us-macro.json", 7 * 24 * 60 * 60_000);
          const fetched = await Promise.all(
            FRED_SERIES.map(async (spec) => {
              try {
                const res = await this.fetcher(`https://fred.stlouisfed.org/graph/fredgraph.csv?id=${spec.id}&cosd=2024-01-01`, {
                  headers: { Accept: "text/csv", "User-Agent": "priceb.tc/1.0" },
                  signal: AbortSignal.timeout(5_500),
                });
                if (!res.ok) return null;
                const csv = await res.text();
                return parseFredCsvSeries(csv, spec);
              } catch {
                return null;
              }
            }),
          );
          const indicators = fetched.filter((i): i is UsMacroIndicator => i !== null);
          const nextFomc = upcomingFomcEvents(this.now());
          if (indicators.length > 0) {
            const data: TerminalUsMacroData = {
              indicators,
              nextFomc,
              source: "fred",
              updatedAt: new Date(this.now()).toISOString(),
            };
            await this.saveDiskCache("terminal-us-macro.json", data);
            return data;
          }
          return (
            disk
              ? { ...disk, nextFomc }
              : {
                  indicators: [],
                  nextFomc,
                  source: "fred",
                  updatedAt: new Date(this.now()).toISOString(),
                }
          );
        },
      );
    } catch {
      return (
        this.usMacroCache?.value ?? {
          indicators: [],
          nextFomc: upcomingFomcEvents(this.now()),
          source: "fred",
          updatedAt: new Date(this.now()).toISOString(),
        }
      );
    }
  }

  private async getOptionsVenues(
    btcPriceUsd: number | null,
    btcSnapshot: (MarketSnapshot & { sources?: VenueSource[] }) | null,
  ): Promise<TerminalOptionsVenuesData> {
    try {
      return await this.cached(
        () => this.optionsVenuesCache,
        (next) => { this.optionsVenuesCache = next; },
        60_000,
        async () => {
          const venues: VenueSpotQuote[] = [];
          const pushVenue = (venue: string, pair: string, price: number, bid: number | null = null, ask: number | null = null) => {
            if (!Number.isFinite(price) || price <= 0) return;
            const deltaVsIndexUsd = btcPriceUsd && btcPriceUsd > 0 ? Number((price - btcPriceUsd).toFixed(2)) : null;
            const deltaVsIndexBps = btcPriceUsd && btcPriceUsd > 0 ? Number((((price - btcPriceUsd) / btcPriceUsd) * 10_000).toFixed(1)) : null;
            venues.push({
              venue,
              pair,
              price: Number(price.toFixed(2)),
              bid: bid != null && Number.isFinite(bid) ? Number(bid.toFixed(2)) : null,
              ask: ask != null && Number.isFinite(ask) ? Number(ask.toFixed(2)) : null,
              deltaVsIndexUsd,
              deltaVsIndexBps,
            });
          };

          const cbSrc = btcSnapshot?.sources?.find((s) => s.id === "coinbase" && s.ok);
          const bnSrc = btcSnapshot?.sources?.find((s) => s.id === "binance" && s.ok);
          if (cbSrc) pushVenue("Coinbase", "BTC-USD", Number(cbSrc.price));
          if (bnSrc) pushVenue("Binance", "BTCUSDT", Number(bnSrc.price));

          const [kraken, bitstamp, okx, deribit] = await Promise.all([
            this.fetchJson<{ result?: Record<string, { c?: string[]; b?: string[]; a?: string[] }> }>(
              "https://api.kraken.com/0/public/Ticker?pair=XBTUSD",
              4_000,
            ).catch(() => null),
            this.fetchJson<{ last?: string; bid?: string; ask?: string }>(
              "https://www.bitstamp.net/api/v2/ticker/btcusd/",
              4_000,
            ).catch(() => null),
            this.fetchJson<{ data?: Array<{ last?: string; bidPx?: string; askPx?: string }> }>(
              "https://www.okx.com/api/v5/market/ticker?instId=BTC-USDT",
              4_000,
            ).catch(() => null),
            this.fetchJson<unknown>(
              "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=BTC&kind=option",
              5_000,
            ).catch(() => null),
          ]);

          const krakenPair = kraken?.result ? Object.values(kraken.result)[0] : null;
          if (krakenPair?.c?.[0]) {
            pushVenue("Kraken", "XBT/USD", Number(krakenPair.c[0]), Number(krakenPair.b?.[0] ?? NaN), Number(krakenPair.a?.[0] ?? NaN));
          }
          if (bitstamp?.last) {
            pushVenue("Bitstamp", "BTC/USD", Number(bitstamp.last), Number(bitstamp.bid ?? NaN), Number(bitstamp.ask ?? NaN));
          }
          const okxRow = okx?.data?.[0];
          if (okxRow?.last) {
            pushVenue("OKX", "BTC-USDT", Number(okxRow.last), Number(okxRow.bidPx ?? NaN), Number(okxRow.askPx ?? NaN));
          }

          venues.sort((a, b) => b.price - a.price);
          let maxSpreadUsd: number | null = null;
          let maxSpreadBps: number | null = null;
          if (venues.length >= 2) {
            const hi = venues[0]!.price;
            const lo = venues[venues.length - 1]!.price;
            maxSpreadUsd = Number((hi - lo).toFixed(2));
            maxSpreadBps = lo > 0 ? Number((((hi - lo) / lo) * 10_000).toFixed(1)) : null;
          }

          const options = parseDeribitOptionsSummary(deribit, btcPriceUsd);
          return {
            venues,
            maxSpreadUsd,
            maxSpreadBps,
            options,
            updatedAt: new Date(this.now()).toISOString(),
          };
        },
      );
    } catch {
      return (
        this.optionsVenuesCache?.value ?? {
          venues: [],
          maxSpreadUsd: null,
          maxSpreadBps: null,
          options: null,
          updatedAt: new Date(this.now()).toISOString(),
        }
      );
    }
  }

  private async getNews(): Promise<TerminalNewsItem[]> {
    try {
      return await this.cached(
        () => this.newsCache,
        (next) => { this.newsCache = next; },
        5 * 60_000,
        async () => {
          const all = await Promise.all(
            MARKET_RSS_FEEDS.map(async (feed) => {
              try {
                const res = await this.fetcher(feed.url, {
                  headers: { Accept: "application/rss+xml, application/xml, text/xml", "User-Agent": "priceb.tc/1.0" },
                  signal: AbortSignal.timeout(5_000),
                });
                if (!res.ok) return [];
                const xml = await res.text();
                return parseRssHeadlines(xml, feed.source, 5, feed.topic);
              } catch {
                return [];
              }
            }),
          );
          const seenTitles = new Set<string>();
          const seenUrls = new Set<string>();
          return all
            .flat()
            .sort((a, b) => (Date.parse(b.publishedAt ?? "") || 0) - (Date.parse(a.publishedAt ?? "") || 0))
            .filter((item) => {
              const normTitle = item.title.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 60);
              const normUrl = item.url.toLowerCase();
              if (seenUrls.has(normUrl) || (normTitle.length >= 16 && seenTitles.has(normTitle))) return false;
              seenUrls.add(normUrl);
              if (normTitle.length >= 16) seenTitles.add(normTitle);
              return true;
            })
            .slice(0, 32);
        },
      );
    } catch {
      return this.newsCache?.value ?? [];
    }
  }

  private async fetchCoinbaseOrderBook(): Promise<TerminalFlowSnapshot["orderBook"]> {
    try {
      const book = await this.fetchJson<{
        bids?: Array<[string, string, number]>;
        asks?: Array<[string, string, number]>;
      }>("https://api.exchange.coinbase.com/products/BTC-USD/book?level=2", 4_000);

      const mapSide = (raw: Array<[string, string, number]> | undefined): OrderBookLevel[] => {
        let running = 0;
        return (raw ?? []).slice(0, 10).flatMap(([p, s]) => {
          const price = Number(p);
          const size = Number(s);
          if (!Number.isFinite(price) || !Number.isFinite(size)) return [];
          running += size;
          return [{ price, size: Number(size.toFixed(4)), total: Number(running.toFixed(4)) }];
        });
      };

      const bids = mapSide(book.bids);
      const asks = mapSide(book.asks);
      if (!bids.length || !asks.length) return null;

      const bidTotalBtc = Number(bids.reduce((sum, l) => sum + l.size, 0).toFixed(3));
      const askTotalBtc = Number(asks.reduce((sum, l) => sum + l.size, 0).toFixed(3));
      const total = bidTotalBtc + askTotalBtc;
      const spreadUsd = Number((asks[0]!.price - bids[0]!.price).toFixed(2));

      return {
        bids,
        asks,
        bidTotalBtc,
        askTotalBtc,
        bidRatioPercent: total > 0 ? Math.round((bidTotalBtc / total) * 100) : 50,
        spreadUsd,
      };
    } catch {
      return null;
    }
  }

  private async fetchCoinbaseTrades(): Promise<TapeTrade[]> {
    try {
      const rows = await this.fetchJson<Array<{
        trade_id: number;
        price: string;
        size: string;
        side: "buy" | "sell";
        time: string;
      }>>("https://api.exchange.coinbase.com/products/BTC-USD/trades?limit=25", 4_000);

      if (!Array.isArray(rows)) return [];
      return rows.flatMap((row) => {
        const price = Number(row.price);
        const size = Number(row.size);
        if (!Number.isFinite(price) || !Number.isFinite(size)) return [];
        const usdValue = price * size;
        // Coinbase 'side' is maker side; taker side is the opposite.
        const takerSide: "buy" | "sell" = row.side === "sell" ? "buy" : "sell";
        return [{
          id: String(row.trade_id),
          price,
          size: Number(size.toFixed(5)),
          usdValue: Math.round(usdValue),
          side: takerSide,
          time: row.time,
          isWhale: usdValue >= 25_000,
        }];
      });
    } catch {
      return [];
    }
  }

  private async loadDiskCache<T>(filename: string, maxAgeMs: number): Promise<T | null> {
    if (!this.dataDir) return null;
    try {
      const raw = await readFile(join(this.dataDir, filename), "utf8");
      const parsed = JSON.parse(raw) as { savedAt: number; data: T };
      if (this.now() - parsed.savedAt <= maxAgeMs) return parsed.data;
    } catch {
      /* Missing or stale disk cache */
    }
    return null;
  }

  private async saveDiskCache<T>(filename: string, data: T): Promise<void> {
    if (!this.dataDir) return;
    try {
      await mkdir(this.dataDir, { recursive: true });
      const target = join(this.dataDir, filename);
      const tmp = `${target}.${process.pid}.tmp`;
      await writeFile(tmp, JSON.stringify({ savedAt: this.now(), data }), { mode: 0o600 });
      await rename(tmp, target);
    } catch {
      /* Optional disk persistence */
    }
  }
}

export function createTerminalService(market: MarketSnapshotReader, dataDir?: string): TerminalService {
  return new TerminalService({
    dataDir,
    getBtcSnapshot: () => market.getSnapshot(),
  });
}
