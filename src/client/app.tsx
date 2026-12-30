import { HomePage } from "./pages/home-page.js";
import { RendererPage } from "./pages/renderer-page.js";
import { TermsPage } from "./pages/terms-page.js";
import { PrivacyPage } from "./pages/privacy-page.js";
import { StatusPage } from "./pages/status-page.js";
import { ApiPage } from "./pages/api-page.js";
import { PricingPage } from "./pages/pricing-page.js";
import { MethodologyPage } from "./pages/methodology-page.js";
import { PriceHistoryPage } from "./pages/price-history-page.js";

import { lazy, Suspense } from "react";
import { IS_STATIC_BUILD } from "./lib/api.js";
const StudioPage = lazy(() => import("./pages/studio-page.js").then(module => ({ default: module.StudioPage })));
const TerminalPage = lazy(() => import("./pages/terminal-page.js").then(module => ({ default: module.TerminalPage })));
const ArchivePage = lazy(() => import("./sats-bid/archive.js"));
const RulesPage = lazy(() => import("./sats-bid/rules.js"));
const AdminPage = lazy(() => import("./sats-bid/admin.js"));

export function App() {
  const path = window.location.pathname.replace(/\/index\.html$/, "").replace(/\/+$/, "") || "/";
  
  if (path === "/bid" || path.startsWith("/bid/")) {
    const newPath = path.replace(/^\/bid/, "/sponsors");
    window.location.replace(newPath + window.location.search);
    return null;
  }
  
  if (["/sponsors", "/leaderboard", "/history", "/rules", "/admin"].includes(path) || /^\/day\/\d{4}-\d{2}-\d{2}$/.test(path)) {
    if (IS_STATIC_BUILD) return <main className="not-found"><span>SPONSORS</span><h1>LIVE SERVICE REQUIRED.</h1><p>This static edition provides Bitcoin price widgets. Paid sponsorship is unavailable here.</p><a className="button button--light" href="/">RETURN HOME →</a></main>;
    const SponsorsPage = lazy(() => import("./sats-bid/sponsors-page.js"));
    return <Suspense fallback={<main aria-busy="true">Loading Sponsors…</main>}>{path === "/sponsors" ? <SponsorsPage /> : path === "/rules" ? <RulesPage /> : path === "/admin" ? <AdminPage /> : <ArchivePage />}</Suspense>;
  }
  if (path === "/" || path === "/terminal") return <Suspense fallback={<main aria-busy="true">Loading PRICEB.TC Terminal…</main>}><TerminalPage /></Suspense>;
  if (path === "/price") return <HomePage />;
  if (path === "/api") return <ApiPage />;
  if (path === "/price-history") return <PriceHistoryPage />;
  if (path === "/studio") return <Suspense fallback={<main aria-busy="true">Loading Widget Studio…</main>}><StudioPage /></Suspense>;
  if (path === "/embed") return <RendererPage mode="embed" />;
  if (path === "/overlay") return <RendererPage mode="overlay" />;
  if (path === "/pricing") return <PricingPage />;
  if (path === "/status") return <StatusPage />;
  if (path === "/terms") return <TermsPage />;
  if (path === "/privacy") return <PrivacyPage />;
  if (path === "/methodology") return <MethodologyPage />;

  return (
    <main className="not-found">
      <span>404 / SIGNAL LOST</span>
      <h1>
        NOTHING
        <br />
        ON THIS FREQUENCY.
      </h1>
      <a className="button button--light" href="/">
        RETURN HOME →
      </a>
    </main>
  );
}
