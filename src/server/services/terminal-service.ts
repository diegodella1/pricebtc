import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { MarketSnapshot, VenueSource } from "../../shared/contracts.js";
import type {
  OrderBookLevel,
  TapeTrade,
  TerminalDerivativesData,
  TerminalFlowSnapshot,
  TerminalGdpEntry,
  TerminalMarketQuote,
  TerminalNetworkData,
  TerminalNewsItem,
  TerminalSentimentData,
  TerminalSnapshot,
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
  currency: string;
  unit?: string;
}> = [
  // Global Indices
  { symbol: "^GSPC", displaySymbol: "SPX", name: "S&P 500", category: "index", currency: "USD" },
  { symbol: "^NDX", displaySymbol: "NDX", name: "Nasdaq 100", category: "index", currency: "USD" },
  { symbol: "^DJI", displaySymbol: "DJI", name: "Dow Jones", category: "index", currency: "USD" },
  { symbol: "^VIX", displaySymbol: "VIX", name: "CBOE Volatility", category: "index", currency: "PTS" },
  { symbol: "DX-Y.NYB", displaySymbol: "DXY", name: "US Dollar Index", category: "index", currency: "PTS" },
  // Commodities & Metals
  { symbol: "GC=F", displaySymbol: "XAU", name: "Gold", category: "commodity", currency: "USD", unit: "/oz" },
  { symbol: "SI=F", displaySymbol: "XAG", name: "Silver", category: "commodity", currency: "USD", unit: "/oz" },
  { symbol: "CL=F", displaySymbol: "WTI", name: "Crude Oil WTI", category: "commodity", currency: "USD", unit: "/bbl" },
  { symbol: "BZ=F", displaySymbol: "BRENT", name: "Brent Crude", category: "commodity", currency: "USD", unit: "/bbl" },
  { symbol: "HG=F", displaySymbol: "COPPER", name: "Copper", category: "commodity", currency: "USD", unit: "/lb" },
  { symbol: "NG=F", displaySymbol: "NATGAS", name: "Natural Gas", category: "commodity", currency: "USD", unit: "/MMBtu" },
  // Bitcoin Proxies & Big Tech Stocks
  { symbol: "IBIT", displaySymbol: "IBIT", name: "iShares BTC ETF", category: "stock", currency: "USD" },
  { symbol: "MSTR", displaySymbol: "MSTR", name: "Strategy", category: "stock", currency: "USD" },
  { symbol: "COIN", displaySymbol: "COIN", name: "Coinbase", category: "stock", currency: "USD" },
  { symbol: "MARA", displaySymbol: "MARA", name: "MARA Holdings", category: "stock", currency: "USD" },
  { symbol: "NVDA", displaySymbol: "NVDA", name: "NVIDIA", category: "stock", currency: "USD" },
  { symbol: "AAPL", displaySymbol: "AAPL", name: "Apple", category: "stock", currency: "USD" },
  { symbol: "MSFT", displaySymbol: "MSFT", name: "Microsoft", category: "stock", currency: "USD" },
  { symbol: "TSLA", displaySymbol: "TSLA", name: "Tesla", category: "stock", currency: "USD" },
  // Treasury Rates
  { symbol: "^TNX", displaySymbol: "US10Y", name: "US 10Y Treasury", category: "rate", currency: "%", unit: "%" },
  { symbol: "^FVX", displaySymbol: "US5Y", name: "US 5Y Treasury", category: "rate", currency: "%", unit: "%" },
];

const RSS_FEEDS = [
  { source: "CoinDesk", url: "https://www.coindesk.com/arc/outboundfeeds/rss/" },
  { source: "Bitcoin Magazine", url: "https://bitcoinmagazine.com/.rss/full/" },
  { source: "CNBC Markets", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258" },
] as const;

const WORLD_BANK_GDP_URL =
  "https://api.worldbank.org/v2/country/USA;CHN;DEU;JPN;IND;GBR;BRA;MEX;ARG/indicator/NY.GDP.MKTP.CD?format=json&mrv=1&per_page=20";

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
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&apos;", "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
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

export function parseRssHeadlines(xml: string, source: string, limit = 6): TerminalNewsItem[] {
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
    items.push({ title, url, source, publishedAt });
  }
  return items;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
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
  private gdpCache: CacheEntry<TerminalGdpEntry[]> | null = null;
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

    const [network, derivatives, sentiment, markets, gdp, news] = await Promise.all([
      this.getNetwork(btcPriceUsd),
      this.getDerivatives(),
      this.getSentiment(),
      this.getMarkets(),
      this.getGdp(),
      this.getNews(),
    ]);

    const circulating = network?.supply.circulating ?? estimateCirculatingBtc(890_000);
    const btcMarketCapUsd = btcPriceUsd && btcPriceUsd > 0 ? Math.round(btcPriceUsd * circulating) : null;
    const goldQuote = markets.find((m) => m.displaySymbol === "XAU");
    const btcInGoldOz =
      btcPriceUsd && goldQuote && goldQuote.price > 0
        ? Number((btcPriceUsd / goldQuote.price).toFixed(2))
        : null;

    return {
      updatedAt: new Date(this.now()).toISOString(),
      btcMarketCapUsd,
      btcInGoldOz,
      network,
      derivatives,
      sentiment,
      markets,
      gdp,
      news,
    };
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
    if (current && t < current.expiresAt) return current.value;
    if (current?.inflight) return current.inflight;

    const promise = loader()
      .then((value) => {
        setEntry({ value, expiresAt: this.now() + ttlMs });
        return value;
      })
      .catch(() => {
        if (current) {
          setEntry({ value: current.value, expiresAt: this.now() + Math.min(ttlMs, 30_000) });
          return current.value;
        }
        throw new Error("Upstream unavailable");
      });

    if (current) {
      setEntry({ ...current, inflight: promise });
    }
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
          const chunkSize = 5;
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
                        };
                      }>;
                    };
                  }>(`https://query1.finance.yahoo.com/v8/finance/chart/${encoded}?interval=1d&range=2d`, 5_000);
                  const meta = data.chart?.result?.[0]?.meta;
                  const price = meta?.regularMarketPrice;
                  if (typeof price !== "number" || !Number.isFinite(price)) return null;
                  const prev = meta?.chartPreviousClose ?? meta?.previousClose;
                  const changePercent =
                    typeof prev === "number" && Number.isFinite(prev) && prev > 0
                      ? Number((((price - prev) / prev) * 100).toFixed(2))
                      : null;
                  return {
                    symbol: spec.symbol,
                    displaySymbol: spec.displaySymbol,
                    name: spec.name,
                    category: spec.category,
                    price,
                    changePercent,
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

  private async getGdp(): Promise<TerminalGdpEntry[]> {
    try {
      return await this.cached(
        () => this.gdpCache,
        (next) => { this.gdpCache = next; },
        24 * 60 * 60_000,
        async () => {
          const disk = await this.loadDiskCache<TerminalGdpEntry[]>("terminal-gdp.json", 7 * 24 * 60 * 60_000);
          try {
            const payload = await this.fetchJson<[unknown, Array<{
              countryiso3code: string;
              country: { value: string };
              value: number | null;
              date: string;
            }>]>(WORLD_BANK_GDP_URL, 8_000);
            const rows = Array.isArray(payload?.[1]) ? payload[1] : [];
            const entries = rows
              .filter((r) => typeof r.value === "number" && Number.isFinite(r.value) && r.value > 0)
              .map((r) => ({
                code: r.countryiso3code,
                country: r.country.value,
                gdpUsd: Math.round(r.value!),
                year: r.date,
              }))
              .sort((a, b) => b.gdpUsd - a.gdpUsd);
            if (entries.length > 0) {
              await this.saveDiskCache("terminal-gdp.json", entries);
              return entries;
            }
          } catch {
            if (disk) return disk;
          }
          return disk ?? [];
        },
      );
    } catch {
      return this.gdpCache?.value ?? [];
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
            RSS_FEEDS.map(async (feed) => {
              try {
                const res = await this.fetcher(feed.url, {
                  headers: { Accept: "application/rss+xml, application/xml, text/xml", "User-Agent": "priceb.tc/1.0" },
                  signal: AbortSignal.timeout(5_000),
                });
                if (!res.ok) return [];
                const xml = await res.text();
                return parseRssHeadlines(xml, feed.source, 6);
              } catch {
                return [];
              }
            }),
          );
          return all
            .flat()
            .sort((a, b) => (Date.parse(b.publishedAt ?? "") || 0) - (Date.parse(a.publishedAt ?? "") || 0))
            .slice(0, 16);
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
