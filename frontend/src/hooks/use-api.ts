"use client";

import * as React from "react";

const REFRESH_EVENT = "neuraflow:refresh";

/** Ask every mounted data hook to refetch (after a mutation). */
export function emitRefresh() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(REFRESH_EVENT));
}

export function useApi<T>(fetcher: () => Promise<T>, deps: React.DependencyList = [], intervalMs = 0) {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState<Error | null>(null);
  const [loading, setLoading] = React.useState(true);
  const fetcherRef = React.useRef(fetcher);
  fetcherRef.current = fetcher;
  const reqId = React.useRef(0);

  const load = React.useCallback(async (silent = false) => {
    const id = ++reqId.current;
    if (!silent) setLoading(true);
    try {
      const res = await fetcherRef.current();
      if (id === reqId.current) {
        setData(res);
        setError(null);
      }
    } catch (e) {
      if (id === reqId.current) setError(e instanceof Error ? e : new Error(String(e)));
    } finally {
      if (id === reqId.current) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  React.useEffect(() => {
    const onRefresh = () => load(true);
    window.addEventListener(REFRESH_EVENT, onRefresh);
    let timer: ReturnType<typeof setInterval> | undefined;
    if (intervalMs > 0) {
      timer = setInterval(() => {
        if (document.visibilityState === "visible") load(true);
      }, intervalMs);
    }
    return () => {
      window.removeEventListener(REFRESH_EVENT, onRefresh);
      if (timer) clearInterval(timer);
    };
  }, [load, intervalMs]);

  return { data, error, loading, refresh: load, setData };
}
