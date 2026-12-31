import { useEffect, useRef, useState } from "react";
import { formatPrice } from "../lib/format.js";

interface StoredAlert {
  target: number;
  direction: "above" | "below";
  currency: string;
}

interface PriceAlertControlProps {
  currentPrice: number | null;
  currency: string;
}

const ALERT_STORAGE_KEY = "pricebtc:price-alert:v1";

function loadAlert(): StoredAlert | null {
  try {
    const raw = localStorage.getItem(ALERT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredAlert>;
    if (
      typeof parsed.target === "number" &&
      Number.isFinite(parsed.target) &&
      parsed.target > 0 &&
      (parsed.direction === "above" || parsed.direction === "below") &&
      typeof parsed.currency === "string"
    ) {
      return parsed as StoredAlert;
    }
  } catch {
    /* Ignore storage errors */
  }
  return null;
}

function saveAlert(alert: StoredAlert | null): void {
  try {
    if (alert) localStorage.setItem(ALERT_STORAGE_KEY, JSON.stringify(alert));
    else localStorage.removeItem(ALERT_STORAGE_KEY);
  } catch {
    /* Ignore storage errors */
  }
}

export function PriceAlertControl({ currentPrice, currency }: PriceAlertControlProps) {
  const [open, setOpen] = useState(false);
  const [alert, setAlert] = useState<StoredAlert | null>(() => loadAlert());
  const [draftTarget, setDraftTarget] = useState("");
  const [triggered, setTriggered] = useState<StoredAlert | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  const activeForCurrency = alert && alert.currency === currency ? alert : null;

  useEffect(() => {
    if (!activeForCurrency || !currentPrice || currentPrice <= 0) return;
    const hit =
      (activeForCurrency.direction === "above" && currentPrice >= activeForCurrency.target) ||
      (activeForCurrency.direction === "below" && currentPrice <= activeForCurrency.target);

    if (!hit) return;

    setTriggered(activeForCurrency);
    setAlert(null);
    saveAlert(null);

    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "granted") {
      const title = `BTC/${activeForCurrency.currency} target reached`;
      const body = `Bitcoin crossed ${formatPrice(String(activeForCurrency.target), activeForCurrency.currency)} (now ${formatPrice(String(currentPrice), activeForCurrency.currency)}).`;
      try {
        new Notification(title, { body });
      } catch {
        // Android Chrome standalone PWAs require ServiceWorkerRegistration.showNotification()
        if ("serviceWorker" in navigator) {
          void navigator.serviceWorker.ready
            .then((reg) => reg.showNotification(title, { body, icon: "/icon-192.png" }))
            .catch(() => undefined);
        }
      }
    }
  }, [activeForCurrency, currentPrice]);

  const handleOpen = () => {
    if (!open && currentPrice) {
      setDraftTarget(String(Math.round(currentPrice * 1.02)));
    }
    setOpen((prev) => !prev);
  };

  const handleSave = (event: React.FormEvent) => {
    event.preventDefault();
    const numeric = Number(draftTarget.replaceAll(",", ""));
    if (!Number.isFinite(numeric) || numeric <= 0 || !currentPrice) return;
    const nextAlert: StoredAlert = {
      target: numeric,
      direction: numeric >= currentPrice ? "above" : "below",
      currency,
    };
    setAlert(nextAlert);
    setTriggered(null);
    saveAlert(nextAlert);
    setOpen(false);

    if (typeof window !== "undefined" && "Notification" in window && Notification.permission === "default") {
      void Notification.requestPermission().catch(() => undefined);
    }
  };

  const handleClear = () => {
    setAlert(null);
    setTriggered(null);
    saveAlert(null);
  };

  return (
    <div className="price-alert-wrap" ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        className={`price-alert-trigger${activeForCurrency ? " is-armed" : ""}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={handleOpen}
        title="Set a local browser price alert"
      >
        <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <path d="M10 3a5 5 0 0 0-5 5v3.2L3.5 14h13L15 11.2V8a5 5 0 0 0-5-5Z" />
          <path d="M8 14.5a2 2 0 0 0 4 0" />
        </svg>
        <span>
          {activeForCurrency
            ? `${activeForCurrency.direction === "above" ? "↑" : "↓"} ${formatPrice(String(activeForCurrency.target), currency)}`
            : "Alert"}
        </span>
      </button>

      {open && (
        <div className="price-alert-popover" role="dialog" aria-label="Local price alert">
          <form onSubmit={handleSave}>
            <label htmlFor="price-alert-input">
              Alert when BTC/{currency} crosses
            </label>
            <div className="price-alert-row">
              <input
                id="price-alert-input"
                type="text"
                inputMode="decimal"
                value={draftTarget}
                onChange={(e) => setDraftTarget(e.target.value.replace(/[^0-9.,]/g, ""))}
                placeholder={currentPrice ? String(Math.round(currentPrice)) : "100000"}
                autoFocus
              />
              <button type="submit" className="price-alert-save">Set</button>
            </div>
            <div className="price-alert-foot">
              <span>Stored locally in your browser · No account</span>
              {activeForCurrency && (
                <button type="button" className="price-alert-clear" onClick={handleClear}>
                  Remove
                </button>
              )}
            </div>
          </form>
        </div>
      )}

      {triggered && (
        <div className="price-alert-toast" role="status">
          <span>
            Target reached: BTC/{triggered.currency} {triggered.direction === "above" ? "rose above" : "fell below"}{" "}
            <strong>{formatPrice(String(triggered.target), triggered.currency)}</strong>
          </span>
          <button type="button" onClick={() => setTriggered(null)} aria-label="Dismiss alert">×</button>
        </div>
      )}
    </div>
  );
}
