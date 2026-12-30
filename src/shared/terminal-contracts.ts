export interface TerminalMarketQuote {
  symbol: string;
  displaySymbol: string;
  name: string;
  category: "index" | "commodity" | "stock" | "rate" | "forex";
  subCategory?:
    | "metal"
    | "energy"
    | "agriculture"
    | "etf"
    | "tech"
    | "crypto"
    | "finance"
    | "health"
    | "consumer"
    | "major"
    | "cross"
    | "latam"
    | "credit";
  sector?: string;
  price: number;
  changePercent: number | null;
  previousClose?: number | null;
  dayHigh?: number | null;
  dayLow?: number | null;
  currency: string;
  unit?: string;
  delayed: boolean;
}

export interface TerminalNetworkData {
  blockHeight: number;
  fees: {
    fastest: number;
    halfHour: number;
    hour: number;
    economy: number;
    fastestUsd: number | null;
  };
  difficulty: {
    progressPercent: number;
    difficultyChange: number;
    remainingBlocks: number;
  } | null;
  hashrateEh: number | null;
  supply: {
    circulating: number;
    max: number;
    percentMined: number;
    nextHalvingBlock: number;
    blocksToHalving: number;
    estHalvingDays: number;
  };
  source: "mempool.space";
  updatedAt: string;
}

export interface TerminalDerivativesData {
  markPrice: number;
  indexPrice: number;
  basisUsd: number;
  basisPercent: number;
  fundingRate: number;
  nextFundingTime: string;
  openInterestBtc: number | null;
  openInterestUsd: number | null;
  longPercent: number | null;
  shortPercent: number | null;
  source: "binance-futures";
  updatedAt: string;
}

export interface TerminalSentimentData {
  value: number;
  label: string;
  source: "alternative.me";
  updatedAt: string;
}

export interface TerminalGdpEntry {
  code: string;
  country: string;
  gdpUsd: number;
  year: string;
}

export interface TerminalCountryMacro {
  code: string;
  iso2: string;
  country: string;
  region: string;
  gdpUsd: number | null;
  gdpYear: string | null;
  inflationPercent: number | null;
  inflationYear: string | null;
  gdpGrowthPercent: number | null;
  growthYear: string | null;
}

export interface TerminalNewsItem {
  title: string;
  url: string;
  source: string;
  publishedAt: string | null;
  topic?: "markets" | "geopolitics" | "maritime";
}

export interface TradeChokepointStatus {
  id: string;
  name: string;
  region: string;
  shareLabel: string;
  keyGoods: string;
  status: "normal" | "watch" | "disrupted";
  headlineCount: number;
  latestHeadline: TerminalNewsItem | null;
}

export interface TerminalGeopoliticsData {
  chokepoints: TradeChokepointStatus[];
  headlines: TerminalNewsItem[];
  updatedAt: string;
}

export type SecurityCategory = "ai-threat" | "crypto-hack" | "zero-day" | "breach";
export type SecuritySeverity = "critical" | "high" | "info";

export interface TerminalSecurityAlert {
  id: string;
  title: string;
  url: string;
  source: string;
  category: SecurityCategory;
  severity: SecuritySeverity;
  cveId?: string;
  publishedAt: string | null;
}

export interface TerminalSecurityData {
  alerts: TerminalSecurityAlert[];
  counts: {
    critical: number;
    aiThreat: number;
    cryptoHack: number;
    zeroDay: number;
  };
  updatedAt: string;
}

export type PredictionCategory = "crypto" | "macro" | "geopolitics" | "other";

export interface PredictionMarketItem {
  id: string;
  question: string;
  url: string;
  yesPercent: number;
  volume24hUsd: number;
  liquidityUsd: number;
  category: PredictionCategory;
  endDate: string | null;
}

export interface TerminalPredictionsData {
  markets: PredictionMarketItem[];
  source: "polymarket";
  updatedAt: string;
}

export interface BtcTreasuryCompany {
  name: string;
  symbol: string;
  country: string;
  totalHoldingsBtc: number;
  entryValueUsd: number | null;
  currentValueUsd: number | null;
  percentOfSupply: number;
}

export interface TerminalTreasuriesData {
  totalHoldingsBtc: number;
  totalValueUsd: number | null;
  percentOfSupply: number;
  companies: BtcTreasuryCompany[];
  source: "coingecko";
  updatedAt: string;
}

export interface EarningsCalendarItem {
  symbol: string;
  name: string;
  date: string;
  time: string;
  epsForecast: string | null;
  marketCap: string | null;
  fiscalQuarter: string | null;
}

export interface IpoCalendarItem {
  symbol: string;
  name: string;
  exchange: string;
  priceRange: string | null;
  shares: string | null;
  expectedDate: string;
  status: "upcoming" | "priced" | "filed";
}

export interface TerminalCalendarsData {
  earnings: EarningsCalendarItem[];
  ipos: IpoCalendarItem[];
  source: "nasdaq";
  updatedAt: string;
}

export type TerminalChartRange = "1d" | "5d" | "1mo" | "6mo" | "1y";

export interface TerminalChartPoint {
  timestamp: string;
  price: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
}

export interface TerminalSymbolChart {
  symbol: string;
  name: string;
  currency: string;
  exchange: string | null;
  price: number;
  previousClose: number | null;
  changePercent: number | null;
  dayHigh: number | null;
  dayLow: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
  volume: number | null;
  range: TerminalChartRange;
  points: TerminalChartPoint[];
  updatedAt: string;
}

export interface DigitalCreditInstrument {
  symbol: string;
  name: string;
  issuer: string;
  kind: "preferred" | "convertible" | "equity";
  parValueUsd: number | null;
  statedCouponPercent: number | null;
  dividendFreq: string | null;
  price: number;
  changePercent: number | null;
  effectiveYieldPercent: number | null;
  parSpreadPercent: number | null;
}

export interface SecFilingItem {
  id: string;
  ticker: string;
  company: string;
  group: "btc-treasury" | "big-tech";
  form: string;
  filingDate: string;
  reportDate: string | null;
  description: string;
  url: string;
}

export interface TerminalSecFilingsData {
  filings: SecFilingItem[];
  source: "sec-edgar";
  updatedAt: string;
}

export interface UsMacroIndicator {
  id: string;
  label: string;
  shortLabel: string;
  value: number;
  previousValue: number | null;
  delta: number | null;
  unit: "%" | "bps" | "$T";
  observationDate: string;
  note?: string;
}

export interface FomcEventItem {
  date: string;
  label: string;
  type: "FOMC" | "CPI" | "NFP";
}

export interface TerminalUsMacroData {
  indicators: UsMacroIndicator[];
  nextFomc: FomcEventItem[];
  source: "fred";
  updatedAt: string;
}

export interface VenueSpotQuote {
  venue: string;
  pair: string;
  price: number;
  bid: number | null;
  ask: number | null;
  deltaVsIndexUsd: number | null;
  deltaVsIndexBps: number | null;
}

export interface BtcOptionsSummary {
  totalOiBtc: number;
  totalOiUsd: number | null;
  callsOiBtc: number;
  putsOiBtc: number;
  putCallRatio: number;
  avgMarkIvPercent: number | null;
  volume24hBtc: number;
  topExpiry: string | null;
  maxPainUsd: number | null;
  source: "deribit";
}

export interface TerminalOptionsVenuesData {
  venues: VenueSpotQuote[];
  maxSpreadUsd: number | null;
  maxSpreadBps: number | null;
  options: BtcOptionsSummary | null;
  updatedAt: string;
}

export interface TerminalSnapshot {
  updatedAt: string;
  btcMarketCapUsd: number | null;
  btcInGoldOz: number | null;
  network: TerminalNetworkData | null;
  derivatives: TerminalDerivativesData | null;
  sentiment: TerminalSentimentData | null;
  markets: TerminalMarketQuote[];
  gdp: TerminalGdpEntry[];
  countries: TerminalCountryMacro[];
  geopolitics: TerminalGeopoliticsData;
  security: TerminalSecurityData;
  predictions: TerminalPredictionsData;
  treasuries: TerminalTreasuriesData | null;
  calendars: TerminalCalendarsData;
  news: TerminalNewsItem[];
  digitalCredit?: DigitalCreditInstrument[];
  secFilings?: TerminalSecFilingsData;
  usMacro?: TerminalUsMacroData;
  optionsVenues?: TerminalOptionsVenuesData;
}

export interface OrderBookLevel {
  price: number;
  size: number;
  total: number;
}

export interface TapeTrade {
  id: string;
  price: number;
  size: number;
  usdValue: number;
  side: "buy" | "sell";
  time: string;
  isWhale: boolean;
}

export interface TerminalFlowSnapshot {
  updatedAt: string;
  source: "coinbase";
  coinbasePremiumUsd: number | null;
  coinbasePremiumPercent: number | null;
  orderBook: {
    bids: OrderBookLevel[];
    asks: OrderBookLevel[];
    bidTotalBtc: number;
    askTotalBtc: number;
    bidRatioPercent: number;
    spreadUsd: number | null;
  } | null;
  trades: TapeTrade[];
}

export const TERMINAL_TV_CHANNELS = [
  { id: "bloomberg", label: "Bloomberg TV", channelId: "UCIALMKvObZNtJ6AmdCLP7Lg" },
  { id: "yahoo", label: "Yahoo Finance", channelId: "UCEAZeUIeJs0IjQiqTCdVSIg" },
  { id: "dw", label: "DW News", channelId: "UCknLrEdhRCp1aegoMqRaCZg" },
  { id: "france24", label: "France 24", channelId: "UCQfwfsi5VrQ8yKZ-UWmAEFg" },
  { id: "aljazeera", label: "Al Jazeera", channelId: "UCNye-wNBqNL5ZzHSJj3l8Bg" },
] as const;

export type TerminalTvChannelId = (typeof TERMINAL_TV_CHANNELS)[number]["id"];

export interface TerminalTvStream {
  id: TerminalTvChannelId;
  label: string;
  channelId: string;
  videoId: string | null;
  embedUrl: string;
  watchUrl: string;
  title: string | null;
  isLive: boolean;
  playableInEmbed: boolean;
  resolvedAt: string;
}
