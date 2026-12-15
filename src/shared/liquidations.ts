import type { HistoryRange } from "./widget-config.js";

export interface Zone {
  side: "long" | "short";
  price: number;
  weight: number;
  time: number;
}

const windows = {
  "1h": { period: "5m", count: 12, minutes: 5 },
  "24h": { period: "5m", count: 288, minutes: 5 },
  "7d": { period: "1h", count: 168, minutes: 60 },
};

function positive(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new Error("Invalid futures observation");
  return n;
}

export function estimateZones(range: HistoryRange, interest: unknown, candles: unknown, now: number) {
  if (!Array.isArray(interest) || !Array.isArray(candles)) throw new Error("Invalid futures response");
  const { count, minutes } = windows[range];
  const step = minutes * 60_000;
  const oi = new Map<number, number>();
  for (const row of interest) oi.set(positive(row.timestamp), positive(row.sumOpenInterest));

  let active: Zone[] = [];
  let previous = 0;
  let matched = 0;
  let latest = 0;
  for (const row of candles) {
    const time = positive(row[0]);
    const high = positive(row[2]);
    const low = positive(row[3]);
    const entry = positive(row[4]);
    if (previous && time - previous !== step) throw new Error("Missing futures candle");
    previous = time;
    // A later candle touching the level retires that hypothesis, including intrabar wicks.
    active = active.filter(zone => zone.side === "long" ? zone.price < low : zone.price > high);
    const end = time + step;
    const before = oi.get(time);
    const after = oi.get(end);
    if (end <= now - count * step || end > now || !before || !after) continue;
    matched++;
    latest = end;
    if (after <= before) continue;

    // Each contract has two sides. Model both at the close, with isolated margin.
    for (const leverage of [50, 100]) {
      for (const side of ["long", "short"] as const) {
        const sign = side === "long" ? -1 : 1;
        const price = entry * (1 + sign / leverage) / (1 + sign * 0.004);
        active.push({ side, price, time: end, weight: (after - before) / 2 });
      }
    }
  }
  if (matched < count * 0.8 || now - latest > 3 * step || previous !== Math.floor(now / step) * step) {
    throw new Error("Incomplete futures window");
  }
  return { active, latest };
}

export async function fetchZones(range: HistoryRange, signal: AbortSignal) {
  const { period, count } = windows[range];
  const query = "symbol=BTCUSDT&limit=" + (count + 2);
  async function read(path: string): Promise<unknown> {
    const response = await fetch("https://fapi.binance.com" + path, { signal });
    if (!response.ok) throw new Error("Futures data unavailable");
    return response.json();
  }
  const [interest, candles] = await Promise.all([
    read("/futures/data/openInterestHist?" + query + "&period=" + period),
    read("/fapi/v1/klines?" + query + "&interval=" + period),
  ]);
  return estimateZones(range, interest, candles, Date.now());
}

export type ZoneSnapshot = Awaited<ReturnType<typeof fetchZones>>;

export function groupZones(active: Zone[], spot: number) {
  const groups = new Map<string, Zone>();
  const tick = Math.max(1, Math.round(spot / 1000));
  for (const zone of active) {
    if (zone.side === "long" ? zone.price >= spot : zone.price <= spot) continue;
    const key = zone.side + Math.floor(zone.price / tick);
    const group = groups.get(key);
    if (!group) {
      groups.set(key, { ...zone });
    } else {
      group.price += (zone.price - group.price) * zone.weight / (group.weight + zone.weight);
      group.weight += zone.weight;
      group.time = Math.max(group.time, zone.time);
    }
  }
  return [...groups.values()].sort((a, b) => b.weight - a.weight);
}
