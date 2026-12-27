"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";

/**
 * The AI assistant's two halves: the conversation, and the Your server panel beside it. The
 * panel opens by itself while there's a draft to look at, and the Your server button opens or
 * closes it for good. Where there's no room beside the chat it's a sheet over the page that only
 * opens when asked for (or when a link points into it, which works before scripts load).
 */

/** The panel sits beside the chat from this width (console.css, .aib__work). */
const BESIDE = "(min-width: 1000px)";

const Panel = createContext<{ open: boolean | null; set: (open: boolean) => void }>({
  open: null,
  set: () => {},
});

/** Whether the panel is showing right now, by its choice, its default and the width. */
const showing = (root: HTMLElement | null) => {
  const el = root?.querySelector<HTMLElement>("#qm-plan");
  return Boolean(el && getComputedStyle(el).visibility !== "hidden");
};

export function BuilderShell({ auto, children }: { auto: boolean; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<boolean | null>(null);
  // A new draft (or the end of one) goes back to the default.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the default changes
  useEffect(() => setOpen((v) => (window.matchMedia(BESIDE).matches ? null : v)), [auto]);

  const set = useCallback((next: boolean) => {
    // A link into the panel keeps a sheet open by itself: leave it first.
    if (!next && /^#qm-(plan|d-)/.test(window.location.hash)) window.location.hash = "describe";
    setOpen(next);
  }, []);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      // "Channels 8 new" on a draft's card: that tab of the panel.
      const to = t?.closest<HTMLElement>("[data-panel-tab]");
      if (to && el.contains(to)) {
        const radio = el.querySelector<HTMLInputElement>(
          `input[name="qm-tab"][value="${to.dataset.panelTab}"]`,
        );
        if (radio) radio.checked = true;
        setOpen(true);
      }
      // A menu closes when you click away from it.
      for (const d of el.querySelectorAll<HTMLDetailsElement>("details[data-menu][open]"))
        if (!t || !d.contains(t)) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const menu = el.querySelector<HTMLDetailsElement>("details[data-menu][open]");
      if (menu) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      } else if (!window.matchMedia(BESIDE).matches && showing(el)) set(false);
    };
    document.addEventListener("click", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("click", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [set]);

  return (
    <Panel.Provider value={{ open, set }}>
      <div
        className="aib"
        ref={root}
        data-panel={open === null ? (auto ? "auto" : "closed") : open ? "open" : "closed"}
      >
        {children}
      </div>
    </Panel.Provider>
  );
}

/** The Your server button in the bar: what's in it, and a way to open and close the panel. */
export function PanelButton({ children }: { children: ReactNode }) {
  const { set } = useContext(Panel);
  return (
    <button
      type="button"
      className="aib-server"
      aria-controls="qm-plan"
      onClick={(e) => set(!showing(e.currentTarget.closest<HTMLElement>(".aib")))}
    >
      {children}
    </button>
  );
}

export function PanelClose() {
  const { set } = useContext(Panel);
  return (
    <button
      type="button"
      className="aib-icon"
      aria-label="Close Your server"
      onClick={() => set(false)}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" stroke="currentColor" aria-hidden="true">
        <path d="m4 4 8 8M12 4l-8 8" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    </button>
  );
}
