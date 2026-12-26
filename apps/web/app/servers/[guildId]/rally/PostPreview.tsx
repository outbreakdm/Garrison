"use client";

import type { ReactNode } from "react";
import { DiscordFrame } from "@/components/cards/CardPreview";

/**
 * A raid or a group as Garrison posts it (the bot's ops/card.ts and rally/card.ts): the title
 * with where it stands, a line about it, then each role with its open spots and its own button.
 */
export function PostPreview({
  channel,
  title,
  status,
  lead,
  note,
  slots,
  answers,
  actions,
}: {
  channel?: string | null;
  title: string;
  status: string;
  lead: ReactNode;
  note?: string | null;
  slots: { name: string; count: number; taken?: number; button?: string | null }[];
  /** Organized raids answer with these instead of a button per role. */
  answers?: string[];
  actions: { label: string; danger?: boolean }[];
}) {
  return (
    <DiscordFrame channel={channel}>
      <div className="dc-card">
        <div className="dc-post__head">
          <span className="dc-h dc-h3">{title}</span>
          <span className="dc-sub">{status}</span>
        </div>
        <div className="dc-sub">{lead}</div>
        {note ? <div className="dc-card__text">{note}</div> : null}
        <hr className="dc-card__rule" />
        {slots.map((s) => {
          const taken = s.taken ?? 0;
          const open = Math.max(0, s.count - taken);
          return (
            <div className="dc-slot" key={s.name}>
              <span>
                <strong>{s.name}</strong> {taken}/{s.count}
                <br />
                <span className="dc-slot__open">
                  {taken ? "@you" : ""}
                  {taken && open ? " · " : ""}
                  {open ? `${open} open` : ""}
                </span>
              </span>
              {s.button ? <span className="dc-btn dc-btn--blurple">{s.button}</span> : null}
            </div>
          );
        })}
        <div className="dc-buttons">
          {answers?.map((a, i) => (
            <span className={`dc-btn${i ? "" : " dc-btn--green"}`} key={a}>
              {a}
            </span>
          ))}
          {actions.map((a) => (
            <span className={`dc-btn${a.danger ? " dc-btn--red" : ""}`} key={a.label}>
              {a.label}
            </span>
          ))}
        </div>
      </div>
    </DiscordFrame>
  );
}
