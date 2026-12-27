"use client";

import { createContext, type ReactNode, useContext, useState } from "react";

/**
 * The server list's search: one field that narrows every group on the page as you type.
 * The cards and rows stay server-rendered; each one only asks whether its name matches.
 */
const Query = createContext("");

export const matches = (name: string, q: string) =>
  name.toLowerCase().includes(q.trim().toLowerCase());

export function ServerFilter({
  names,
  head,
  children,
}: {
  /** Every server on the page, to say so when none match. */
  names: string[];
  head: ReactNode;
  children: ReactNode;
}) {
  const [q, setQ] = useState("");
  const none = q.trim() !== "" && !names.some((n) => matches(n, q));
  return (
    <Query.Provider value={q}>
      <div className="picker__head srv-head">
        {head}
        {/* A handful fits on one screen: nothing to search through. */}
        {names.length > 6 ? (
          <search className="srv-find">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path
                d="M7 2.5a4.5 4.5 0 1 1 0 9 4.5 4.5 0 0 1 0-9Zm3.4 7.9 3.1 3.1"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            <input
              className="g-input"
              type="search"
              aria-label="Find a server"
              placeholder="Find a server"
              maxLength={100}
              autoComplete="off"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setQ("");
              }}
            />
          </search>
        ) : null}
      </div>
      {children}
      <p className="srv-none" role="status">
        {none ? `No server here matches “${q.trim()}”.` : null}
      </p>
    </Query.Provider>
  );
}

/** A group of servers, gone while none of its names match. */
export function FilterGroup({ names, children }: { names: string[]; children: ReactNode }) {
  const q = useContext(Query);
  return names.length && !names.some((n) => matches(n, q)) ? null : children;
}

/** How many of a group are showing. */
export function FilterCount({ names }: { names: string[] }) {
  const q = useContext(Query);
  return <span className="count">{names.filter((n) => matches(n, q)).length}</span>;
}

export function FilterItem({
  name,
  className,
  children,
}: {
  name: string;
  className?: string;
  children: ReactNode;
}) {
  return matches(name, useContext(Query)) ? <li className={className}>{children}</li> : null;
}
