interface CurrencyChipsProps {
  value: string;
  onChange: (currency: string) => void;
  currencies: Array<{ code: string; name?: string; indicative?: boolean }>;
}

const FEATURED_CURRENCIES = ["USD", "ARS", "BRL", "MXN"] as const;

export function CurrencyChips({ value, onChange, currencies }: CurrencyChipsProps) {
  const displayCurrencies = FEATURED_CURRENCIES.filter((code) =>
    currencies.some((c) => c.code === code)
  );
  const extraCurrencies = currencies.filter(
    (c) => !(FEATURED_CURRENCIES as readonly string[]).includes(c.code)
  );
  const isExtraSelected = extraCurrencies.some((c) => c.code === value);

  return (
    <div className="currency-chips" role="radiogroup" aria-label="Select currency">
      {displayCurrencies.map((code) => {
        const isIndicative = currencies.find((c) => c.code === code)?.indicative;
        return (
          <button
            key={code}
            type="button"
            role="radio"
            aria-checked={value === code}
            className={`currency-chip${value === code ? " currency-chip--active" : ""}`}
            onClick={() => onChange(code)}
            title={isIndicative ? `${code} (indicative rate)` : code}
          >
            {code}
          </button>
        );
      })}
      {extraCurrencies.length > 0 && (
        <label className={`currency-chip currency-chip--select${isExtraSelected ? " currency-chip--active" : ""}`}>
          <span className="currency-chip__select-label" aria-hidden="true">
            {isExtraSelected ? `${value} ▾` : "More ▾"}
          </span>
          <select
            aria-label="Display currency"
            value={value}
            onChange={(event) => {
              if (event.target.value) onChange(event.target.value);
            }}
          >
            {currencies.map((currency) => (
              <option key={currency.code} value={currency.code}>
                {currency.code}{currency.name ? ` — ${currency.name}` : ""}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
