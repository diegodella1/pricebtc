import { useMemo, useState } from "react";

interface BtcConverterProps {
  price: number | null;
  currency: string;
}

type EditedField = "btc" | "sats" | "fiat";

function formatNumberInput(value: number, maxDecimals: number): string {
  if (!Number.isFinite(value)) return "";
  return Number(value.toFixed(maxDecimals)).toString();
}

export function BtcConverter({ price, currency }: BtcConverterProps) {
  const [edited, setEdited] = useState<EditedField>("btc");
  const [rawValue, setRawValue] = useState("1");
  const [copied, setCopied] = useState(false);

  const computed = useMemo(() => {
    const parsed = Number(rawValue.replaceAll(",", ""));
    if (!price || price <= 0 || !Number.isFinite(parsed) || parsed < 0) {
      return {
        btc: edited === "btc" ? rawValue : "",
        sats: edited === "sats" ? rawValue : "",
        fiat: edited === "fiat" ? rawValue : "",
      };
    }

    let btcAmount = parsed;
    if (edited === "sats") btcAmount = parsed / 100_000_000;
    else if (edited === "fiat") btcAmount = parsed / price;

    const satsAmount = Math.round(btcAmount * 100_000_000);
    const fiatAmount = btcAmount * price;

    return {
      btc: edited === "btc" ? rawValue : formatNumberInput(btcAmount, 8),
      sats: edited === "sats" ? rawValue : String(satsAmount),
      fiat: edited === "fiat" ? rawValue : formatNumberInput(fiatAmount, fiatAmount >= 100 ? 2 : 4),
    };
  }, [edited, price, rawValue]);

  const handlePreset = (field: EditedField, value: string) => {
    setEdited(field);
    setRawValue(value);
  };

  const handleCopy = async () => {
    if (!computed.btc || !computed.fiat) return;
    const summary = `${computed.btc} BTC (${Number(computed.sats || 0).toLocaleString("en-US")} sats) = ${Number(computed.fiat).toLocaleString("en-US", { maximumFractionDigits: 2 })} ${currency}`;
    try {
      await navigator.clipboard.writeText(summary);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* Clipboard optional */
    }
  };

  return (
    <section className="btc-converter" aria-label="Bitcoin converter">
      <div className="btc-converter__head">
        <span className="btc-converter__title">Quick converter</span>
        <div className="btc-converter__presets" role="group" aria-label="Preset amounts">
          <button type="button" onClick={() => handlePreset("btc", "0.01")}>0.01 BTC</button>
          <button type="button" onClick={() => handlePreset("btc", "0.1")}>0.1 BTC</button>
          <button type="button" onClick={() => handlePreset("btc", "1")}>1 BTC</button>
          <button type="button" onClick={() => handlePreset("sats", "100000")}>100k sats</button>
        </div>
        <button
          type="button"
          className="btc-converter__copy"
          onClick={() => void handleCopy()}
          disabled={!price}
        >
          {copied ? "Copied ✓" : "Copy"}
        </button>
      </div>
      <div className="btc-converter__grid">
        <label className="btc-converter__field">
          <span>BTC</span>
          <input
            type="text"
            inputMode="decimal"
            aria-label="Amount in BTC"
            value={computed.btc}
            placeholder="0.00"
            onChange={(e) => {
              setEdited("btc");
              setRawValue(e.target.value.replace(/[^0-9.,]/g, ""));
            }}
          />
        </label>
        <label className="btc-converter__field">
          <span>SATS</span>
          <input
            type="text"
            inputMode="numeric"
            aria-label="Amount in satoshis"
            value={computed.sats}
            placeholder="0"
            onChange={(e) => {
              setEdited("sats");
              setRawValue(e.target.value.replace(/[^0-9]/g, ""));
            }}
          />
        </label>
        <label className="btc-converter__field">
          <span>{currency}</span>
          <input
            type="text"
            inputMode="decimal"
            aria-label={`Amount in ${currency}`}
            value={computed.fiat}
            placeholder="0.00"
            onChange={(e) => {
              setEdited("fiat");
              setRawValue(e.target.value.replace(/[^0-9.,]/g, ""));
            }}
          />
        </label>
      </div>
    </section>
  );
}
