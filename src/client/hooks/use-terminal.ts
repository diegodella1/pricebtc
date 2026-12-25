import { useCallback, useEffect, useState } from "react";
import { IS_STATIC_BUILD } from "../lib/api.js";
import type { TerminalFlowSnapshot, TerminalSnapshot } from "../../shared/terminal-contracts.js";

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
