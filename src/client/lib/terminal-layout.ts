export type PanelId =
  | "btc-chart"
  | "order-flow"
  | "geopolitics"
  | "indices"
  | "commodities"
  | "stocks"
  | "derivatives"
  | "onchain"
  | "macro-gdp"
  | "live-tv"
  | "news-wire"
  | "converter";

export interface PanelLayoutItem {
  id: PanelId;
  /** Preferred width in a 12-column grid (3..12). */
  cols: number;
}

export interface ComputedPanelItem extends PanelLayoutItem {
  /** Auto-fitted column span so every visual row sums cleanly to 12 with zero gaps. */
  effectiveCols: number;
  rowIndex: number;
}

const MIN_COLS = 3;
const MAX_COLS = 12;

export function clampCols(cols: number): number {
  if (!Number.isFinite(cols)) return 4;
  return Math.min(MAX_COLS, Math.max(MIN_COLS, Math.round(cols)));
}

/**
 * Packs panels into 12-column rows and automatically expands every row's panels
 * proportionally so there are never dead empty columns when panels are dragged,
 * resized, hidden, or added.
 */
export function computeAutoFitLayout(panels: PanelLayoutItem[], autoFit = true): ComputedPanelItem[] {
  if (panels.length === 0) return [];

  const rows: PanelLayoutItem[][] = [];
  let currentRow: PanelLayoutItem[] = [];
  let rowSum = 0;

  for (const raw of panels) {
    const item: PanelLayoutItem = { id: raw.id, cols: clampCols(raw.cols) };
    if (currentRow.length > 0 && rowSum + item.cols > MAX_COLS) {
      rows.push(currentRow);
      currentRow = [item];
      rowSum = item.cols;
    } else {
      currentRow.push(item);
      rowSum += item.cols;
    }
  }
  if (currentRow.length > 0) rows.push(currentRow);

  const result: ComputedPanelItem[] = [];
  rows.forEach((row, rowIndex) => {
    const sum = row.reduce((acc, p) => acc + p.cols, 0);
    if (!autoFit || sum === MAX_COLS) {
      for (const item of row) {
        result.push({ ...item, effectiveCols: item.cols, rowIndex });
      }
      return;
    }

    if (row.length === 1) {
      result.push({ ...row[0]!, effectiveCols: MAX_COLS, rowIndex });
      return;
    }

    // Proportionally distribute leftover columns so the row fills 12 cleanly.
    const leftover = MAX_COLS - sum;
    const expanded = row.map((item) => item.cols);
    let remaining = leftover;

    // Give extra columns weighted by each panel's preference (largest first, then round-robin).
    const order = row
      .map((item, idx) => ({ idx, cols: item.cols }))
      .sort((a, b) => b.cols - a.cols);

    let cursor = 0;
    while (remaining > 0) {
      const targetIdx = order[cursor % order.length]!.idx;
      expanded[targetIdx]! += 1;
      remaining -= 1;
      cursor += 1;
    }

    row.forEach((item, idx) => {
      result.push({ ...item, effectiveCols: expanded[idx]!, rowIndex });
    });
  });

  return result;
}

/**
 * Resizes a panel to `nextCols` and automatically adjusts its immediate row neighbor
 * when possible so the row stays balanced at 12 columns.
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

  const sameRow = computed.filter((p) => p.rowIndex === target.rowIndex);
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
  }

  return panels.map((p) => (p.id === id ? { ...p, cols: clamped } : p));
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
