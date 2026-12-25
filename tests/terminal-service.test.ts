import { describe, expect, it, vi } from "vitest";
import { estimateCirculatingBtc, parseRssHeadlines, TerminalService } from "../src/server/services/terminal-service.js";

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
});
