import {
  serializeWidgetConfig,
  WIDGET_LAYOUT_META,
  WIDGET_MODULE_META,
  type WidgetConfig,
  type WidgetMode,
} from "../../shared/widget-config.js";

export function widgetExport(config: WidgetConfig, mode: WidgetMode, origin = window.location.origin) {
  const params = serializeWidgetConfig(config);
  const isTransparent = config.module === "btc-price"
    ? mode === "overlay"
    : config.surfaceMode !== "solid";
  params.set("transparent", isTransparent ? "1" : "0");
  const query = params.toString();
  const url = `${origin}/${mode}?${query}`;
  const safeUrl = url.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  const dims = getWidgetDimensions(config);
  const label = config.module === "btc-price"
    ? `Live Bitcoin price — ${WIDGET_LAYOUT_META[config.layout].label}`
    : `PRICEB.TC — ${WIDGET_MODULE_META[config.module].label}`;
  const code = `<iframe src="${safeUrl}" title="${label}" loading="lazy" sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox" style="border:0;display:block;width:100%;max-width:100%;min-height:${dims.minHeight}px;aspect-ratio:${dims.aspectRatio}" data-pricebtc-module="${config.module}" data-pricebtc-layout="${config.layout}"></iframe>`;
  const markdown = `[${label}](${url})`;
  return { query, url, code, markdown };
}

export function getWidgetDimensions(config: WidgetConfig) {
  if (config.module !== "btc-price") {
    const meta = WIDGET_MODULE_META[config.module];
    return {
      minWidth: meta.minWidth,
      minHeight: meta.minHeight,
      aspectRatio: meta.aspectRatio,
      aspectLabel: meta.aspectLabel,
      recommendedObs: meta.recommendedObs,
    };
  }
  const meta = WIDGET_LAYOUT_META[config.layout];
  return {
    minWidth: meta.minWidth,
    minHeight: meta.minHeight,
    aspectRatio: meta.aspectRatio,
    aspectLabel: meta.aspectLabel,
    recommendedObs: { width: Math.max(meta.minWidth * 2, 640), height: Math.max(meta.minHeight * 2, 180) },
  };
}

export async function writeClipboard(value: string): Promise<void> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch {
      // Fall through for hosts without Clipboard API permission.
    }
  }

  const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const helper = document.createElement("textarea");
  helper.value = value;
  helper.setAttribute("readonly", "");
  helper.style.position = "fixed";
  helper.style.opacity = "0";
  document.body.append(helper);
  helper.select();
  const copied = document.execCommand("copy");
  helper.remove();
  previouslyFocused?.focus({ preventScroll: true });
  if (!copied) throw new Error("Clipboard access unavailable");
}
