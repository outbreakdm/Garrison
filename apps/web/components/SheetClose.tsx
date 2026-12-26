"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef } from "react";

/** The cross in a popup's corner. */
export function SheetClose({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className="edit-sheet__close"
      aria-label="Close"
      disabled={disabled}
      onClick={onClick}
    >
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
  );
}

/**
 * Opens a popup when the address asks for it (?edit=<openFor>): a link to one item, the search
 * palette, an empty list's button. Returns what to call on close, which drops `edit` from the
 * address, so a reload doesn't open it again and the same link works twice.
 */
export function useOpenFor(openFor: string | undefined, open: () => void) {
  const asked = useSearchParams().get("edit");
  const latest = useRef(open);
  latest.current = open;
  const wanted = openFor !== undefined && asked === openFor;
  useEffect(() => {
    if (!wanted) return;
    // After this render: opening may have to draw the fields first.
    const t = setTimeout(() => latest.current());
    return () => clearTimeout(t);
  }, [wanted]);
  return () => {
    if (!wanted) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("edit");
    url.hash = "";
    window.history.replaceState(null, "", url);
  };
}
