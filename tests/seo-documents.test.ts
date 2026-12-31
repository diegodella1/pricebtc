// @vitest-environment jsdom
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir } from "node:os";
import { join } from "node:path";
import manifest from "../src/shared/seo-pages.json";
let root: string;
beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "pricebtc-documents-"));
  await writeFile(join(root, "index.html"), await readFile("index.html", "utf8"));
  await promisify(execFile)(process.execPath, ["scripts/prepare-static.mjs", root]);
});
afterAll(async () => { if (root) await rm(root, { recursive: true }); });
describe("generated SEO documents", () => {
  it("builds HTML entry documents for every newly added public React route", async () => {
    for (const route of ["terms", "privacy", "status", "pricing", "sponsors", "api"]) {
      const html = await readFile(join(root, route, "index.html"), "utf8");
      const document = new DOMParser().parseFromString(html, "text/html");
      expect(document.querySelector('script[type="module"]'), route).not.toBeNull();
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href"), route).toBe(`https://priceb.tc/${route}`);
      expect(document.querySelector("h1")?.textContent, route).toBeTruthy();
    }
  });
  it("does not hardcode Pay with BTC, USDT, or USDC on /sponsors", async () => {
    const source = await readFile("scripts/prepare-static.mjs", "utf8");
    expect(source).not.toContain("Pay with BTC, USDT, or USDC");
    expect(source).not.toContain('acceptedPaymentMethod: ["Bitcoin", "USDT", "USDC"]');
    const html = await readFile(join(root, "sponsors/index.html"), "utf8");
    expect(html).toContain("<!--claim-pay-with-->");
    expect(html).toContain("<!--claim-choose-asset-->");
    expect(html).toContain('href="/sponsors#claim"');
    expect(html).toContain("Claim your spot →");
    const document = new DOMParser().parseFromString(html, "text/html");
    const schema = JSON.parse(document.querySelector("#structured-data")!.textContent!);
    const offer = schema["@graph"].find((node: { "@type": string }) => node["@type"] === "Offer");
    expect(Array.isArray(offer.acceptedPaymentMethod)).toBe(true);
  });
  it("serves static sponsor Open Graph tags without live Bitcoin price copy", async () => {
    const html = await readFile(join(root, "sponsors/index.html"), "utf8");
    const document = new DOMParser().parseFromString(html, "text/html");
    const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute("content");
    const ogDescription = document.querySelector('meta[property="og:description"]')?.getAttribute("content");
    const ogImage = document.querySelector('meta[property="og:image"]')?.getAttribute("content");
    expect(ogTitle).toBe("Sponsor slots from $10 | PRICEB.TC");
    expect(ogDescription).toContain("live Bitcoin chart");
    expect(ogDescription).not.toMatch(/\$[\d,]+/);
    expect(ogImage).toBe("https://priceb.tc/og-sponsors.png");
    expect(document.querySelector('meta[name="twitter:image"]')?.getAttribute("content")).toBe(ogImage);
    expect(html).not.toContain("og-image.png?");
    expect(ogImage).not.toContain("og-bitcoin-price");
    const homeHtml = await readFile(join(root, "index.html"), "utf8");
    expect(homeHtml).toContain("og-bitcoin-price.png");
  });
  it("matches all visible FAQ answers to its structured data and makes the page discoverable", async () => {
    const html = await readFile(join(root, "faq/index.html"), "utf8");
    const document = new DOMParser().parseFromString(html, "text/html");
    const schema = JSON.parse(document.querySelector('#structured-data')!.textContent!);
    expect(schema["@type"]).toBe("FAQPage");
    expect(schema.url).toBe("https://priceb.tc/faq");
    const details = [...document.querySelectorAll("main details")];
    expect(details).toHaveLength(12);
    expect(schema.mainEntity).toEqual(details.map(detail => ({
      "@type": "Question", name: detail.querySelector("summary")!.textContent,
      acceptedAnswer: { "@type": "Answer", text: detail.querySelector(".faq-answer")!.textContent },
    })));
    expect(document.documentElement.lang).toBe("en");
    expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("index,follow,max-image-preview:large");
    expect(document.querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe(schema.url);
    for (const href of ["/", "/methodology", "/api", "/api/price?currency=USD", "/llms.txt", "/bitcoin-price-widget", "/bitcoin-obs-overlay", "/studio"]) expect(document.querySelector(`main a[href="${href}"]`)).not.toBeNull();
    for (const phrase of ["marketTimestamp", "receivedAt", "30 seconds", "HTTP 503 with PRICE_UNAVAILABLE", "ARS", "not a local exchange quote", "not financial advice"]) expect(document.body.textContent).toContain(phrase);
    expect(manifest.indexable).toContain("/faq");
    for (const path of ["index.html", "about/index.html", "api/index.html", "methodology/index.html"]) {
      const page = new DOMParser().parseFromString(await readFile(join(root, path), "utf8"), "text/html");
      expect(page.querySelector('footer a[href="/faq"]')).not.toBeNull();
    }
    const homePageSource = await readFile("src/client/pages/home-page.tsx", "utf8");
    for (const structureLink of ['/sponsors#claim', '/api', '/status', '/terms']) {
      expect(homePageSource).toContain(`href="${structureLink}"`);
    }
  });
  it("gives every indexable document a unique title, canonical and valid conservative schema", async () => {
    const titles = new Set();
    for (const path of manifest.indexable) {
      const html = await readFile(join(root, path === "/" ? "index.html" : path.slice(1) + "/index.html"), "utf8");
      const document = new DOMParser().parseFromString(html, "text/html");
      expect(document.querySelectorAll("h1")).toHaveLength(1);
      expect(titles.has(document.title)).toBe(false); titles.add(document.title);
      expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://priceb.tc" + path);
      for (const selector of ['meta[name="description"]', 'meta[property="og:title"]', 'meta[property="og:description"]', 'meta[name="twitter:card"]', 'link[rel="describedby"]']) expect(document.querySelector(selector)).not.toBeNull();
      const json = document.querySelector('script[type="application/ld+json"]');
      if (json) { const schema = JSON.parse(json.textContent!); expect(JSON.stringify(schema)).not.toContain('"@type":"Product"'); }
      if (path === "/") {
        expect(document.title).toBe("Bitcoin Price Now — Live BTC Price | PRICEB.TC");
        expect(json?.textContent).toContain('"Organization"');
        expect(document.querySelector('link[type="text/markdown"]')?.getAttribute("href")).toBe("https://priceb.tc/bitcoin-price.md");
        expect(html).toContain("<!--PRICE_SNAPSHOT-->");
        expect(html).toContain('href="/api"');
      }
      if (path === "/terminal") {
        expect(document.title).toContain("Free Bitcoin Bloomberg Terminal");
        expect(document.querySelector('link[type="text/markdown"]')?.getAttribute("href")).toBe("https://priceb.tc/terminal.md");
        expect(html).toContain("<!--TERMINAL_SNAPSHOT-->");
        expect(html).toContain("<!--PRICE_SNAPSHOT-->");
      }
      if (path === "/about" || path === "/faq" || (manifest.guides.some(g => g.path === path) && path !== "/methodology")) expect(document.querySelector('script[type="module"]')).toBeNull();
    }
  });
  it("publishes a consistent entity on home and About without unsupported identity claims", async () => {
    const documents = await Promise.all(["index.html", "about/index.html"].map(async path =>
      new DOMParser().parseFromString(await readFile(join(root, path), "utf8"), "text/html")));
    const organizations = documents.map(document => {
      const graph = JSON.parse(document.querySelector('#structured-data')!.textContent!)["@graph"];
      const organization = graph.find((node: { "@type": string }) => node["@type"] === "Organization");
      expect(organization).toMatchObject({ "@id": "https://priceb.tc/#organization", name: "PRICEB.TC", url: "https://priceb.tc/", email: "contact@foreign.rodeo" });
      expect(organization.description).toContain("timestamped");
      for (const field of ["founder", "legalName"]) expect(organization).not.toHaveProperty(field);
      for (const node of graph.filter((node: { "@type": string }) => ["WebSite", "WebPage", "AboutPage"].includes(node["@type"]))) {
        expect(node.publisher).toEqual({ "@id": organization["@id"] });
      }
      expect(document.querySelector('footer a[href="/about"]')).not.toBeNull();
      return organization;
    });
    expect(organizations[0]).toMatchObject({ 
      "@id": organizations[1]["@id"],
      "@type": organizations[1]["@type"],
      name: organizations[1].name,
      url: organizations[1].url,
      description: organizations[1].description,
      email: organizations[1].email
    });
    const about = documents[1]!;
    expect(about.documentElement.lang).toBe("en");
    expect(about.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("index,follow,max-image-preview:large");
    expect(about.querySelector('meta[property="og:url"]')?.getAttribute("content")).toBe("https://priceb.tc/about");
    for (const href of ["/", "/api", "/llms.txt", "/methodology", "/studio", "/rules", "mailto:contact@foreign.rodeo"]) expect(about.querySelector(`main a[href="${href}"]`)).not.toBeNull();
    for (const text of ["Coinbase Exchange (market BTC-USD)", "not a global average", "indicative daily FX", "not financial advice"]) expect(about.body.textContent).toContain(text);
    const source = new DOMParser().parseFromString(await readFile("index.html", "utf8"), "text/html");
    const sourceOrg = JSON.parse(source.querySelector('#structured-data')!.textContent!)["@graph"][0];
    expect(sourceOrg).toMatchObject({
      "@id": organizations[0]["@id"],
      "@type": organizations[0]["@type"],
      name: organizations[0].name,
      url: organizations[0].url,
      description: organizations[0].description,
      email: organizations[0].email
    });
  });
  it("includes only canonical document URLs in its sitemap", async () => {
    const xml = new DOMParser().parseFromString(await readFile(join(root, "sitemap.xml"), "utf8"), "text/xml");
    expect([...xml.querySelectorAll("loc")].map(n => n.textContent)).toEqual(manifest.indexable.map(p => "https://priceb.tc" + p));
    expect(manifest.indexable).toContain("/api");
  });
  it("builds methodology page with React hydration and correct navigation", async () => {
    const html = await readFile(join(root, "methodology/index.html"), "utf8");
    const document = new DOMParser().parseFromString(html, "text/html");
    expect(document.querySelector('script[type="module"]'), "methodology must have module scripts for React hydration").not.toBeNull();
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://priceb.tc/methodology");
    expect(document.querySelector("h1")?.textContent).toBe("How we price");
    expect(html).not.toContain("Widget Studio");
    expect(html).not.toContain("Open Widget Studio");
    expect(html).not.toContain("Live price");
    const navLinks = [...document.querySelectorAll('header nav a')].map(a => a.textContent);
    expect(navLinks).toContain("Price");
    expect(navLinks).toContain("Sponsors");
    expect(navLinks).toContain("API");
    expect(navLinks).toContain("Studio");
    expect(document.querySelector('header nav a.header-nav-studio[href="/studio"]')?.textContent).toBe("Studio");
    for (const phrase of ["30 seconds", "24-hour volume", "VWAP", "Binance", "BTCUSDT", "USDT", "Coinbase Exchange", "two-venue index", "not a global average", "2%", "outlier", "fallback", "degraded"]) {
      expect(document.body.textContent, `methodology must contain "${phrase}"`).toContain(phrase);
    }
    expect(document.body.textContent).not.toContain("15 seconds");
    expect(document.querySelector('header a.header-quiet[href="/sponsors#claim"]')?.textContent, "methodology header must have quiet Claim CTA").toBe("Claim");
    expect(document.querySelector('main a[href="/sponsors#claim"]'), "methodology must have claim link in body").not.toBeNull();
  });
  it("builds utility hub pages with claim CTAs and updated chrome", async () => {
    for (const path of ["/api", "/bitcoin-price-widget", "/bitcoin-obs-overlay"]) {
      const html = await readFile(join(root, path.slice(1) + "/index.html"), "utf8");
      const document = new DOMParser().parseFromString(html, "text/html");
      const navLinks = [...document.querySelectorAll('header nav a')].map(a => a.textContent);
      expect(navLinks, `${path} header nav must have Price, Terminal, Studio, API, Sponsors`).toEqual(["Price", "Terminal", "Studio", "API", "Sponsors"]);
      expect(document.querySelector('header nav a.header-nav-studio[href="/studio"]')?.textContent, `${path} Studio must be accent nav button`).toBe("Studio");
      expect(document.querySelector('header a.header-quiet[href="/sponsors#claim"]')?.textContent, `${path} header must have quiet Claim CTA`).toBe("Claim");
      expect(document.querySelector('main a.action-link[href="/sponsors#claim"]')?.textContent, `${path} must have primary claim CTA`).toContain("Claim a Top 21 sponsor slot");
      expect(document.querySelector('main a[href="/rules"]'), `${path} must link to sponsor rules`).not.toBeNull();
      expect(html, `${path} must not have Widget Studio in header nav`).not.toContain('<nav><a href="/">Live price</a><a href="/studio">Widget Studio</a></nav>');
    }
    const apiHtml = await readFile(join(root, "api/index.html"), "utf8");
    expect(apiHtml).toContain("Coinbase Exchange (BTC-USD) and Binance (BTCUSDT");
    expect(apiHtml).toContain("30 seconds");
    expect(apiHtml).not.toContain("15 seconds");
    expect(apiHtml).toContain("not a world average");
    expect(apiHtml).toContain("/sponsors#claim");
    expect(apiHtml).not.toContain("Bitcoin price now</a><a href=");
    const widgetHtml = await readFile(join(root, "bitcoin-price-widget/index.html"), "utf8");
    expect(widgetHtml).toContain("claim a Top 21 sponsor slot");
    expect(widgetHtml).toContain("Coinbase BTC-USD + Binance BTCUSDT");
    expect(widgetHtml).toContain("Open Widget Studio");
    const obsHtml = await readFile(join(root, "bitcoin-obs-overlay/index.html"), "utf8");
    expect(obsHtml).toContain("Sponsorship");
    expect(obsHtml).toContain("claim a Top 21 sponsor slot");
    expect(obsHtml).toContain("Overlay exports are not sponsor placements");
  });

  it("publishes / (BTC Price Home), /terminal, and /bitcoin-bloomberg-terminal with SEO, AEO, GEO, and PWA metadata", async () => {
    const homeHtml = await readFile(join(root, "index.html"), "utf8");
    const homeDoc = new DOMParser().parseFromString(homeHtml, "text/html");
    expect(homeDoc.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://priceb.tc/");
    expect(homeDoc.querySelector('link[type="text/markdown"]')?.getAttribute("href")).toBe("https://priceb.tc/bitcoin-price.md");

    const terminalHtml = await readFile(join(root, "terminal/index.html"), "utf8");
    const doc = new DOMParser().parseFromString(terminalHtml, "text/html");
    expect(doc.title).toContain("Bitcoin Bloomberg Terminal");
    expect(doc.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://priceb.tc/terminal");
    expect(doc.querySelector('link[type="text/markdown"]')?.getAttribute("href")).toBe("https://priceb.tc/terminal.md");
    expect(doc.querySelector('meta[property="og:image"]')?.getAttribute("content")).toBe("https://priceb.tc/og-terminal.png");
    expect(doc.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe("/apple-touch-icon.png");
    const schema = JSON.parse(doc.querySelector("#structured-data")!.textContent!);
    const graphTypes = schema["@graph"].map((n: { "@type": string }) => n["@type"]);
    expect(graphTypes).toContain("WebSite");
    expect(graphTypes).toContain("WebApplication");
    expect(graphTypes).toContain("Dataset");
    expect(graphTypes).toContain("FAQPage");

    const guideHtml = await readFile(join(root, "bitcoin-bloomberg-terminal/index.html"), "utf8");
    const guideDoc = new DOMParser().parseFromString(guideHtml, "text/html");
    expect(guideDoc.title).toContain("Bitcoin Bloomberg Terminal");
    expect(guideDoc.querySelector('link[rel="canonical"]')?.getAttribute("href")).toBe("https://priceb.tc/bitcoin-bloomberg-terminal");
    expect(guideDoc.querySelector('meta[property="og:image"]')?.getAttribute("content")).toBe("https://priceb.tc/og-terminal.png");
    const guideSchema = JSON.parse(guideDoc.querySelector("#structured-data")!.textContent!);
    const guideTypes = guideSchema["@graph"].map((n: { "@type": string }) => n["@type"]);
    expect(guideTypes).toContain("TechArticle");
    expect(guideTypes).toContain("HowTo");

    const altHtml = await readFile(join(root, "free-bloomberg-terminal-alternative/index.html"), "utf8");
    expect(altHtml).toContain("<table>");
    expect(altHtml).toContain("Bloomberg Terminal");
    for (const slug of [
      "crypto-stock-market-heatmap",
      "bitcoin-corporate-treasuries",
      "price-gold-stocks-in-satoshis",
      "maritime-trade-chokepoints",
    ]) {
      const satHtml = await readFile(join(root, `${slug}/index.html`), "utf8");
      expect(satHtml, `satellite page /${slug} must canonicalize cleanly`).toContain(`https://priceb.tc/${slug}`);
      expect(satHtml, `satellite page /${slug} must use og-terminal.png`).toContain("https://priceb.tc/og-terminal.png");
    }

    const sitemap = await readFile(join(root, "sitemap.xml"), "utf8");
    expect(sitemap).toMatch(/<loc>https:\/\/priceb\.tc\/<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod><changefreq>always<\/changefreq><priority>1\.0<\/priority>/);
    expect(sitemap).toMatch(/<loc>https:\/\/priceb\.tc\/terminal<\/loc><lastmod>\d{4}-\d{2}-\d{2}<\/lastmod><changefreq>always<\/changefreq><priority>0\.95<\/priority>/);
    expect(sitemap).toContain("https://priceb.tc/free-bloomberg-terminal-alternative");
  });
});
