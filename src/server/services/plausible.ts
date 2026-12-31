import { z } from "zod";

interface PlausibleStats {
  visitors: number;
  pageviews: number;
}

interface PlausibleConfig {
  domain: string;
  apiKey: string;
}

const PLAUSIBLE_RESPONSE_SCHEMA = z.object({
  results: z.object({
    visitors: z.object({ value: z.number().nonnegative() }),
    pageviews: z.object({ value: z.number().nonnegative() }),
  }),
});

export class PlausibleService {
  private config: PlausibleConfig | null;
  private cachedStats: PlausibleStats | null = null;
  private lastFetch = 0;
  private inflight: Promise<PlausibleStats | null> | null = null;
  private readonly CACHE_TTL = 300_000;

  constructor(domain?: string, apiKey?: string) {
    if (domain && apiKey) {
      this.config = { domain, apiKey };
    } else {
      this.config = null;
    }
  }

  isConfigured(): boolean {
    return this.config !== null;
  }

  async getStats(): Promise<PlausibleStats | null> {
    if (!this.config) return null;

    const now = Date.now();
    if (this.cachedStats && now - this.lastFetch < this.CACHE_TTL) {
      return this.cachedStats;
    }

    if (this.inflight) return this.inflight;

    const { domain, apiKey } = this.config;
    this.inflight = (async () => {
      try {
        const response = await fetch(
          `https://plausible.io/api/v1/stats/aggregate?site_id=${encodeURIComponent(domain)}&period=30d&metrics=visitors,pageviews`,
          {
            headers: {
              Authorization: `Bearer ${apiKey}`,
            },
            signal: AbortSignal.timeout(5000),
          }
        );

        if (!response.ok) {
          return this.cachedStats;
        }

        const parsed = PLAUSIBLE_RESPONSE_SCHEMA.safeParse(await response.json());
        if (!parsed.success) {
          return this.cachedStats;
        }

        this.cachedStats = {
          visitors: parsed.data.results.visitors.value,
          pageviews: parsed.data.results.pageviews.value,
        };
        this.lastFetch = Date.now();

        return this.cachedStats;
      } catch {
        return this.cachedStats;
      }
    })().finally(() => {
      this.inflight = null;
    });

    return this.inflight;
  }
}
