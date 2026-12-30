import { afterEach, describe, expect, it } from "vitest";
import { mkdtemp, writeFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildApp } from "../src/server/app.js";
import { PlausibleService } from "../src/server/services/plausible.js";
import { renderPriceSnapshot, injectOgMeta } from "../src/server/seo.js";
import type { MarketSnapshot } from "../src/shared/contracts.js";

const cleanup: (() => Promise<unknown>)[] = [];
const applicationShell = '<html><h1>PRICEB.TC Terminal</h1><!--PRICE_SNAPSHOT--><!--TERMINAL_SNAPSHOT--><script type="module" src="/assets/app.js"></script></html>';
const priceShell = '<html><h1>Live Bitcoin price</h1><!--PRICE_SNAPSHOT--><script type="module" src="/assets/app.js"></script></html>';
const apiShell = '<html><h1>PRICEB.TC Bitcoin Price API</h1><script type="module" src="/assets/app.js"></script></html>';
afterEach(async () => { for (const task of cleanup.reverse()) await task(); cleanup.length = 0; });

async function frontend(snapshot: MarketSnapshot | null, state: "live" | "degraded" = "live") {
  const root = await mkdtemp(join(tmpdir(), "pricebtc-seo-"));
  const previous = process.env.PRICEBTC_FRONTEND_DIR;
  process.env.PRICEBTC_FRONTEND_DIR = root;
  cleanup.push(async () => { if (previous === undefined) delete process.env.PRICEBTC_FRONTEND_DIR; else process.env.PRICEBTC_FRONTEND_DIR = previous; await rm(root, { recursive: true }); });
  await writeFile(join(root, "index.html"), applicationShell);
  await mkdir(join(root, "api"));
  await writeFile(join(root, "api/index.html"), apiShell);
  await mkdir(join(root, "about"));
  await writeFile(join(root, "about/index.html"), '<html lang="en"><h1>About PRICEB.TC</h1></html>');
  await mkdir(join(root, "faq"));
  await writeFile(join(root, "faq/index.html"), '<html lang="en"><h1>PRICEB.TC FAQ</h1></html>');
  await mkdir(join(root, "price"));
  await writeFile(join(root, "price/index.html"), priceShell);
  for (const name of ["robots.txt", "sitemap.xml", "llms.txt", "openapi.json"]) await writeFile(join(root, name), "public");
  const app = buildApp({
    plausible: new PlausibleService(),
    market: { getSnapshot: () => snapshot, getState: () => state },
    fx: { supportsCurrency: () => true, convertUsd: p => p, getCurrencies: () => [], getStatus: () => ({ state: "live", updatedAt: null }) },
    history: { getHistory: async range => ({ range, points: [], cachedAt: "", source: "coinbase", high24h: null, low24h: null, volume24h: null }) },
    dailyHistory: { getDailyHistory: async () => [] },
    streams: { open: () => undefined, getClientCount: () => 0 },
    terminal: {
      getSnapshot: async () => ({
        updatedAt: new Date().toISOString(),
        btcMarketCapUsd: 1_900_000_000_000,
        btcInGoldOz: 35.1,
        network: null,
        derivatives: null,
        sentiment: null,
        markets: [],
        gdp: [],
        countries: [],
        geopolitics: { chokepoints: [], headlines: [], updatedAt: new Date().toISOString() },
        security: { alerts: [], counts: { critical: 0, aiThreat: 0, cryptoHack: 0, zeroDay: 0 }, updatedAt: new Date().toISOString() },
        predictions: { markets: [], source: "polymarket", updatedAt: new Date().toISOString() },
        treasuries: null,
        calendars: { earnings: [], ipos: [], source: "nasdaq", updatedAt: new Date().toISOString() },
        news: [],
      }),
      getFlow: async () => ({ updatedAt: new Date().toISOString(), source: "coinbase", coinbasePremiumUsd: null, coinbasePremiumPercent: null, orderBook: null, trades: [] }),
      getSymbolChart: async () => null,
      resolveTvStream: async () => null,
    } as never,
    logger: false,
  });
  cleanup.push(() => app.close());
  return app;
}

describe("crawlable price documents", () => {
  it("serves FAQ as an indexable public HTML document", async () => {
    const response = await (await frontend(null)).inject("/faq");
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.headers["x-robots-tag"]).toBeUndefined();
    expect(response.body).toContain("PRICEB.TC FAQ");
  });
  it("serves About as a public HTML document", async () => {
    const response = await (await frontend(null)).inject("/about");
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/html");
    expect(response.headers["x-robots-tag"]).toBeUndefined();
    expect(response.body).toContain("About PRICEB.TC");
  });
  it("delivers the same timestamped observation to browsers and crawlers without caching the quote", async () => {
    const receivedAt = new Date().toISOString();
    const app = await frontend({ priceUsd: "91023.45", change24h: 2.5, receivedAt, marketTimestamp: receivedAt, sequence: 1, high24h: "92000", low24h: "90000", volume24h: "12345" });
    const browser = await app.inject("/");
    const crawler = await app.inject({ url: "/", headers: { "user-agent": "OAI-SearchBot" } });
    expect(browser.body).toBe(crawler.body);
    expect(browser.body).toContain("$91,023.45");
    expect(browser.body).toContain(`title="${receivedAt}"`);
    expect(browser.body).toContain("Coinbase Exchange");
    expect(browser.body).toContain("High 24h");
    expect(browser.body).toContain("$92,000");
    expect(browser.body).toContain("$90,000");
    expect(browser.body).toContain("12,345 BTC");
    expect(browser.body).toContain('<strong class="kpi-value">$92,000</strong>');
    expect(browser.body).toContain('<strong class="kpi-value">$90,000</strong>');
    expect(browser.body).toContain('<strong class="kpi-value">12,345 BTC</strong>');
    expect(browser.headers["cache-control"]).toBe("no-store");
  });
  it("labels an old snapshot as stale and preserves its observation time", async () => {
    const app = await frontend({ priceUsd: "90000", change24h: -1, receivedAt: "2020-01-01T00:00:00Z", marketTimestamp: "2020-01-01T00:00:00Z", sequence: 1, high24h: null, low24h: null, volume24h: null });
    const response = await app.inject("/");
    expect(response.body).toContain("Stale");
    expect(response.body).toContain('title="2020-01-01T00:00:00Z"');
  });
  it("does not invent a quote while waiting for data", async () => {
    const response = await (await frontend(null)).inject("/");
    expect(response.body).toContain("Price unavailable");
    expect(response.body).not.toContain("initial-price");
  });
  it("refreshes crawler control files instead of marking them immutable", async () => {
    const app = await frontend(null);
    for (const path of ["/robots.txt", "/sitemap.xml", "/llms.txt"]) {
      const response = await app.inject(path);
      expect(response.statusCode).toBe(200);
      expect(response.headers["cache-control"]).toBe("no-cache, max-age=0, must-revalidate");
    }
    expect((await app.inject("/leaderboard")).headers["x-robots-tag"]).toContain("noindex");
    expect((await app.inject("/day/2026-09-07")).headers["x-robots-tag"]).toContain("noindex");
  });
  it("keeps JSON and Markdown compatible while the API landing serves the React application", async () => {
    const timestamp = new Date().toISOString();
    const snapshot = { priceUsd: "91234.56789", change24h: -2.5, marketTimestamp: timestamp, receivedAt: timestamp, sequence: 1, high24h: null, low24h: null, volume24h: null };
    const app = await frontend(snapshot);
    const json = (await app.inject("/api/price?currency=USD")).json();
    expect(json).toMatchObject({ asset: "Bitcoin", symbol: "BTC", currency: "USD", price: "91234.56789", change24h: -2.5, source: "coinbase", sourceDetails: { name: "Coinbase Exchange", market: "BTC-USD" }, provider: { name: "PRICEB.TC", url: "https://priceb.tc/" } });
    const md = await app.inject("/bitcoin-price.md");
    expect(md.headers["content-type"]).toContain("text/markdown");
    expect(md.headers["cache-control"]).toBe("no-store");
    expect(md.body).toContain("91234.56789 USD");
    expect(md.body).toContain(timestamp);
    const doc = await app.inject("/api");
    expect(doc.statusCode).toBe(200);
    expect(doc.headers["cache-control"]).toBe("no-cache");
    expect(doc.body).toBe(apiShell);
    snapshot.priceUsd = "92345.6789";
    expect((await app.inject("/bitcoin-price.md")).body).toContain("92345.6789 USD");
    expect((await app.inject("/")).body).toContain("$92,345.68");
  });
  it("returns unavailable Markdown with HTTP 503 and consistent stale states", async () => {
    const app = await frontend(null);
    const md = await app.inject("/bitcoin-price.md");
    expect(md.statusCode).toBe(503);
    expect(md.body).toContain("Status: unavailable");
    expect((await app.inject("/api/price")).json().code).toBe("PRICE_UNAVAILABLE");
    const timestamp = new Date().toISOString();
    const degraded = await frontend({ priceUsd: "1", change24h: 0, marketTimestamp: timestamp, receivedAt: timestamp, sequence: 1, high24h: null, low24h: null, volume24h: null }, "degraded");
    expect((await degraded.inject("/api/price")).json().status).toBe("stale");
    expect((await degraded.inject("/bitcoin-price.md")).body).toContain("Status: stale");
    expect((await degraded.inject("/")).body).toContain("Stale");
  });
  it("consolidates HTML and trailing-slash aliases without losing query parameters", async () => {
    const app = await frontend(null);
    for (const [path, target] of [["/faq/", "/faq"], ["/faq/index.html", "/faq"], ["/index.html", "/"], ["/about/", "/about"], ["/about/index.html", "/about"], ["/api/", "/api"], ["/studio/index.html?mode=overlay", "/studio?mode=overlay"], ["/bitcoin-price-widget/", "/bitcoin-price-widget"]]) {
      const response = await app.inject(path!);
      expect(response.statusCode).toBe(308);
      expect(response.headers.location).toBe(target);
    }
  });
  it("escapes untrusted strings in HTML and bootstrap data", () => {
    const output = renderPriceSnapshot({ currency: "USD", price: "1", priceUsd: "1", change24h: 0, high24h: null, low24h: null, volume24h: null, marketTimestamp: '"><script>alert(1)</script>', receivedAt: "", fxUpdatedAt: null, source: "coinbase", status: "stale" });
    expect(output).not.toContain("<script>");
    expect(output).toContain("&lt;script&gt;");
  });
  it("adds cache-bust parameters to OG image URLs that change when price or timestamp changes", () => {
    const baseHtml = '<html><meta property="og:image" content="https://priceb.tc/old.png" /><meta name="twitter:image" content="https://priceb.tc/old.png" /></html>';
    const timestamp1 = "2026-09-29T12:34:00.000Z";
    const timestamp2 = "2026-09-29T12:35:00.000Z";
    const price1 = { currency: "USD", price: "84423.56", priceUsd: "84423.56", change24h: 2.5, high24h: null, low24h: null, volume24h: null, marketTimestamp: timestamp1, receivedAt: timestamp1, fxUpdatedAt: null, source: "coinbase" as const, status: "live" as const };
    const price2 = { ...price1, price: "84500.78", priceUsd: "84500.78", marketTimestamp: timestamp2 };
    const html1 = injectOgMeta(baseHtml, price1, "USD");
    const html2 = injectOgMeta(baseHtml, price2, "USD");
    expect(html1).toContain('property="og:image" content="https://priceb.tc/og-image.png?currency=USD&p=84423&t=');
    expect(html1).toContain('name="twitter:image" content="https://priceb.tc/og-image.png?currency=USD&p=84423&t=');
    expect(html2).toContain('property="og:image" content="https://priceb.tc/og-image.png?currency=USD&p=84500&t=');
    expect(html2).toContain('name="twitter:image" content="https://priceb.tc/og-image.png?currency=USD&p=84500&t=');
    expect(html1).not.toBe(html2);
    const ogMatch1 = html1.match(/og:image" content="([^"]*)"/);
    const ogMatch2 = html2.match(/og:image" content="([^"]*)"/);
    expect(ogMatch1?.[1]).not.toBe(ogMatch2?.[1]);
  });

  it("serves /terminal.md as live no-store Markdown with canonical link to /", async () => {
    const timestamp = new Date().toISOString();
    const app = await frontend({ priceUsd: "95123.45", change24h: 1.8, marketTimestamp: timestamp, receivedAt: timestamp, sequence: 1, high24h: null, low24h: null, volume24h: null });
    const response = await app.inject("/terminal.md");
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toContain("text/markdown");
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(response.headers.link).toContain("https://priceb.tc/");
    expect(response.body).toContain("PRICEB.TC Free Bitcoin Bloomberg Terminal");
    expect(response.body).toContain("$95,123.45");
  });

  it("injects live SSR snapshot into / (Terminal Home), redirects /terminal to /, and serves /price", async () => {
    const timestamp = new Date().toISOString();
    const app = await frontend({ priceUsd: "95123.45", change24h: 1.8, marketTimestamp: timestamp, receivedAt: timestamp, sequence: 1, high24h: null, low24h: null, volume24h: null });
    const response = await app.inject("/");
    expect(response.statusCode).toBe(200);
    expect(response.headers.link).toContain("https://priceb.tc/terminal.md");
    expect(response.body).toContain("Live Market &amp; Terminal Snapshot");
    expect(response.body).toContain("$95,123.45");
    expect(response.body).toContain("35.1 oz");
    expect(response.body).not.toContain("<!--TERMINAL_SNAPSHOT-->");

    const legacy = await app.inject("/terminal?preset=equities&skin=bloom");
    expect(legacy.statusCode).toBe(308);
    expect(legacy.headers.location).toBe("/?preset=equities&skin=bloom");

    const spot = await app.inject("/price");
    expect(spot.statusCode).toBe(200);
    expect(spot.body).toContain("$95,123.45");
  });
});
