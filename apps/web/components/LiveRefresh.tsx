"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/**
 * Keep a live list current (the ticket inbox): re-render every `every` ms while the tab is
 * shown, for up to `forMs`. Skipped while someone is typing, so a draft is never disturbed.
 */
export function LiveRefresh({
  every = 20_000,
  forMs = 30 * 60_000,
  only,
}: {
  every?: number;
  forMs?: number;
  /** A selector: refresh only while that element is shown (not inside a hidden tab). */
  only?: string;
}) {
  const router = useRouter();
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > forMs) {
        clearInterval(timer);
        return;
      }
      if (document.visibilityState !== "visible") return;
      if (only && document.querySelector(only)?.closest("[hidden]")) return;
      const el = document.activeElement;
      const typing =
        (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) && el.value !== "";
      if (!typing) router.refresh();
    }, every);
    return () => clearInterval(timer);
  }, [router, every, forMs, only]);
  return null;
}
