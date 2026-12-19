"use client";
import { useEffect, useState } from "react";
import { CONNECTION_MS, type ShoppingCatalog } from "@/lib/live/catalog";
export function useCatalog() {
  const [data, setData] = useState<ShoppingCatalog | null>(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(0);
  const [received, setReceived] = useState(0);
  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    const controller = new AbortController();
    async function refresh() {
      if (inFlight || disposed) return;
      inFlight = true;
      try {
        const response = await fetch("/api/live/catalog", { cache: "no-store", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]) });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error);
        if (!disposed) { setData(body); setError(""); setReceived(Date.now()); }
      } catch { if (!disposed) setError("Source disconnected. Prices may be stale; comparison and confirmation are paused."); }
      finally { inFlight = false; }
    }
    void refresh();
    const poll = setInterval(refresh, 5000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    return () => { disposed = true; controller.abort(); clearInterval(poll); clearInterval(clock); window.removeEventListener("focus", refresh); window.removeEventListener("online", refresh); };
  }, []);
  return { data, error, now, connected: !!data && !error && now - received <= CONNECTION_MS };
}
