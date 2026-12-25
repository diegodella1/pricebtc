// @vitest-environment jsdom
import { fireEvent, render } from "@testing-library/react";
import { expect, it } from "vitest";
import { PriceChart } from "../src/client/components/price-chart.js";

it("stacks actual sides without interpreting rising or falling prices as trade sides", () => {
  const { container } = render(<PriceChart showVolume points={[
    { timestamp: "2026-09-21T10:00:00Z", price: "100", volume: "10", buyVolume: "2", sellVolume: "3" },
    { timestamp: "2026-09-21T10:01:00Z", price: "200", volume: "4" },
  ]} />);
  expect(container.querySelectorAll(".price-chart__buy-volume")).toHaveLength(1);
  expect(container.querySelectorAll(".price-chart__sell-volume")).toHaveLength(1);
  const buy = container.querySelector(".price-chart__buy-volume")!;
  const sell = container.querySelector(".price-chart__sell-volume")!;
  const total = container.querySelector(".price-chart__volume")!;
  expect(Number(buy.getAttribute("height")) / Number(total.getAttribute("height"))).toBeCloseTo(0.2);
  expect(Number(sell.getAttribute("height")) / Number(total.getAttribute("height"))).toBeCloseTo(0.3);
  expect(Number(sell.getAttribute("y")) + Number(sell.getAttribute("height"))).toBeCloseTo(Number(buy.getAttribute("y")));
  expect(container.textContent).toContain("Buy/sell split unavailable");
});

it("preserves recorded sides even when the cached candle total is older", () => {
  const { container } = render(<PriceChart showVolume points={[
    { timestamp: "2026-09-21T10:00:00Z", price: "100", volume: "1", buyVolume: "2", sellVolume: "3" },
    { timestamp: "2026-09-21T10:01:00Z", price: "101" },
  ]} />);
  const buy = Number(container.querySelector(".price-chart__buy-volume")!.getAttribute("height"));
  const sell = Number(container.querySelector(".price-chart__sell-volume")!.getAttribute("height"));
  const total = Number(container.querySelector(".price-chart__volume")!.getAttribute("height"));
  expect(buy + sell).toBeCloseTo(total);
  expect(buy / sell).toBeCloseTo(2 / 3);
});

it("keeps volume bars aligned when a price observation has no candle volume", () => {
  const { container } = render(<PriceChart showVolume points={[
    { timestamp: "2026-09-21T10:00:00Z", price: "100" },
    { timestamp: "2026-09-21T10:01:00Z", price: "101", volume: "4" },
    { timestamp: "2026-09-21T10:02:00Z", price: "102", volume: "2" },
  ]} />);
  const bars = container.querySelectorAll(".price-chart__volume");
  expect(bars).toHaveLength(3);
  expect(Number(bars[0]!.getAttribute("height"))).toBe(0);
  expect(Number(bars[1]!.getAttribute("height"))).toBeGreaterThan(Number(bars[2]!.getAttribute("height")));
  expect(Number(bars[1]!.getAttribute("x"))).toBeGreaterThan(Number(bars[0]!.getAttribute("x")));
});

it("keeps estimated levels above volume and supports keyboard inspection", () => {
  const { container, getByRole } = render(<PriceChart currency="USD" showVolume points={[
    { timestamp: "2026-09-21T10:00:00Z", price: "100", volume: "2" },
    { timestamp: "2026-09-21T10:01:00Z", price: "101" },
  ]} zones={[
    { side: "long", time: 1, price: 90, weight: 1 },
    { side: "short", time: Date.parse("2026-09-21T10:01:00Z"), price: 110, weight: 2 },
  ]} />);
  const long = container.querySelector<HTMLElement>(".zone-dot.liq-long")!;
  const short = container.querySelector<HTMLElement>(".zone-dot.liq-short")!;
  expect(parseFloat(short.style.top)).toBeLessThan(parseFloat(long.style.top));
  expect(parseFloat(long.style.top)).toBeLessThan(75);
  expect(parseFloat(short.style.left)).toBeGreaterThan(parseFloat(long.style.left));
  expect(parseFloat(short.style.width)).toBeGreaterThan(parseFloat(long.style.width));
  expect(container.querySelector("rect.liq-short")).toBeNull();
  const slider = getByRole("slider");
  fireEvent.keyDown(slider, { key: "ArrowLeft" });
  expect(slider.getAttribute("aria-valuetext")).toContain("100 USD");
  expect(container.querySelector(".chart-readout")?.textContent).toContain("2.000 BTC");
  expect(container.querySelectorAll(".zone-profile-bar").length).toBeGreaterThan(0);
});

it("renders OHLC candlesticks when chartType is candles and exposes OHLC in readout", () => {
  const { container, getByRole } = render(<PriceChart currency="USD" chartType="candles" points={[
    { timestamp: "2026-09-21T10:00:00Z", open: "98", high: "105", low: "96", price: "102", volume: "2" },
    { timestamp: "2026-09-21T10:05:00Z", open: "102", high: "103", low: "95", price: "97", volume: "3" },
  ]} />);
  expect(container.querySelectorAll(".price-chart__candle-up")).toHaveLength(1);
  expect(container.querySelectorAll(".price-chart__candle-down")).toHaveLength(1);
  const slider = getByRole("slider");
  fireEvent.keyDown(slider, { key: "ArrowLeft" });
  expect(container.querySelector(".chart-readout__ohlc")?.textContent).toContain("O 98 · H 105 · L 96");
});
