import { lazy, Suspense, useEffect } from "react";
import { ErrorBoundary } from "./components/error-boundary.js";
import { IS_STATIC_BUILD } from "./lib/api.js";

const TerminalPage = lazy(() => import("./pages/terminal-page.js").then(m => ({ default: m.TerminalPage })));
const HomePage = lazy(() => import("./pages/home-page.js").then(m => ({ default: m.HomePage })));
const StudioPage = lazy(() => import("./pages/studio-page.js").then(m => ({ default: m.StudioPage })));
const RendererPage = lazy(() => import("./pages/renderer-page.js").then(m => ({ default: m.RendererPage })));
const ApiPage = lazy(() => import("./pages/api-page.js").then(m => ({ default: m.ApiPage })));
const PriceHistoryPage = lazy(() => import("./pages/price-history-page.js").then(m => ({ default: m.PriceHistoryPage })));
const PricingPage = lazy(() => import("./pages/pricing-page.js").then(m => ({ default: m.PricingPage })));
const StatusPage = lazy(() => import("./pages/status-page.js").then(m => ({ default: m.StatusPage })));
const TermsPage = lazy(() => import("./pages/terms-page.js").then(m => ({ default: m.TermsPage })));
const PrivacyPage = lazy(() => import("./pages/privacy-page.js").then(m => ({ default: m.PrivacyPage })));
const MethodologyPage = lazy(() => import("./pages/methodology-page.js").then(m => ({ default: m.MethodologyPage })));
const SponsorsPage = lazy(() => import("./sats-bid/sponsors-page.js"));
const ArchivePage = lazy(() => import("./sats-bid/archive.js"));
const RulesPage = lazy(() => import("./sats-bid/rules.js"));
const AdminPage = lazy(() => import("./sats-bid/admin.js"));

function RouteRedirect({ target }: { target: string }) {
  useEffect(() => {
    window.location.replace(target);
  }, [target]);
  return null;
}

export function App() {
  const path = window.location.pathname.replace(/\/index\.html$/, "").replace(/\/+$/, "") || "/";

  if (path === "/bid" || path.startsWith("/bid/")) {
    const newPath = path.replace(/^\/bid/, "/sponsors");
    return <RouteRedirect target={newPath + window.location.search + window.location.hash} />;
  }

  if (path === "/price") {
    return <RouteRedirect target={`/${window.location.search}${window.location.hash}`} />;
  }

  let view: React.ReactNode;
  let loadingLabel = "Loading PRICEB.TC…";

  if (["/sponsors", "/leaderboard", "/history", "/rules", "/admin"].includes(path) || /^\/day\/\d{4}-\d{2}-\d{2}$/.test(path)) {
    if (IS_STATIC_BUILD) {
      view = (
        <main className="not-found">
          <span>SPONSORS</span>
          <h1>LIVE SERVICE REQUIRED.</h1>
          <p>This static edition provides Bitcoin price widgets. Paid sponsorship is unavailable here.</p>
          <a className="button button--light" href="/">RETURN HOME →</a>
        </main>
      );
    } else {
      loadingLabel = "Loading Sponsors…";
      view = path === "/sponsors"
        ? <SponsorsPage />
        : path === "/rules"
          ? <RulesPage />
          : path === "/admin"
            ? <AdminPage />
            : <ArchivePage />;
    }
  } else if (path === "/") {
    loadingLabel = "Loading BTC Spot…";
    view = <HomePage />;
  } else if (path === "/terminal") {
    loadingLabel = "Loading PRICEB.TC Terminal…";
    view = <TerminalPage />;
  } else if (path === "/api") {
    view = <ApiPage />;
  } else if (path === "/price-history") {
    view = <PriceHistoryPage />;
  } else if (path === "/studio") {
    loadingLabel = "Loading Widget Studio…";
    view = <StudioPage />;
  } else if (path === "/embed") {
    view = <RendererPage mode="embed" />;
  } else if (path === "/overlay") {
    view = <RendererPage mode="overlay" />;
  } else if (path === "/pricing") {
    view = <PricingPage />;
  } else if (path === "/status") {
    view = <StatusPage />;
  } else if (path === "/terms") {
    view = <TermsPage />;
  } else if (path === "/privacy") {
    view = <PrivacyPage />;
  } else if (path === "/methodology") {
    view = <MethodologyPage />;
  } else {
    view = (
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

  return (
    <ErrorBoundary>
      <Suspense fallback={<main aria-busy="true">{loadingLabel}</main>}>
        {view}
      </Suspense>
    </ErrorBoundary>
  );
}
