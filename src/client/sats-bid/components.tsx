import { SiteHeader } from "../components/site-header.js";
import { useEffect, useState } from "react";
import { BID_API, type Entry, recordEvent, sats } from "./api.js";
import "./sats-bid.css";

export function BidShell({
  children,
  title,
  eyebrow = "SPONSORS / TOP 21",
  footerCopy = "TOP 21 · CUMULATIVE USD · OUTBID ANYTIME",
}: {
  children: React.ReactNode;
  title: string;
  eyebrow?: string;
  footerCopy?: string;
}) {
  return (
    <div className={`bid-shell${window.location.pathname === "/admin" ? "" : " public-bid"}`}>
      <SiteHeader />
      <main className="bid-main">
        <p className="bid-eyebrow">{eyebrow}</p>
        <h1 className="bid-title">{title}</h1>
        {children}
      </main>
      <footer className="bid-footer">
        <span>{footerCopy}</span>
        <a href="/rules">Rules & payments</a>
        <a href="/">PRICEB.TC ↗</a>
      </footer>
    </div>
  );
}
export function Countdown({
  endsAt,
  serverTime,
}: {
  endsAt: string;
  serverTime?: string;
}) {
  const [remaining, setRemaining] = useState(0);
  useEffect(() => {
    const offset = serverTime ? new Date(serverTime).getTime() - Date.now() : 0;
    const update = () =>
      setRemaining(
        Math.max(
          0,
          Math.floor((new Date(endsAt).getTime() - Date.now() - offset) / 1000),
        ),
      );
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [endsAt, serverTime]);
  return (
    <span className="bid-clock">
      {[
        Math.floor(remaining / 3600),
        Math.floor(remaining / 60) % 60,
        remaining % 60,
      ]
        .map((n) => String(n).padStart(2, "0"))
        .join(":")}
    </span>
  );
}
export function EntryLogo({ entry }: { entry: Entry }) {
  return entry.logo_asset_id ? (
    <img
      className="bid-logo"
      src={`${BID_API}/assets/${entry.logo_asset_id}`}
      srcSet={`${BID_API}/assets/${entry.logo_asset_id} 1x, ${BID_API}/assets/${entry.logo_asset_id} 2x`}
      alt=""
      width={64}
      height={64}
    />
  ) : (
    <span className="bid-logo" aria-hidden="true">
      {entry.name.slice(0, 2).toUpperCase()}
    </span>
  );
}
export function Ranking({
  entries,
  cryptoEnabled = false,
  unit = "usd",
}: {
  entries: Entry[];
  cryptoEnabled?: boolean;
  unit?: "usd" | "sats";
}) {
  const LEADERBOARD_SIZE = 21;
  const nextOpenPosition = entries.length < LEADERBOARD_SIZE ? entries.length + 1 : null;

  const formatUsd = (totalUsd?: string) => {
    const num = parseFloat(totalUsd ?? "");
    if (isNaN(num)) return "$0.00";
    return `$${num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  };

  return (
    <ol className="bid-ranking">
      {entries.map((entry, index) => {
        const useSats = unit === "sats" || (!entry.total_usd && Boolean(entry.total_sats));
        return (
          <li key={entry.id}>
            <span className="bid-rank">
              {String(entry.position ?? index + 1).padStart(2, "0")}
            </span>
            <EntryLogo entry={entry} />
            <div className="bid-entry-copy">
              <a
                href={entry.url}
                target="_blank"
                rel="sponsored ugc noopener noreferrer"
              >
                {entry.name} ↗
              </a>
              <p>{entry.description}</p>
              <small>{entry.normalized_domain}</small>
            </div>
            <strong>
              {useSats ? sats(entry.total_sats) : formatUsd(entry.total_usd)}
              <small>{useSats ? "sats" : "USD"}</small>
            </strong>
          </li>
        );
      })}
      {nextOpenPosition !== null && (
        <li key={`open-${nextOpenPosition}`} className="bid-empty-slot">
          <span className="bid-rank">
            {String(nextOpenPosition).padStart(2, "0")}
          </span>
          <div className="bid-entry-copy">
            <p>
              {nextOpenPosition === 1
                ? "Spot #01 is open — claim hero placement on / and /terminal"
                : `Spots #${String(nextOpenPosition).padStart(2, "0")}–#21 open — claim your place`}
            </p>
          </div>
          <a href="/sponsors#claim" className="bid-claim-button">
            {cryptoEnabled ? `Claim #${String(nextOpenPosition).padStart(2, "0")} →` : "Join waitlist →"}
          </a>
        </li>
      )}
    </ol>
  );
}

export function TopSpot({
  leader,
  delayed = false,
  comingSoon = false,
}: {
  leader: Entry | null;
  delayed?: boolean;
  comingSoon?: boolean;
}) {
  return (
    <article className={`bid-top${leader ? " has-leader" : ""}`}>
      <header>
        <span>
          {comingSoon ? "SPONSOR SPACE / AVAILABLE" : "TOP 21 SPONSOR SPACE"}
        </span>
        <span>01 / 21</span>
      </header>
      {delayed && (
        <p role="status">Updates delayed. This position may have changed.</p>
      )}
      {leader ? (
        <>
          <div className="bid-top-logo-container">
            {leader.logo_asset_id ? (
              <img
                className="bid-top-logo"
                src={`${BID_API}/assets/${leader.logo_asset_id}`}
                srcSet={`${BID_API}/assets/${leader.logo_asset_id} 1x, ${BID_API}/assets/${leader.logo_asset_id} 2x`}
                alt=""
              />
            ) : (
              <span className="bid-top-logo bid-top-monogram" aria-hidden="true">
                {leader.name.slice(0, 2).toUpperCase()}
              </span>
            )}
          </div>
          <a
            className="bid-top-name"
            href={leader.url}
            target="_blank"
            rel="sponsored ugc noopener noreferrer"
            onClick={() => recordEvent("top_spot_link_clicked")}
          >
            {leader.name}
            <span>↗</span>
          </a>
          <p className="bid-top-desc">{leader.description}</p>
          <footer className="bid-top-footer">
            {leader.normalized_domain && (
              <span className="bid-top-domain">{leader.normalized_domain}</span>
            )}
            <a className="bid-top-outbid" href="/sponsors#claim">
              Outbid #01 →
            </a>
          </footer>
        </>
      ) : null}
    </article>
  );
}

export function EmptySponsorCTA({ visitors }: { visitors?: number | null }) {
  return (
    <article className="bid-top sponsor-empty-cta">
      <div className="sponsor-empty-cta__body">
        <header>
          <span>PRIME #01 · AVAILABLE</span>
          <span>01 / 21</span>
        </header>
        <div className="sponsor-mock-preview" aria-hidden="true">
          <span className="sponsor-mock-preview__mark">★</span>
          <div className="sponsor-mock-preview__copy">
            <strong>Your brand here</strong>
            <small>yourproject.com · Spot #01</small>
          </div>
        </div>
        <h2 className="bid-unclaimed">Be #01 · from $10</h2>
        <p>
          Pin your logo, link, and tagline <em>beside the live Bitcoin price</em> above the fold. Ranked by cumulative USD in BTC, USDT, or USDC.
        </p>
        <div className="sponsor-proof-pills">
          {visitors && Number.isFinite(visitors) ? (
            <span>{visitors.toLocaleString("en-US")} visitors / 30d</span>
          ) : (
            <span>Above-the-fold placement</span>
          )}
          <span>No daily resets</span>
        </div>
      </div>
      <a href="/sponsors#claim" className="btn-fill-claim">Claim Be #01 →</a>
    </article>
  );
}

export function SponsorStrip({
  sponsor,
  claimedCount = 0,
}: {
  sponsor: Entry | null;
  cryptoEnabled?: boolean;
  comingSoon?: boolean;
  claimedCount?: number;
}) {
  if (!sponsor) {
    return (
      <article className="slot-02-card sponsor-strip sponsor-strip--empty" aria-label="Sponsor spot 2">
        <div className="slot-02-card__body">
          <header className="slot-02-card__head">
            <span className="slot-02-card__rank">Spot #02 · Open</span>
            <span className="slot-02-card__occupancy">{claimedCount}/21 claimed</span>
          </header>
          <h2 className="slot-02-card__title">Beside the live chart</h2>
          <p className="slot-02-card__desc">
            Secondary home rail placement directly below #01. Same Top 21 cumulative ranking — hold your spot until outbid.
          </p>
          <ul className="slot-02-card__perks">
            <li>Direct dofollow-safe sponsored link</li>
            <li>Instant rank update on confirmation</li>
          </ul>
        </div>
        <a href="/sponsors#claim" className="btn-outline-claim">Claim #02 →</a>
      </article>
    );
  }

  return (
    <a
      href={sponsor.url}
      target="_blank"
      rel="sponsored ugc noopener noreferrer"
      className="slot-02-card sponsor-strip slot-02-card--filled"
      onClick={() => recordEvent("strip_sponsor_clicked")}
    >
      <div className="slot-02-card__body sponsor-strip__identity">
        {sponsor.logo_asset_id ? (
          <img
            className="sponsor-strip__logo"
            src={`${BID_API}/assets/${sponsor.logo_asset_id}`}
            srcSet={`${BID_API}/assets/${sponsor.logo_asset_id} 1x, ${BID_API}/assets/${sponsor.logo_asset_id} 2x`}
            alt=""
            width={56}
            height={56}
          />
        ) : (
          <span className="sponsor-strip__logo sponsor-strip__monogram" aria-hidden="true">
            {sponsor.name.slice(0, 2).toUpperCase()}
          </span>
        )}
        <div className="sponsor-strip__info">
          <strong className="sponsor-strip__name">{sponsor.name}</strong>
          <span className="sponsor-strip__meta">Sponsored · #02</span>
        </div>
      </div>
      <span className="sponsor-strip__arrow">↗</span>
    </a>
  );
}

interface LogoRailCell {
  sponsor: Entry | null;
  position: number;
}

function LogoRailCell({ sponsor, position }: LogoRailCell) {
  const rankLabel = String(position).padStart(2, "0");
  
  if (!sponsor) {
    return (
      <a
        href="/sponsors#claim"
        className="logo-rail__cell logo-rail__cell--empty"
        title={`Open spot #${rankLabel}`}
        role="listitem"
      >
        <div className="logo-rail__empty-box" aria-hidden="true">
          <span className="logo-rail__plus">+</span>
        </div>
        <span className="logo-rail__rank">#{rankLabel}</span>
      </a>
    );
  }

  return (
    <a
      href={sponsor.url}
      target="_blank"
      rel="sponsored ugc noopener noreferrer"
      className="logo-rail__cell"
      title={sponsor.name}
      role="listitem"
      onClick={() => recordEvent("logo_rail_clicked")}
    >
      {sponsor.logo_asset_id ? (
        <img
          className="logo-rail__logo"
          src={`${BID_API}/assets/${sponsor.logo_asset_id}`}
          srcSet={`${BID_API}/assets/${sponsor.logo_asset_id} 1x, ${BID_API}/assets/${sponsor.logo_asset_id} 2x`}
          alt=""
          width={40}
          height={40}
        />
      ) : (
        <span className="logo-rail__logo logo-rail__monogram" aria-hidden="true">
          {sponsor.name.slice(0, 2).toUpperCase()}
        </span>
      )}
      <span className="logo-rail__rank">#{rankLabel}</span>
    </a>
  );
}

export function LogoRail({
  sponsors,
  loading = false,
}: {
  sponsors: (Entry | null)[];
  cryptoEnabled?: boolean;
  loading?: boolean;
}) {
  if (loading) {
    return (
      <div className="logo-rail" role="status" aria-label="Loading sponsor rail">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="logo-rail__cell logo-rail__cell--loading">
            <div className="logo-rail__skeleton" />
            <span className="logo-rail__rank">#{String(i + 3).padStart(2, "0")}</span>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="logo-rail" role="list" aria-label="Sponsor logo rail">
      {Array.from({ length: 5 }, (_, i) => {
        const position = i + 3;
        const sponsor = sponsors[i] || null;
        return (
          <LogoRailCell
            key={position}
            sponsor={sponsor}
            position={position}
          />
        );
      })}
    </div>
  );
}
