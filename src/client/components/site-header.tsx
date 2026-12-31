import { Brand } from "./brand.js";

export function SiteHeader() {
  const path = typeof window !== "undefined" ? window.location.pathname.replace(/\/+$/, "") || "/" : "/";

  return (
    <header className="public-header site-header">
      <div>
        <Brand compact />
        <nav aria-label="Primary navigation">
          <a href="/" aria-current={path === "/" ? "page" : undefined}>Price</a>
          <a className="header-nav-terminal" href="/terminal" aria-current={path === "/terminal" ? "page" : undefined}>Terminal</a>
          <a className="header-nav-studio" href="/studio" aria-current={path === "/studio" ? "page" : undefined}>Studio</a>
          <a href="/price-history" aria-current={path === "/price-history" ? "page" : undefined}>History</a>
          <a href="/api" aria-current={path === "/api" ? "page" : undefined}>API</a>
          <a href="/sponsors" aria-current={path === "/sponsors" ? "page" : undefined}>Sponsors</a>
        </nav>
        <a className="header-quiet" href="/sponsors#claim">Claim</a>
      </div>
    </header>
  );
}
