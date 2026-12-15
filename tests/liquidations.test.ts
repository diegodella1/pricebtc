import { expect, it } from "vitest";
import { estimateZones, groupZones } from "../src/shared/liquidations.js";

const step = 300_000;
const now = 20 * step;
const candles = Array.from({ length: 13 }, (_, i) => [now - (12 - i) * step, 100, 100, 100, 100]);
const interest = candles.map(([timestamp], i) => ({ timestamp, sumOpenInterest: i === 0 ? 100 : 110 }));

it("models both sides only for increases and clears levels crossed by later wicks", () => {
  const result = estimateZones("1h", interest, candles, now);
  expect(result.active).toHaveLength(4);
  expect(result.active.every(zone => zone.weight === 5)).toBe(true);
  const swept = estimateZones("1h", interest, [...candles.slice(0, -1), [now, 100, 102, 99, 100]], now);
  expect(swept.active).toMatchObject([{ side: "long" }]);
  expect(estimateZones("1h", interest.map(row => ({ ...row, sumOpenInterest: 20 })), candles, now).active).toEqual([]);
});

it("rejects stale or incomplete windows", () => {
  expect(() => estimateZones("1h", interest, candles, now + step)).toThrow();
  expect(() => estimateZones("1h", [], candles, now)).toThrow();
  expect(() => estimateZones("1h", interest, candles.filter((_, i) => i !== 5), now)).toThrow();
});

it("weights nearby prices, keeping opposite sides separate and excluding crossed zones", () => {
  const zones = groupZones([
    { side: "long", price: 100.1, time: 1, weight: 2 },
    { side: "long", price: 100.4, time: 2, weight: 1 },
    { side: "short", price: 100.9, time: 1, weight: 1 },
    { side: "short", price: 99, time: 1, weight: 5 },
  ], 100.5);
  expect(zones).toHaveLength(2);
  expect(zones[0].price).toBeCloseTo(100.2);
  expect(zones[0].weight).toBe(3);
});
