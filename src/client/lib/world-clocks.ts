export interface MarketClockStatus {
  id: "nyc" | "lon" | "tyo" | "btc";
  code: string;
  label: string;
  time: string;
  session: "OPEN" | "PRE" | "AH" | "CLOSED" | "24/7";
}

function getLocalParts(now: Date, timeZone: string): { weekday: string; hour: number; minute: number; time: string } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = fmt.formatToParts(now);
  const weekday = parts.find((p) => p.type === "weekday")?.value ?? "Mon";
  const rawHour = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return {
    weekday,
    hour,
    minute,
    time: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

export function getWorldMarketClocks(now: Date = new Date()): MarketClockStatus[] {
  const isWeekend = (weekday: string) => weekday === "Sat" || weekday === "Sun";

  const nyc = getLocalParts(now, "America/New_York");
  const nycMin = nyc.hour * 60 + nyc.minute;
  const nycSession: MarketClockStatus["session"] = isWeekend(nyc.weekday)
    ? "CLOSED"
    : nycMin >= 9 * 60 + 30 && nycMin < 16 * 60
      ? "OPEN"
      : nycMin >= 4 * 60 && nycMin < 9 * 60 + 30
        ? "PRE"
        : nycMin >= 16 * 60 && nycMin < 20 * 60
          ? "AH"
          : "CLOSED";

  const lon = getLocalParts(now, "Europe/London");
  const lonMin = lon.hour * 60 + lon.minute;
  const lonSession: MarketClockStatus["session"] =
    !isWeekend(lon.weekday) && lonMin >= 8 * 60 && lonMin < 16 * 60 + 30 ? "OPEN" : "CLOSED";

  const tyo = getLocalParts(now, "Asia/Tokyo");
  const tyoMin = tyo.hour * 60 + tyo.minute;
  const tyoSession: MarketClockStatus["session"] =
    !isWeekend(tyo.weekday) && tyoMin >= 9 * 60 && tyoMin < 15 * 60 + 30 ? "OPEN" : "CLOSED";

  const utc = getLocalParts(now, "UTC");

  return [
    { id: "nyc", code: "NYC", label: "NYSE / NASDAQ", time: nyc.time, session: nycSession },
    { id: "lon", code: "LON", label: "London LSE", time: lon.time, session: lonSession },
    { id: "tyo", code: "TYO", label: "Tokyo TSE", time: tyo.time, session: tyoSession },
    { id: "btc", code: "UTC", label: "Bitcoin 24/7", time: utc.time, session: "24/7" },
  ];
}
