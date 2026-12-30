import type { TerminalMarketQuote } from "../../shared/terminal-contracts.js";

export type PanelId =
  | "btc-chart"
  | "symbol-chart"
  | "heatmap"
  | "order-flow"
  | "digital-credit"
  | "sec-filings"
  | "us-macro"
  | "options-venues"
  | "predictions"
  | "treasuries"
  | "calendars"
  | "forex"
  | "geopolitics"
  | "security"
  | "indices"
  | "commodities"
  | "stocks"
  | "derivatives"
  | "onchain"
  | "macro-gdp"
  | "live-tv"
  | "news-wire"
  | "converter";

export type QuoteUnit = "usd" | "btc" | "sats";
export type TerminalSkin = "dark" | "bloom" | "desk" | "crt";
export type PanelRows = 1 | 2;

export interface PanelLayoutItem {
  id: PanelId;
  /** Preferred width in a 12-column Bento grid (3..12). */
  cols: number;
  /** Bento vertical height span: 1x (standard) or 2x (tall, pairs with two stacked 1x panels). */
  rows?: PanelRows;
}

export interface ComputedPanelItem {
  id: PanelId;
  cols: number;
  rows: PanelRows;
  /** Auto-fitted column span so rows pack tightly with zero dead columns. */
  effectiveCols: number;
  /** 0-based Bento row index. */
  rowIndex: number;
  /** 1-based CSS grid-column-start. */
  colStart: number;
  /** 1-based CSS grid-row-start. */
  rowStart: number;
}

const MIN_COLS = 3;
const MAX_COLS = 12;

export function clampCols(cols: number): number {
  if (!Number.isFinite(cols)) return 4;
  return Math.min(MAX_COLS, Math.max(MIN_COLS, Math.round(cols)));
}

export function normalizeRows(rows: number | undefined): PanelRows {
  return rows === 2 ? 2 : 1;
}

/**
 * 2D Bento auto-fit packer:
 * 1. Places each panel (`cols x rows`) into the first available slot in a 12-column
 *    2D occupancy matrix so a `2x` tall panel naturally sits beside two stacked `1x` panels
 *    with zero wasted vertical space.
 * 2. When `autoFit` is enabled, expands panels in rows that have trailing unoccupied columns
 *    so every visual row snaps cleanly to 12/12 width.
 */
export function computeAutoFitLayout(panels: PanelLayoutItem[], autoFit = true): ComputedPanelItem[] {
  if (panels.length === 0) return [];

  const grid: boolean[][] = [];
  const ensureRow = (r: number) => {
    while (grid.length <= r) grid.push(new Array<boolean>(MAX_COLS).fill(false));
  };

  const canPlace = (r: number, c: number, w: number, h: number): boolean => {
    if (c + w > MAX_COLS) return false;
    for (let dy = 0; dy < h; dy += 1) {
      ensureRow(r + dy);
      for (let dx = 0; dx < w; dx += 1) {
        if (grid[r + dy]![c + dx]) return false;
      }
    }
    return true;
  };

  const mark = (r: number, c: number, w: number, h: number, val: boolean) => {
    for (let dy = 0; dy < h; dy += 1) {
      ensureRow(r + dy);
      for (let dx = 0; dx < w; dx += 1) {
        grid[r + dy]![c + dx] = val;
      }
    }
  };

  const placed: ComputedPanelItem[] = [];

  for (const raw of panels) {
    const cols = clampCols(raw.cols);
    const rows = normalizeRows(raw.rows);
    let placedRow = 0;
    let placedCol = 0;
    let found = false;

    for (let r = 0; !found; r += 1) {
      ensureRow(r);
      for (let c = 0; c <= MAX_COLS - cols; c += 1) {
        if (canPlace(r, c, cols, rows)) {
          placedRow = r;
          placedCol = c;
          found = true;
          break;
        }
      }
    }

    mark(placedRow, placedCol, cols, rows, true);
    placed.push({
      id: raw.id,
      cols,
      rows,
      effectiveCols: cols,
      rowIndex: placedRow,
      colStart: placedCol + 1,
      rowStart: placedRow + 1,
    });
  }

  if (!autoFit) return placed;

  // Pass 1: For pure 1x rows (no 2x panel crossing into or out of the row), distribute leftover width proportionally.
  for (let r = 0; r < grid.length; r += 1) {
    const crossing = placed.filter((p) => p.rowIndex <= r && p.rowIndex + p.rows > r);
    if (crossing.length === 0) continue;
    const allSingleRow = crossing.every((p) => p.rows === 1 && p.rowIndex === r);
    const usedCols = crossing.reduce((sum, p) => sum + p.effectiveCols, 0);
    const leftover = MAX_COLS - usedCols;

    if (leftover <= 0) continue;

    if (allSingleRow) {
      const sortedByCol = [...crossing].sort((a, b) => a.colStart - b.colStart);
      if (sortedByCol.length === 1) {
        sortedByCol[0]!.effectiveCols = MAX_COLS;
        sortedByCol[0]!.colStart = 1;
      } else {
        const weightOrder = sortedByCol
          .map((item, idx) => ({ idx, cols: item.effectiveCols }))
          .sort((a, b) => b.cols - a.cols);
        let remaining = leftover;
        let cursor = 0;
        while (remaining > 0) {
          const targetIdx = weightOrder[cursor % weightOrder.length]!.idx;
          sortedByCol[targetIdx]!.effectiveCols += 1;
          remaining -= 1;
          cursor += 1;
        }
        let colCursor = 1;
        for (const item of sortedByCol) {
          item.colStart = colCursor;
          colCursor += item.effectiveCols;
        }
      }
      // Update occupancy row after expansion
      for (let c = 0; c < MAX_COLS; c += 1) grid[r]![c] = true;
    } else {
      // Mixed Bento row (contains a 2x tall panel): expand any 1x panels seated in this row into contiguous free space on their right.
      const rowSingles = crossing
        .filter((p) => p.rows === 1 && p.rowIndex === r)
        .sort((a, b) => a.colStart - b.colStart);
      for (const single of rowSingles) {
        let rightEdge = single.colStart - 1 + single.effectiveCols;
        while (rightEdge < MAX_COLS && !grid[r]![rightEdge]) {
          grid[r]![rightEdge] = true;
          single.effectiveCols += 1;
          rightEdge += 1;
        }
      }
    }
  }

  return placed;
}

/**
 * Resizes a panel to `nextCols` and automatically adjusts its row neighbor(s)
 * when possible so the row stays balanced at 12 columns without bumping panels to a new row.
 */
export function resizePanelWithAutoBalance(
  panels: PanelLayoutItem[],
  id: PanelId,
  nextCols: number,
): PanelLayoutItem[] {
  const clamped = clampCols(nextCols);
  const computed = computeAutoFitLayout(panels, true);
  const target = computed.find((p) => p.id === id);
  if (!target) return panels;

  const sameRow = computed
    .filter((p) => p.rowIndex === target.rowIndex && p.rows === target.rows)
    .sort((a, b) => a.colStart - b.colStart);

  if (sameRow.length === 2) {
    const sibling = sameRow.find((p) => p.id !== id)!;
    const siblingCols = MAX_COLS - clamped;
    if (siblingCols >= MIN_COLS && siblingCols <= MAX_COLS) {
      return panels.map((p) => {
        if (p.id === id) return { ...p, cols: clamped };
        if (p.id === sibling.id) return { ...p, cols: siblingCols };
        return p;
      });
    }
  } else if (sameRow.length >= 3) {
    const delta = clamped - target.effectiveCols;
    if (delta === 0) return panels;
    const targetIdx = sameRow.findIndex((p) => p.id === id);
    const updates = new Map<PanelId, number>();
    updates.set(id, clamped);

    if (delta > 0) {
      // Growing: borrow columns starting from immediate right neighbor, then other siblings widest-first.
      const rightNeighbor = targetIdx + 1 < sameRow.length ? sameRow[targetIdx + 1]! : null;
      const others = sameRow
        .filter((p) => p.id !== id && p.id !== rightNeighbor?.id)
        .sort((a, b) => b.effectiveCols - a.effectiveCols);
      const candidates = rightNeighbor ? [rightNeighbor, ...others] : others;
      let remaining = delta;
      for (const cand of candidates) {
        if (remaining <= 0) break;
        const canGive = Math.max(0, cand.effectiveCols - MIN_COLS);
        if (canGive <= 0) continue;
        const take = Math.min(canGive, remaining);
        updates.set(cand.id, cand.effectiveCols - take);
        remaining -= take;
      }
      if (remaining === 0) {
        return panels.map((p) => (updates.has(p.id) ? { ...p, cols: updates.get(p.id)! } : p));
      }
    } else {
      // Shrinking: hand freed columns to immediate right neighbor (or left if rightmost).
      const recipient =
        targetIdx + 1 < sameRow.length
          ? sameRow[targetIdx + 1]!
          : targetIdx - 1 >= 0
            ? sameRow[targetIdx - 1]!
            : null;
      if (recipient) {
        updates.set(recipient.id, clampCols(recipient.effectiveCols + Math.abs(delta)));
        return panels.map((p) => (updates.has(p.id) ? { ...p, cols: updates.get(p.id)! } : p));
      }
    }
  }

  return panels.map((p) => (p.id === id ? { ...p, cols: clamped } : p));
}

export function togglePanelRows(panels: PanelLayoutItem[], id: PanelId): PanelLayoutItem[] {
  return panels.map((p) => {
    if (p.id !== id) return p;
    return { ...p, rows: normalizeRows(p.rows) === 2 ? 1 : 2 };
  });
}

export function reorderPanels(panels: PanelLayoutItem[], fromId: PanelId, toId: PanelId): PanelLayoutItem[] {
  if (fromId === toId) return panels;
  const fromIdx = panels.findIndex((p) => p.id === fromId);
  const toIdx = panels.findIndex((p) => p.id === toId);
  if (fromIdx === -1 || toIdx === -1) return panels;
  const next = [...panels];
  const [moved] = next.splice(fromIdx, 1);
  next.splice(toIdx, 0, moved!);
  return next;
}

export function formatSatsCompact(sats: number): string {
  if (!Number.isFinite(sats)) return "—";
  const abs = Math.abs(sats);
  const sign = sats < 0 ? "-" : "";
  if (abs >= 1e15) return `${sign}${(abs / 1e15).toFixed(2)}Q sats`;
  if (abs >= 1e12) return `${sign}${(abs / 1e12).toFixed(2)}T sats`;
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B sats`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M sats`;
  if (abs >= 10_000) return `${sign}${Math.round(abs).toLocaleString("en-US")} sats`;
  if (abs >= 100) return `${sign}${Math.round(abs).toLocaleString("en-US")} sats`;
  return `${sign}${abs.toFixed(1)} sats`;
}

export function formatBtcCompact(btc: number): string {
  if (!Number.isFinite(btc)) return "—";
  const abs = Math.abs(btc);
  const sign = btc < 0 ? "-" : "";
  if (abs >= 1e9) return `${sign}${(abs / 1e9).toFixed(2)}B BTC`;
  if (abs >= 1e6) return `${sign}${(abs / 1e6).toFixed(2)}M BTC`;
  if (abs >= 1e3) return `${sign}${(abs / 1e3).toFixed(2)}K BTC`;
  if (abs >= 1) return `${sign}${abs.toFixed(2)} BTC`;
  if (abs >= 0.01) return `${sign}${abs.toFixed(4)} BTC`;
  if (abs >= 0.0001) return `${sign}${abs.toFixed(5)} BTC`;
  return `${sign}${abs.toFixed(6)} BTC`;
}

/**
 * Formats any macro / market dollar amount (GDP, Market Cap, Open Interest, Whale Trade)
 * in the active terminal denomination (`usd`, `btc`, or `sats`).
 */
export function formatMoneyInUnit(
  usdValue: number | null | undefined,
  unit: QuoteUnit,
  btcPriceUsd: number | null,
): string {
  if (usdValue == null || !Number.isFinite(usdValue)) return "—";
  if (unit === "usd" || !btcPriceUsd || btcPriceUsd <= 0) {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      notation: "compact",
      maximumFractionDigits: 2,
    }).format(usdValue);
  }
  const btcAmount = usdValue / btcPriceUsd;
  if (unit === "btc") return formatBtcCompact(btcAmount);
  return formatSatsCompact(btcAmount * 100_000_000);
}

/**
 * Formats an individual market quote (gold, oil, wheat, equities, indices) in USD, BTC, or SATS.
 * Dimensionless indicators (VIX, DXY, Treasury %) stay in their native units.
 */
export function formatMarketQuoteInUnit(
  quote: TerminalMarketQuote,
  unit: QuoteUnit,
  btcPriceUsd: number | null,
): string {
  if (quote.category === "rate") return `${quote.price.toFixed(2)}%`;
  if (quote.category === "forex") {
    const decimals = quote.price >= 50 ? 2 : 4;
    return quote.price.toLocaleString("en-US", {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }

  const canConvert = (quote.currency === "USD" || quote.currency === "USX") && btcPriceUsd != null && btcPriceUsd > 0;
  if (unit !== "usd" && canConvert) {
    const usdPrice = quote.currency === "USX" ? quote.price / 100 : quote.price;
    const cleanSuffix = quote.unit ? quote.unit.replace(/^¢/, "") : "";
    if (unit === "btc") {
      return `${formatBtcCompact(usdPrice / btcPriceUsd!)}${cleanSuffix}`;
    }
    return `${formatSatsCompact((usdPrice / btcPriceUsd!) * 100_000_000)}${cleanSuffix}`;
  }

  const prefix = quote.category !== "index" && quote.currency === "USD" ? "$" : "";
  const formatted = quote.price.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${prefix}${formatted}${quote.unit ?? ""}`;
}

export function formatChartPriceInUnit(
  value: number,
  currency: string,
  unit: QuoteUnit,
  btcPriceUsd: number | null,
): string {
  if (!Number.isFinite(value)) return "—";
  const upper = currency.toUpperCase();
  if (unit !== "usd" && (upper === "USD" || upper === "USX") && btcPriceUsd && btcPriceUsd > 0) {
    const usdVal = upper === "USX" ? value / 100 : value;
    return unit === "btc" ? formatBtcCompact(usdVal / btcPriceUsd) : formatSatsCompact((usdVal / btcPriceUsd) * 100_000_000);
  }
  const decimals = Math.abs(value) >= 50 ? 2 : Math.abs(value) >= 2 ? 2 : 4;
  const prefix = upper === "USD" ? "$" : "";
  return `${prefix}${value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}`;
}
