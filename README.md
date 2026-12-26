# PRICEB.TC — Free Bitcoin Bloomberg Terminal & Live BTC Price Engine

**Live at [https://priceb.tc](https://priceb.tc) · Terminal at [https://priceb.tc/terminal](https://priceb.tc/terminal)**

PRICEB.TC is a free, zero-account **Bitcoin Bloomberg Terminal**, global crypto & macro finance workspace, timestamped BTC price API, and OBS/website widget studio — self-hosted on a Raspberry Pi behind Cloudflare Tunnel.

---

## Key Features

### 1. Free Bitcoin Bloomberg Terminal (`/terminal`)
19 modular, **zero-scroll desktop & mobile PWA 2D Bento** financial windows with a **keyboard-first `Ctrl+K` / `` ` `` Command Palette** (`BTCX`, `CHART`, `MAP`, `EQ`, `FX`, `CAL`, `PM`, `BTCT`, `GEO`, `SEC`, `GDP`, `SATS`, `BLOOM`, `DES XAU`), **4 Terminal Skins** (`Dark | Bloom Amber | Desk | CRT`), clickable **`DES` triple-unit Asset Inspector**, 5 zero-scroll presets (`Full Bento | Equities | Trader Desk | Macro & Risk | Bitcoin Core`), and global **`USD | BTC | SATS`** quote denomination:

- **BTC Live Market (`BTCX`):** Two-venue volume-weighted BTC/USD index (`Coinbase Exchange + Binance`), interactive Line & OHLC Candlestick charts (`1h / 24h / 7d`), estimated liquidation profile, 160+ currency switcher, and live sats-per-dollar.
- **Interactive Multi-Symbol Chart (`CHART`):** Switch to ANY stock, ETF, Forex pair, commodity future, or crypto symbol (`NVDA`, `AAPL`, `MSTR`, `SPY`, `EURUSD=X`, `GC=F`, `BTC-USD`), switch ranges (`1D | 5D | 1M | 6M | 1Y`), Line/OHLC Candles, and live sync when clicking any ticker across the terminal.
- **Market Heatmap (`MAP`):** Color-coded sector heatmap across Stocks, Crypto Equities, BTC ETFs, Commodities Futures, and Forex — click any tile to load its live chart.
- **Stocks & Custom Watchlist (`EQ`):** Star (`★`) and follow any ticker (persisted in `localStorage`) with custom live ticker lookup (`+ Watch`).
- **Forex Pairs (`FX`) & Global Commodities Futures (`CMD`):** Major & LatAm FX pairs (`EUR/USD`, `GBP/USD`, `USD/JPY`, `USD/CHF`, `AUD/USD`, `USD/CAD`, `USD/BRL`, `USD/MXN`, `USD/ARS`) plus Metals, Energy, Grains & Softs (`Gold XAU`, `BTC in Gold oz`, `Silver`, `Copper`, `Platinum`, `Palladium`, `WTI/Brent`, `NatGas`, `RBOB`, `Wheat`, `Corn`, `Soybeans`, `Coffee`, `Sugar`, `Cocoa`).
- **Earnings & IPOs Calendar (`CAL`):** Live Nasdaq upcoming corporate earnings (`BMO/AMC`, Est. EPS) and IPO calendar (`Upcoming / Priced / Filed`).
- **Financial Newswires (`NEWS`):** Source-filterable live RSS newswires from **Benzinga**, **The Motley Fool**, **MarketWatch**, **CNBC**, **Yahoo Finance**, **CoinDesk**, and **Cointelegraph**.
- **Order Book & Whale Tape (`FLOW`):** Live Coinbase Level-2 bid/ask depth, bid/ask imbalance bar, real-time **Coinbase Premium** spread (`Coinbase - Binance`), and live trade tape highlighting whale prints (`≥ $25k`).
- **Prediction Markets (`PM`):** Live top-volume **Polymarket** odds (`YES %` bars, 24h volume, liquidity in `USD | BTC | SATS`) filtered across Crypto, Macro/Fed, and Geopolitics.
- **BTC Treasuries & Spot ETFs (`BTCT / BETF`):** Public corporate Bitcoin holdings (`CoinGecko Public Treasury API` + live % of 21M supply) alongside US Spot Bitcoin ETFs (`IBIT`, `FBTC`, `ARKB`, `BITB`).
- **Geopolitics & Trade Routes Monitor:** Tracks 6 strategic global maritime chokepoints (**Strait of Hormuz**, **Bab el-Mandeb / Red Sea**, **Suez Canal**, **Panama Canal**, **Strait of Malacca**, **Black Sea / Bosporus**) with honest, evidence-based `OPEN / WATCH / DISRUPTION` status derived strictly from live RSS feeds (`gCaptain Maritime`, `BBC World`, `Al Jazeera`) — every alert links directly to its source headline.
- **Cyber, AI Threats & Crypto Hacks Monitor:** Live threat intelligence aggregating **CISA KEV** (actively exploited CVEs), `BleepingComputer`, `The Hacker News`, `Cointelegraph Hacks`, and `Rekt News` with severity tags (`CRITICAL / HIGH / INFO`) and category filters (`AI Threats`, `Crypto Hacks`, `Zero-Days / CVE`, `Breaches`).
- **World Economies (190+ Countries):** Searchable, region-filterable, sortable **World Bank Open Data** explorer covering **190+ sovereign countries** (GDP / PBI, Inflation %, GDP Growth %) with live Bitcoin Market Cap ranked directly alongside nations, plus US Treasury yields (`US10Y`, `US5Y`) and Fear & Greed sentiment.
- **Metals, Energy & Grains:** Gold (`XAU` + live `1 BTC in Gold oz`), Silver (`XAG`), Platinum (`PLAT`), Copper, WTI & Brent Crude Oil, Natural Gas, plus Agricultural Commodities (**Wheat**, **Corn**, **Soybeans**, **Coffee**, **Sugar**) with category filter pills (`All | Metals | Energy | Agri / Grains`).
- **Global Indices & FX:** S&P 500 (`SPX`), Nasdaq 100 (`NDX`), Dow Jones (`DJI`), Volatility (`VIX`), US Dollar Index (`DXY`), and 160+ FX conversions.
- **BTC Proxies & Tech Equities:** `IBIT`, `MSTR`, `COIN`, `MARA`, `NVDA`, `AAPL`, `MSFT`, `TSLA`.
- **Bitcoin On-Chain & Mempool:** Block height, recommended fees (`sat/vB` + USD estimate), hashrate (`EH/s`), difficulty adjustment progress, circulating supply, and halving countdown via `mempool.space`.
- **Derivatives & Leverage:** Binance Futures 8-hour funding rate, Open Interest (BTC & USD), Perp–Spot basis, and Long/Short account ratio.
- **Live Financial TV:** On-demand privacy-enhanced (`youtube-nocookie.com`) embeds for Bloomberg TV, Yahoo Finance, DW News, France 24, Al Jazeera, or any custom YouTube Live URL.
- **Market News Wire:** Live sanitized RSS headlines (`CoinDesk`, `Bitcoin Magazine`, `CNBC Markets`).
- **Converter & Local Alerts:** Instant BTC / Sats / Fiat converter and browser price alerts with zero account required.

### 2. Live Bitcoin Price, History & Widget Studio
- **Home (`/`):** Real-time BTC/USD two-venue index over Server-Sent Events (SSE), 24h range gauge, venue spread breakdown, interactive charts, 160+ currency picker, converter, and dynamic `/og-image.png` sparkline cards.
- **Price History (`/price-history`):** Daily BTC/USD OHLC since launch with range filtering and CSV/JSON export.
- **Widget & OBS Studio (`/studio`):** Free customizable website embeds (`/embed`) and transparent OBS/Streamlabs Browser Source overlays (`/overlay`).
- **SEO, AEO & GEO Ready:** Pre-rendered route HTML, `WebApplication` / `FAQPage` / `BreadcrumbList` JSON-LD, `/bitcoin-bloomberg-terminal` guide, `/sitemap.xml`, `/llms.txt`, `/bitcoin-price.md`, and live `/terminal.md` for AI agents and search engines.
- **Top 21 Sponsorship (`/sponsors`):** Soft-OPEN crypto-only sponsorship leaderboard ranked by cumulative contributions (`BTC`, `USDT`, `USDC`).

---

## Public API & Agent Endpoints (No API Key Required)

| Endpoint | Description |
| --- | --- |
| `GET /api/price?currency=USD` | Timestamped BTC spot observation (`method`, `sources[]`, `status`, `marketTimestamp`). |
| `GET /api/stream?currency=USD` | Server-Sent Events (`price` and `status` events, max ~1 Hz). |
| `GET /api/history?currency=USD&range=24h` | Converted price history (`1h`, `24h`, `7d`) or daily OHLC (`granularity=1d&since=launch`). |
| `GET /api/currencies` | Supported 160+ currency metadata. |
| `GET /api/terminal` | Consolidated live Terminal JSON (on-chain, derivatives, sentiment, markets, metals/energy/grains, 190+ countries macro, geopolitics & trade chokepoints, news wire). |
| `GET /api/terminal/flow` | Live Coinbase Level-2 order book, recent whale tape, and Coinbase Premium spread. |
| `GET /terminal.md` | Timestamped Markdown snapshot of the full terminal for LLM / agent retrieval. |
| `GET /bitcoin-price.md` | Timestamped BTC/USD Markdown observation. |
| `GET /llms.txt` | Machine-readable site & endpoint directory for AI systems. |
| `GET /healthz` | Market, FX, stream, watcher, and process health. |
| `GET /embed?...` / `GET /overlay?...` | Allowlisted, versioned widget and OBS overlay renderers (no arbitrary CSS/HTML). |

---

## Local Development

Requirements: **Node.js 22+**, **npm 10+**, and **Chromium** for smoke/browser tests.

```bash
npm install
npm run dev
```

Frontend runs on `http://127.0.0.1:5173`; Vite proxies API requests to Fastify on `127.0.0.1:3466`.

### Verification & Preview Build

> **Important on production hosts:** Active `dist` is an atomic release symlink (`.data/releases/...`). Always use `npm run build:preview` for local verification — never overwrite `dist` directly with `npm run build`.

```bash
npm run typecheck
npm run lint
npm run test
npm run build:preview
node --import tsx scripts/smoke-public-pages-ci.mjs .data/sats-preview/client
npm run test:deployment
```

---

## Production Deployment

Run the atomic release script (requires a clean `git status`; builds in an isolated release dir, runs verification, switches symlink, restarts `pricebtc.service`, and runs public smoke checks):

```bash
bash scripts/deploy_release.sh
```

Public smoke verification:

```bash
bash scripts/smoke-production.sh
```

See [docs/OPERATIONS.md](docs/OPERATIONS.md) for systemd hardening, Cloudflare Tunnel setup, and rollback procedures, and [docs/SATS-BID.md](docs/SATS-BID.md) for optional sponsor/bidding architecture details.

---

## Data Provenance & Notice

- **BTC/USD Spot:** Disclosed two-venue 24h-volume-weighted index (`Coinbase Exchange BTC-USD` + `Binance BTCUSDT`) with explicit degraded/outlier/stale rules documented at [`/methodology`](https://priceb.tc/methodology).
- **FX Conversions:** Indicative daily conversions via [ExchangeRate-API](https://www.exchangerate-api.com).
- **Bitcoin On-Chain:** [mempool.space](https://mempool.space) public API.
- **Derivatives:** Binance Futures public API.
- **World Economies (190+ Countries):** [World Bank Open Data API](https://data.worldbank.org) (`NY.GDP.MKTP.CD`, `FP.CPI.TOTL.ZG`, `NY.GDP.MKTP.KD.ZG`), cached on disk.
- **Equities, Indices & Commodities (Metals, Energy, Grains):** Indicative delayed public market quotes.
- **Geopolitics & Trade Chokepoints:** Evidence-based RSS signal matching (`gCaptain Maritime`, `BBC World`, `Al Jazeera`); never fabricated.
- **Cyber, AI Threats & Crypto Hacks:** Official [CISA Known Exploited Vulnerabilities (KEV)](https://www.cisa.gov/known-exploited-vulnerabilities-catalog) JSON plus live cybersecurity/crypto RSS feeds (`BleepingComputer`, `The Hacker News`, `Cointelegraph Hacks`, `Rekt News`).
- **Prediction Markets:** Public [Polymarket Gamma API](https://gamma-api.polymarket.com) active markets sorted by 24h volume.
- **Public Bitcoin Treasuries:** Public [CoinGecko Public Treasury API](https://www.coingecko.com) cached on disk, valued live against BTC/USD.

All data is informational and indicative, not financial advice. Inquiries: [contact@foreign.rodeo](mailto:contact@foreign.rodeo).
