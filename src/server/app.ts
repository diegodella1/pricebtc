import { fetchZones, type ZoneSnapshot } from "../shared/liquidations.js";
import { readFile } from "node:fs/promises";
import seoPages from "../shared/seo-pages.json";
import { renderPriceSnapshot, renderPriceMarkdown, renderTerminalSnapshot, injectOgMeta } from "./seo.js";
import { generateOgImage } from "./og-image.js";
import { join } from "node:path";
import type { Pool } from "pg";

import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyServerOptions,
} from "fastify";
import { z } from "zod";

import type { CurrencyInfo, FeedState, HistoryPayload, HistoryPoint, MarketSnapshot, PriceObservation } from "../shared/contracts.js";
import { HISTORY_RANGES, type HistoryRange } from "../shared/widget-config.js";
import type { FxService } from "./services/fx-service.js";
import { createPricePayload } from "./services/pricing.js";
import { StreamCapacityError, type StreamRegistry } from "./services/sse-hub.js";
import type { BidService } from "./sats-bid/service.js";
import { registerBidRoutes } from "./sats-bid/routes.js";
import { bidConfig } from "./sats-bid/config.js";
import { getClaimableAssets } from "./sats-bid/crypto-sponsors.js";
import { getWatcherHealth } from "./sats-bid/deposit-watchers.js";
import { rewriteSponsorsClaimCopy } from "./sats-bid/sponsor-copy.js";
import { registerWaitlistRoutes } from "./waitlist.js";
import { registerStripeRoutes } from "./stripe-routes.js";
import type { PlausibleService } from "./services/plausible.js";
import type { StripeRuntime } from "./services/stripe-runtime.js";
import { createTerminalService, type TerminalService } from "./services/terminal-service.js";

const CURRENCY_SCHEMA = z.string().trim().toUpperCase().regex(/^[A-Z]{3}$/).default("USD");
const RANGE_SCHEMA = z.enum(HISTORY_RANGES).default("24h");

interface MarketReader {
  getSnapshot(): MarketSnapshot | null;
  getState(): FeedState;
}

interface FxReader {
  supportsCurrency(currency: string): boolean;
  convertUsd(priceUsd: string, currency: string): string;
  getCurrencies(): CurrencyInfo[];
  getStatus(): ReturnType<FxService["getStatus"]>;
}

interface HistoryReader {
  getHistory(
    range: HistoryRange,
    convertPrice: (priceUsd: string) => string,
  ): Promise<Omit<HistoryPayload, "currency">>;
}

interface DailyHistoryReader {
  getDailyHistory(fromDate?: string, toDate?: string): Promise<Array<{
    date: string;
    open: string;
    high: string;
    low: string;
    close: string;
    avg: string | null;
    source: string;
    method: string;
    degraded: boolean;
    currency: string;
  }>>;
}

interface BuildAppOptions {
  bidding?: { service: BidService; pool: Pool; getBtcPrice: () => Promise<number>; stop: () => void } | null;
  stripe?: StripeRuntime | null;
  market: MarketReader;
  fx: FxReader;
  history: HistoryReader;
  dailyHistory: DailyHistoryReader;
  streams: StreamRegistry;
  plausible: PlausibleService;
  terminal?: TerminalService;
  serveFrontend?: boolean;
  logger?: FastifyServerOptions["logger"];
  dataDir?: string;
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    logger: options.logger ?? true,
    trustProxy: ["127.0.0.1", "::1"],
    routerOptions: { ignoreTrailingSlash: true },
    bodyLimit: 16 * 1_024,
    requestTimeout: 15_000,
  });

  void app.register(helmet, {
    contentSecurityPolicy: false,
    frameguard: false,
    crossOriginEmbedderPolicy: false,
  });
  app.addHook("onRoute", (route) => {
    const isRateLimited =
      (route.url.startsWith("/api/") &&
        !route.url.startsWith("/api/sats-bid/") &&
        route.url !== "/api/webhooks/btcpay" &&
        route.url !== "/api/stripe/webhook") ||
      route.url === "/og-image.png";
    if (!isRateLimited) {
      route.config = { ...route.config, rateLimit: false };
    }
  });
  void app.register(rateLimit, {
    max: 120,
    timeWindow: "1 minute",
    hook: "onRequest",
    addHeaders: {
      "x-ratelimit-limit": true,
      "x-ratelimit-remaining": true,
      "x-ratelimit-reset": true,
      "retry-after": true,
    },
  });

  registerResponsePolicies(app);

  // Register routes after the limiter's onRoute hook is installed.
  void app.register(async routes => registerApplicationRoutes(routes, options));
  return app;
}

function registerResponsePolicies(app: FastifyInstance): void {
  app.addHook("onRequest", async (request, reply) => {
    const hostname = request.hostname.toLowerCase();
    if (hostname === "www.priceb.tc" || hostname === "live.priceb.tc" || (hostname === "priceb.tc" && request.protocol === "http")) {
      return reply.redirect(`https://priceb.tc${request.url}`, 308);
    }
    let url: URL;
    try {
      url = new URL(request.url, "http://localhost");
    } catch {
      return reply.code(400).send({ code: "INVALID_URL", message: "Malformed request URL" });
    }
    const normalized = url.pathname.replace(/\/index\.html$/, "").replace(/\/+$/, "") || "/";
    
    if (normalized === "/bid" || normalized.startsWith("/bid/")) {
      const newPath = normalized.replace(/^\/bid/, "/sponsors");
      return reply.redirect(`${newPath}${url.search}`, 301);
    }
    
    if (normalized === "/bitcoin-price-updates" || normalized === "/price-methodology") {
      return reply.redirect(`/methodology${url.search}`, 301);
    }

    if (normalized === "/terminal") {
      return reply.redirect(`/${url.search}`, 308);
    }
    
    if ((seoPages.indexable.includes(normalized) || ["/embed", "/overlay"].includes(normalized)) && normalized !== url.pathname) {
      return reply.redirect(`${normalized}${url.search}`, 308);
    }
  });

  app.addHook("onSend", async (request, reply, payload) => {
    const rawPath = request.url.split("?", 1)[0] ?? "/";
    const path = rawPath.replace(/\/+$/, "") || "/";
    const isRenderer = path === "/embed" || path === "/overlay";
    const isTerminal = path === "/" || path === "/terminal";
    const isAdmin = path === "/admin";
    const framePolicy = isRenderer ? "*" : "'none'";
    const frameSrcPolicy = isTerminal ? " frame-src https://www.youtube-nocookie.com https://www.youtube.com;" : "";
    const scriptPolicy = isAdmin
      ? "script-src 'self';"
      : "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://static.cloudflareinsights.com;";
    reply.header(
      "Content-Security-Policy",
      `default-src 'self'; connect-src 'self' https://www.google-analytics.com https://analytics.google.com https://region1.google-analytics.com https://www.google.com https://cloudflareinsights.com; img-src 'self' data: https://www.google-analytics.com https://www.googletagmanager.com; font-src 'self'; style-src 'self' 'unsafe-inline'; ${scriptPolicy} worker-src 'self'; manifest-src 'self';${frameSrcPolicy} frame-ancestors ${framePolicy}; base-uri 'none'; form-action 'self'`,
    );
    reply.header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    if (isRenderer) {
      reply.header("Cross-Origin-Resource-Policy", "cross-origin");
      reply.header("Cross-Origin-Opener-Policy", "unsafe-none");
      reply.header("X-Robots-Tag", "noindex, follow, noarchive");
    } else {
      reply.header("X-Frame-Options", "DENY");
    }
    if (isTerminal) {
      reply.header("Link", '<https://priceb.tc/terminal.md>; rel="alternate"; type="text/markdown"');
    }
    if (path === "/sw.js") {
      reply.header("Service-Worker-Allowed", "/");
    }
    if (["/robots.txt", "/sitemap.xml", "/llms.txt", "/llms-full.txt", "/openapi.json", "/site.webmanifest", "/sw.js"].includes(path)) {
      reply.header("Cache-Control", "no-cache, max-age=0, must-revalidate");
    }
    if (path.endsWith(".html")) reply.header("Cache-Control", "no-cache");
    return payload;
  });

}

function registerApplicationRoutes(app: FastifyInstance, options: BuildAppOptions): void {
  if (options.dataDir) {
    void app.register(async instance => registerWaitlistRoutes(instance, options.dataDir!));
  }
  
  if (options.bidding) {
    void app.register(async instance => registerBidRoutes(instance, options.bidding!.service, options.bidding!.getBtcPrice));
  } else {
    app.get("/api/sats-bid/round/current", async () => ({ enabled: false, bids_open: false, coming_soon: true }));
  }

  if (options.stripe) {
    void app.register(async instance => {
      instance.decorate("stripe", options.stripe!.stripe);
      registerStripeRoutes(instance, {
        stripe: options.stripe!.stripe,
        config: options.stripe!.config,
        subscriptions: options.stripe!.subscriptions,
      });
    });
  } else {
    app.post("/api/stripe/create-checkout-session", async (_, reply) => {
      return reply.code(503).send({ code: "STRIPE_NOT_CONFIGURED", message: "Stripe integration is not configured" });
    });
    app.post("/api/stripe/create-portal-session", async (_, reply) => {
      return reply.code(503).send({ code: "STRIPE_NOT_CONFIGURED", message: "Stripe integration is not configured" });
    });
  }

  app.get("/api/price", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const currency = parseCurrency(request.query, options.fx, reply);
    if (!currency) return;

    const observation = readObservation(options, currency);
    if (!observation) return reply.code(503).send({ code: "PRICE_UNAVAILABLE", message: "Live price is not available yet" });
    return observation;
  });

  app.get("/bitcoin-price.md", async (_request, reply) => {
    const observation = readObservation(options, "USD");
    reply.header("Cache-Control", "no-store").header("X-Robots-Tag", "noindex, follow");
    reply.header("Link", '<https://priceb.tc/>; rel="canonical"');
    return reply.code(observation ? 200 : 503).type("text/markdown; charset=utf-8").send(renderPriceMarkdown(observation));
  });

  const terminalService = options.terminal ?? createTerminalService(options.market, options.dataDir);
  app.get("/api/terminal", async (_request, reply) => {
    reply.header("Cache-Control", "public, max-age=15");
    return terminalService.getSnapshot();
  });

  app.get("/api/terminal/flow", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    return terminalService.getFlow();
  });

  app.get("/api/terminal/chart", async (request, reply) => {
    const query = request.query as { symbol?: string; range?: string };
    const rawSymbol = typeof query.symbol === "string" ? query.symbol.trim().toUpperCase() : "";
    if (!/^[A-Z0-9^.=-]{1,16}$/.test(rawSymbol)) {
      return reply.code(400).send({ code: "INVALID_SYMBOL", message: "Invalid ticker symbol" });
    }
    const allowedRanges = new Set(["1d", "5d", "1mo", "6mo", "1y"]);
    const range = typeof query.range === "string" && allowedRanges.has(query.range) ? (query.range as "1d" | "5d" | "1mo" | "6mo" | "1y") : "1mo";
    const chart = await terminalService.getSymbolChart(rawSymbol, range);
    if (!chart) {
      return reply.code(404).send({ code: "SYMBOL_NOT_FOUND", message: "Symbol chart unavailable" });
    }
    reply.header("Cache-Control", "public, max-age=30");
    return chart;
  });

  app.get("/api/terminal/tv", async (request, reply) => {
    const query = request.query as { channel?: string; refresh?: string };
    const channel = typeof query.channel === "string" ? query.channel.trim() : "bloomberg";
    const forceRefresh = query.refresh === "1" || query.refresh === "true";
    const stream = await terminalService.resolveTvStream(channel, forceRefresh);
    if (!stream) {
      return reply.code(400).send({ code: "INVALID_CHANNEL", message: "Unsupported TV channel" });
    }
    reply.header("Cache-Control", forceRefresh ? "no-store" : "public, max-age=60");
    return stream;
  });

  app.get("/terminal.md", async (_request, reply) => {
    const [observation, snap] = await Promise.all([
      Promise.resolve(readObservation(options, "USD")),
      terminalService.getSnapshot(),
    ]);
    const lines: string[] = [
      "# PRICEB.TC Free Bitcoin Bloomberg Terminal — Live Snapshot",
      "",
      `- Updated: ${snap.updatedAt}`,
      `- Canonical Terminal: https://priceb.tc/`,
      `- JSON API: https://priceb.tc/api/terminal`,
      "",
      "## Bitcoin Spot",
      observation
        ? `- BTC/USD: $${Number(observation.price).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${observation.change24h >= 0 ? "+" : ""}${observation.change24h.toFixed(2)}% 24h) · Status: ${observation.status}`
        : "- BTC/USD: unavailable",
      snap.btcMarketCapUsd ? `- Market Cap: $${(snap.btcMarketCapUsd / 1e12).toFixed(2)}T USD` : "",
      snap.btcInGoldOz ? `- 1 BTC in Gold (XAU): ${snap.btcInGoldOz} oz` : "",
      "",
      "## Bitcoin On-Chain & Derivatives",
      snap.network
        ? `- Block Height: #${snap.network.blockHeight} · Fastest Fee: ${snap.network.fees.fastest} sat/vB · Hashrate: ${snap.network.hashrateEh ?? "—"} EH/s · Next Halving: ${snap.network.supply.blocksToHalving} blocks`
        : "- On-chain: temporarily unavailable",
      snap.derivatives
        ? `- Binance Futures Funding (8h): ${(snap.derivatives.fundingRate * 100).toFixed(4)}% · Open Interest: ${snap.derivatives.openInterestUsd ? `$${(snap.derivatives.openInterestUsd / 1e9).toFixed(2)}B` : "—"} · Basis: $${snap.derivatives.basisUsd}`
        : "- Derivatives: temporarily unavailable",
      snap.sentiment ? `- Fear & Greed Index: ${snap.sentiment.value}/100 (${snap.sentiment.label})` : "",
      "",
      "## Global Indices, Metals, Energy, Grains & Equities (Indicative / Delayed)",
      ...snap.markets.map(
        (m) => `- ${m.displaySymbol} (${m.name}): ${m.category === "rate" ? `${m.price.toFixed(2)}%` : `${m.category !== "index" && m.currency === "USD" ? "$" : ""}${m.price.toFixed(2)}${m.unit ?? ""}`}${m.changePercent != null ? ` (${m.changePercent >= 0 ? "+" : ""}${m.changePercent.toFixed(2)}%)` : ""}`,
      ),
      "",
      `## World Bank Macro Reference (${snap.countries.length} Sovereign Countries Indexed)`,
      ...(snap.countries.length
        ? snap.countries.slice(0, 12).map(
            (c) =>
              `- ${c.country} (${c.code}): GDP ${c.gdpUsd ? `$${(c.gdpUsd / 1e12).toFixed(2)}T` : "—"} · Inflation ${c.inflationPercent != null ? `${c.inflationPercent.toFixed(1)}%` : "—"} · Growth ${c.gdpGrowthPercent != null ? `${c.gdpGrowthPercent >= 0 ? "+" : ""}${c.gdpGrowthPercent.toFixed(1)}%` : "—"}`,
          )
        : snap.gdp.slice(0, 8).map((g) => `- ${g.country} (${g.year}): $${(g.gdpUsd / 1e12).toFixed(2)}T USD`)),
      "",
      "## Geopolitics & Global Trade Chokepoints (Live RSS Evidence)",
      ...snap.geopolitics.chokepoints.map(
        (cp) =>
          `- ${cp.name} (${cp.region}): ${cp.status.toUpperCase()} · ${cp.shareLabel}${cp.latestHeadline ? ` · Latest: "${cp.latestHeadline.title}" (${cp.latestHeadline.source})` : ""}`,
      ),
      "",
      `## Cyber, AI Threats & Crypto Hacks (${snap.security.counts.critical} Critical · ${snap.security.counts.aiThreat} AI · ${snap.security.counts.cryptoHack} Crypto Hacks)`,
      ...snap.security.alerts.slice(0, 8).map(
        (a) => `- [${a.severity.toUpperCase()} · ${a.category}] ${a.title} (${a.source})`,
      ),
      "",
      ...(snap.predictions.markets.length
        ? [
            "## Prediction Markets (Polymarket Top Volume)",
            ...snap.predictions.markets.slice(0, 6).map(
              (m) => `- ${m.question}: YES ${m.yesPercent}% · 24h Vol $${Math.round(m.volume24hUsd).toLocaleString("en-US")}`,
            ),
            "",
          ]
        : []),
      ...(snap.treasuries?.companies.length
        ? [
            `## Public Bitcoin Treasuries (${snap.treasuries.totalHoldingsBtc.toLocaleString("en-US")} BTC · ${snap.treasuries.percentOfSupply}% of 21M)`,
            ...snap.treasuries.companies.slice(0, 6).map(
              (c) => `- ${c.name} (${c.symbol}): ${c.totalHoldingsBtc.toLocaleString("en-US")} BTC (${c.percentOfSupply}% of 21M)`,
            ),
            "",
          ]
        : []),
      ...(snap.calendars?.earnings.length
        ? [
            "## Upcoming Earnings Calendar (Nasdaq)",
            ...snap.calendars.earnings.slice(0, 6).map(
              (e) => `- ${e.symbol} (${e.name}): ${e.date} ${e.time}${e.epsForecast ? ` · Est EPS ${e.epsForecast}` : ""}`,
            ),
            "",
          ]
        : []),
      ...(snap.calendars?.ipos.length
        ? [
            "## IPO Calendar (Nasdaq)",
            ...snap.calendars.ipos.slice(0, 5).map(
              (i) => `- ${i.symbol} (${i.name}): ${i.status.toUpperCase()} · ${i.expectedDate}${i.priceRange ? ` · ${i.priceRange}` : ""}`,
            ),
            "",
          ]
        : []),
      "Data is informational and indicative, not financial advice.",
    ].filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""));

    reply
      .header("Cache-Control", "no-store")
      .header("X-Robots-Tag", "noindex, follow")
      .header("Link", '<https://priceb.tc/>; rel="canonical"')
      .type("text/markdown; charset=utf-8");
    return `${lines.join("\n")}\n`;
  });

  const futures = new Map<HistoryRange, { expires: number; lastGood?: ZoneSnapshot; inflight?: Promise<ZoneSnapshot> }>();
  app.get("/api/liquidation-zones", async (request, reply) => {
    const parsed = RANGE_SCHEMA.safeParse((request.query as { range?: string }).range);
    if (!parsed.success) return reply.code(400).send({ message: "Invalid range" });
    const range = parsed.data;
    const entry = futures.get(range);
    const now = Date.now();
    if (entry?.lastGood && entry.expires > now) {
      return entry.lastGood;
    }
    let promise = entry?.inflight;
    if (!promise) {
      promise = fetchZones(range, AbortSignal.timeout(8000))
        .then((data) => {
          futures.set(range, { expires: Date.now() + 30_000, lastGood: data });
          return data;
        })
        .catch((err) => {
          if (entry?.lastGood) {
            futures.set(range, { expires: Date.now() + 5_000, lastGood: entry.lastGood });
            return entry.lastGood;
          }
          futures.delete(range);
          throw err;
        });
      futures.set(range, { expires: entry?.expires ?? 0, lastGood: entry?.lastGood, inflight: promise });
    }
    try {
      return await promise;
    } catch {
      return reply.code(503).send({ message: "Futures data unavailable" });
    }
  });

  app.get("/api/history", async (request, reply) => {
    reply.header("Cache-Control", "no-store");
    const query = request.query as Record<string, unknown>;
    const currency = parseCurrency(query, options.fx, reply);
    if (!currency) return;

    const granularity = typeof query.granularity === "string" ? query.granularity : null;

    if (granularity === "1d") {
      const from = typeof query.from === "string" ? query.from : undefined;
      const to = typeof query.to === "string" ? query.to : undefined;
      const since = typeof query.since === "string" ? query.since : undefined;

      if (since === "launch") {
        const dailyCandles = await options.dailyHistory.getDailyHistory();
        return {
          currency,
          granularity: "1d",
          points: dailyCandles.map((candle) => ({
            date: candle.date,
            open: currency === "USD" ? candle.open : options.fx.convertUsd(candle.open, currency),
            high: currency === "USD" ? candle.high : options.fx.convertUsd(candle.high, currency),
            low: currency === "USD" ? candle.low : options.fx.convertUsd(candle.low, currency),
            close: currency === "USD" ? candle.close : options.fx.convertUsd(candle.close, currency),
            avg: candle.avg
              ? currency === "USD"
                ? candle.avg
                : options.fx.convertUsd(candle.avg, currency)
              : null,
            source: candle.source,
            method: candle.method,
            degraded: candle.degraded,
          })),
          source: "coinbase",
          cachedAt: new Date().toISOString(),
        };
      }

      if (from || to) {
        const isoDate = /^\d{4}-\d{2}-\d{2}$/;
        if ((from && !isoDate.test(from)) || (to && !isoDate.test(to))) {
          return reply.code(400).send({
            code: "INVALID_DATE",
            message: "Dates must use YYYY-MM-DD format",
          });
        }
        const dailyCandles = await options.dailyHistory.getDailyHistory(from, to);
        return {
          currency,
          granularity: "1d",
          points: dailyCandles.map((candle) => ({
            date: candle.date,
            open: currency === "USD" ? candle.open : options.fx.convertUsd(candle.open, currency),
            high: currency === "USD" ? candle.high : options.fx.convertUsd(candle.high, currency),
            low: currency === "USD" ? candle.low : options.fx.convertUsd(candle.low, currency),
            close: currency === "USD" ? candle.close : options.fx.convertUsd(candle.close, currency),
            avg: candle.avg
              ? currency === "USD"
                ? candle.avg
                : options.fx.convertUsd(candle.avg, currency)
              : null,
            source: candle.source,
            method: candle.method,
            degraded: candle.degraded,
          })),
          source: "coinbase",
          cachedAt: new Date().toISOString(),
        };
      }

      return reply.code(400).send({
        code: "MISSING_PARAMS",
        message: "Daily granularity requires from/to or since=launch",
      });
    }

    const parsedRange = RANGE_SCHEMA.safeParse(query.range);
    if (!parsedRange.success) {
      return reply.code(400).send({ code: "INVALID_RANGE", message: "Unsupported history range" });
    }

    const history = await options.history.getHistory(parsedRange.data, (price) =>
      options.fx.convertUsd(price, currency),
    );
    return { currency, ...history };
  });

  app.get("/api/currencies", async (_request, reply) => {
    reply.header("Cache-Control", "public, max-age=3600");
    return options.fx.getCurrencies();
  });

  app.get("/api/analytics", async (_request, reply) => {
    reply.header("Cache-Control", "public, max-age=300");
    
    if (!options.plausible.isConfigured()) {
      return reply.code(404).send({ code: "NOT_CONFIGURED", message: "Analytics not configured" });
    }

    const stats = await options.plausible.getStats();
    
    if (!stats) {
      return reply.code(503).send({ code: "UNAVAILABLE", message: "Analytics data unavailable" });
    }

    return stats;
  });

  const ogCache = new Map<string, { expiresAt: number; buffer: Buffer }>();
  const ogInflight = new Map<string, Promise<Buffer>>();
  app.get("/og-image.png", { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } }, async (request, reply) => {
    const query = request.query as Record<string, unknown>;
    const currency = typeof query.currency === "string" ? query.currency.toUpperCase() : "USD";

    if (!options.fx.supportsCurrency(currency)) {
      return reply.code(400).send({ code: "INVALID_CURRENCY", message: "Unsupported currency" });
    }

    const observation = readObservation(options, currency);
    const priceBucket = observation ? Math.floor(Number(observation.price)) : "none";
    const minuteBucket = Math.floor(Date.now() / 60_000);
    const cacheKey = `${currency}:${priceBucket}:${minuteBucket}`;

    const cached = ogCache.get(cacheKey);
    let imageBuffer: Buffer;
    if (cached && cached.expiresAt > Date.now()) {
      imageBuffer = cached.buffer;
    } else {
      let pending = ogInflight.get(cacheKey);
      if (!pending) {
        pending = (async () => {
          let historyPoints: HistoryPoint[] = [];
          try {
            const hist = await options.history.getHistory("24h", (p) => options.fx.convertUsd(p, currency));
            historyPoints = hist.points;
          } catch {
            /* Sparkline is optional if history upstream is temporarily unavailable. */
          }
          const buf = await generateOgImage({ price: observation, currency, history: historyPoints });
          if (ogCache.size >= 40) {
            const oldestKey = ogCache.keys().next().value;
            if (oldestKey) ogCache.delete(oldestKey);
          }
          ogCache.set(cacheKey, { expiresAt: Date.now() + 60_000, buffer: buf });
          return buf;
        })().finally(() => {
          ogInflight.delete(cacheKey);
        });
        ogInflight.set(cacheKey, pending);
      }
      imageBuffer = await pending;
    }

    reply.header("Content-Type", "image/png");
    reply.header("Cache-Control", "public, max-age=60, must-revalidate");
    reply.header("CDN-Cache-Control", "max-age=60");
    reply.header("Cloudflare-CDN-Cache-Control", "max-age=60");
    return imageBuffer;
  });

  app.get("/api/stream", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, (request, reply) => {
    const currency = parseCurrency(request.query, options.fx, reply);
    if (!currency) return;

    try {
      options.streams.open(request, reply, currency);
    } catch (error) {
      if (error instanceof StreamCapacityError) {
        reply.header("Retry-After", "30");
        return reply.code(error.statusCode).send({ code: "STREAM_LIMIT", message: error.message });
      }
      throw error;
    }
  });

  app.get("/healthz", async (_request, reply) => {
    reply.header("Cache-Control", "no-store");
    const marketState = options.market.getState();
    const snapshot = options.market.getSnapshot();
    const fxStatus = options.fx.getStatus();
    const healthy = marketState === "live" && fxStatus.state !== "expired" && fxStatus.state !== "unavailable";
    const watchers = await getWatcherHealth(options.bidding?.pool ?? null);
    return {
      status: healthy ? "ok" : "degraded",
      uptimeSeconds: Math.round(process.uptime()),
      memoryRssMb: Math.round(process.memoryUsage().rss / 1_048_576),
      market: { state: marketState, lastUpdateAt: snapshot?.receivedAt ?? null },
      fx: fxStatus,
      streams: options.streams.getClientCount(),
      watchers,
    };
  });

  if (options.serveFrontend !== false) registerFrontend(app, options, terminalService);

  app.setErrorHandler((error, request, reply) => {
    request.log.error({ error }, "Request failed");
    const candidateStatus =
      typeof error === "object" && error !== null && "statusCode" in error
        ? Number(error.statusCode)
        : Number.NaN;
    const statusCode = Number.isInteger(candidateStatus) && candidateStatus < 500 ? candidateStatus : 500;
    const message = statusCode < 500 && error instanceof Error ? error.message : "Unexpected server error";
    void reply.code(statusCode).send({ code: statusCode < 500 ? "BAD_REQUEST" : "INTERNAL_ERROR", message });
  });

}

function readObservation(options: BuildAppOptions, currency: string): PriceObservation | null {
  const snapshot = options.market.getSnapshot();
  if (!snapshot) return null;
  const price = createPricePayload({ snapshot, currency, convertUsd: value => options.fx.convertUsd(value, currency), fxUpdatedAt: options.fx.getStatus().updatedAt });
  if (options.market.getState() !== "live") price.status = "stale";
  return price;
}

function parseCurrency(query: unknown, fx: FxReader, reply: FastifyReply): string | null {
  const rawCurrency = (query as Record<string, unknown> | null)?.currency;
  const parsed = CURRENCY_SCHEMA.safeParse(rawCurrency);
  if (!parsed.success || !fx.supportsCurrency(parsed.data)) {
    void reply.code(400).send({ code: "INVALID_CURRENCY", message: "Unsupported currency" });
    return null;
  }
  return parsed.data;
}

function registerFrontend(app: FastifyInstance, options: BuildAppOptions, terminalService: TerminalService): void {
  const frontendRoot = process.env.PRICEBTC_FRONTEND_DIR ?? join(process.cwd(), "dist/client");
  const templates = new Map<string, Promise<string>>();
  function readTemplate(filename: string): Promise<string> {
    let template = templates.get(filename);
    if (!template) {
      template = readFile(join(frontendRoot, filename), "utf8").catch((err) => {
        templates.delete(filename);
        throw err;
      });
      templates.set(filename, template);
    }
    return template;
  }

  let cachedClaimableAssetTypes: ReturnType<typeof getClaimableAssets>[number]["type"][] | null = null;
  function getCachedClaimableAssetTypes() {
    if (cachedClaimableAssetTypes !== null) return cachedClaimableAssetTypes;
    try {
      cachedClaimableAssetTypes = getClaimableAssets(bidConfig()).map((asset) => asset.type);
    } catch {
      cachedClaimableAssetTypes = [];
    }
    return cachedClaimableAssetTypes;
  }
  void app.register(fastifyStatic, {
    root: frontendRoot,
    prefix: "/",
    wildcard: false,
    globIgnore: ["og-image.png"],
    maxAge: "1y",
    immutable: true,
    index: false,
  });

  const documents = new Map([
    ...seoPages.guides.map(guide => [guide.path, `${guide.path.slice(1)}/index.html`] as [string, string]),
    ["/", "index.html"],
    ["/price", "price/index.html"],
    ["/about", "about/index.html"],
    ["/faq", "faq/index.html"],
    ["/studio", "studio/index.html"],
    ["/embed", "embed/index.html"],
    ["/overlay", "overlay/index.html"],
    ["/sponsors", "sponsors/index.html"],
    ["/leaderboard", "leaderboard/index.html"],
    ["/history", "history/index.html"],
    ["/price-history", "price-history/index.html"],
    ["/rules", "rules/index.html"],
    ["/admin", "admin/index.html"],
    ["/pricing", "pricing/index.html"],
    ["/status", "status/index.html"],
    ["/terms", "terms/index.html"],
    ["/privacy", "privacy/index.html"],
    ["/methodology", "methodology/index.html"],
  ]);

  for (const [route, filename] of documents) {
    app.get(route, async (request, reply) => {
      if (route === "/") {
        const template = readTemplate(filename);

        const query = request.query as Record<string, unknown>;
        const currency = typeof query.currency === "string" && /^[A-Z]{3}$/.test(query.currency.toUpperCase()) && options.fx.supportsCurrency(query.currency.toUpperCase()) ? query.currency.toUpperCase() : "USD";

        const price = readObservation(options, currency);
        let timer: NodeJS.Timeout | undefined;
        const snap = await Promise.race([
          terminalService.getSnapshot().catch(() => null),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), 1_200);
          }),
        ]).finally(() => {
          if (timer) clearTimeout(timer);
        });
        reply.header("Cache-Control", "no-store").type("text/html; charset=utf-8");
        let html = await template;
        html = html.replace("<!--PRICE_SNAPSHOT-->", () => renderPriceSnapshot(price));
        html = html.replace("<!--TERMINAL_SNAPSHOT-->", () => renderTerminalSnapshot(price, snap));
        html = injectOgMeta(html, price, currency, "terminal");
        return html;
      }
      if (route === "/price") {
        const template = readTemplate(filename);

        const query = request.query as Record<string, unknown>;
        const currency = typeof query.currency === "string" && /^[A-Z]{3}$/.test(query.currency.toUpperCase()) && options.fx.supportsCurrency(query.currency.toUpperCase()) ? query.currency.toUpperCase() : "USD";

        const price = readObservation(options, currency);
        reply.header("Cache-Control", "no-store").type("text/html; charset=utf-8");
        let html = await template;
        html = html.replace("<!--PRICE_SNAPSHOT-->", () => renderPriceSnapshot(price));
        html = injectOgMeta(html, price, currency, "spot");
        return html;
      }
      if (["/leaderboard", "/history"].includes(route)) reply.header("X-Robots-Tag", "noindex, follow");
      reply.header("Cache-Control", route === "/sponsors" || route === "/admin" ? "no-store" : "no-cache");
      if (route === "/admin") reply.header("X-Robots-Tag", "noindex, nofollow");
      if (route === "/embed" || route === "/overlay") {
        reply.header("X-Robots-Tag", "noindex, follow, noarchive");
      }
      if (route === "/sponsors") {
        let html = await readTemplate(filename);
        const assetTypes = getCachedClaimableAssetTypes();
        if (assetTypes.length > 0) {
          html = rewriteSponsorsClaimCopy(html, assetTypes);
        }
        reply.type("text/html; charset=utf-8");
        return html;
      }
      return reply.sendFile(filename, { cacheControl: false });
    });
  }
  app.get("/api", async (request, reply) => {
    reply.header("Cache-Control", "no-cache");
    return reply.sendFile("api/index.html", { cacheControl: false });
  });

  app.get("/day/:date", (request, reply) => {
    reply.header("X-Robots-Tag", "noindex, follow");
    const date = (request.params as { date: string }).date;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return reply.code(404).send();
    reply.header("Cache-Control", "no-cache");
    return reply.sendFile("day/index.html", { cacheControl: false });
  });

  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith("/api/") || request.url === "/healthz") {
      return reply.code(404).send({ code: "NOT_FOUND", message: "Route not found" });
    }
    if (request.method !== "GET") {
      return reply.code(404).send({ code: "NOT_FOUND", message: "Route not found" });
    }
    reply.header("Cache-Control", "no-cache");
    if (request.headers.accept?.includes("text/html")) {
      return reply.code(404).sendFile("404.html", { cacheControl: false });
    }
    return reply.code(404).send({ code: "NOT_FOUND", message: "Route not found" });
  });
}
