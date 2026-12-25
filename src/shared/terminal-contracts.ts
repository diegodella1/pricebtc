export interface TerminalMarketQuote {
  symbol: string;
  displaySymbol: string;
  name: string;
  category: "index" | "commodity" | "stock" | "rate";
  subCategory?: "metal" | "energy" | "agriculture";
  price: number;
  changePercent: number | null;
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
  news: TerminalNewsItem[];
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
