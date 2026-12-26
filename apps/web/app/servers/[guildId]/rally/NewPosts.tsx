"use client";

import {
  AVAILABILITY,
  AVAILABILITY_LABELS,
  DEFAULT_WORDING,
  parseSlots,
  type RallyTemplate,
  renderWording,
} from "@garrison/db/cards";
import { type ReactNode, useState } from "react";
import { SlotRows } from "@/components/ListField";
import type { Slot } from "@/lib/slots";
import { PostPreview } from "./PostPreview";

type Channel = { id: string; name: string };

/** The rows that name a role, as the preview draws them. */
const named = (rows: Slot[]) =>
  rows
    .filter((s) => s.name.trim())
    .map((s) => ({ name: s.name.trim(), count: Math.max(1, Number(s.count) || 1) }));

function ChannelField({
  channels,
  value,
  onChange,
}: {
  channels: Channel[];
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <label className="g-field">
      <span>Post in</span>
      <select
        className="g-input"
        name="channelId"
        required
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="" disabled>
          Pick a channel
        </option>
        {channels.map((c) => (
          <option key={c.id} value={c.id}>
            #{c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function Beside({ note, children }: { note: string; children: ReactNode }) {
  return (
    <div className="preview-pane">
      <div className="preview-pane__head">
        <span className="g-label">Preview in Discord</span>
        <span className="g-help">{note}</span>
      </div>
      {children}
    </div>
  );
}

const STARTS = [
  ["now", "Now"],
  ["10m", "In 10 minutes"],
  ["30m", "In 30 minutes"],
  ["1h", "In 1 hour"],
  ["2h", "In 2 hours"],
  ["4h", "In 4 hours"],
  ["8h", "In 8 hours"],
  ["1d", "Tomorrow, this time"],
] as const;

/** A new group's fields beside its post. The form around them sends them. */
export function GroupFields({
  channels,
  templates,
}: {
  channels: Channel[];
  templates: RallyTemplate[];
}) {
  const standard = templates.find((t) => t.isDefault) ?? null;
  const [title, setTitle] = useState("");
  const [channel, setChannel] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [starts, setStarts] = useState("now");
  const [rows, setRows] = useState<Slot[]>([]);
  const [size, setSize] = useState("");
  const [role, setRole] = useState("");
  const [note, setNote] = useState("");

  const template = templates.find((t) => t.id === templateId) ?? standard;
  const w = template?.wording ?? DEFAULT_WORDING;
  const own = named(rows);
  const from = parseSlots(template?.roles ?? null, template?.size ?? null);
  const slots = own.length
    ? own
    : Number(size) >= 2
      ? [{ name: "", count: Math.min(40, Number(size)) }]
      : from.ok
        ? from.value
        : [];
  const mine = Math.max(
    0,
    slots.findIndex((s) => s.name.toLowerCase() === role.trim().toLowerCase()),
  );
  const open = slots.reduce((n, s) => n + s.count, 0) - 1;
  const when = STARTS.find(([k]) => k === starts)?.[1] ?? "Now";

  return (
    <div className="sheet-split">
      <div className="sheet-form">
        <label className="g-field">
          <span>Title</span>
          <input
            className="g-input"
            name="title"
            maxLength={80}
            required
            placeholder="Ranked duos, Gold+"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="field-row">
          <ChannelField channels={channels} value={channel} onChange={setChannel} />
          <label className="g-field">
            <span>Starts</span>
            <select
              className="g-input"
              name="starts"
              value={starts}
              onChange={(e) => setStarts(e.target.value)}
            >
              {STARTS.map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {templates.length ? (
          <label className="g-field">
            <span>Template</span>
            <select
              className="g-input"
              name="templateId"
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
            >
              <option value="">{standard ? standard.name : "None"}</option>
              {templates
                .filter((t) => t !== standard)
                .map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.game ? `${t.name} · ${t.game}` : t.name}
                  </option>
                ))}
            </select>
          </label>
        ) : null}
        <fieldset className="g-field checklist">
          <legend className="checklist__legend">Roles</legend>
          <SlotRows defaultSlots={[]} onChange={setRows} />
          <span className="g-help">
            {template
              ? "Leave this empty to use the template's."
              : "Leave this empty for a plain group."}
          </span>
        </fieldset>
        <div className="field-row">
          <label className="g-field">
            <span>Or just a size</span>
            <input
              className="g-input"
              name="size"
              type="number"
              min={2}
              max={40}
              placeholder="5"
              value={size}
              onChange={(e) => setSize(e.target.value)}
            />
          </label>
          <label className="g-field">
            <span>Your role</span>
            <input
              className="g-input"
              name="myRole"
              maxLength={40}
              placeholder={slots[0]?.name || "Only with roles"}
              value={role}
              onChange={(e) => setRole(e.target.value)}
            />
          </label>
        </div>
        <label className="g-field">
          <span>{w.requirement ?? "Note"}</span>
          <input
            className="g-input"
            name="note"
            maxLength={120}
            placeholder="Mic required"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
      </div>
      <Beside note="It goes up as you">
        <PostPreview
          channel={channels.find((c) => c.id === channel)?.name}
          title={title.trim() || "Your group"}
          status={open === 1 ? "1 left" : `${Math.max(0, open)} open`}
          lead={[
            "Host @you",
            starts === "now" ? "starts now" : `starts ${when.toLowerCase()}`,
            note.trim() ? (w.requirement ? `${w.requirement}: ${note.trim()}` : note.trim()) : "",
          ]
            .filter(Boolean)
            .join(" · ")}
          slots={slots.map((s, i) => ({
            name: s.name || renderWording("{Group}", w),
            count: s.count,
            taken: i === mine ? 1 : 0,
            button: s.name
              ? renderWording(w.join, w, { role: s.name })
              : renderWording(w.joinAny, w),
          }))}
          actions={[
            { label: renderWording(w.leave, w) || "Leave" },
            { label: "Manage" },
            { label: renderWording(w.close, w) || "Close", danger: true },
          ]}
        />
      </Beside>
    </div>
  );
}

const RAID_SLOTS: Slot[] = [
  { name: "Tank", count: "2" },
  { name: "Healer", count: "4" },
  { name: "DPS", count: "14" },
];

/** "Friday, January 2 at 8:00 PM", from the two boxes: the server's own time, never converted. */
function said(date: string, time: string) {
  const at = new Date(`${date || "invalid"}T${time || "20:00"}Z`);
  if (Number.isNaN(at.getTime())) return "Pick a date and time";
  const fmt = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", { ...o, timeZone: "UTC" }).format(at);
  const day = fmt({ weekday: "long", month: "long", day: "numeric" });
  return time ? `${day} at ${fmt({ hour: "numeric", minute: "2-digit" })}` : day;
}

/** A new raid's fields beside its post. */
export function RaidFields({
  channels,
  teams,
  timezone,
}: {
  channels: Channel[];
  teams: { id: string; name: string }[];
  timezone: string;
}) {
  const [title, setTitle] = useState("");
  const [channel, setChannel] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [rows, setRows] = useState<Slot[]>(RAID_SLOTS);
  const [note, setNote] = useState("");
  const [weekly, setWeekly] = useState(false);
  const [style, setStyle] = useState("simple");
  const [team, setTeam] = useState("");

  // A team's raid is always organized (actions.ts requestCreateRaid).
  const organized = Boolean(team) || style === "organized";
  const slots = named(rows);
  const total = slots.reduce((n, s) => n + s.count, 0);

  return (
    <div className="sheet-split">
      <div className="sheet-form">
        <label className="g-field">
          <span>Title</span>
          <input
            className="g-input"
            name="title"
            maxLength={80}
            required
            placeholder="Molten Core"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="field-row">
          <label className="g-field">
            <span>Date</span>
            <input
              className="g-input"
              name="date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label className="g-field">
            <span>Time ({timezone})</span>
            <input
              className="g-input"
              name="time"
              type="time"
              required
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </label>
        </div>
        <ChannelField channels={channels} value={channel} onChange={setChannel} />
        <fieldset className="g-field checklist">
          <legend className="checklist__legend">Roles and how many of each</legend>
          <SlotRows required defaultSlots={RAID_SLOTS} onChange={setRows} />
        </fieldset>
        <div className="field-row">
          <label className="g-field">
            <span>Signups</span>
            <select
              className="g-input"
              name="style"
              value={organized ? "organized" : "simple"}
              onChange={(e) => {
                setStyle(e.target.value);
                if (e.target.value === "simple") setTeam("");
              }}
            >
              <option value="simple">Simple</option>
              <option value="organized">Organized</option>
            </select>
          </label>
          {teams.length ? (
            <label className="g-field">
              <span>Roster team</span>
              <select
                className="g-input"
                name="teamId"
                value={team}
                onChange={(e) => setTeam(e.target.value)}
              >
                <option value="">None</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        <p className="g-help">
          {organized
            ? `Officers pick the lineup. Members answer Coming, Tentative, Late or Can't, and with which character.${team ? " The card lists who on the team hasn't answered." : ""}`
            : "First come, first served. A full role puts the next person on the bench."}
        </p>
        <label className="g-field">
          <span>Note</span>
          <input
            className="g-input"
            name="note"
            maxLength={200}
            placeholder="Requirements"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <label className="check">
          <input
            type="checkbox"
            name="repeatWeekly"
            checked={weekly}
            onChange={(e) => setWeekly(e.target.checked)}
          />
          <span>Post it again every week</span>
        </label>
      </div>
      <Beside note="It goes up as you">
        <PostPreview
          channel={channels.find((c) => c.id === channel)?.name}
          title={title.trim() || "Your raid"}
          status={organized ? `${total} short` : `${total} open`}
          lead={
            <>
              {said(date, time)}
              <br />
              Host @you{weekly ? " · repeats weekly" : ""}
              {organized ? " · officers pick the lineup" : " · reminders 24 h and 30 min before"}
            </>
          }
          note={note.trim()}
          slots={slots.map((s) => ({
            ...s,
            button: organized ? null : `Sign up as ${s.name}`,
          }))}
          answers={organized ? AVAILABILITY.map((a) => AVAILABILITY_LABELS[a]) : undefined}
          actions={[
            ...(organized ? [] : [{ label: "Withdraw" }]),
            { label: "Cancel raid", danger: true },
          ]}
        />
      </Beside>
    </div>
  );
}
