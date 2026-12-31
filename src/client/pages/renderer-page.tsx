import { useEffect, useMemo } from "react";

import type { WidgetMode } from "../../shared/widget-config.js";
import { layoutSupportsChart, parseWidgetConfig, WIDGET_MODULE_META } from "../../shared/widget-config.js";
import { TerminalOverlay } from "../components/terminal-overlay.js";
import { WidgetRenderer } from "../components/widget-renderer.js";
import { useLivePrice, usePriceHistory } from "../hooks/use-market.js";

interface RendererPageProps {
  mode: WidgetMode;
}

export function RendererPage({ mode }: RendererPageProps) {
  const config = useMemo(() => parseWidgetConfig(new URLSearchParams(window.location.search), mode), [mode]);
  const isClassicBtc = config.module === "btc-price";
  const needsLiveBtc = isClassicBtc || config.module === "ribbon" || config.unit !== "usd";
  const { price, connectionState } = useLivePrice(config.currency, needsLiveBtc);
  const historyEnabled = isClassicBtc && config.showChart && layoutSupportsChart(config.layout);
  const { points, loading: historyLoading, error: historyError } = usePriceHistory(
    config.currency,
    config.range,
    historyEnabled,
  );
  const isTransparentDoc = isClassicBtc
    ? config.background === "transparent"
    : config.surfaceMode !== "solid";

  useEffect(() => {
    document.documentElement.classList.add("renderer-document");
    document.body.dataset.rendererBackground = isTransparentDoc ? "transparent" : "solid";
    document.title = isClassicBtc
      ? `BTC / ${config.currency} — PRICEB.TC`
      : `${WIDGET_MODULE_META[config.module].label} — PRICEB.TC`;
    return () => {
      document.documentElement.classList.remove("renderer-document");
      delete document.body.dataset.rendererBackground;
    };
  }, [config.currency, config.module, isClassicBtc, isTransparentDoc]);

  return (
    <main className="renderer-page">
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
    </main>
  );
}
