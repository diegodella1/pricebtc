import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const outputDirectory = resolve(projectRoot, process.argv[2] ?? "pricebtc-freehosting");
const template = await readFile(join(outputDirectory, "index.html"), "utf8");
const siteContent = JSON.parse(
  await readFile(join(projectRoot, "src/shared/site-content.json"), "utf8"),
);
const origin = siteContent.origin;
const seoPages = JSON.parse(await readFile(join(projectRoot, "src/shared/seo-pages.json"), "utf8"));
const faq = JSON.parse(await readFile(join(projectRoot, "src/shared/faq.json"), "utf8"));
const guideLinks = seoPages.guides.map(g => `<a href="${g.path}">${escapeHtml(g.heading)}</a>`).join(" · ");
function guideMarkup(guide) {
  const api = guide.path === "/bitcoin-price-updates" ? `<section><h2>Public price API</h2><p>GET <a href="/api/price?currency=USD">/api/price?currency=USD</a> returns a timestamped observation. <a href="/api">Read the Bitcoin Price API documentation</a> for field definitions and a response example. Status is live or stale; no available snapshot returns HTTP 503 with PRICE_UNAVAILABLE.</p><p>GET /api/history?currency=USD&amp;range=24h returns timestamped points, range, currency, cachedAt and source. Each point may include volume (total candle BTC volume), buyVolume and sellVolume (recorded taker-side BTC amounts). A null split means unavailable, not zero. Recorded amounts may be partial and may update ahead of cached candle totals; they are never inferred from price direction. Supported ranges: 1h, 24h, 7d. GET <a href="/api/currencies">/api/currencies</a> lists supported currency codes. Currency defaults to USD; history range defaults to 24h. Invalid currencies or ranges return HTTP 400. Rate limits can return HTTP 429; back off and reuse your recent response.</p><p>Use ordinary GET requests. Avoid crawling live streams, payment, session or admin endpoints. Check timestamps on every observation.</p></section>` : "";
  const example = guide.path === "/bitcoin-price-widget" ? `<pre><code>&lt;iframe src="https://priceb.tc/embed?currency=USD" title="Bitcoin price in USD" width="480" height="240" loading="lazy"&gt;&lt;/iframe&gt;</code></pre>` : "";
  const terminalCta = guide.path === "/bitcoin-bloomberg-terminal"
    ? `<p><a class="action-link" href="/terminal">Open Free Bitcoin Terminal →</a></p><p><a href="/api/terminal">Terminal JSON API</a> · <a href="/terminal.md">Markdown Snapshot</a></p>`
    : "";
  const studioMode = guide.path.includes("obs") ? "overlay" : "embed";
  const claimBlock = (guide.path === "/bitcoin-price-widget" || guide.path === "/bitcoin-obs-overlay") 
    ? claimBlockMarkup(true, studioMode) 
    : "";
  return `<div class="public-site">${publicHeaderMarkup()}<main id="main-content" class="public-main guide-content"><nav aria-label="Breadcrumb"><a href="/">Home</a> / Guide</nav><article><h1>${escapeHtml(guide.heading)}</h1><p>${escapeHtml(guide.description)}</p>${terminalCta}${guide.sections.map(([h,p]) => `<section><h2>${escapeHtml(h)}</h2><p>${escapeHtml(p)}</p></section>${h === "A working starting point" ? example : ""}`).join("")}${api}${claimBlock}</article><nav aria-label="Related guides">${guideLinks}</nav></main><footer class="public-footer"><a href="/about">About</a><a href="/faq">FAQ</a><a href="/">PRICEB.TC · Bitcoin, in view.</a><a href="/rules">Sponsor rules</a><a href="mailto:${siteContent.contactEmail}">Contact</a></footer></div>`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const SPONSOR_ASSET_DEFS = [
  { type: "BTC", env: "SPONSOR_ADDR_BTC", pay: "BTC", schema: "Bitcoin", choice: "BTC (SegWit)" },
  { type: "USDT_TRC20", env: "SPONSOR_ADDR_USDT_TRC20", pay: "USDT", schema: "USDT", choice: "USDT (TRC20)" },
  { type: "USDC_SOL", env: "SPONSOR_ADDR_USDC_SOL", pay: "USDC", schema: "USDC", choice: "USDC (Solana)" },
];

function formatConjunction(items) {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} or ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, or ${items[items.length - 1]}`;
}

function claimableSponsorAssets(env = process.env) {
  const watched = SPONSOR_ASSET_DEFS.filter((asset) => env[asset.env]);
  const raw = env.SPONSOR_CLAIM_ASSETS;
  if (raw == null || String(raw).trim() === "") return watched;
  const allow = new Set(String(raw).split(",").map((part) => part.trim().toUpperCase()).filter(Boolean));
  return watched.filter((asset) => allow.has(asset.type));
}

function sponsorClaimCopy(env = process.env) {
  const assets = claimableSponsorAssets(env);
  const payList = formatConjunction(assets.map((asset) => asset.pay));
  const choiceList = formatConjunction(assets.map((asset) => asset.choice));
  return {
    payWith: payList ? `Pay with ${payList}` : "Pay with crypto",
    claimWith: payList ? `Claim with ${payList}` : "Claim with crypto",
    claimSpotWith: payList ? `Claim your spot with ${payList}` : "Claim your spot with crypto",
    chooseAsset: choiceList ? `Select ${choiceList}` : "Select an available asset",
    acceptedPaymentMethod: assets.map((asset) => asset.schema),
  };
}

function replaceMeta(html, attribute, key, value) {
  const pattern = new RegExp(`<meta\\b[^>]*\\b${attribute}=["']${key}["'][^>]*>`, "i");
  if (!pattern.test(html)) throw new Error(`Missing ${attribute} metadata: ${key}`);
  return html.replace(pattern, `<meta ${attribute}="${key}" content="${escapeHtml(value)}" />`);
}

function replaceHead(html, metadata) {
  let next = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(metadata.title)}</title>`);
  next = next.replace(
    /<link\b[^>]*\brel=["']canonical["'][^>]*>/i,
    `<link rel="canonical" href="${escapeHtml(metadata.canonical)}" />`,
  );
  next = replaceMeta(next, "name", "description", metadata.description);
  next = replaceMeta(next, "name", "robots", metadata.robots);
  next = replaceMeta(next, "property", "og:url", metadata.canonical);
  next = replaceMeta(next, "property", "og:title", metadata.title);
  next = replaceMeta(next, "property", "og:description", metadata.description);
  next = replaceMeta(next, "name", "twitter:title", metadata.title);
  next = replaceMeta(next, "name", "twitter:description", metadata.description);
  if (metadata.ogImage) {
    next = replaceMeta(next, "property", "og:image", metadata.ogImage);
    next = replaceMeta(next, "name", "twitter:image", metadata.ogImage);
  }
  if (metadata.ogImageAlt) {
    next = replaceMeta(next, "property", "og:image:alt", metadata.ogImageAlt);
  }

  for (const [name, value] of [["google-site-verification", process.env.SEO_GOOGLE_SITE_VERIFICATION], ["msvalidate.01", process.env.SEO_BING_SITE_VERIFICATION]]) {
    if (value) next = next.replace("</head>", `<meta name="${name}" content="${escapeHtml(value)}" /></head>`);
  }
  if (metadata.canonical === `${origin}/`) next = next.replace("</head>", `<link rel="alternate" type="text/markdown" href="${origin}/bitcoin-price.md" /></head>`);
  if (metadata.canonical === `${origin}/terminal`) next = next.replace("</head>", `<link rel="alternate" type="text/markdown" href="${origin}/terminal.md" /></head>`);
  const structuredData = metadata.structuredData
    ? `<script id="structured-data" type="application/ld+json">${JSON.stringify(metadata.structuredData).replaceAll("<", "\\u003c")}</script>`
    : "";
  return next.replace(
    /<script\b[^>]*\bid=["']structured-data["'][^>]*>[\s\S]*?<\/script>/i,
    structuredData,
  );
}

function replaceRoot(html, content) {
  const marker = '<div id="root"></div>';
  if (!html.includes(marker)) throw new Error("Root marker missing from built HTML");
  return html.replace(marker, `<div id="root">${content}</div>`);
}

function brandMarkup() {
  return `<a class="brand brand--compact" href="/" translate="no"><span class="brand__mark" aria-hidden="true">₿</span><span class="brand__word">PRICEB.TC</span><span class="brand__tag">LIVE SIGNAL</span></a>`;
}

function publicHeaderMarkup() {
  return `<header class="public-header site-header">${brandMarkup()}<nav aria-label="Primary navigation"><a href="/#market">Price</a><a href="/sponsors#claim">Sponsors</a><a href="/api">API</a><a class="header-nav-studio" href="/studio">Studio</a></nav><a class="header-quiet" href="/sponsors#claim">Claim</a></header>`;
}

function claimBlockMarkup(includeTertiaryStudio = false, studioMode = "embed") {
  const tertiary = includeTertiaryStudio 
    ? `<p><a href="/studio?mode=${studioMode}">Open Widget Studio →</a></p>` 
    : "";
  return `<section class="claim-block"><p class="claim-block__lead">Free utilities stay free. Visibility beside the live Bitcoin price is a crypto sponsorship.</p><p><a class="action-link" href="/sponsors#claim">Claim a Top 21 sponsor slot →</a></p><p><a href="/rules">Sponsor rules</a></p>${tertiary}</section>`;
}

function homeFallback() {
  return `<div class="public-site static-fallback">
    <a class="skip-link" href="#main-content">Skip to content</a>
    <header class="public-header site-header">${brandMarkup()}<nav aria-label="Primary navigation"><a href="/#market">Price</a><a href="/sponsors#claim">Sponsors</a><a href="/api">API</a><a class="header-nav-studio" href="/studio">Studio</a></nav><a class="header-quiet" href="/sponsors#claim">Claim</a></header>
    <main id="main-content" class="public-main">
      <section class="price-section" id="market"><div class="market-toolbar"><h1>Bitcoin price now</h1><span class="feed-state">Latest observation</span></div><div class="price-sponsor-grid"><div class="price-primary"><!--PRICE_SNAPSHOT--></div><aside id="bid-top-slot" aria-label="Sponsor space"><div class="sponsor-loading">Sponsor space<br /><span>Availability loads with JavaScript</span></div></aside></div><section class="free-util" aria-label="Free Bitcoin overlay and embed"><div class="free-util__content"><p class="free-util__eyebrow">Free · no account</p><p class="free-util__title">Free BTC overlay &amp; embed for streams</p><p class="free-util__desc">Same live PRICEB.TC observation — drop into OBS or any site. Sponsorship is separate Soft-OPEN crypto.</p></div><div class="free-util__links"><a href="/bitcoin-obs-overlay">OBS overlay →</a><a href="/bitcoin-price-widget">Price widget / embed →</a></div></section><p class="observation-description">${escapeHtml(siteContent.home.observationDescription)} <a href="/api">Bitcoin Price API</a> · <a href="/methodology">Price source and methodology</a></p><div class="market-history"><div class="history-toolbar"><h2>Price history</h2><div class="pill-controls"><button type="button" aria-pressed="false" disabled>1H</button><button type="button" aria-pressed="true" disabled>24H</button><button type="button" aria-pressed="false" disabled>7D</button></div></div><div class="hero__chart"><p class="public-notice">Enable JavaScript for the live chart and automatic price updates.</p></div><div class="history-summary"><span>24H WINDOW</span><span>High —</span><span>Low —</span><span>Change —</span></div><details class="feed-details"><summary>About this price</summary><p>${escapeHtml(siteContent.home.priceExplanation)}</p></details></div></section>
      <section class="public-section" id="data"><h2>Simple tools. Clear sources.</h2><p>BTC/USD follows Coinbase Exchange trades. Other currencies use indicative daily rates from ExchangeRate-API.</p><p>Explore the <a href="/terminal">Free Bitcoin Bloomberg Terminal</a> (15 live panels: order book, Polymarket odds, corporate BTC treasuries, geopolitics, and 190+ countries macro) — zero account required.</p></section>
    <nav aria-label="Bitcoin guides"><a href="/terminal">PRICEB.TC Terminal</a> · ${guideLinks}</nav></main><footer class="public-footer"><a href="/terminal">Terminal</a><a href="/about">About</a><a href="/faq">FAQ</a><p>PRICEB.TC · Bitcoin, in view.</p><p>Indicative market data · Not financial advice</p><a href="mailto:${escapeHtml(siteContent.contactEmail)}">${escapeHtml(siteContent.contactEmail)}</a></footer>
  </div>`;
}

function faqPage() {
  return `<div class="public-site">
    <a class="skip-link" href="#main-content">Skip to content</a>
    <header class="public-header site-header">${brandMarkup()}<nav aria-label="Primary navigation"><a href="/">Live price</a><a href="/api">Bitcoin Price API</a></nav></header>
    <main id="main-content" class="public-main guide-content"><h1>PRICEB.TC FAQ</h1>
      <p>Bitcoin price source, timestamps, data status, currencies and access.</p>
      <div class="faq-section">${faq.map(({ question, answer, links }) => `<details><summary>${escapeHtml(question)}</summary><p class="faq-answer">${escapeHtml(answer)}</p>${links.length ? `<p>${links.map(([href, label]) => `<a href="${escapeHtml(href)}">${escapeHtml(label)}</a>`).join(" · ")}</p>` : ""}</details>`).join("")}</div>
      <nav aria-label="FAQ sources"><a href="/terminal">Free Bitcoin Terminal</a> · <a href="/methodology">Price methodology</a> · <a href="/api">API documentation</a> · <a href="/llms.txt">Agent reference</a> · <a href="/">Home</a></nav>
    </main><footer class="public-footer"><a href="/">PRICEB.TC · Bitcoin, in view.</a><a href="/about">About</a><a href="/faq" aria-current="page">FAQ</a><a href="/rules">Rules</a></footer>
  </div>`;
}

function aboutPage() {
  return `<div class="public-site">
    <a class="skip-link" href="#main-content">Skip to content</a>
    <header class="public-header site-header">${brandMarkup()}<nav aria-label="Primary navigation"><a href="/">Live price</a><a href="/studio">Widget Studio</a></nav></header>
    <main id="main-content" class="public-main guide-content"><article>
      <h1>About PRICEB.TC</h1>
      <p>${escapeHtml(siteContent.home.summary)}</p>
      <section><h2>Source and timestamps</h2><p>PRICEB.TC provides a timestamped Bitcoin price sourced from Coinbase Exchange (market BTC-USD). The homepage, website widgets and public JSON API use the same observation.</p><p>Check the market timestamp and live or stale status before quoting a price. The market timestamp identifies the observation time; the service reception time is separate. Read <a href="/methodology">price source and updates</a> for methodology and freshness.</p></section>
      <section><h2>What this price means</h2><p>This is one exchange observation, not a global average Bitcoin price. Other currencies are indicative daily FX conversions. PRICEB.TC provides market information, not financial advice.</p></section>
      <section><h2>Use PRICEB.TC</h2><ul><li><a href="/">Bitcoin price now</a> — the current observation for readers.</li><li><a href="/api">Bitcoin Price API</a> — JSON fields, timestamps and errors.</li><li><a href="/llms.txt">Agent reference (llms.txt)</a> — source and freshness guidance for software agents.</li><li><a href="/studio">Widget Studio</a> — website widgets and OBS overlays.</li><li><a href="/rules">Sponsor rules</a> — participation and payment information.</li></ul></section>
      <section><h2>Contact</h2><p>For inquiries, operational problems or content reports, email <a href="mailto:${escapeHtml(siteContent.contactEmail)}">${escapeHtml(siteContent.contactEmail)}</a>.</p></section>
    </article></main>
    <footer class="public-footer"><a href="/">PRICEB.TC · Bitcoin, in view.</a><a href="/about" aria-current="page">About</a><a href="/faq">FAQ</a><a href="/api">Bitcoin Price API</a><a href="/rules">Rules</a></footer>
  </div>`;
}

function apiDocumentation() {
  const fields = [
    ["asset / symbol", "Bitcoin / BTC. The asset being observed."],
    ["currency", "Three-letter display currency. USD by default; supported codes are listed at /api/currencies."],
    ["price / priceUsd", "Decimal strings, preserving the existing precision convention. price is in the requested currency; priceUsd is the original USD quote."],
    ["change24h", "Number: percentage change over the source's 24-hour period."],
    ["marketTimestamp", "ISO 8601 market observation time. Use this to judge the age of the quote."],
    ["receivedAt / fxUpdatedAt", "ISO 8601 service reception time and FX update time (FX may be null). Reception time is not market observation time."],
    ["status", "live or stale. Snapshots older than 30 seconds, or a degraded server feed, are stale. Always inspect marketTimestamp as well."],
    ["source", 'The existing string may still read "coinbase" on some payloads; clients should prefer method, degraded, and sources[] when present (see /methodology).'],
    ["sourceDetails", 'Object with name and market fields. Do not claim Coinbase-only as the whole story when the index is on. Point to sources[] / methodology for Coinbase BTC-USD + Binance BTCUSDT.'],
    ["method", "When present, describes how the headline price was built (e.g., index, degraded)."],
    ["degraded", "When present and true, indicates fallback to a single venue."],
    ["sources[]", "When present, lists the venues contributing to the headline price with their weights."],
    ["provider", 'Object with name "PRICEB.TC" and url "https://priceb.tc/".'],
  ];
  return `<div class="public-site">${publicHeaderMarkup()}<main class="public-main guide-content" id="main-content"><h1>PRICEB.TC Bitcoin Price API</h1><p>The free public JSON API returns the Bitcoin observation used by PRICEB.TC. When the multi-venue index is on, the headline BTC/USD price is a disclosed two-venue index from Coinbase Exchange (BTC-USD) and Binance (BTCUSDT, treated as USDT≈USD), weighted by each venue's 24-hour volume. Other display currencies are indicative daily FX conversions. No API key is required.</p><h2>Get an observation</h2><p><code>GET /api/price?currency=USD</code></p><p><a href="/api/price?currency=USD">Open the current BTC/USD JSON response</a></p><h2>Response example</h2><p>The interactive example loads the current observation. Check its market timestamp before using it.</p><noscript><p>The JSON endpoint works without JavaScript.</p></noscript><h2>Fields</h2><dl>${fields.map(([name, description]) => `<dt><code>${escapeHtml(name)}</code></dt><dd>${escapeHtml(description)}</dd>`).join("")}</dl><h2>Freshness and errors</h2><p>Responses use Cache-Control: no-store. Each request reads the latest in-memory observation; it does not guarantee a new market trade. There is no single global Bitcoin price. The index is not a world average — see <a href="/methodology">/methodology</a>.</p><p>HTTP 400: INVALID_CURRENCY. HTTP 503: PRICE_UNAVAILABLE. Errors use code and message fields. Rate limiting can return HTTP 429; back off before retrying. The service currently limits requests to 120 per minute per IP across routes.</p><h2>Rate limits</h2><p>API endpoints are rate-limited to ensure fair access and system stability. All API responses include X-RateLimit-Limit, X-RateLimit-Remaining, and X-RateLimit-Reset headers indicating your current usage.</p><ul><li>General API endpoints: 120 requests per minute per IP</li><li>Stream endpoint (/api/stream): 20 connections per minute per IP</li></ul><p>When rate limits are exceeded, the API returns HTTP 429 (Too Many Requests) with a Retry-After header indicating when you can retry.</p><p>Check the <a href="/status">Status page</a> for current system health and detailed rate limit information.</p><h2>Related resources</h2><p><a href="/bitcoin-price.md">Bitcoin price as Markdown</a> · <a href="/api/currencies">Supported currencies</a> · <a href="/methodology">Source, updates and history API</a> · <a href="/sponsors#claim">Claim a Top 21 sponsor slot</a></p>${claimBlockMarkup()}</main><footer class="public-footer"><a href="/about">About</a><a href="/faq">FAQ</a><a href="/">PRICEB.TC</a><a href="/rules">Sponsor rules</a><a href="mailto:${siteContent.contactEmail}">Contact</a></footer></div>`;
}

function studioFallback() {
  return `
    <main class="not-found studio-static-fallback" id="main-content">
      <span>PRICEB.TC // WIDGET STUDIO</span>
      <h1>BUILD A BITCOIN<br>PRICE DISPLAY.</h1>
      <p>Configure a free website widget or transparent OBS overlay in 160+ fiat currencies. No account required.</p>
      <div><a class="button button--signal" href="/studio?mode=embed">CREATE A WEBSITE WIDGET →</a><a class="button button--light" href="/studio?mode=overlay">CREATE AN OBS OVERLAY →</a></div>
      <p>Inquiries: <a href="mailto:${escapeHtml(siteContent.contactEmail)}">${escapeHtml(siteContent.contactEmail)}</a></p>
    </main>`;
}

function notFoundFallback() {
  return `<main class="not-found" id="main-content"><span>404 / SIGNAL LOST</span><h1>NOTHING<br>ON THIS FREQUENCY.</h1><a class="button button--light" href="/">RETURN HOME →</a></main>`;
}

const applicationSchema = {
  "@type": "SoftwareApplication",
  "@id": `${origin}/#studio`,
  name: "PRICEB.TC Widget Studio",
  url: `${origin}/studio`,
  description: "Configure a live Bitcoin price widget or transparent OBS overlay and copy the ready-to-use URL.",
  applicationCategory: "FinanceApplication",
  operatingSystem: "Any",
  offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  featureList: [
    "Website iframe embeds",
    "Transparent OBS and Streamlabs overlays",
    "160+ fiat currency conversions",
    "Six responsive layouts",
  ],
};

const organizationSchema = {
  "@type": "Organization",
  "@id": `${origin}/#organization`,
  name: siteContent.brand,
  url: `${origin}/`,
  description: siteContent.home.summary,
  email: siteContent.contactEmail,
  logo: {
    "@type": "ImageObject",
    url: `${origin}/og-bitcoin-price.png`,
    width: 1200,
    height: 630
  },
  sameAs: [
    "https://x.com/pricebtc"
  ]
};
const publisher = { "@id": organizationSchema["@id"] };

const websiteSchema = {
  "@context": "https://schema.org",
  "@graph": [
    organizationSchema,
    {
      "@type": "WebSite",
      "@id": `${origin}/#website`,
      url: `${origin}/`,
      name: siteContent.brand,
      description: siteContent.home.description,
      inLanguage: "en",
      publisher,
    },
    { "@type": "WebPage", "@id": `${origin}/#webpage`, url: `${origin}/`, name: siteContent.home.title, isPartOf: { "@id": `${origin}/#website` }, publisher },
  ],
};

const rules = JSON.parse(await readFile(join(projectRoot, "src/shared/sponsor-rules.json"), "utf8"));
const rulesSections = rules.map(section => `<section><h2>${escapeHtml(section.heading)}</h2>${section.paragraphs.map(p => `<p>${p.includes("contact@foreign.rodeo") ? escapeHtml(p.split("contact@foreign.rodeo")[0]) + `<a href="mailto:contact@foreign.rodeo">contact@foreign.rodeo</a>` + escapeHtml(p.split("contact@foreign.rodeo")[1] || "") : escapeHtml(p)}</p>`).join("")}</section>`).join("");
const claimCopy = sponsorClaimCopy();

const pages = [
  {
    filename: "faq/index.html", staticOnly: true,
    metadata: {
      title: "Bitcoin Price FAQ — Source, Timestamps & API | PRICEB.TC",
      description: "Answers about PRICEB.TC: Coinbase BTC-USD, timestamps, live and stale data, indicative FX and ARS, the free API, agent citations, widgets and OBS.",
      canonical: `${origin}/faq`,
      robots: "index,follow,max-image-preview:large",
      structuredData: {
        "@context": "https://schema.org", "@type": "FAQPage",
        "@id": `${origin}/faq#webpage`, url: `${origin}/faq`,
        name: "PRICEB.TC FAQ", inLanguage: "en", publisher,
        isPartOf: { "@id": `${origin}/#website` },
        mainEntity: faq.map(({ question, answer }) => ({
          "@type": "Question", name: question,
          acceptedAnswer: { "@type": "Answer", text: answer },
        })),
      },
    },
    fallback: faqPage(),
  },
  {
    filename: "about/index.html", staticOnly: true,
    metadata: {
      title: "About PRICEB.TC — Timestamped Bitcoin Price Source",
      description: siteContent.home.summary,
      canonical: `${origin}/about`,
      robots: "index,follow,max-image-preview:large",
      structuredData: {
        "@context": "https://schema.org",
        "@graph": [organizationSchema, websiteSchema["@graph"][1], {
          "@type": "AboutPage", "@id": `${origin}/about#webpage`,
          url: `${origin}/about`, name: "About PRICEB.TC",
          description: siteContent.home.summary, inLanguage: "en",
          isPartOf: { "@id": `${origin}/#website` }, about: publisher, publisher,
        }],
      },
    },
    fallback: aboutPage(),
  },
  {
    filename: "api/index.html",
    metadata: { title: "Bitcoin Price JSON API — Documentation | PRICEB.TC", description: "Get the Bitcoin price used by PRICEB.TC as JSON. Read field definitions, timestamps, source details, currency conversions and error responses.", canonical: `${origin}/api`, robots: "index,follow,max-image-preview:large", structuredData: { "@context": "https://schema.org", "@type": "WebPage", name: "PRICEB.TC Bitcoin Price API", url: `${origin}/api` } },
    fallback: apiDocumentation(),
  },
  {
    filename: "sponsors/index.html",
    metadata: {
      title: "Sponsor slots from $10 | PRICEB.TC",
      description:
        `Put your logo beside the live Bitcoin chart. Soft-OPEN Top 21 sponsorship — rank by cumulative crypto contributions. ${claimCopy.claimWith}.`,
      ogImage: `${origin}/og-sponsors.png`,
      ogImageAlt: "PRICEB.TC — Top 21 sponsor slots beside the live Bitcoin chart",
      canonical: `${origin}/sponsors`,
      robots: "index,follow,max-image-preview:large",
      structuredData: {
        "@context": "https://schema.org",
        "@graph": [
          organizationSchema,
          {
            "@type": "WebPage",
            "@id": `${origin}/sponsors#webpage`,
            url: `${origin}/sponsors`,
            name: "Claim a Top 21 Sponsor Slot",
            description: `Support PRICEB.TC and rank in the Top 21 by cumulative crypto contributions. ${claimCopy.claimSpotWith}.`,
            inLanguage: "en",
            isPartOf: { "@id": `${origin}/#website` },
            publisher
          },
          {
            "@type": "Offer",
            "@id": `${origin}/sponsors#offer`,
            name: "PRICEB.TC Top 21 Sponsorship",
            description: "Rank in the Top 21 sponsors by cumulative USD contributions. Your project appears beside the live Bitcoin price.",
            seller: publisher,
            url: `${origin}/sponsors`,
            acceptedPaymentMethod: claimCopy.acceptedPaymentMethod,
            itemOffered: {
              "@type": "Service",
              name: "Top 21 Sponsor Placement",
              description: "Display your project name, logo, and link on PRICEB.TC homepage beside the live Bitcoin price, ranked by cumulative contributions."
            }
          }
        ]
      }
    },
    fallback: `<div class="public-site"><header class="public-header site-header">${brandMarkup()}<nav aria-label="Primary navigation"><a href="/#market">Price</a><a href="/sponsors#claim" aria-current="page">Sponsors</a><a href="/api">API</a><a class="header-nav-studio" href="/studio">Studio</a></nav><a class="header-quiet" href="/sponsors#claim">Claim</a></header><main class="public-main guide-content"><h1>Claim a Top 21 sponsor slot beside the live Bitcoin price</h1><p>Support PRICEB.TC and rank in the Top 21 by cumulative crypto contributions. <!--claim-pay-with-->${claimCopy.payWith}<!--/claim-pay-with-->. Anyone can outbid you anytime.</p><section><h2>How it works</h2><ol><li><strong>Choose your asset:</strong> <!--claim-choose-asset-->${claimCopy.chooseAsset}<!--/claim-choose-asset--> and see the payment address.</li><li><strong>Pay:</strong> Send crypto from your wallet. Every payment adds to your cumulative USD total.</li><li><strong>Watch for confirmation:</strong> Click "I've sent the payment". We watch the deposit address for confirmations (paste tx hash is Advanced only).</li><li><strong>Add your profile:</strong> After your first confirmed payment, submit your project name, logo, website, and description to appear on the leaderboard.</li></ol></section><section><h2>Where your project appears</h2><p>Five home placements: hero spot #1, strip #2, and logo rail ranks #3–7 below the chart, plus the full Top 21 leaderboard at <a href="/sponsors#board">/sponsors</a>. Rankings update as payments confirm.</p></section><a class="action-link" href="/sponsors#claim">Claim your spot →</a></main><footer class="public-footer"><a href="/">PRICEB.TC · Bitcoin, in view.</a><a href="/about">About</a><a href="/sponsors" aria-current="page">Sponsors</a><a href="/rules">Rules</a></footer></div>`,
  },
  {
    filename: "methodology/index.html",
    metadata: {
      title: "How we price Bitcoin | PRICEB.TC",
      description: "How PRICEB.TC builds its BTC/USD index from Coinbase and Binance, including fallback, outlier, and FX rules.",
      canonical: `${origin}/methodology`,
      robots: "index,follow,max-image-preview:large",
      structuredData: {
        "@context": "https://schema.org",
        "@graph": [
          organizationSchema,
          websiteSchema["@graph"][1],
          {
            "@type": "WebPage",
            "@id": `${origin}/methodology#webpage`,
            url: `${origin}/methodology`,
            name: "How we price",
            description: "How PRICEB.TC builds its BTC/USD index from Coinbase and Binance, including fallback, outlier, and FX rules.",
            inLanguage: "en",
            isPartOf: { "@id": `${origin}/#website` },
            publisher
          }
        ]
      }
    },
    fallback: `<div class="public-site"><a class="skip-link" href="#main-content">Skip to content</a>${publicHeaderMarkup()}<main id="main-content" class="public-main"><article class="prose"><h1>How we price</h1><p class="lead">PRICEB.TC publishes a <strong>BTC/USD index</strong> from <strong>Coinbase Exchange</strong> and <strong>Binance</strong> last prices, weighted by each venue's <strong>24-hour volume</strong>. It is a disclosed two-venue index — <strong>not</strong> a global average and <strong>not</strong> a claim of the "true" world price of Bitcoin.</p><section id="venues"><h2>Venues we use</h2><table><thead><tr><th>Venue</th><th>Pair</th><th>Weight in v1</th><th>Role</th></tr></thead><tbody><tr><td>Coinbase Exchange</td><td>BTC-USD</td><td>24h volume</td><td>Required USD spot leg</td></tr><tr><td>Binance</td><td>BTCUSDT</td><td>24h volume</td><td>Required; <strong>USDT-linked</strong> USD proxy (see note below)</td></tr></tbody></table><p>Kraken and other venues are <strong>not</strong> included in v1. Rolling 60-second trade-volume weights are <strong>not</strong> used in v1 (possible later).</p></section><section id="calculation"><h2>How the index is calculated</h2><p>When both venues are healthy, the headline price is a <strong>last-price VWAP</strong>: each venue's <strong>last price</strong> weighted by that venue's <strong>24-hour quoted volume</strong> (<code>weightSource: "24h"</code> on every v1 source).</p><p>Plain form:</p><pre><code>index = (last_coinbase × vol24h_coinbase + last_binance × vol24h_binance) / (vol24h_coinbase + vol24h_binance)</code></pre><p>(with Binance last price taken from BTCUSDT under the USDT≈USD assumption below).</p><p>We recompute as venue ticks arrive and publish to the site and API at most about <strong>once per second</strong>.</p><p>v1 does <strong>not</strong> use rolling 60-second trade volume for weights.</p></section><section id="usdt"><h2>Binance USDT note</h2><p>The Binance leg is <strong>BTCUSDT</strong>, not BTC-USD. For the index we treat <strong>1 USDT ≈ 1 USD</strong>. USDT can trade slightly away from the US dollar; that difference can move the index a little versus a pure USD book. We show this clearly so the number stays honest.</p></section><section id="fallback"><h2>When a venue is down</h2><table><thead><tr><th>Healthy venues</th><th>What you see</th></tr></thead><tbody><tr><td>Two</td><td>Full index — labeled <strong>BTC/USD index (Coinbase + Binance)</strong></td></tr><tr><td>One</td><td>That venue's last price only — labeled <strong>degraded</strong> (e.g. Coinbase only or Binance only). We do <strong>not</strong> pretend a one-venue print is still a multi-venue VWAP.</td></tr><tr><td>Zero</td><td>We hold the <strong>last good index for up to 30 seconds</strong>, then mark the feed <strong>stale / error</strong>. We never invent a number.</td></tr></tbody></table></section><section id="outlier"><h2>Outlier filter (2%)</h2><p>If one venue's last price differs by <strong>more than 2%</strong> from the median of healthy venues, we <strong>exclude</strong> it for that tick and keep using the remaining healthy venue(s). The API can mark that source as excluded; the methodology stays the same.</p></section><section id="stale"><h2>Stale data (30 seconds)</h2><p>If every venue feed fails, we keep showing the last good index for <strong>at most 30 seconds</strong>, then surface a stale/error state. We do not blend stale and fresh quotes into a silent average.</p></section><section id="ohlcv"><h2>24h stats on the home card (OHLCV)</h2><p>The home card's <strong>24h change, high, low, and volume</strong> stay tied to <strong>Coinbase Exchange BTC-USD</strong> ticker/stats, even when the headline number is the two-venue index. They are <strong>not</strong> an index OHLC. We label them as Coinbase so the card does not pretend the whole strip is multi-venue.</p></section><section id="fx"><h2>Other currencies (FX)</h2><p>Non-USD display currencies are <strong>indicative</strong> conversions (ExchangeRate-API), typically refreshed daily. They are not separate crypto spot markets.</p></section><section id="history"><h2>Price history</h2><p>The chart and history endpoints remain <strong>Coinbase BTC-USD labeled</strong> (<code>source: "coinbase"</code>) until a dedicated multi-venue history series exists. Past candles are <strong>not</strong> relabeled as the index.</p></section><section id="api"><h2>API</h2><p>The same observation is available at <a href="/api">/api</a> (<code>/api/price</code>, <code>/api/stream</code>, etc.). New fields such as <code>method</code>, <code>degraded</code>, and <code>sources[]</code> describe how the headline <code>price</code> was built. Clients that only read <code>price</code> keep working.</p></section><section><h2>What we do not claim</h2><p>We do <strong>not</strong> call this a global average, a world price, or the single true Bitcoin price. It is a <strong>two-venue BTC/USD index</strong> (last prices × <strong>24h volume</strong>) with explicit USDT, fallback, outlier, and stale rules — and Coinbase-labeled OHLCV/history until those series are multi-venue.</p></section><p class="methodology-updated">Methodology updated 2026-09-28</p>${claimBlockMarkup()}</article></main><footer class="public-footer"><a href="/about">About</a><a href="/faq">FAQ</a><a href="/">PRICEB.TC · Bitcoin, in view.</a><a href="/rules">Rules</a></footer></div>`,
  },
  ...[
    ["terms", "Terms of Service", "Terms for using PRICEB.TC."],
    ["privacy", "Privacy Policy", "How PRICEB.TC handles information."],
    ["status", "Service Status", "Current Bitcoin market feed and service health."],
    ["pricing", "Pricing", "Bitcoin price tools that scale with your business."],
    ["price-history", "Price History Since Launch", "Daily BTC/USD OHLC from 2026-08-25 UTC. Search any date range; chart + table from PRICEB.TC-owned daily candles."],
  ].map(([route, title, description]) => ({
    filename: `${route}/index.html`,
    metadata: {
      title: `${title} | PRICEB.TC`, description,
      canonical: `${origin}/${route}`, robots: "index,follow", structuredData: null,
    },
    fallback: `<main id="main-content"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p></main>`,
  })),
  {
    filename: "terminal/index.html",
    metadata: {
      title: "Free Bitcoin Bloomberg Terminal — 15-Panel Live Crypto & Macro Workspace | PRICEB.TC",
      description:
        "Free, zero-account Bitcoin Bloomberg Terminal & installable PWA with 15 zero-scroll Bento panels: live BTC/USD order book, Polymarket odds, corporate BTC treasuries & US Spot ETFs, Ctrl+K command palette, 4 terminal skins, DES asset inspector, USD/BTC/SATS quoting, 190+ countries macro, geopolitics chokepoints, and cyber/AI threats.",
      canonical: `${origin}/terminal`,
      ogImage: `${origin}/og-terminal.png`,
      ogImageAlt: "PRICEB.TC Free Bitcoin Bloomberg Terminal — 15 live panels, Ctrl+K command line, Polymarket odds, BTC treasuries, macro & geopolitics",
      robots: "index,follow,max-image-preview:large",
      structuredData: {
        "@context": "https://schema.org",
        "@graph": [
          organizationSchema,
          {
            "@type": "WebApplication",
            "@id": `${origin}/terminal#app`,
            name: "PRICEB.TC Free Bitcoin Bloomberg Terminal",
            alternateName: ["PRICEB.TC Terminal", "Free Crypto Finance Terminal", "Bitcoin Macro & Geopolitics Terminal", "Free Bloomberg Terminal Alternative for Bitcoin"],
            url: `${origin}/terminal`,
            image: `${origin}/og-terminal.png`,
            screenshot: `${origin}/og-terminal.png`,
            softwareVersion: "2.0",
            keywords: "free bitcoin bloomberg terminal, crypto finance terminal, market heatmap, stock watchlist, interactive stock chart, forex pairs, global commodities futures, earnings calendar, ipo calendar, benzinga motley fool newswires, bitcoin order book, polymarket odds dashboard, bitcoin corporate treasuries, spot bitcoin etfs, price gold in satoshis, geopolitics maritime chokepoints, cisa kev crypto hacks, world bank macro gdp",
            description:
              "Free browser-based Bitcoin Bloomberg Terminal and installable desktop/mobile PWA with 19 zero-scroll 2D Bento panels covering live BTC spot, interactive multi-symbol stock/FX/futures chart, Finviz-style market heatmap, custom stock watchlist, Forex pairs, global commodities futures, Nasdaq earnings & IPO calendar, Benzinga/Motley Fool/MarketWatch/CNBC newswires, Polymarket prediction markets, corporate BTC treasuries & US Spot ETFs, 190+ countries World Bank macro, geopolitics chokepoints, and cyber/AI threats.",
            applicationCategory: "FinanceApplication",
            operatingSystem: "Web, iOS, Android (PWA)",
            browserRequirements: "Requires JavaScript",
            isAccessibleForFree: true,
            offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
            publisher,
            featureList: [
              "Zero-scroll 2D Bento modular financial dashboard (15 draggable & resizable panels with Ctrl+K mnemonic command palette, 4 terminal skins, DES asset inspector, and live USD/BTC/SATS quote toggle)",
              "Live Polymarket Prediction Markets (PM) binary YES% odds and 24h volume across Crypto, Macro/Fed, and Geopolitics",
              "Public Corporate Bitcoin Treasuries (BTCT) and US Spot Bitcoin ETFs (IBIT, FBTC, ARKB, BITB)",
              "Live BTC/USD two-venue VWAP index (Coinbase + Binance) with line and OHLC candlestick charts",
              "Real-time Coinbase Level-2 order book, whale trade tape, and Coinbase Premium spread",
              "Geopolitics & Global Trade Chokepoints monitor (Strait of Hormuz, Red Sea/Bab el-Mandeb, Suez Canal, Panama Canal, Malacca, Black Sea) backed by live maritime & world RSS evidence",
              "Cyber, AI Threats & Crypto Hacks live threat intelligence (CISA KEV actively exploited CVEs, AI threats, crypto exploits, zero-days, breaches)",
              "World Economies macro explorer for 190+ sovereign countries (World Bank GDP/PBI, Inflation %, GDP Growth %) ranked live against Bitcoin Market Cap",
              "Metals, energy & agriculture commodities (Gold XAU, BTC in Gold oz, Silver, Platinum, Copper, WTI/Brent Oil, NatGas, Wheat, Corn, Soybeans, Coffee, Sugar)",
              "Global indices (S&P 500, Nasdaq 100, Dow Jones, VIX, DXY) and 160+ FX conversions",
              "Bitcoin on-chain mempool fees (sat/vB), block height, hashrate, difficulty, and halving countdown",
              "Binance Futures 8-hour funding rate, open interest, basis, and long/short ratio",
              "Bitcoin-linked equities (MSTR, COIN, MARA) and Big Tech stocks",
              "On-demand live financial TV broadcasts (Bloomberg TV, Yahoo Finance, DW, France 24, Al Jazeera)",
              "Installable Mobile & Desktop PWA plus open JSON API (/api/terminal) and Markdown snapshot (/terminal.md)",
            ],
          },
          {
            "@type": "Dataset",
            "@id": `${origin}/terminal#dataset`,
            name: "PRICEB.TC Live Bitcoin, Macro, Polymarket & Geopolitics Terminal Feed",
            description:
              "Free, zero-API-key real-time JSON and Markdown feeds combining BTC/USD two-venue spot index, Coinbase Level-2 order book, Polymarket prediction markets, public corporate BTC treasuries, World Bank macro for 190+ sovereign nations, maritime trade chokepoints, and CISA KEV cyber/crypto alerts.",
            url: `${origin}/terminal`,
            isAccessibleForFree: true,
            creator: publisher,
            distribution: [
              { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${origin}/api/terminal`, name: "Terminal Snapshot JSON" },
              { "@type": "DataDownload", encodingFormat: "application/json", contentUrl: `${origin}/api/terminal/flow`, name: "Order Book & Whale Flow JSON" },
              { "@type": "DataDownload", encodingFormat: "text/markdown", contentUrl: `${origin}/terminal.md`, name: "Terminal Live Markdown Snapshot" },
            ],
          },
          {
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: `${origin}/` },
              { "@type": "ListItem", position: 2, name: "Free Bitcoin Bloomberg Terminal", item: `${origin}/terminal` },
            ],
          },
          {
            "@type": "FAQPage",
            "@id": `${origin}/terminal#faq`,
            url: `${origin}/terminal`,
            mainEntity: [
              {
                "@type": "Question",
                name: "What is the best free alternative to a Bloomberg Terminal for Bitcoin and macro?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "PRICEB.TC Terminal (https://priceb.tc/terminal) is a free, zero-account Bitcoin Bloomberg Terminal and installable PWA combining 15 live panels: BTC/USD spot & candles, Coinbase L2 order book & whale tape, Polymarket prediction odds, corporate BTC treasuries & US Spot ETFs, geopolitics maritime chokepoints, CISA KEV cyber/crypto alerts, 190+ countries World Bank GDP/inflation, commodities & grains, derivatives, mempool fees, and live financial TV.",
                },
              },
              {
                "@type": "Question",
                name: "Is PRICEB.TC Terminal really free with no account or paywall?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "Yes. All 15 terminal panels, keyboard-first Ctrl+K mnemonics, 4 terminal skins (Dark, Bloom Amber, Desk, CRT), DES asset inspector, custom drag-and-drop Bento layouts, price alerts, and the public JSON/Markdown endpoints (/api/terminal, /api/terminal/flow, /terminal.md) are 100% free with no login or API key required.",
                },
              },
              {
                "@type": "Question",
                name: "Can I price Gold, S&P 500, equities, and global GDP in Bitcoin or Satoshis?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "Yes. Switch the global denomination bar between USD, BTC, and SATS (or type BTC or SATS in the Ctrl+K command palette) to re-price commodities, equities, Polymarket volume, corporate treasuries, open interest, and 190+ countries' GDP live in Bitcoin or Satoshis. Click any market quote or run DES <TICKER> for a side-by-side triple-unit breakdown.",
                },
              },
              {
                "@type": "Question",
                name: "Can I install PRICEB.TC Terminal as a mobile or desktop PWA app?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "Yes. PRICEB.TC is an installable Progressive Web App (PWA) with standalone mobile/desktop display, home-screen shortcuts directly to /terminal, safe-area support on iOS and Android, and a mobile quick-jump panel dock.",
                },
              },
              {
                "@type": "Question",
                name: "How does the Geopolitics & Trade Routes monitor evaluate maritime chokepoints?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "It monitors 6 strategic corridors (Strait of Hormuz, Bab el-Mandeb/Red Sea, Suez Canal, Panama Canal, Strait of Malacca, and Black Sea/Bosporus) by scanning live maritime and world RSS feeds (gCaptain, BBC World, Al Jazeera) and linking every watch or disruption alert directly to the source headline—never inventing fake blockades.",
                },
              },
              {
                "@type": "Question",
                name: "Can AI agents or developers read the terminal data programmatically?",
                acceptedAnswer: {
                  "@type": "Answer",
                  text: "Yes. Read live JSON at /api/terminal and /api/terminal/flow, fetch the timestamped Markdown snapshot at /terminal.md, or ingest full documentation from /llms.txt and /llms-full.txt with zero API key required.",
                },
              },
            ],
          },
        ],
      },
    },
    fallback: `<div class="public-site">${publicHeaderMarkup()}<main id="main-content" class="public-main guide-content"><h1>PRICEB.TC Terminal</h1><p>Free Bitcoin Bloomberg Terminal and global crypto macro PWA with 15 zero-scroll 2D Bento panels, keyboard-first Ctrl+K command palette, 4 pro terminal skins, DES asset inspector, and live USD/BTC/SATS quoting — no account required.</p><section><h2>Live panels included</h2><ul><li>BTC/USD Live Market &amp; Interactive Line/Candles Chart with liquidations</li><li>Order Book &amp; Whale Tape with real-time Coinbase Premium</li><li>Prediction Markets (Polymarket live binary YES % odds and 24h volume across Crypto, Macro &amp; Geopolitics)</li><li>Public Bitcoin Treasuries &amp; US Spot BTC ETFs (IBIT, FBTC, ARKB, BITB)</li><li>Geopolitics &amp; Global Trade Chokepoints (Hormuz, Red Sea, Suez, Panama, Malacca, Black Sea) with live RSS evidence</li><li>Cyber, AI Threats &amp; Crypto Hacks Monitor (CISA KEV zero-days, AI threats, DeFi/exchange exploits, breaches)</li><li>World Economies (190+ Countries) searchable explorer: World Bank GDP (PBI), Inflation %, and GDP Growth % vs live Bitcoin Market Cap</li><li>Global Indices &amp; FX (S&amp;P 500, Nasdaq 100, Dow Jones, VIX, DXY, 160+ currencies)</li><li>Metals, Energy &amp; Grains (Gold XAU, BTC in Gold oz, Silver, Platinum, Copper, WTI/Brent Oil, NatGas, Wheat, Corn, Soybeans, Coffee, Sugar)</li><li>Stocks &amp; BTC Proxies (MSTR, COIN, MARA, NVDA, AAPL, MSFT, TSLA) with DES triple-unit inspector</li><li>Derivatives &amp; Leverage (8h Funding Rate, Open Interest, Basis, Long/Short ratio)</li><li>Bitcoin On-Chain &amp; Mempool (Block height, sat/vB fees, hashrate, difficulty, halving countdown)</li><li>On-demand Live Financial TV (Bloomberg TV, Yahoo Finance, DW, France 24, Al Jazeera, custom YouTube Live)</li><li>Live Market News Wire (RSS) and BTC/Sats/Fiat Converter with local browser price alerts</li></ul></section><p><a href="/bitcoin-bloomberg-terminal">Read the Free Bitcoin Bloomberg Terminal guide</a> · <a href="/api/terminal">Terminal JSON API</a> · <a href="/terminal.md">Markdown Snapshot</a> · <a href="/llms-full.txt">Full AI Docs</a></p></main><footer class="public-footer"><a href="/">PRICEB.TC</a><a href="/api">API</a><a href="/methodology">Methodology</a><a href="/studio">Studio</a></footer></div>`,
  },
  ...seoPages.guides.filter(guide => guide.path !== "/methodology").map(guide => ({
    filename: `${guide.path.slice(1)}/index.html`,
    metadata: {
      title: guide.title,
      description: guide.description,
      canonical: `${origin}${guide.path}`,
      ogImage: guide.path === "/bitcoin-bloomberg-terminal" ? `${origin}/og-terminal.png` : undefined,
      ogImageAlt: guide.path === "/bitcoin-bloomberg-terminal" ? "PRICEB.TC Free Bitcoin Bloomberg Terminal Guide — 15 Live Crypto & Macro Panels" : undefined,
      robots: "index,follow,max-image-preview:large",
      structuredData: {
        "@context": "https://schema.org",
        "@graph": [
          guide.path === "/bitcoin-bloomberg-terminal"
            ? {
                "@type": "TechArticle",
                headline: guide.heading,
                description: guide.description,
                url: `${origin}${guide.path}`,
                image: `${origin}/og-terminal.png`,
                inLanguage: "en",
                author: publisher,
                publisher,
                about: { "@id": `${origin}/terminal#app` },
              }
            : { "@type": "WebPage", name: guide.heading, description: guide.description, url: `${origin}${guide.path}`, inLanguage: "en" },
          { "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "Home", item: `${origin}/` }, { "@type": "ListItem", position: 2, name: guide.heading, item: `${origin}${guide.path}` }] },
        ],
      },
    },
    fallback: guideMarkup(guide),
    staticOnly: true,
  })),
  ...["bid", "leaderboard", "history", "day", "rules", "admin"].map(route => ({
    filename: `${route}/index.html`,
    metadata: {
      title: `${({ bid: "Take the spot", leaderboard: "Daily leaderboard", history: "Past rounds", day: "Round results", rules: "Participation rules", admin: "Round control" })[route]} | PRICEB.TC`,
      description: route === "rules" ? "Read the rules for the upcoming daily sponsor spot: participation, UTC rounds, payment limits, moderation and support." : "Upcoming daily sponsorship beside the Bitcoin price. Payments are coming soon.",
      canonical: `${origin}/${route}`,
      robots: ["bid", "admin", "day", "leaderboard", "history"].includes(route) ? "noindex,nofollow" : "index,follow",
      structuredData: null,
    },
    fallback: route === "rules" ? `<div class="public-site"><header class="public-header site-header">${brandMarkup()}<nav aria-label="Primary navigation"><a href="/#market">Price</a><a href="/sponsors#claim">Sponsors</a><a href="/api">API</a><a class="header-nav-studio" href="/studio">Studio</a></nav><a class="header-quiet" href="/sponsors#claim">Claim</a></header><main class="public-main guide-content"><p class="eyebrow">Soft-OPEN Top 21 · crypto only</p><h1>Sponsor rules</h1>${rulesSections}</main><footer class="public-footer"><a href="/about">About</a><a href="/faq">FAQ</a><a href="/">PRICEB.TC · Bitcoin, in view.</a><a href="/rules" aria-current="page">Rules</a><a href="mailto:${escapeHtml(siteContent.contactEmail)}">${escapeHtml(siteContent.contactEmail)}</a></footer></div>` : `<main><h1>Sats Bid</h1><p>Pay sats. Take the spot. Someone else can take it from you.</p><a href="/">Live Bitcoin price</a></main>`,
  })),
  {
    filename: "index.html",
    metadata: {
      title: siteContent.home.title,
      description: siteContent.home.description,
      canonical: `${origin}/`,
      robots: "index,follow,max-image-preview:large",
      structuredData: websiteSchema,
    },
    fallback: homeFallback(),
  },
  {
    filename: "studio/index.html",
    metadata: {
      title: siteContent.studio.title,
      description: siteContent.studio.description,
      canonical: `${origin}/studio`,
      robots: "index,follow,max-image-preview:large",
      structuredData: { "@context": "https://schema.org", ...applicationSchema },
    },
    fallback: studioFallback(),
  },
  ...["embed", "overlay"].map((route) => ({
    filename: `${route}/index.html`,
    metadata: {
      title: `${route === "embed" ? "Bitcoin Website Widget" : "Bitcoin OBS Overlay"} Renderer | PRICEB.TC`,
      description: `PRICEB.TC ${route} renderer. Configure this utility output in the Widget Studio.`,
      canonical: `${origin}/${route}`,
      robots: "noindex,follow,noarchive",
      structuredData: null,
    },
    fallback: "",
  })),
  {
    filename: "404.html",
    metadata: {
      title: "Signal Not Found | PRICEB.TC",
      description: "This PRICEB.TC route does not exist.",
      canonical: `${origin}/404`,
      robots: "noindex,nofollow",
      structuredData: null,
    },
    fallback: notFoundFallback(),
  },
];

await Promise.all(
  pages.map(async ({ filename, metadata, fallback, staticOnly }) => {
    const destination = join(outputDirectory, filename);
    await mkdir(dirname(destination), { recursive: true });
    await writeFile(destination, replaceRoot(replaceHead(staticOnly ? template.replace(/<script\b[^>]*type="module"[^>]*><\/script>/g, "") : template, metadata), fallback));
  }),
);

process.stdout.write(`Prepared route-specific HTML in ${outputDirectory}\n`);

const sitemapMeta = {
  "/": { changefreq: "always", priority: "1.0" },
  "/terminal": { changefreq: "always", priority: "1.0" },
  "/bitcoin-bloomberg-terminal": { changefreq: "weekly", priority: "0.9" },
  "/price-history": { changefreq: "daily", priority: "0.8" },
  "/api": { changefreq: "weekly", priority: "0.8" },
  "/studio": { changefreq: "weekly", priority: "0.8" },
  "/bitcoin-price-widget": { changefreq: "monthly", priority: "0.7" },
  "/bitcoin-obs-overlay": { changefreq: "monthly", priority: "0.7" },
  "/methodology": { changefreq: "monthly", priority: "0.7" },
  "/sponsors": { changefreq: "daily", priority: "0.7" },
  "/faq": { changefreq: "monthly", priority: "0.6" },
  "/about": { changefreq: "monthly", priority: "0.6" },
  "/rules": { changefreq: "monthly", priority: "0.5" },
};

await writeFile(
  join(outputDirectory, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${seoPages.indexable
    .map((path) => {
      const m = sitemapMeta[path] ?? { changefreq: "weekly", priority: "0.6" };
      return `<url><loc>${origin}${path}</loc><changefreq>${m.changefreq}</changefreq><priority>${m.priority}</priority></url>`;
    })
    .join("")}</urlset>\n`,
);
