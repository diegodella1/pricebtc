import { expect, test } from "@playwright/test";

test("price history and volume remain inside the chart at every viewport and range", async ({ page }) => {
  await page.route("**/api/history?**", route => route.fulfill({ json: {
    currency: "USD", range: new URL(route.request().url()).searchParams.get("range"),
    source: "coinbase", cachedAt: new Date().toISOString(),
    points: [
      { timestamp: "2026-09-21T10:00:00Z", price: "80000", volume: "10" },
      { timestamp: "2026-09-21T10:05:00Z", price: "81000", volume: "100", buyVolume: "20", sellVolume: "30" },
      { timestamp: "2026-09-21T10:10:00Z", price: "80500", volume: "50" },
    ],
  } }));
  await page.goto("/");
  for (const width of [1440, 768, 360]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const range of ["1H", "24H", "7D"]) {
      await page.getByRole("button", { name: range, exact: true }).click();
      await expect(page.locator(".hero__chart .price-chart__line")).toBeVisible();
      const frame = (await page.locator(".hero__chart").boundingBox())!;
      const svg = (await page.locator(".hero__chart svg").boundingBox())!;
      expect(svg.x).toBeGreaterThanOrEqual(frame.x);
      expect(svg.y).toBeGreaterThanOrEqual(frame.y);
      expect(svg.x + svg.width).toBeLessThanOrEqual(frame.x + frame.width + 1);
      expect(svg.y + svg.height).toBeLessThanOrEqual(frame.y + frame.height + 1);
      const volume = (await page.locator(".hero__chart .price-chart__volume").nth(1).boundingBox())!;
      expect(volume.height).toBeGreaterThan(10);
      expect(volume.y + volume.height).toBeLessThanOrEqual(frame.y + frame.height);
      const buy = page.locator(".hero__chart .price-chart__buy-volume");
      const sell = page.locator(".hero__chart .price-chart__sell-volume");
      await expect(buy).toHaveCount(1);
      await expect(sell).toHaveCount(1);
      expect(await buy.evaluate(element => getComputedStyle(element).fill)).not.toBe(await sell.evaluate(element => getComputedStyle(element).fill));
      await expect(page.getByLabel("Volume legend")).toContainText("Recorded buys: 20 BTC");
      await expect(page.getByLabel("Volume legend")).toContainText("Recorded sells: 30 BTC");
    }
  }
});

test("recorded volume refreshes without clearing the chart", async ({ page }) => {
  await page.clock.install();
  let requests = 0;
  await page.route("**/api/history?**", route => {
    requests++;
    return route.fulfill({ json: { currency: "USD", range: "24h", source: "coinbase", cachedAt: new Date().toISOString(), points: [
      { timestamp: "2026-09-21T10:00:00Z", price: "80000", volume: "10", buyVolume: String(requests), sellVolume: "1" },
      { timestamp: "2026-09-21T10:05:00Z", price: "81000", volume: "10" },
    ] } });
  });
  await page.goto("/");
  await expect(page.getByLabel("Volume legend")).toContainText("Recorded buys: 1 BTC");
  await page.clock.fastForward(30_000);
  await expect(page.getByLabel("Volume legend")).toContainText("Recorded buys: 2 BTC");
  await expect(page.locator(".hero__chart .price-chart__line")).toBeVisible();
});

test("USD opens with liquidation zones enabled and expansion keeps the selected range", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.route("**/api/history?**", route => route.fulfill({ json: {
    currency: "USD", range: "24h", points: [
      { timestamp: "2026-09-21T10:00:00Z", price: "45000", volume: "1" },
      { timestamp: "2026-09-21T10:05:00Z", price: "45020", volume: "3" },
    ],
  } }));
  await page.route("**/api/liquidation-zones?**", route => route.fulfill({ json: {
    latest: Date.now(), active: [
      { side: "short", price: 999999, weight: 1, time: 1 },
      { side: "long", price: 1, weight: 2, time: 1 },
    ],
  } }));
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Longs / Shorts" });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".zone-dot.liq-short")).toBeVisible();
  await expect(page.locator(".zone-dot.liq-long")).toBeVisible();
  const dot = (await page.locator(".zone-dot.liq-long").boundingBox())!;
  await page.mouse.move(dot.x + dot.width / 2, dot.y + dot.height / 2);
  await expect(page.locator(".chart-readout")).toContainText("Longs ≈");
  const chart = page.locator(".hero__chart");
  const original = (await chart.boundingBox())!;
  await page.getByRole("button", { name: "Expand chart" }).click();
  expect((await chart.boundingBox())!.width).toBeGreaterThan(original.width + 200);
  await expect(page.getByRole("button", { name: "24H", exact: true })).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await expect(page.locator(".zone-dot.liq-short")).toHaveCount(0);
  await page.getByRole("button", { name: "Restore chart width" }).click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(page.locator(".zone-dot.liq-long")).toBeVisible();
});
