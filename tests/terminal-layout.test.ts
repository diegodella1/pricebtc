import { describe, expect, it } from "vitest";
import {
  computeAutoFitLayout,
  formatMarketQuoteInUnit,
  formatMoneyInUnit,
  reorderPanels,
  resizePanelWithAutoBalance,
  togglePanelRows,
  type PanelLayoutItem,
} from "../src/client/lib/terminal-layout.js";

describe("terminal Bento auto-fit layout engine", () => {
  it("packs 1x panels densely and auto-expands incomplete rows so every row sums to 12 columns", () => {
    const layout: PanelLayoutItem[] = [
      { id: "btc-chart", cols: 8 },
      { id: "indices", cols: 6 },
      { id: "commodities", cols: 4 },
      { id: "onchain", cols: 4 },
    ];
    const computed = computeAutoFitLayout(layout, true);
    // Dense Bento packing fits commodities (4) into row 0 beside btc-chart (8) -> 12/12
    expect(computed.find((p) => p.id === "btc-chart")).toMatchObject({ effectiveCols: 8, rowIndex: 0, colStart: 1 });
    expect(computed.find((p) => p.id === "commodities")).toMatchObject({ effectiveCols: 4, rowIndex: 0, colStart: 9 });
    // Row 1: indices (6) + onchain (4) = 10 -> auto-expands proportionally to 12
    const row1 = computed.filter((p) => p.rowIndex === 1);
    expect(row1).toHaveLength(2);
    expect(row1.reduce((sum, p) => sum + p.effectiveCols, 0)).toBe(12);
  });

  it("packs two stacked 1x panels neatly beside a 2x tall Bento panel with zero dead gaps", () => {
    const layout: PanelLayoutItem[] = [
      { id: "btc-chart", cols: 8, rows: 2 },
      { id: "order-flow", cols: 4, rows: 1 },
      { id: "onchain", cols: 4, rows: 1 },
    ];
    const computed = computeAutoFitLayout(layout, true);
    expect(computed[0]).toMatchObject({ id: "btc-chart", colStart: 1, rowStart: 1, effectiveCols: 8, rows: 2 });
    expect(computed[1]).toMatchObject({ id: "order-flow", colStart: 9, rowStart: 1, effectiveCols: 4, rows: 1 });
    expect(computed[2]).toMatchObject({ id: "onchain", colStart: 9, rowStart: 2, effectiveCols: 4, rows: 1 });
  });

  it("auto-expands a narrow 1x panel beside a 2x tall panel to eliminate trailing gaps", () => {
    const layout: PanelLayoutItem[] = [
      { id: "btc-chart", cols: 8, rows: 2 },
      { id: "order-flow", cols: 3, rows: 1 },
      { id: "onchain", cols: 3, rows: 1 },
    ];
    const computed = computeAutoFitLayout(layout, true);
    expect(computed[1]).toMatchObject({ id: "order-flow", colStart: 9, effectiveCols: 4 });
    expect(computed[2]).toMatchObject({ id: "onchain", colStart: 9, effectiveCols: 4 });
  });

  it("auto-balances the sibling panel when resizing a panel in a 2-panel row", () => {
    const layout: PanelLayoutItem[] = [
      { id: "btc-chart", cols: 8 },
      { id: "order-flow", cols: 4 },
    ];
    const resized = resizePanelWithAutoBalance(layout, "btc-chart", 6);
    expect(resized).toEqual([
      { id: "btc-chart", cols: 6 },
      { id: "order-flow", cols: 6 },
    ]);
  });

  it("auto-balances multi-panel rows (3+ panels) without bumping panels onto a new row", () => {
    const layout: PanelLayoutItem[] = [
      { id: "btc-chart", cols: 6 },
      { id: "symbol-chart", cols: 3 },
      { id: "order-flow", cols: 3 },
    ];
    // Shrinking btc-chart from 6 -> 4 gives +2 cols to its right neighbor (symbol-chart)
    const shrunk = resizePanelWithAutoBalance(layout, "btc-chart", 4);
    expect(shrunk).toEqual([
      { id: "btc-chart", cols: 4 },
      { id: "symbol-chart", cols: 5 },
      { id: "order-flow", cols: 3 },
    ]);
    // Growing order-flow from 3 -> 5 borrows 2 cols from widest sibling (symbol-chart 5 -> 3)
    const grown = resizePanelWithAutoBalance(shrunk, "order-flow", 5);
    expect(grown).toEqual([
      { id: "btc-chart", cols: 4 },
      { id: "symbol-chart", cols: 3 },
      { id: "order-flow", cols: 5 },
    ]);
  });

  it("reorders panels and toggles 1x/2x Bento height cleanly", () => {
    const layout: PanelLayoutItem[] = [
      { id: "btc-chart", cols: 8, rows: 1 },
      { id: "order-flow", cols: 4, rows: 1 },
      { id: "commodities", cols: 4, rows: 1 },
    ];
    expect(reorderPanels(layout, "commodities", "btc-chart").map((p) => p.id)).toEqual([
      "commodities",
      "btc-chart",
      "order-flow",
    ]);
    expect(togglePanelRows(layout, "btc-chart")[0]?.rows).toBe(2);
    expect(togglePanelRows(togglePanelRows(layout, "btc-chart"), "btc-chart")[0]?.rows).toBe(1);
  });

  it("converts USD and USX market quotes and macro values cleanly to BTC and SATS", () => {
    const gold = {
      symbol: "GC=F",
      displaySymbol: "XAU",
      name: "Gold",
      category: "commodity" as const,
      subCategory: "metal" as const,
      price: 2500,
      changePercent: 0.5,
      currency: "USD",
      unit: "/oz",
      delayed: true,
    };
    const wheat = {
      symbol: "ZW=F",
      displaySymbol: "WHEAT",
      name: "Wheat",
      category: "commodity" as const,
      subCategory: "agriculture" as const,
      price: 500,
      changePercent: -0.2,
      currency: "USX",
      unit: "¢/bu",
      delayed: true,
    };
    const us10y = {
      symbol: "^TNX",
      displaySymbol: "US10Y",
      name: "US 10Y",
      category: "rate" as const,
      price: 4.25,
      changePercent: 0.01,
      currency: "%",
      unit: "%",
      delayed: true,
    };

    expect(formatMarketQuoteInUnit(gold, "usd", 100_000)).toBe("$2,500.00/oz");
    expect(formatMarketQuoteInUnit(gold, "btc", 100_000)).toBe("0.0250 BTC/oz");
    expect(formatMarketQuoteInUnit(gold, "sats", 100_000)).toBe("2.50M sats/oz");
    expect(formatMarketQuoteInUnit(wheat, "sats", 100_000)).toBe("5,000 sats/bu");
    expect(formatMarketQuoteInUnit(us10y, "sats", 100_000)).toBe("4.25%");

    expect(formatMoneyInUnit(1_000_000_000_000, "btc", 100_000)).toBe("10.00M BTC");
    expect(formatMoneyInUnit(100_000, "sats", 100_000)).toBe("100.00M sats");
  });
});
