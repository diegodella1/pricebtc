import { useCallback, useEffect, useState } from "react";
import { IS_STATIC_BUILD } from "../lib/api.js";
import type {
  TerminalChartRange,
  TerminalFlowSnapshot,
  TerminalSnapshot,
  TerminalSymbolChart,
} from "../../shared/terminal-contracts.js";

export function useTerminalData(enabled = true) {
  const [data, setData] = useState<TerminalSnapshot | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    if (IS_STATIC_BUILD) {
      setLoading(false);
      return;
    }
    try {
      const response = await fetch("/api/terminal", { signal });
      if (!response.ok) throw new Error(`Terminal data unavailable (${response.status})`);
      const next = (await response.json()) as TerminalSnapshot;
      setData(next);
      setError(null);
    } catch (err) {
      if (signal?.aborted) return;
      setError(err instanceof Error ? err.message : "Terminal feed unavailable");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void refresh(controller.signal);
    const timer = window.setInterval(() => void refresh(controller.signal), 45_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [enabled, refresh]);

  return { data, loading, error, refresh };
}

export function useTerminalFlow(enabled = true) {
  const [flow, setFlow] = useState<TerminalFlowSnapshot | null>(null);
  const [loading, setLoading] = useState(enabled);

  useEffect(() => {
    if (!enabled || IS_STATIC_BUILD) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    const load = async () => {
      try {
        const res = await fetch("/api/terminal/flow", { signal: controller.signal });
        if (!res.ok) return;
        const json = (await res.json()) as TerminalFlowSnapshot;
        if (!controller.signal.aborted) setFlow(json);
      } catch {
        /* Keep last valid flow snapshot */
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 4_000);
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [enabled]);

  return { flow, loading };
}

export function useSymbolChart(symbol: string, range: TerminalChartRange, enabled = true) {
  const [chart, setChart] = useState<TerminalSymbolChart | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !symbol || IS_STATIC_BUILD) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    const load = async () => {
      try {
        const res = await fetch(
          `/api/terminal/chart?symbol=${encodeURIComponent(symbol)}&range=${encodeURIComponent(range)}`,
          { signal: controller.signal },
        );
        if (!res.ok) throw new Error(`No chart for ${symbol}`);
        const json = (await res.json()) as TerminalSymbolChart;
        if (!controller.signal.aborted) {
          setChart(json);
          setError(null);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Chart unavailable");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [enabled, range, symbol]);

  return { chart, loading, error };
}
