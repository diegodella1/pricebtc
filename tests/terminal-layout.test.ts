import { describe, expect, it } from "vitest";
import {
  computeAutoFitLayout,
  reorderPanels,
  resizePanelWithAutoBalance,
  type PanelLayoutItem,
} from "../src/client/lib/terminal-layout.js";

describe("terminal auto-fit layout engine", () => {
  it("auto-expands incomplete rows so every row sums cleanly to 12 columns", () => {
    const layout: PanelLayoutItem[] = [
      { id: "btc-chart", cols: 8 },
      { id: "indices", cols: 6 },
      { id: "commodities", cols: 4 },
      { id: "onchain", cols: 4 },
    ];
    const computed = computeAutoFitLayout(layout, true);
    // Row 0: solo btc-chart expands 8 -> 12
    expect(computed[0]).toMatchObject({ id: "btc-chart", effectiveCols: 12, rowIndex: 0 });
    // Row 1: indices (6) + commodities (4) = 10 -> expands to 7 + 5 = 12
    expect(computed[1]!.rowIndex).toBe(1);
    expect(computed[2]!.rowIndex).toBe(1);
    expect(computed[1]!.effectiveCols + computed[2]!.effectiveCols).toBe(12);
    // Row 2: solo onchain expands 4 -> 12
    expect(computed[3]).toMatchObject({ id: "onchain", effectiveCols: 12, rowIndex: 2 });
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

  it("reorders panels cleanly on drag-and-drop", () => {
    const layout: PanelLayoutItem[] = [
      { id: "btc-chart", cols: 8 },
      { id: "order-flow", cols: 4 },
      { id: "commodities", cols: 4 },
    ];
    expect(reorderPanels(layout, "commodities", "btc-chart").map((p) => p.id)).toEqual([
      "commodities",
      "btc-chart",
      "order-flow",
    ]);
  });
});
