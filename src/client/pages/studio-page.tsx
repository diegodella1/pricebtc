import "../studio.css";
import { widgetExport, getWidgetDimensions, writeClipboard } from "../lib/widget-export.js";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import type {
  WidgetChartMode,
  WidgetConfig,
  WidgetFont,
  WidgetMode,
  WidgetModule,
  WidgetSkin,
  WidgetSurfaceMode,
  WidgetSymbolRange,
  WidgetTheme,
  WidgetUnit,
} from "../../shared/widget-config.js";
import {
  DEFAULT_EMBED_CONFIG,
  DEFAULT_OVERLAY_CONFIG,
  HISTORY_RANGES,
  layoutSupportsChart,
  parseWidgetConfig,
  WIDGET_CHART_MODES,
  WIDGET_FONTS,
  WIDGET_LAYOUT_META,
  WIDGET_LAYOUTS,
  WIDGET_MODULE_META,
  WIDGET_MODULES,
  WIDGET_SKINS,
  WIDGET_SURFACE_MODES,
  WIDGET_SYMBOL_RANGES,
  WIDGET_THEMES,
  WIDGET_UNITS,
} from "../../shared/widget-config.js";
import { Brand } from "../components/brand.js";
import { CurrencySelect } from "../components/currency-select.js";
import { TerminalOverlay } from "../components/terminal-overlay.js";
import { WidgetRenderer } from "../components/widget-renderer.js";
import { useCurrencies, useLivePrice, usePriceHistory } from "../hooks/use-market.js";
import { formatRelativeTime } from "../lib/format.js";

interface StudioState {
  activeTab: "preview" | "embed" | "obs" | "share";
  mode: WidgetMode;
  drafts: Record<WidgetMode, WidgetConfig>;
}

type CopyState = "iframe" | "obs-url" | "direct-url" | "markdown" | "error" | null;
type StageBackdrop = "checker" | "video" | "light";

interface StudioPresetPack {
  id: string;
  label: string;
  badge: string;
  mode: WidgetMode;
  backdrop: StageBackdrop;
  patch: Partial<WidgetConfig>;
}

const STUDIO_PRESET_PACKS: ReadonlyArray<StudioPresetPack> = [
  {
    id: "btc-corner",
    label: "Clean OBS Spot",
    badge: "Alpha BTC",
    mode: "overlay",
    backdrop: "checker",
    patch: { module: "btc-price", layout: "corner", background: "transparent", theme: "dark", showChart: true },
  },
  {
    id: "bloomberg-tape",
    label: "Broadcast Ribbon",
    badge: "1920×64",
    mode: "overlay",
    backdrop: "video",
    patch: { module: "ribbon", skin: "bloom", surfaceMode: "glass", opacity: 80, legibilityShadow: true, unit: "usd" },
  },
  {
    id: "trader-flow",
    label: "Whale Flow",
    badge: "L2 Book",
    mode: "overlay",
    backdrop: "video",
    patch: { module: "order-flow", skin: "dark", surfaceMode: "glass", opacity: 76, unit: "usd", showHeader: true, legibilityShadow: true },
  },
  {
    id: "web-card",
    label: "Website Embed Card",
    badge: "Iframe",
    mode: "embed",
    backdrop: "light",
    patch: { module: "btc-price", layout: "card", background: "solid", theme: "light", showChart: true },
  },
  {
    id: "digital-credit",
    label: "Digital Credit",
    badge: "DC · SATS",
    mode: "overlay",
    backdrop: "video",
    patch: { module: "digital-credit", skin: "bloom", surfaceMode: "glass", opacity: 75, unit: "usd", filter: "all", showHeader: true, legibilityShadow: true },
  },
  {
    id: "fx-matrix",
    label: "FX Cross Matrix",
    badge: "5×5 Glass",
    mode: "overlay",
    backdrop: "checker",
    patch: { module: "forex-matrix", skin: "dark", surfaceMode: "glass", opacity: 72, filter: "5x5", showHeader: true, legibilityShadow: true },
  },
  {
    id: "macro-fred",
    label: "US Macro FRED",
    badge: "ECST",
    mode: "overlay",
    backdrop: "video",
    patch: { module: "us-macro", skin: "desk", surfaceMode: "glass", opacity: 78, filter: "fred", showHeader: true, legibilityShadow: true },
  },
  {
    id: "pm-odds",
    label: "Polymarket",
    badge: "Live Odds",
    mode: "overlay",
    backdrop: "checker",
    patch: { module: "predictions", skin: "dark", surfaceMode: "glass", opacity: 72, filter: "all", showHeader: true, legibilityShadow: true },
  },
];

function getInitialStudioState(): StudioState {
  const params = new URLSearchParams(window.location.search);
  const mode: WidgetMode = params.get("mode") === "overlay" || params.has("module") ? (params.get("mode") === "embed" ? "embed" : "overlay") : "embed";
  const tabParam = params.get("tab");
  const activeTab: StudioState["activeTab"] =
    tabParam === "embed" ? "embed" :
    tabParam === "obs" ? "obs" :
    tabParam === "share" ? "share" : "preview";
  const parsed = parseWidgetConfig(params, mode);
  return {
    activeTab,
    mode,
    drafts: {
      embed: mode === "embed" ? parsed : { ...DEFAULT_EMBED_CONFIG, module: parsed.module },
      overlay: mode === "overlay" ? parsed : { ...DEFAULT_OVERLAY_CONFIG, module: parsed.module },
    },
  };
}

export function StudioPage() {
  const [studioState, setStudioState] = useState<StudioState>(getInitialStudioState);
  const [backdrop, setBackdrop] = useState<StageBackdrop>(() =>
    studioState.mode === "overlay" ? "checker" : "video",
  );
  const [copied, setCopied] = useState<CopyState>(null);
  const copyTimeoutRef = useRef<number | null>(null);
  const { activeTab, mode, drafts } = studioState;
  const config = drafts[mode];
  const isClassicBtc = config.module === "btc-price";
  const [symbolDraft, setSymbolDraft] = useState(config.symbol);
  useEffect(() => {
    setSymbolDraft(config.symbol);
  }, [config.symbol]);

  useEffect(() => {
    if (symbolDraft === config.symbol) return;
    const timer = window.setTimeout(() => {
      if (symbolDraft.trim()) updateConfig("symbol", symbolDraft.trim());
    }, 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbolDraft]);
  const moduleMeta = WIDGET_MODULE_META[config.module];
  const layoutMeta = WIDGET_LAYOUT_META[config.layout];
  const chartSupported = isClassicBtc && layoutSupportsChart(config.layout);
  const historyEnabled = isClassicBtc && config.showChart && chartSupported;
  const { currencies } = useCurrencies();
  const { price, connectionState } = useLivePrice(config.currency);
  const { points, loading: historyLoading, error: historyError } = usePriceHistory(
    config.currency,
    config.range,
    historyEnabled,
  );
  const live = connectionState === "live" && price?.status === "live";
  const status = live ? "Live" : price ? "Stale" : "Unavailable";
  const relativeTime = price ? formatRelativeTime(price.marketTimestamp) : null;

  const { query: rendererQuery, url: rendererUrl, code: iframeCode, markdown: markdownCode } = widgetExport(config, mode);
  const dimensions = getWidgetDimensions(config);
  const previewStyle: CSSProperties | undefined = isClassicBtc
    ? (mode === "embed" ? { aspectRatio: layoutMeta.aspectRatio } : undefined)
    : config.module === "ribbon"
      ? { width: "100%", height: "64px", maxWidth: "100%" }
      : { aspectRatio: moduleMeta.aspectRatio, width: "min(100%, 44rem)" };

  useEffect(() => {
    const params = new URLSearchParams([["mode", mode], ["tab", activeTab]]);
    for (const [key, value] of new URLSearchParams(rendererQuery)) params.set(key, value);
    window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
  }, [mode, activeTab, rendererQuery]);

  useEffect(() => () => {
    if (copyTimeoutRef.current !== null) window.clearTimeout(copyTimeoutRef.current);
  }, []);

  function updateConfig<K extends keyof WidgetConfig>(key: K, value: WidgetConfig[K]) {
    setStudioState((current) => ({
      ...current,
      drafts: {
        ...current.drafts,
        [current.mode]: { ...current.drafts[current.mode], [key]: value },
      },
    }));
  }

  function applyStudioPresetPack(pack: StudioPresetPack) {
    setStudioState((current) => {
      const base = pack.mode === "overlay" ? DEFAULT_OVERLAY_CONFIG : DEFAULT_EMBED_CONFIG;
      return {
        ...current,
        mode: pack.mode,
        drafts: {
          ...current.drafts,
          [pack.mode]: {
            ...base,
            ...pack.patch,
          },
        },
      };
    });
    setBackdrop(pack.backdrop);
  }

  function selectModule(mod: WidgetModule) {
    const defaultFilter = WIDGET_MODULE_META[mod].filters?.[0]?.id ?? "all";
    setStudioState((current) => {
      const curr = current.drafts[current.mode];
      return {
        ...current,
        drafts: {
          ...current.drafts,
          [current.mode]: {
            ...curr,
            module: mod,
            filter: defaultFilter,
          },
        },
      };
    });
  }

  function switchTab(tab: StudioState["activeTab"]) {
    setStudioState((current) => {
      const newMode: WidgetMode = tab === "obs" ? "overlay" : tab === "embed" ? "embed" : current.mode;
      return {
        ...current,
        activeTab: tab,
        mode: newMode,
      };
    });
  }

  function switchMode(newMode: WidgetMode) {
    setStudioState((current) => {
      const source = current.drafts[current.mode];
      const target = current.drafts[newMode];
      return {
        ...current,
        mode: newMode,
        drafts: {
          ...current.drafts,
          [newMode]: {
            ...target,
            module: source.module,
            symbol: source.symbol,
            filter: source.filter,
            unit: source.unit,
            skin: source.skin,
            background: newMode === "overlay" ? "transparent" : "solid",
            surfaceMode: newMode === "overlay" ? "glass" : "solid",
            opacity: newMode === "overlay" ? 72 : 100,
            legibilityShadow: newMode === "overlay",
          },
        },
      };
    });
    setBackdrop(newMode === "overlay" ? "checker" : "light");
  }

  async function copy(value: string, kind: Exclude<CopyState, "error" | null>) {
    if (copyTimeoutRef.current !== null) window.clearTimeout(copyTimeoutRef.current);
    try {
      await writeClipboard(value);
      setCopied(kind);
    } catch {
      setCopied("error");
    }
    copyTimeoutRef.current = window.setTimeout(() => {
      setCopied(null);
      copyTimeoutRef.current = null;
    }, 1_800);
  }

  function renderLayoutIcon(layout: string) {
    switch (layout) {
      case "price":
        return (
          <svg viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="2" y="8" width="36" height="8" rx="2" />
          </svg>
        );
      case "card":
        return (
          <svg viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="6" y="2" width="28" height="20" rx="2" />
            <path d="M10 16l5-6 4 3 6-8" />
          </svg>
        );
      case "ticker":
        return (
          <svg viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="1" y="9" width="38" height="6" rx="1" />
          </svg>
        );
      case "lower-third":
        return (
          <svg viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="2" y="14" width="36" height="8" rx="1" />
            <path d="M4 14v8" />
          </svg>
        );
      case "corner":
        return (
          <svg viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="22" y="2" width="16" height="10" rx="1" />
          </svg>
        );
      case "chart":
        return (
          <svg viewBox="0 0 40 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="4" y="2" width="32" height="20" rx="2" />
            <path d="M8 16l6-7 5 4 8-9" />
          </svg>
        );
      default:
        return null;
    }
  }

  return (
    <div className="studio-shell">
      <a className="skip-link" href="#studio-preview">Skip to live preview</a>
      <header className="studio-header">
        <Brand compact />
        <h1 className="studio-header__title" translate="no">Widget Studio</h1>
        <a href="/" aria-label="Exit Studio">← Back to price</a>
      </header>

      <nav className="studio-tabs" role="tablist" aria-label="Studio sections">
        <button id="studio-tab-preview" role="tab" aria-selected={activeTab === "preview"} aria-controls="tab-preview" type="button" onClick={() => switchTab("preview")}>
          Preview
        </button>
        <button id="studio-tab-embed" role="tab" aria-selected={activeTab === "embed"} aria-controls="tab-embed" type="button" onClick={() => switchTab("embed")}>
          Embed
        </button>
        <button id="studio-tab-obs" role="tab" aria-selected={activeTab === "obs"} aria-controls="tab-obs" type="button" onClick={() => switchTab("obs")}>
          OBS
        </button>
        <button id="studio-tab-share" role="tab" aria-selected={activeTab === "share"} aria-controls="tab-share" type="button" onClick={() => switchTab("share")}>
          Share
        </button>
      </nav>

      <main className="studio-layout" id="studio-main">
        <div
          id="tab-preview"
          role="tabpanel"
          aria-labelledby="studio-tab-preview"
          hidden={activeTab !== "preview"}
          className="studio-tab-panel"
        >
          <div className="studio-workspace">
            <section className="studio-stage" aria-labelledby="preview-title">
              <div className="stage-bar">
                <span className={live ? "stage-live" : "stage-stale"}>
                  {live && "● "}{status} · {moduleMeta.label}
                </span>
                <div className="stage-backdrops" role="group" aria-label="Preview stage backdrop">
                  {([
                    ["checker", "OBS Alpha"],
                    ["video", "Video Sim"],
                    ["light", "Light Web"],
                  ] as const).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={backdrop === key}
                      onClick={() => setBackdrop(key)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {relativeTime && (
                  <span className="stage-meta">
                    {dimensions.recommendedObs.width}×{dimensions.recommendedObs.height} OBS · {relativeTime}
                  </span>
                )}
              </div>
              <div
                className="preview-well"
                data-mode={mode}
                data-backdrop={backdrop}
                id="studio-preview"
              >
                <div
                  className={`preview-widget ${isClassicBtc ? `preview-widget--${config.layout}` : "preview-widget--panel"}`}
                  style={previewStyle}
                  data-layout={config.layout}
                  data-module={config.module}
                >
                  {isClassicBtc ? (
                    <WidgetRenderer
                      config={config}
                      mode={mode}
                      price={price}
                      history={points}
                      connectionState={connectionState}
                      historyLoading={historyLoading}
                      historyError={historyError}
                    />
                  ) : (
                    <TerminalOverlay config={config} mode={mode} price={price} />
                  )}
                </div>
              </div>
              <p className="preview-hint">
                {moduleMeta.description} · Recommended OBS Browser Source: <strong>{dimensions.recommendedObs.width} × {dimensions.recommendedObs.height}</strong>
              </p>
            </section>

            <aside className="studio-rail" aria-label="Configure widget">
              <div className="rail-section">
                <h2 className="rail-title">Quick-Start Presets</h2>
                <div className="studio-pack-grid" role="group" aria-label="Quick-start broadcast presets">
                  {STUDIO_PRESET_PACKS.map((pack) => (
                    <button
                      key={pack.id}
                      type="button"
                      className="studio-pack-btn"
                      onClick={() => applyStudioPresetPack(pack)}
                    >
                      <strong>{pack.label}</strong>
                      <span>{pack.badge}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rail-section">
                <h2 className="rail-title">Panel / Module ({WIDGET_MODULES.length})</h2>
                <div className="module-grid" role="group" aria-label="Select broadcast module">
                  {WIDGET_MODULES.map((mod) => {
                    const meta = WIDGET_MODULE_META[mod];
                    return (
                      <button
                        key={mod}
                        type="button"
                        aria-pressed={config.module === mod}
                        onClick={() => selectModule(mod)}
                        title={meta.description}
                      >
                        <span className="module-grid__code">{meta.code}</span>
                        <span className="module-grid__name">{meta.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rail-section">
                <label className="rail-field">
                  <span className="rail-label">Target</span>
                  <select
                    value={mode}
                    onChange={(e) => switchMode(e.target.value as WidgetMode)}
                  >
                    <option value="overlay">OBS overlay (transparent / glass)</option>
                    <option value="embed">Website embed (iframe)</option>
                  </select>
                </label>
              </div>

              {isClassicBtc ? (
                <>
                  <div className="rail-section">
                    <h2 className="rail-title">Layout</h2>
                    <div className="layout-grid">
                      {WIDGET_LAYOUTS.map((layout) => (
                        <button
                          key={layout}
                          aria-pressed={config.layout === layout}
                          type="button"
                          onClick={() => updateConfig("layout", layout)}
                          title={WIDGET_LAYOUT_META[layout].label}
                        >
                          {renderLayoutIcon(layout)}
                          <span>{WIDGET_LAYOUT_META[layout].label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="rail-section">
                    <CurrencySelect currencies={currencies} value={config.currency} onChange={(value) => updateConfig("currency", value)} id="studio-currency" label="Currency" compact />
                  </div>
                </>
              ) : (
                <>
                  {config.module === "symbol-chart" && (
                    <div className="rail-section rail-stack">
                      <label className="rail-field">
                        <span className="rail-label">Symbol ticker</span>
                        <input
                          type="text"
                          className="rail-input"
                          value={symbolDraft}
                          placeholder="NVDA, AAPL, GC=F, EURUSD=X…"
                          onChange={(e) => setSymbolDraft(e.target.value.toUpperCase())}
                          onBlur={() => {
                            if (symbolDraft.trim() && symbolDraft.trim() !== config.symbol) {
                              updateConfig("symbol", symbolDraft.trim());
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && symbolDraft.trim()) {
                              updateConfig("symbol", symbolDraft.trim());
                            }
                          }}
                        />
                      </label>
                      <div className="rail-field">
                        <span className="rail-label">Range &amp; Style</span>
                        <div className="rail-pills">
                          {WIDGET_SYMBOL_RANGES.map((r: WidgetSymbolRange) => (
                            <button key={r} type="button" aria-pressed={config.chartRange === r} onClick={() => updateConfig("chartRange", r)}>
                              {r.toUpperCase()}
                            </button>
                          ))}
                          {WIDGET_CHART_MODES.map((m: WidgetChartMode) => (
                            <button key={m} type="button" aria-pressed={config.chartMode === m} onClick={() => updateConfig("chartMode", m)}>
                              {m === "line" ? "Line" : "OHLC"}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {moduleMeta.filters && (
                    <div className="rail-section">
                      <span className="rail-label">Data view / Filter</span>
                      <div className="rail-pills">
                        {moduleMeta.filters.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            aria-pressed={config.filter === f.id}
                            onClick={() => updateConfig("filter", f.id)}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {moduleMeta.supportsUnit && (
                    <div className="rail-section">
                      <span className="rail-label">Denomination unit</span>
                      <div className="rail-pills" role="group" aria-label="Overlay denomination unit">
                        {WIDGET_UNITS.map((u: WidgetUnit) => (
                          <button key={u} type="button" aria-pressed={config.unit === u} onClick={() => updateConfig("unit", u)}>
                            {u.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              <details className="rail-advanced" open={!isClassicBtc}>
                <summary>Customize appearance</summary>
                <div className="rail-advanced__body">
                  {isClassicBtc ? (
                    <>
                      <div className="rail-field">
                        <span className="rail-label">Theme</span>
                        <div className="rail-pills" role="group" aria-label="Widget theme">
                          {WIDGET_THEMES.map((theme: WidgetTheme) => (
                            <button key={theme} type="button" aria-pressed={config.theme === theme} onClick={() => updateConfig("theme", theme)}>
                              {theme}
                            </button>
                          ))}
                        </div>
                      </div>

                      {config.theme === "custom" && (
                        <div className="rail-color-row">
                          <label className="rail-color-field">
                            <span>Accent</span>
                            <input type="color" value={`#${config.accent}`} onChange={(e) => updateConfig("accent", e.target.value.replace("#", "").toUpperCase())} />
                          </label>
                          <label className="rail-color-field">
                            <span>Text</span>
                            <input type="color" value={`#${config.text}`} onChange={(e) => updateConfig("text", e.target.value.replace("#", "").toUpperCase())} />
                          </label>
                          <label className="rail-color-field">
                            <span>Surface</span>
                            <input type="color" value={`#${config.surface}`} onChange={(e) => updateConfig("surface", e.target.value.replace("#", "").toUpperCase())} />
                          </label>
                        </div>
                      )}

                      <div className="rail-field">
                        <span className="rail-label">Typography</span>
                        <div className="rail-pills" role="group" aria-label="Widget font">
                          {WIDGET_FONTS.map((font: WidgetFont) => (
                            <button key={font} type="button" aria-pressed={config.font === font} onClick={() => updateConfig("font", font)}>
                              {font}
                            </button>
                          ))}
                        </div>
                      </div>

                      {chartSupported && (
                        <div className="rail-field">
                          <span className="rail-label">History range</span>
                          <div className="rail-pills" role="group" aria-label="Chart range">
                            {HISTORY_RANGES.map((r) => (
                              <button key={r} type="button" aria-pressed={config.range === r} onClick={() => updateConfig("range", r)}>
                                {r.toUpperCase()}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="rail-field">
                        <span className="rail-label">Screen Transparency</span>
                        <div className="rail-pills" role="group" aria-label="Overlay surface transparency">
                          {WIDGET_SURFACE_MODES.map((sm: WidgetSurfaceMode) => (
                            <button
                              key={sm}
                              type="button"
                              aria-pressed={config.surfaceMode === sm}
                              onClick={() => {
                                updateConfig("surfaceMode", sm);
                                updateConfig("background", sm === "solid" ? "solid" : "transparent");
                                if (sm === "glass" && config.opacity === 0) updateConfig("opacity", 72);
                                if (sm === "solid") updateConfig("opacity", 100);
                              }}
                            >
                              {sm === "transparent" ? "Alpha" : sm === "glass" ? "Glass Blur" : "Solid"}
                            </button>
                          ))}
                        </div>
                      </div>

                      <label className="rail-field">
                        <span className="rail-label">Surface Opacity · {config.opacity}%</span>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={config.opacity}
                          onChange={(e) => updateConfig("opacity", Number(e.target.value))}
                        />
                      </label>

                      <div className="rail-field">
                        <span className="rail-label">Skin</span>
                        <div className="rail-pills" role="group" aria-label="Overlay visual skin">
                          {WIDGET_SKINS.map((sk: WidgetSkin) => (
                            <button key={sk} type="button" aria-pressed={config.skin === sk} onClick={() => updateConfig("skin", sk)}>
                              {sk}
                            </button>
                          ))}
                        </div>
                      </div>

                      {!["ribbon", "symbol-chart", "derivatives", "onchain", "geopolitics"].includes(config.module) && (
                        <label className="rail-field">
                          <span className="rail-label">Items shown · {config.limit}</span>
                          <input
                            type="range"
                            min={3}
                            max={18}
                            step={1}
                            value={config.limit}
                            onChange={(e) => updateConfig("limit", Number(e.target.value))}
                          />
                        </label>
                      )}
                    </>
                  )}

                  <label className="rail-field">
                    <span className="rail-label">Scale · {config.scale}%</span>
                    <input
                      type="range"
                      min={75}
                      max={200}
                      step={5}
                      value={config.scale}
                      onChange={(e) => updateConfig("scale", Number(e.target.value))}
                    />
                  </label>

                  <div className="rail-toggles">
                    {isClassicBtc ? (
                      <>
                        <label className="rail-toggle">
                          <input type="checkbox" checked={config.showChange} onChange={(e) => updateConfig("showChange", e.target.checked)} />
                          <span>Show 24h change</span>
                        </label>
                        {chartSupported && (
                          <label className="rail-toggle">
                            <input type="checkbox" checked={config.showChart} onChange={(e) => updateConfig("showChart", e.target.checked)} />
                            <span>Show chart</span>
                          </label>
                        )}
                        {chartSupported && config.showChart && config.currency === "USD" && (
                          <label className="rail-toggle">
                            <input type="checkbox" checked={config.showVolume} onChange={(e) => updateConfig("showVolume", e.target.checked)} />
                            <span>Show volume</span>
                          </label>
                        )}
                      </>
                    ) : (
                      <>
                        {config.module !== "ribbon" && (
                          <label className="rail-toggle">
                            <input type="checkbox" checked={config.showHeader} onChange={(e) => updateConfig("showHeader", e.target.checked)} />
                            <span>Show module header</span>
                          </label>
                        )}
                        <label className="rail-toggle">
                          <input type="checkbox" checked={config.legibilityShadow} onChange={(e) => updateConfig("legibilityShadow", e.target.checked)} />
                          <span>Broadcast text shadow (clarity over video)</span>
                        </label>
                      </>
                    )}
                  </div>
                </div>
              </details>

              <div className="export-dock">
                <h2 className="rail-title">Export</h2>
                <div className="export-meta">
                  <span>{dimensions.recommendedObs.width} × {dimensions.recommendedObs.height}</span>
                  <span>{mode === "overlay" ? "Browser Source" : "Embed"}</span>
                </div>
                <div className="export-url">{rendererUrl}</div>
                <button type="button" className="btn-copy" onClick={() => void copy(rendererUrl, mode === "overlay" ? "obs-url" : "direct-url")}>
                  {copied === "direct-url" || copied === "obs-url" ? "COPIED ✓" : mode === "overlay" ? "Copy OBS URL" : "Copy embed URL"}
                </button>
                {mode === "embed" && (
                  <button type="button" className="btn-copy-secondary" onClick={() => void copy(iframeCode, "iframe")}>
                    {copied === "iframe" ? "IFRAME COPIED ✓" : "Copy iframe HTML"}
                  </button>
                )}
                <p className="export-hint">Free forever · Updates live via SSE · No account</p>
              </div>
            </aside>
          </div>
        </div>

        <div
          id="tab-embed"
          role="tabpanel"
          aria-labelledby="studio-tab-embed"
          hidden={activeTab !== "embed"}
          className="studio-tab-panel studio-export-panel"
        >
          <div className="export-content">
            <div className="export-header">
              <h2>Embed code · {moduleMeta.label}</h2>
              <span className="free-badge">Free · No account</span>
            </div>
            <p className="export-description">Paste this iframe code into your website to embed live PRICEB.TC market data.</p>
            <div className="export-field-full">
              <label htmlFor="embed-code">IFRAME CODE</label>
              <textarea id="embed-code" name="embed-code" autoComplete="off" spellCheck={false} readOnly value={iframeCode} rows={6} />
              <button type="button" className="studio-copy-primary" onClick={() => void copy(iframeCode, "iframe")}>{copied === "iframe" ? "COPIED ✓" : "COPY"}</button>
            </div>
            <div className="export-field-full">
              <label htmlFor="embed-direct-url">DIRECT URL</label>
              <input id="embed-direct-url" name="embed-direct-url" autoComplete="off" spellCheck={false} readOnly value={rendererUrl} />
              <button type="button" className="studio-copy-secondary" onClick={() => void copy(rendererUrl, "direct-url")}>{copied === "direct-url" ? "COPIED ✓" : "COPY URL"}</button>
            </div>
            {copied === "error" && <p className="copy-status is-error" role="status">COPY FAILED // SELECT FIELD & COPY MANUALLY</p>}
          </div>
        </div>

        <div
          id="tab-obs"
          role="tabpanel"
          aria-labelledby="studio-tab-obs"
          hidden={activeTab !== "obs"}
          className="studio-tab-panel studio-export-panel"
        >
          <div className="export-content">
            <div className="export-header">
              <h2>OBS Browser Source · {moduleMeta.label}</h2>
              <span className="free-badge">Free · No account</span>
            </div>
            <div className="obs-steps">
              <div className="obs-step">
                <span className="obs-step-number">1</span>
                <div className="obs-step-content">
                  <h3>Add Browser Source</h3>
                  <p>In OBS Studio, click the + icon in Sources and select <strong>Browser</strong>.</p>
                </div>
              </div>
              <div className="obs-step">
                <span className="obs-step-number">2</span>
                <div className="obs-step-content">
                  <h3>Paste URL below</h3>
                  <p>Copy the transparent Browser Source URL and paste it into the URL field in OBS.</p>
                </div>
              </div>
              <div className="obs-step">
                <span className="obs-step-number">3</span>
                <div className="obs-step-content">
                  <h3>Configure canvas</h3>
                  <p>Set Width to <strong>{dimensions.recommendedObs.width}</strong> and Height to <strong>{dimensions.recommendedObs.height}</strong>. Turn off "Shutdown source when not visible".</p>
                </div>
              </div>
            </div>
            <div className="export-field-full">
              <label htmlFor="obs-url">BROWSER SOURCE URL</label>
              <textarea id="obs-url" name="obs-url" autoComplete="off" spellCheck={false} readOnly value={rendererUrl} rows={4} />
              <button type="button" className="studio-copy-primary" onClick={() => void copy(rendererUrl, "obs-url")}>{copied === "obs-url" ? "COPIED ✓" : "COPY URL"}</button>
            </div>
            {copied === "error" && <p className="copy-status is-error" role="status">COPY FAILED // SELECT FIELD & COPY MANUALLY</p>}
          </div>
        </div>

        <div
          id="tab-share"
          role="tabpanel"
          aria-labelledby="studio-tab-share"
          hidden={activeTab !== "share"}
          className="studio-tab-panel studio-export-panel"
        >
          <div className="export-content">
            <div className="export-header">
              <h2>Share overlay · {moduleMeta.label}</h2>
              <span className="free-badge">Free · No account</span>
            </div>
            <p className="export-description">Share your customized PRICEB.TC panel or overlay using a direct link or markdown embed.</p>

            <div className="export-field-full">
              <label htmlFor="share-url">WIDGET URL</label>
              <input id="share-url" name="share-url" autoComplete="off" spellCheck={false} readOnly value={rendererUrl} />
              <button type="button" className="studio-copy-primary" onClick={() => void copy(rendererUrl, "direct-url")}>{copied === "direct-url" ? "COPIED ✓" : "COPY URL"}</button>
            </div>

            <div className="export-field-full">
              <label htmlFor="share-markdown">MARKDOWN EMBED</label>
              <textarea id="share-markdown" name="share-markdown" autoComplete="off" spellCheck={false} readOnly value={markdownCode} rows={2} />
              <button type="button" className="studio-copy-secondary" onClick={() => void copy(markdownCode, "markdown")}>{copied === "markdown" ? "COPIED ✓" : "COPY MARKDOWN"}</button>
            </div>

            <div className="share-dimensions">
              <h3>Recommended dimensions</h3>
              <div className="dimension-grid">
                <div className="dimension-item">
                  <span className="dimension-label">ASPECT RATIO</span>
                  <span className="dimension-value">{dimensions.aspectLabel}</span>
                </div>
                <div className="dimension-item">
                  <span className="dimension-label">OBS WIDTH</span>
                  <span className="dimension-value">{dimensions.recommendedObs.width}px</span>
                </div>
                <div className="dimension-item">
                  <span className="dimension-label">OBS HEIGHT</span>
                  <span className="dimension-value">{dimensions.recommendedObs.height}px</span>
                </div>
              </div>
            </div>

            {copied === "error" && <p className="copy-status is-error" role="status">COPY FAILED // SELECT FIELD & COPY MANUALLY</p>}
          </div>
        </div>
      </main>
    </div>
  );
}
