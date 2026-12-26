"use client";

import {
  BOOST_MULTIPLIERS,
  type Language,
  MESSAGE_XP,
  type RankBoost,
  say,
} from "@garrison/db/cards";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { DiscordFrame } from "@/components/cards/CardPreview";
import { DiscordMarkdown } from "@/components/cards/markdown";
import { Segmented } from "@/components/choices";
import { boostLabel, messagesLine } from "./labels";

/** Leveling's popups: the fields of each, with the level-up message drawn beside them. */

type Announce = "same_channel" | "channel" | "off";
interface Named {
  id: string;
  name: string;
}

/** Any member's ID: the preview draws every mention of a person as @member. */
const SOMEONE = "<@100000000000000000>";

function LevelUpPreview({
  lang,
  announce,
  channel,
  level,
  role,
}: {
  lang: Language;
  announce: Announce;
  channel: string | null;
  level: number;
  role?: Named | null;
}) {
  const names = {
    roles: new Map(role ? [[role.id, role.name]] : []),
    channels: new Map<string, string>(),
  };
  return (
    <div className="preview-pane">
      <div className="preview-pane__head">
        <span className="g-label">What members see</span>
      </div>
      {announce === "off" ? (
        <p className="sheet-note">
          No message. Members still level up{role ? " and get the role" : ""}, and /rank shows their
          level.
        </p>
      ) : (
        <DiscordFrame channel={announce === "channel" ? channel : "wherever-they-leveled-up"}>
          <div className="dc__content">
            <DiscordMarkdown
              text={
                role
                  ? say(lang, "levelUpRoles", { user: SOMEONE, level, roles: `<@&${role.id}>` })
                  : say(lang, "levelUp", { user: SOMEONE, level })
              }
              names={names}
            />
          </div>
        </DiscordFrame>
      )}
      {announce === "off" ? null : (
        <p className="g-help">It names the member without notifying them.</p>
      )}
    </div>
  );
}

export function LevelUpFields({
  announce: saved,
  channelId,
  channels,
  lang,
}: {
  announce: Announce;
  channelId: string | null;
  channels: Named[];
  lang: Language;
}) {
  const [announce, setAnnounce] = useState(saved);
  const [channel, setChannel] = useState(channelId ?? "");
  const known = channels.find((c) => c.id === channel);
  return (
    <div className="sheet-split">
      {/* The radios are plain fields; the preview listens to them from here. */}
      <div
        className="sheet-fields"
        onChange={(e) => {
          const t = e.target;
          if (t instanceof HTMLInputElement && t.name === "announce")
            setAnnounce(t.value as Announce);
        }}
      >
        <Segmented
          name="announce"
          label="Where it's posted"
          value={saved}
          options={[
            { value: "same_channel", label: "Same channel", recommended: true },
            { value: "channel", label: "One channel" },
            { value: "off", label: "Off" },
          ]}
        />
        {announce === "channel" ? (
          <label className="g-field" htmlFor="announceChannelId">
            <span>Channel</span>
            <select
              className="g-input"
              id="announceChannelId"
              name="announceChannelId"
              value={channel}
              required
              onChange={(e) => setChannel(e.target.value)}
            >
              <option value="">Pick a channel</option>
              {channel && !known ? <option value={channel}>Deleted channel</option> : null}
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="g-help">
            {announce === "off"
              ? "Nothing is posted when someone levels up."
              : "In the channel they were chatting in, or their voice channel's chat."}
          </p>
        )}
      </div>
      <LevelUpPreview lang={lang} announce={announce} channel={known?.name ?? null} level={12} />
    </div>
  );
}

/** Rows of a list that's edited and saved as one: add, change, remove, up to `max`. */
function useRows<T extends object>(saved: T[], blank: T, max: number) {
  const next = useRef(saved.length + 1);
  const [rows, setRows] = useState(() =>
    (saved.length ? saved : [blank]).map((r, i) => ({ ...r, key: i })),
  );
  const list = useRef<HTMLDivElement>(null);
  const focusLast = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when a row is added
  useEffect(() => {
    if (!focusLast.current) return;
    focusLast.current = false;
    list.current?.querySelector<HTMLElement>(":scope > :last-child :is(input, select)")?.focus();
  }, [rows.length]);
  return {
    rows,
    list,
    set: (key: number, patch: Partial<T>) =>
      setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r))),
    remove: (key: number) => setRows((all) => all.filter((r) => r.key !== key)),
    add:
      rows.length < max
        ? () => {
            focusLast.current = true;
            const key = next.current++;
            setRows((all) => [...all, { ...blank, key }]);
          }
        : null,
  };
}

function RemoveRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="sheet-remove"
      aria-label={label}
      title="Remove"
      onClick={onClick}
    >
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
  );
}

function AddButton({
  label,
  add,
  full,
}: {
  label: string;
  add: (() => void) | null;
  full: string;
}) {
  return add ? (
    <button type="button" className="g-btn g-btn--ghost g-btn--sm add-row" onClick={add}>
      <span aria-hidden="true">+</span> {label}
    </button>
  ) : (
    <p className="g-help">{full}</p>
  );
}

export function RewardFields({
  saved,
  roles,
  roleNames,
  max,
  announce,
  channel,
  lang,
}: {
  saved: { level: number; roleId: string }[];
  /** Roles that can be a reward. */
  roles: Named[];
  /** Every role's name, for one that's saved but can't be picked anymore. */
  roleNames: Record<string, string>;
  max: number;
  announce: Announce;
  channel: string | null;
  lang: Language;
}) {
  const { rows, list, set, remove, add } = useRows(
    saved.map((r) => ({ level: String(r.level), roleId: r.roleId })),
    { level: "", roleId: "" },
    max,
  );
  // The preview follows the row being edited, else the first complete one.
  const [at, setAt] = useState<number | null>(null);
  const complete = (r: (typeof rows)[number]) => Number(r.level) >= 1 && r.roleId !== "";
  const shown = rows.find((r) => r.key === at && complete(r)) ?? rows.find(complete);
  return (
    <div className="sheet-split">
      <div className="sheet-fields">
        <div className="sheet-rows" ref={list}>
          {rows.map((r, i) => {
            const level = Number(r.level);
            const valid = Number.isInteger(level) && level >= 1 && level <= 500;
            return (
              <div className="sheet-row" key={r.key}>
                <div className="sheet-row__fields sheet-row__fields--reward">
                  <input
                    className="g-input"
                    name={`reward${i}_level`}
                    type="number"
                    min={1}
                    max={500}
                    placeholder="Level"
                    aria-label={`Reward ${i + 1} level`}
                    required={r.roleId !== ""}
                    value={r.level}
                    onFocus={() => setAt(r.key)}
                    onChange={(e) => set(r.key, { level: e.target.value })}
                  />
                  <select
                    className="g-input"
                    name={`reward${i}_role`}
                    aria-label={`Reward ${i + 1} role`}
                    required={r.level !== ""}
                    value={r.roleId}
                    onFocus={() => setAt(r.key)}
                    onChange={(e) => set(r.key, { roleId: e.target.value })}
                  >
                    <option value="">Pick a role</option>
                    {r.roleId && !roles.some((g) => g.id === r.roleId) ? (
                      <option value={r.roleId}>@{roleNames[r.roleId] ?? "deleted role"}</option>
                    ) : null}
                    {roles.map((g) => (
                      <option key={g.id} value={g.id}>
                        @{g.name}
                      </option>
                    ))}
                  </select>
                  <RemoveRow label={`Remove reward ${i + 1}`} onClick={() => remove(r.key)} />
                </div>
                <span className="g-help">
                  {valid ? messagesLine(level) : "The level a member has to reach, 1 to 500."}
                </span>
              </div>
            );
          })}
        </div>
        <AddButton label="Add a reward" add={add} full={`That's all ${max} rewards.`} />
      </div>
      <LevelUpPreview
        lang={lang}
        announce={announce}
        channel={channel}
        level={shown ? Number(shown.level) : 5}
        role={
          shown
            ? {
                id: shown.roleId,
                name:
                  roles.find((g) => g.id === shown.roleId)?.name ??
                  roleNames[shown.roleId] ??
                  "deleted role",
              }
            : null
        }
      />
    </div>
  );
}

const MESSAGE_AVERAGE = (MESSAGE_XP.min + MESSAGE_XP.max) / 2;

export function BoostFields({
  saved,
  places,
  placeNames,
  max,
  canEdit,
  note,
}: {
  saved: RankBoost[];
  places: { label: string; options: { value: string; label: string }[] }[];
  /** "role:<id>" or "channel:<id>" to its name, for a saved one that isn't offered. */
  placeNames: Record<string, string>;
  max: number;
  /** Pro. On Free, saved boosts can only be removed. */
  canEdit: boolean;
  note?: ReactNode;
}) {
  const { rows, list, set, remove, add } = useRows(
    saved.map((b) => ({ target: `${b.kind}:${b.id}`, multiplier: b.multiplier as number })),
    { target: "", multiplier: 2 },
    max,
  );
  const offered = new Set(places.flatMap((p) => p.options.map((o) => o.value)));
  return (
    <div className="sheet-fields">
      {note}
      {rows.length ? null : <p className="sheet-note">No boosts: everyone earns the same.</p>}
      <div className="sheet-rows" ref={list}>
        {rows.map((r, i) => (
          <div className="sheet-row" key={r.key}>
            <div className="sheet-row__fields sheet-row__fields--boost">
              <select
                className="g-input"
                name={`boost${i}_target`}
                aria-label={`Boost ${i + 1} role or channel`}
                value={r.target}
                onChange={(e) => set(r.key, { target: e.target.value })}
              >
                <option value="">Pick a role or channel</option>
                {r.target && !offered.has(r.target) ? (
                  <option value={r.target}>{placeNames[r.target] ?? "Deleted"}</option>
                ) : null}
                {places.map((p) => (
                  <optgroup label={p.label} key={p.label}>
                    {p.options.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <select
                className="g-input"
                name={`boost${i}_mult`}
                aria-label={`Boost ${i + 1} multiplier`}
                value={String(r.multiplier)}
                onChange={(e) => set(r.key, { multiplier: Number(e.target.value) })}
              >
                {BOOST_MULTIPLIERS.map((m) => (
                  <option key={m} value={m}>
                    {boostLabel(m)}
                  </option>
                ))}
              </select>
              <RemoveRow label={`Remove boost ${i + 1}`} onClick={() => remove(r.key)} />
            </div>
            <span className="g-help">
              {r.multiplier === 0
                ? "Messages and voice time earn nothing here."
                : `A message earns about ${Math.round(MESSAGE_AVERAGE * r.multiplier)} XP instead of ${MESSAGE_AVERAGE}.`}
            </span>
          </div>
        ))}
      </div>
      {canEdit ? (
        <AddButton label="Add a boost" add={add} full={`That's all ${max} boosts.`} />
      ) : null}
    </div>
  );
}
