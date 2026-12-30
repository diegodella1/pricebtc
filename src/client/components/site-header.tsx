import { Brand } from "./brand.js";

export function SiteHeader() {
  const path = typeof window !== "undefined" ? window.location.pathname.replace(/\/+$/, "") || "/" : "/";

  return (
    <header className="public-header site-header">
      <div>
        <Brand compact />
        <nav aria-label="Primary navigation">
          <a className="header-nav-terminal" href="/" aria-current={path === "/" || path === "/terminal" ? "page" : undefined}>Terminal</a>
          <a href="/price" aria-current={path === "/price" ? "page" : undefined}>Price</a>
          <a href="/price-history" aria-current={path === "/price-history" ? "page" : undefined}>History</a>
          <a href="/sponsors#claim" aria-current={path === "/sponsors" ? "page" : undefined}>Sponsors</a>
          <a href="/api" aria-current={path === "/api" ? "page" : undefined}>API</a>
          <a className="header-nav-studio" href="/studio" aria-current={path === "/studio" ? "page" : undefined}>Studio</a>
        </nav>
        <a className="header-quiet" href="/sponsors#claim">Claim</a>
      </div>
    </header>
  );
}
