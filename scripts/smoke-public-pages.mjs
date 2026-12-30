import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { chromium, expect } from "@playwright/test";

export async function verifyPublicPages(base, { offline = false } = {}) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH ?? (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : chromium.executablePath()),
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    page.setDefaultNavigationTimeout(45_000);
    if (offline) await page.route("**/*", route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const home = await page.goto(base, { waitUntil: "domcontentloaded" });
    assert.equal(home.status(), 200, "Home (Terminal): HTTP status");
    await expect(page.getByRole("heading", { level: 1, name: "PRICEB.TC Terminal", exact: true })).toBeVisible({ timeout: 25_000 });
    await expect(page.locator('.terminal-grid .t-panel').first()).toBeVisible();
    await expect(page.getByRole('button', { name: /\+ Panels/i })).toBeVisible();
    await expect(page.locator('#panel-predictions')).toBeVisible();
    await expect(page.locator('#panel-treasuries')).toBeVisible();
    await expect(page.locator('#panel-heatmap')).toBeVisible();
    await expect(page.locator('#panel-symbol-chart')).toBeVisible();
    await expect(page.locator('#panel-forex')).toBeVisible();
    await expect(page.locator('#panel-calendars')).toBeVisible();
    await expect(page.locator('.ribbon-clocks .ribbon-clock')).toHaveCount(4);
    await page.getByRole('button', { name: /Desks \(8/i }).click();
    const desksDialog = page.getByRole('dialog', { name: /Workspace Desks/i });
    await expect(desksDialog).toBeVisible();
    await desksDialog.getByRole('button', { name: /BTC Standard/i }).click();
    await expect(page.locator('#panel-digital-credit')).toBeVisible();
    await expect(page.locator('#panel-sec-filings')).toBeVisible();
    await expect(page.locator('#panel-options-venues')).toBeVisible();
    await page.getByRole('button', { name: 'Full Bento', exact: true }).click();
    await page.locator('.terminal-cmd-trigger').click();
    const cmdDialog = page.getByRole('dialog', { name: /Terminal command palette/i });
    await expect(cmdDialog).toBeVisible();
    await cmdDialog.locator('.t-cmd-input').fill('BLOOM');
    await cmdDialog.locator('.t-cmd-input').press('Enter');
    await expect(page.locator('.terminal-shell')).toHaveAttribute('data-terminal-skin', 'bloom');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.terminal-mobile-dock')).toBeVisible();
    await expect.poll(() => page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth), {
      message: "Terminal mobile horizontal overflow at 390px",
    }).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await expect(page.locator('script[src="https://www.googletagmanager.com/gtag/js?id=G-T9E3ZF3J0T"]')).toHaveCount(1);
    const csp = home.headers()["content-security-policy"] ?? "";
    assert.match(csp, /script-src[^;]*https:\/\/www\.googletagmanager\.com/, "GA4 script CSP");
    assert.match(csp, /connect-src[^;]*https:\/\/www\.google-analytics\.com/, "GA4 collection CSP");
    assert.equal(await page.evaluate(() => (globalThis.dataLayer ?? []).some(entry => entry[0] === "config" && entry[1] === "G-T9E3ZF3J0T")), true, "GA4 initialized");
    console.log("Browser OK: / (Terminal Home) — 19-panel cockpit, Cmd palette, mobile 390px, GA4/CSP");

    // Verify /price (BTC Spot & Top 21 Sponsors right-rail layout)
    const pricePage = await page.goto(`${base}/price`, { waitUntil: "domcontentloaded" });
    assert.equal(pricePage.status(), 200, "/price: HTTP status");
    const hero = page.locator('#bid-top-slot .sponsor-empty-cta, #bid-top-slot .bid-top');
    await expect(hero).toHaveCount(1, { timeout: 15_000 });
    await expect(hero).toBeVisible();
    const strip = page.locator('#bid-strip-slot .sponsor-strip');
    await expect(strip).toHaveCount(1);
    await expect(strip).toBeVisible();
    const rail = page.locator('#bid-logo-rail .logo-rail');
    await expect(rail).toHaveCount(1);
    await expect(rail).toBeVisible();
    await expect(rail.locator('.logo-rail__cell')).toHaveCount(5);
    const emptyHero = page.locator('#bid-top-slot .sponsor-empty-cta');
    if (await emptyHero.count()) {
      await expect(emptyHero).toContainText('BTC, USDT, or USDC');
      await expect(emptyHero).toContainText('Be #01');
      await expect(emptyHero).toContainText('Claim Be #01');
      await expect(emptyHero.getByRole('link')).toHaveAttribute('href', /^\/sponsors#(claim|waitlist)$/);
      await expect(strip).toContainText('Spot #02 · Open');
      await expect(strip).toContainText('Beside the live chart');
      await expect(strip).toContainText('Top 21');
      await expect(strip.getByRole('link', { name: 'Claim #02 →' })).toHaveAttribute('href', '/sponsors#claim');
    }
    const desktopMinWidth = 851;
    for (const width of [1440, 768, 360]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect(strip).toBeVisible();
      await expect(rail).toBeVisible();
      assert.equal(await page.locator(".sponsor-strip").count(), 1, `Single home sponsor strip at ${width}px`);
      const chartBox = await page.locator(".hero__chart").boundingBox();
      const stripBox = await strip.boundingBox();
      const railBox = await rail.boundingBox();
      const topSlotBox = await page.locator("#bid-top-slot").boundingBox();
      const rightRailBox = await page.locator(".right-rail").boundingBox();
      const instrumentBox = await page.locator(".instrument").boundingBox();
      const freeUtilBox = await page.locator(".free-util").boundingBox();
      assert.ok(topSlotBox && stripBox, `Sponsor strip and hero slot layout at ${width}px`);
      assert.ok(
        stripBox.y >= topSlotBox.y + topSlotBox.height - 1,
        `Sponsor strip must sit below hero #01 at ${width}px`,
      );
      assert.ok(
        rightRailBox && stripBox && Math.abs(stripBox.width - rightRailBox.width) <= 2,
        `Sponsor strip must span full right rail width at ${width}px`,
      );
      if (width >= desktopMinWidth) {
        assert.ok(
          topSlotBox && Math.abs(stripBox.width - topSlotBox.width) <= 2,
          `Sponsor strip must match hero #01 column width at desktop ${width}px`,
        );
        assert.ok(rightRailBox && chartBox && instrumentBox, `Right rail beside instrument at ${width}px`);
        assert.ok(
          stripBox.x >= rightRailBox.x - 1 && stripBox.x + stripBox.width <= rightRailBox.x + rightRailBox.width + 1,
          `Sponsor strip must stay inside right rail at ${width}px`,
        );
        assert.ok(
          stripBox.y < chartBox.y + chartBox.height - 1,
          `Sponsor strip must stay beside chart (not under it) at desktop ${width}px`,
        );
        assert.ok(
          instrumentBox && rightRailBox &&
            Math.abs(instrumentBox.y + instrumentBox.height - (rightRailBox.y + rightRailBox.height)) <= 2,
          `Right rail bottom must align with price card at desktop ${width}px`,
        );
        assert.ok(
          stripBox.height >= 120,
          `#02 card must fill remaining rail height at desktop ${width}px (got ${stripBox?.height ?? 0}px)`,
        );
        if (freeUtilBox) {
          assert.ok(
            stripBox.y + stripBox.height <= freeUtilBox.y + 1,
            `Sponsor strip must not be clipped by free utility at ${width}px`,
          );
        }
      } else {
        assert.ok(
          chartBox && stripBox && stripBox.y >= chartBox.y + chartBox.height - 1,
          `Sponsor strip must be below chart at ${width}px`,
        );
      }
      assert.ok(stripBox && railBox && railBox.y >= stripBox.y + stripBox.height - 1, `Logo rail must be below strip at ${width}px`);
      await expect.poll(() => page.evaluate(() => globalThis.document.documentElement.scrollWidth - globalThis.innerWidth), {
        message: `Horizontal overflow at ${width}px`,
      }).toBeLessThanOrEqual(1);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    console.log("Browser OK: /price — hero, large #02 card in right rail, logo rail (5 cells), responsive layout");
    for (const [path, heading] of [
      ["/terms", "Terms of Service"], ["/privacy", "Privacy Policy"],
      ["/status", "Service Health"], ["/pricing", "Free API. Sponsor-supported."],
      ["/sponsors", "CLAIM YOUR SPOT."], ["/sponsors#board", "TOP 21 SPONSORS."], ["/api", "Free JSON API"],
      ["/bitcoin-price-widget", "Add a Bitcoin price widget to your website"],
      ["/bitcoin-obs-overlay", "Put the Bitcoin price on your OBS stream"],
      ["/studio", "Widget Studio"],
    ]) {
      const response = await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded" });
      if (response) assert.equal(response.status(), 200, `${path}: HTTP status`);
      else assert.ok(path.includes("#"), `${path}: expected a document response`);
      const title = page.getByRole("heading", heading ? { level: 1, name: heading, exact: true } : { level: 1 });
      await expect(title).toBeVisible({ timeout: 15_000 });
      const headingText = await title.textContent();
      if (path === "/sponsors#board") {
        await expect(page.locator('.bid-ranking > li')).toHaveCount(21);
      }
      if (path === "/api") {
        const header = page.locator('header.site-header');
        await expect(header.getByRole("link", { name: /^Claim$/ })).toBeVisible();
        await expect(header.getByRole("navigation").getByRole("link", { name: "Price" })).toBeVisible();
        await expect(header.getByRole("navigation").getByRole("link", { name: "Sponsors" })).toBeVisible();
        await expect(header.getByRole("navigation").getByRole("link", { name: "API" })).toBeVisible();
        await expect(header.getByRole("navigation").getByRole("link", { name: "Studio" })).toHaveClass(/header-nav-studio/);
        await expect(page.getByRole("link", { name: /Claim a Top 21 sponsor slot →/ })).toBeVisible();
        const observation = page.waitForResponse(response => response.url().includes("/api/price?currency=ARS"));
        await page.getByRole("tab", { name: "ARS", exact: true }).click();
        const result = await observation;
        assert.equal(result.status(), 200);
        assert.equal((await result.json()).currency, "ARS");
        for (const header of ["x-ratelimit-limit", "x-ratelimit-remaining", "x-ratelimit-reset"]) {
          assert.match(result.headers()[header] ?? "", /^\d+$/, header);
        }
      }
      if (path === "/bitcoin-price-widget" || path === "/bitcoin-obs-overlay") {
        const header = page.locator('header.site-header');
        await expect(header.getByRole("link", { name: /^Claim$/ })).toBeVisible();
        await expect(header.getByRole("navigation").getByRole("link", { name: "Price" })).toBeVisible();
        await expect(header.getByRole("navigation").getByRole("link", { name: "Sponsors" })).toBeVisible();
        await expect(header.getByRole("navigation").getByRole("link", { name: "API" })).toBeVisible();
        await expect(header.getByRole("navigation").getByRole("link", { name: "Studio" })).toHaveClass(/header-nav-studio/);
        await expect(page.getByRole("link", { name: /Claim a Top 21 sponsor slot →/ })).toBeVisible();
        await expect(page.getByRole("link", { name: /Open Widget Studio →/ })).toBeVisible();
      }
      if (path === "/studio") {
        await expect(page.getByRole('complementary', { name: /Configure widget/i })).toBeVisible();
        await expect(page.getByRole('button', { name: /Copy OBS URL|Copy embed URL/i })).toBeVisible();
        await expect(page.getByText(/Customize appearance/i)).toBeVisible();
        await expect(page.getByText(/Free forever · Updates live via SSE/i)).toBeVisible();
        await expect(page.locator('.preview-well')).toBeVisible();
        // Verify Studio v2 quick-start presets & terminal panel overlay selection
        await page.getByRole('button', { name: /Digital Credit/i }).first().click();
        await expect(page.locator('.ov-shell')).toBeVisible();
        await page.getByRole('button', { name: /FX Matrix/i }).click();
        await expect(page.locator('.ov-shell')).toBeVisible();
        // Verify direct broadcast overlay routes, legacy /terminal 308 redirect & PWA/SEO assets
        const overlayRes = await page.goto(`${base}/overlay?module=forex-matrix&bg=glass&opacity=70`, { waitUntil: "domcontentloaded" });
        assert.equal(overlayRes.status(), 200, "Overlay FX Matrix status");
        await expect(page.locator('.ov-shell')).toBeVisible();
        const dcOverlayRes = await page.goto(`${base}/overlay?module=digital-credit&bg=glass&skin=bloom`, { waitUntil: "domcontentloaded" });
        assert.equal(dcOverlayRes.status(), 200, "Overlay Digital Credit status");
        await expect(page.locator('.ov-shell')).toBeVisible();
        const ribbonRes = await page.goto(`${base}/overlay?module=ribbon&bg=transparent`, { waitUntil: "domcontentloaded" });
        assert.equal(ribbonRes.status(), 200, "Overlay Broadcast Ribbon status");
        await expect(page.locator('.ov-ribbon')).toBeVisible();
        const legacyRedirect = await page.request.get(`${base}/terminal?preset=equities&skin=bloom`, { maxRedirects: 0 });
        assert.equal(legacyRedirect.status(), 308, "Legacy /terminal 308 redirect status");
        assert.equal(legacyRedirect.headers()["location"], "/?preset=equities&skin=bloom", "Legacy /terminal 308 redirect location");
        for (const pwaPath of ["/site.webmanifest", "/sw.js", "/icon-192.png", "/apple-touch-icon.png", "/og-terminal.png", "/llms-full.txt", "/openapi.json", "/free-bloomberg-terminal-alternative"]) {
          const assetRes = await page.request.get(`${base}${pwaPath}`);
          assert.equal(assetRes.status(), 200, `PWA/SEO asset ${pwaPath} status`);
        }
      }
      console.log(`Browser OK: ${path} — ${headingText}`);
    }
    assert.deepEqual(errors, [], "Browser runtime errors");
  } finally { await browser.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await verifyPublicPages(process.argv[2] ?? "https://priceb.tc"); }
  catch (error) { console.error(error); process.exitCode = 1; }
}
