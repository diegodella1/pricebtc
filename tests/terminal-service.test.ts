import { describe, expect, it, vi } from "vitest";
import {
  assessTradeChokepoints,
  classifyPredictionTopic,
  classifySecurityItem,
  estimateCirculatingBtc,
  parseNasdaqEarnings,
  parseNasdaqIpos,
  parseRssHeadlines,
  parseYoutubeLiveHtml,
  TerminalService,
} from "../src/server/services/terminal-service.js";
import { TERMINAL_TV_CHANNELS } from "../src/shared/terminal-contracts.js";

describe("TerminalService helpers", () => {
  it("estimates deterministic circulating BTC supply from block height", () => {
    expect(estimateCirculatingBtc(210_000)).toBe(10_500_000);
    expect(estimateCirculatingBtc(420_000)).toBe(15_750_000);
    expect(estimateCirculatingBtc(840_000)).toBe(19_687_500);
    expect(estimateCirculatingBtc(900_000)).toBeGreaterThan(19_800_000);
    expect(estimateCirculatingBtc(900_000)).toBeLessThan(21_000_000);
  });

  it("parses RSS headlines and strips unsafe URLs and HTML tags", () => {
    const xml = `
      <rss><channel>
        <item>
          <title><![CDATA[Bitcoin breaks <b>$100k</b> &amp; surges]]></title>
          <link>https://example.com/btc-100k</link>
          <pubDate>Mon, 25 Dec 2026 12:00:00 GMT</pubDate>
        </item>
        <item>
          <title>Bad XSS item</title>
          <link>javascript:alert(1)</link>
        </item>
      </channel></rss>
    `;
    const items = parseRssHeadlines(xml, "TestWire");
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual({
      title: "Bitcoin breaks $100k & surges",
      url: "https://example.com/btc-100k",
      source: "TestWire",
      publishedAt: "2026-12-25T12:00:00.000Z",
    });
  });

  it("classifies maritime trade chokepoints honestly from live headlines", () => {
    const statuses = assessTradeChokepoints([
      {
        title: "Container ships rerouted after drone strike in Red Sea",
        url: "https://gcaptain.com/red-sea-strike",
        source: "gCaptain Maritime",
        publishedAt: "2026-12-25T11:00:00Z",
        topic: "maritime",
      },
      {
        title: "Panama Canal transit bookings steady as winter season begins",
        url: "https://gcaptain.com/panama-steady",
        source: "gCaptain Maritime",
        publishedAt: "2026-12-25T10:00:00Z",
        topic: "maritime",
      },
    ]);

    const redSea = statuses.find((s) => s.id === "red-sea");
    const panama = statuses.find((s) => s.id === "panama");
    const hormuz = statuses.find((s) => s.id === "hormuz");

    expect(redSea?.status).toBe("disrupted");
    expect(redSea?.latestHeadline?.url).toBe("https://gcaptain.com/red-sea-strike");
    expect(panama?.status).toBe("watch");
    expect(panama?.headlineCount).toBe(1);
    expect(hormuz?.status).toBe("normal");
    expect(hormuz?.latestHeadline).toBeNull();
  });

  it("classifies AI threats, crypto hacks, and CISA/CVE zero-days accurately", () => {
    expect(classifySecurityItem("New prompt injection attack targets enterprise LLM agents", "BleepingComputer")).toEqual({
      category: "ai-threat",
      severity: "high",
    });
    expect(classifySecurityItem("DeFi bridge drained for $42M in smart contract exploit", "Rekt News")).toEqual({
      category: "crypto-hack",
      severity: "critical",
    });
    expect(classifySecurityItem("Emergency patch for actively exploited CVE-2026-4242 RCE flaw", "The Hacker News")).toEqual({
      category: "zero-day",
      severity: "critical",
      cveId: "CVE-2026-4242",
    });
  });

  it("classifies Polymarket prediction topics and parses public treasury & prediction endpoints", async () => {
    expect(classifyPredictionTopic("Will Bitcoin break $150k by December?")).toBe("crypto");
    expect(classifyPredictionTopic("Will the Fed increase interest rates by 25 bps?")).toBe("macro");
    expect(classifyPredictionTopic("US strike on Cuba by December 31?")).toBe("geopolitics");
    expect(classifyPredictionTopic("Will the Fed cut rates at the next FOMC meeting?")).toBe("macro");
    expect(classifyPredictionTopic("Will a ceasefire hold in Ukraine this quarter?")).toBe("geopolitics");

    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("gamma-api.polymarket.com")) {
        return new Response(JSON.stringify([
          {
            id: "42",
            question: "Will Bitcoin reach $150k?",
            slug: "btc-150k",
            outcomes: "[\"Yes\", \"No\"]",
            outcomePrices: "[\"0.635\", \"0.365\"]",
            volume24hr: 2_400_000,
            liquidityNum: 850_000,
          },
          {
            id: "43",
            question: "Will the Fed cut rates next FOMC?",
            slug: "fed-cut",
            outcomes: "[\"No\", \"Yes\"]",
            outcomePrices: "[\"0.72\", \"0.28\"]",
            volume24hr: 1_500_000,
            liquidityNum: 500_000,
          },
          {
            id: "44",
            question: "Lakers vs Celtics",
            slug: "lakers-celtics",
            outcomes: "[\"Lakers\", \"Celtics\"]",
            outcomePrices: "[\"0.55\", \"0.45\"]",
            volume24hr: 5_000_000,
            liquidityNum: 1_000_000,
          },
        ]));
      }
      if (url.includes("public_treasury/bitcoin")) {
        return new Response(JSON.stringify({
          total_holdings: 500_000,
          total_value_usd: 45_000_000_000,
          companies: [
            { name: "Strategy", symbol: "MSTR", country: "US", total_holdings: 400_000, total_entry_value_usd: 25_000_000_000 },
          ],
        }));
      }
      return new Response("{}", { status: 404 });
    });

    const service = new TerminalService({
      fetcher: fetcher as typeof fetch,
      getBtcSnapshot: () => ({
        priceUsd: "100000",
        change24h: 1.0,
        marketTimestamp: "2026-12-25T12:00:00Z",
        receivedAt: "2026-12-25T12:00:00Z",
        sequence: 1,
      }),
    });

    const snap = await service.getSnapshot();
    expect(snap.predictions.markets).toHaveLength(2);
    expect(snap.predictions.markets[0]).toMatchObject({
      yesPercent: 63.5,
      category: "crypto",
      url: "https://polymarket.com/event/btc-150k",
    });
    expect(snap.predictions.markets[1]).toMatchObject({
      yesPercent: 28,
      category: "macro",
      url: "https://polymarket.com/event/fed-cut",
    });
    expect(snap.treasuries?.totalHoldingsBtc).toBe(500_000);
    expect(snap.treasuries?.totalValueUsd).toBe(50_000_000_000);
    expect(snap.treasuries?.companies[0]?.currentValueUsd).toBe(40_000_000_000);
  });

  it("parses Nasdaq earnings & IPO calendars and Yahoo symbol charts", async () => {
    const earnings = parseNasdaqEarnings(
      {
        data: {
          rows: [
            { symbol: "NVDA", name: "NVIDIA Corp", time: "time-after-hours", epsForecast: "$0.89", marketCap: "$3.4T", fiscalQuarterEnding: "Oct/2026" },
            { symbol: "JPM", name: "JPMorgan Chase", time: "time-pre-market", epsForecast: "$4.12", marketCap: "$650B" },
          ],
        },
      },
      "2026-12-28",
    );
    expect(earnings).toHaveLength(2);
    expect(earnings[0]).toMatchObject({ symbol: "NVDA", time: "AMC", epsForecast: "$0.89", date: "2026-12-28" });
    expect(earnings[1]).toMatchObject({ symbol: "JPM", time: "BMO" });

    const ipos = parseNasdaqIpos({
      data: {
        upcoming: {
          upcomingTable: {
            rows: [{ proposedTickerSymbol: "ACME", companyName: "Acme AI Inc.", proposedExchange: "NASDAQ", proposedSharePrice: "$18-$20", expectedPriceDate: "12/30/2026" }],
          },
        },
        priced: {
          rows: [{ proposedTickerSymbol: "FINX", companyName: "FinX Corp", proposedExchange: "NYSE", proposedSharePrice: "$24.00", pricedDate: "12/20/2026" }],
        },
      },
    });
    expect(ipos).toHaveLength(2);
    expect(ipos[0]).toMatchObject({ symbol: "ACME", status: "upcoming", priceRange: "$18-$20" });
    expect(ipos[1]).toMatchObject({ symbol: "FINX", status: "priced" });

    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("finance/chart/NVDA")) {
        return new Response(
          JSON.stringify({
            chart: {
              result: [
                {
                  meta: { symbol: "NVDA", shortName: "NVIDIA Corporation", currency: "USD", regularMarketPrice: 145.5, chartPreviousClose: 140.0 },
                  timestamp: [1766500000, 1766586400],
                  indicators: { quote: [{ open: [140, 143], high: [144, 146], low: [139, 142], close: [143, 145.5], volume: [42000000, 51000000] }] },
                },
              ],
            },
          }),
        );
      }
      return new Response("{}", { status: 404 });
    });

    const service = new TerminalService({ fetcher: fetcher as typeof fetch });
    const chart = await service.getSymbolChart("nvda", "1mo");
    expect(chart).not.toBeNull();
    expect(chart?.symbol).toBe("NVDA");
    expect(chart?.price).toBe(145.5);
    expect(chart?.changePercent).toBe(3.93);
    expect(chart?.points).toHaveLength(2);
    expect(await service.getSymbolChart("INVALID SYMBOL!!", "1mo")).toBeNull();
  });

  it("filters World Bank regional aggregates and merges GDP, inflation, and growth for sovereign countries", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/v2/country?format=json")) {
        return new Response(JSON.stringify([
          { page: 1 },
          [
            { id: "WLD", iso2Code: "1W", name: "World", region: { id: "NA", value: "Aggregates" } },
            { id: "USA", iso2Code: "US", name: "United States", region: { id: "NAC", value: "North America" } },
            { id: "ARG", iso2Code: "AR", name: "Argentina", region: { id: "LCN", value: "Latin America & Caribbean" } },
          ],
        ]));
      }
      if (url.includes("NY.GDP.MKTP.CD")) {
        return new Response(JSON.stringify([
          { page: 1 },
          [
            { countryiso3code: "USA", value: 29_000_000_000_000, date: "2024" },
            { countryiso3code: "ARG", value: 640_000_000_000, date: "2024" },
          ],
        ]));
      }
      if (url.includes("FP.CPI.TOTL.ZG")) {
        return new Response(JSON.stringify([
          { page: 1 },
          [
            { countryiso3code: "USA", value: 2.95, date: "2024" },
            { countryiso3code: "ARG", value: 117.8, date: "2024" },
          ],
        ]));
      }
      if (url.includes("NY.GDP.MKTP.KD.ZG")) {
        return new Response(JSON.stringify([
          { page: 1 },
          [
            { countryiso3code: "USA", value: 2.8, date: "2024" },
            { countryiso3code: "ARG", value: -1.7, date: "2024" },
          ],
        ]));
      }
      return new Response("{}", { status: 404 });
    });

    const service = new TerminalService({
      fetcher: fetcher as typeof fetch,
      getBtcSnapshot: () => ({
        priceUsd: "100000",
        change24h: 2.0,
        marketTimestamp: "2026-12-25T12:00:00Z",
        receivedAt: "2026-12-25T12:00:00Z",
        sequence: 1,
      }),
    });

    const snap = await service.getSnapshot();
    expect(snap.countries).toHaveLength(2);
    expect(snap.countries.map((c) => c.code)).toEqual(["USA", "ARG"]);
    expect(snap.countries[1]?.inflationPercent).toBe(117.8);
    expect(snap.countries[1]?.gdpGrowthPercent).toBe(-1.7);
    expect(snap.gdp.map((g) => g.code)).toEqual(["USA", "ARG"]);
  });

  it("computes Coinbase Premium and order book imbalance cleanly", async () => {
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/book?level=2")) {
        return new Response(JSON.stringify({
          bids: [["96400", "3.0", 2], ["96390", "2.0", 1]],
          asks: [["96410", "1.0", 1], ["96420", "1.0", 1]],
        }));
      }
      if (url.includes("/trades")) {
        return new Response(JSON.stringify([
          { trade_id: 101, price: "96405", size: "0.5", side: "sell", time: "2026-12-25T12:00:00Z" },
        ]));
      }
      return new Response("{}", { status: 404 });
    });

    const service = new TerminalService({
      fetcher: fetcher as typeof fetch,
      getBtcSnapshot: () => ({
        priceUsd: "96405",
        change24h: 1.5,
        marketTimestamp: "2026-12-25T12:00:00Z",
        receivedAt: "2026-12-25T12:00:00Z",
        sequence: 1,
        sources: [
          { id: "coinbase", pair: "BTC-USD", price: "96420", ok: true, asOf: "2026-12-25T12:00:00Z" },
          { id: "binance", pair: "BTCUSDT", price: "96400", ok: true, asOf: "2026-12-25T12:00:00Z" },
        ],
      }),
    });

    const flow = await service.getFlow();
    expect(flow.coinbasePremiumUsd).toBe(20);
    expect(flow.orderBook?.bidTotalBtc).toBe(5);
    expect(flow.orderBook?.askTotalBtc).toBe(2);
    expect(flow.orderBook?.spreadUsd).toBe(10);
    expect(flow.trades[0]?.side).toBe("buy");
    expect(flow.trades[0]?.isWhale).toBe(true);
  });

  it("parses active YouTube Live videoId and falls back cleanly when offline or unembeddable", () => {
    const bloomberg = TERMINAL_TV_CHANNELS[0];
    const liveHtml = `
      <html><head>
        <title>Bloomberg This Weekend &amp; Markets - YouTube</title>
        <link rel="canonical" href="https://www.youtube.com/watch?v=cJTceLgZSyU">
      </head><body>
        "playabilityStatus":{"status":"OK","playableInEmbed":true},"isLive":true
      </body></html>
    `;
    const parsed = parseYoutubeLiveHtml(liveHtml, bloomberg, "2026-12-26T12:00:00Z");
    expect(parsed.videoId).toBe("cJTceLgZSyU");
    expect(parsed.embedUrl).toBe("https://www.youtube-nocookie.com/embed/cJTceLgZSyU?autoplay=1&mute=1");
    expect(parsed.watchUrl).toBe("https://www.youtube.com/watch?v=cJTceLgZSyU");
    expect(parsed.title).toBe("Bloomberg This Weekend & Markets");
    expect(parsed.isLive).toBe(true);
    expect(parsed.playableInEmbed).toBe(true);

    const offlineHtml = `
      <html><head>
        <title>Bloomberg Television - YouTube</title>
        <link rel="canonical" href="https://www.youtube.com/channel/UCIALMKvObZNtJ6AmdCLP7Lg">
      </head><body></body></html>
    `;
    const offline = parseYoutubeLiveHtml(offlineHtml, bloomberg, "2026-12-26T12:00:00Z");
    expect(offline.videoId).toBeNull();
    expect(offline.embedUrl).toContain("live_stream?channel=UCIALMKvObZNtJ6AmdCLP7Lg");
    expect(offline.isLive).toBe(false);

    const unembeddableHtml = `
      <html><head>
        <link rel="canonical" href="https://www.youtube.com/watch?v=abcDEF12345">
      </head><body>"playabilityStatus":{"status":"OK","playableInEmbed":false},"isLive":true</body></html>
    `;
    const blocked = parseYoutubeLiveHtml(unembeddableHtml, bloomberg, "2026-12-26T12:00:00Z");
    expect(blocked.videoId).toBeNull();
    expect(blocked.playableInEmbed).toBe(false);
    expect(blocked.watchUrl).toBe("https://www.youtube.com/watch?v=abcDEF12345");
  });

  it("resolves, caches, refreshes, and allowlists Live TV channels in TerminalService", async () => {
    let clock = 1_766_750_000_000;
    let callCount = 0;
    const fetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/channel/UCIALMKvObZNtJ6AmdCLP7Lg/live")) {
        callCount += 1;
        const vid = callCount === 1 ? "cJTceLgZSyU" : "nEWvIdEo987";
        return new Response(
          `<title>Bloomberg Live #${callCount} - YouTube</title><link rel="canonical" href="https://www.youtube.com/watch?v=${vid}">"playabilityStatus":{"status":"OK","playableInEmbed":true},"isLive":true`,
        );
      }
      return new Response("Not Found", { status: 404 });
    });

    const service = new TerminalService({ fetcher: fetcher as typeof fetch, now: () => clock });
    expect(await service.resolveTvStream("https://evil.example/ssrf")).toBeNull();

    const first = await service.resolveTvStream("bloomberg");
    expect(first?.videoId).toBe("cJTceLgZSyU");
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Cached within TTL
    const cached = await service.resolveTvStream("bloomberg");
    expect(cached?.videoId).toBe("cJTceLgZSyU");
    expect(fetcher).toHaveBeenCalledTimes(1);

    // Cooldown prevents spamming YouTube within 15s even with forceRefresh
    const throttled = await service.resolveTvStream("bloomberg", true);
    expect(throttled?.videoId).toBe("cJTceLgZSyU");
    expect(fetcher).toHaveBeenCalledTimes(1);

    // After 20s, forceRefresh picks up the rotated broadcast videoId
    clock += 20_000;
    const rotated = await service.resolveTvStream("bloomberg", true);
    expect(rotated?.videoId).toBe("nEWvIdEo987");
    expect(rotated?.embedUrl).toBe("https://www.youtube-nocookie.com/embed/nEWvIdEo987?autoplay=1&mute=1");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
