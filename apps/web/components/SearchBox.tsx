"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import type { SearchGroup } from "@/lib/search";

/**
 * The top bar's search: a field-shaped link that opens a palette over the page (Ctrl K, or ⌘K
 * on a Mac). It opens on things to do and every page; typing finds settings, members and cases.
 * Arrow keys move, Enter opens, Esc closes. Without JavaScript the link is the search page,
 * which shows the same results. On phones it's an icon.
 */
export function SearchBox({ guildId }: { guildId: string }) {
  const base = `/servers/${guildId}/search`;
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pathname = usePathname();
  const [q, setQ] = useState("");
  const [shown, setShown] = useState(false);
  const [groups, setGroups] = useState<SearchGroup[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [at, setAt] = useState(0);
  // The hint names the shortcut for this keyboard: Ctrl K, or ⌘K on a Mac.
  const [hint, setHint] = useState("Ctrl K");
  useEffect(() => {
    if (/Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)) setHint("⌘K");
  }, []);

  const open = () => {
    const el = dialog.current;
    if (!el) return;
    if (!el.open) {
      // Another popup is already asking for something: leave it be.
      if (document.querySelector("dialog[open]")) return;
      el.showModal();
      setShown(true);
    }
    input.current?.focus();
    input.current?.select();
  };
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        latest.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: close on every page change
  useEffect(() => dialog.current?.close(), [pathname]);

  // What matches, a moment after the typing stops; a newer question drops the older answer.
  useEffect(() => {
    if (!shown) return;
    const stop = new AbortController();
    const wait = setTimeout(
      async () => {
        try {
          const r = await fetch(`${base}/find?q=${encodeURIComponent(q.trim())}`, {
            signal: stop.signal,
          });
          if (!r.ok) throw new Error(String(r.status));
          const found = (await r.json()) as { groups: SearchGroup[] };
          setGroups(found.groups);
          setFailed(false);
          setAt(0);
        } catch {
          if (!stop.signal.aborted) setFailed(true);
        }
      },
      q.trim() ? 140 : 0,
    );
    return () => {
      clearTimeout(wait);
      stop.abort();
    };
  }, [q, shown, base]);

  const hits = (groups ?? []).flatMap((g) => g.hits);
  const option = (i: number) => list.current?.querySelector<HTMLAnchorElement>(`#find-${i}`);
  const move = (to: number) => {
    if (!hits.length) return;
    const next = (to + hits.length) % hits.length;
    setAt(next);
    option(next)?.scrollIntoView({ block: "nearest" });
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowDown") move(at + 1);
    else if (e.key === "ArrowUp") move(at - 1);
    else if (e.key === "Enter") option(at)?.click();
    else return;
    e.preventDefault();
  };

  let i = -1;
  return (
    <search className="searchbox">
      <a
        className="searchbox__open"
        href={base}
        aria-haspopup="dialog"
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey) return;
          e.preventDefault();
          open();
        }}
      >
        <SearchIcon />
        <span className="searchbox__word">Search or do something</span>
        <span className="searchbox__hint" aria-hidden="true">
          {hint}
        </span>
      </a>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Esc closes it */}
      <dialog
        ref={dialog}
        className="palette"
        aria-label="Search"
        onClose={() => {
          setShown(false);
          setQ("");
        }}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current?.close();
        }}
      >
        <div className="palette__box">
          <div className="palette__head">
            <SearchIcon />
            <input
              ref={input}
              className="palette__input"
              type="text"
              role="combobox"
              aria-expanded={hits.length > 0}
              aria-controls="find-list"
              aria-activedescendant={hits.length ? `find-${at}` : undefined}
              aria-autocomplete="list"
              aria-label="Search settings, pages, members and cases"
              placeholder="A page, a setting, a member…"
              maxLength={64}
              autoComplete="off"
              spellCheck={false}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onKeyDown}
            />
            <button
              type="button"
              className="g-btn g-btn--ghost g-btn--sm"
              onClick={() => dialog.current?.close()}
            >
              Close
            </button>
          </div>
          <div
            className="palette__list"
            id="find-list"
            ref={list}
            role="listbox"
            aria-label="Results"
          >
            {(groups ?? []).map((g) => (
              // biome-ignore lint/a11y/useSemanticElements: a listbox groups its options with this role
              <div key={g.name} role="group" aria-label={g.name}>
                <p className="palette__group" aria-hidden="true">
                  {g.name}
                </p>
                {g.hits.map((h) => {
                  i += 1;
                  const mine = i;
                  return (
                    <Link
                      key={`${h.href}-${h.title}`}
                      id={`find-${mine}`}
                      className="palette__hit"
                      role="option"
                      aria-selected={mine === at}
                      tabIndex={-1}
                      href={h.href}
                      prefetch={false}
                      transitionTypes={["nav"]}
                      onPointerMove={() => setAt(mine)}
                      onClick={() => dialog.current?.close()}
                    >
                      <span className="palette__title">{h.title}</span>
                      {h.detail === "Page" ? null : (
                        <span className="palette__detail">{h.detail}</span>
                      )}
                    </Link>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="palette__none" role="status">
            {failed
              ? "Search didn't answer. Check your connection and try again."
              : groups && !hits.length
                ? "Nothing matches. Try a shorter word or a case number like #12."
                : ""}
          </p>
          <div className="palette__foot" aria-hidden="true">
            <span>
              <kbd>↑</kbd> <kbd>↓</kbd> move
            </span>
            <span>
              <kbd>Enter</kbd> open
            </span>
            <span>
              <kbd>Esc</kbd> close
            </span>
          </div>
        </div>
      </dialog>
    </search>
  );
}

function SearchIcon() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.6" />
      <path d="m10.5 10.5 3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
