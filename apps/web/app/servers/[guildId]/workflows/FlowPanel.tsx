"use client";

import {
  WORKFLOW_ACCOUNTS,
  WORKFLOW_CONDITIONS,
  WORKFLOW_EVENT_KEYS,
  WORKFLOW_EVENTS,
  WORKFLOW_LIMITS,
  WORKFLOW_PLACEHOLDERS,
  type WorkflowConditionKind,
  type WorkflowEvent,
} from "@garrison/db/cards";
import { type ReactNode, useEffect, useRef } from "react";
import { DiscordFrame } from "@/components/cards/CardPreview";
import { DiscordMarkdown } from "@/components/cards/markdown";
import { SheetClose } from "@/components/SheetClose";
import {
  autoName,
  type Draft,
  type DraftCondition,
  type DraftStep,
  HOURS,
  type Needs,
  type Places,
} from "./draft";
import { CONDITION_ICONS, EVENT_ICONS, FlowIcon, type FlowIconName } from "./FlowIcon";

/** The settings beside the canvas: one card at a time. Changes show on the canvas as you type. */
export function FlowPanel({
  title,
  onClose,
  onRemove,
  removeLabel = "Delete step",
  wide = false,
  children,
}: {
  title: string;
  onClose: () => void;
  onRemove?: () => void;
  removeLabel?: string;
  /** Room for a whole message editor. */
  wide?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const from = document.activeElement;
    box.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open]")) close.current();
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      if (from instanceof HTMLElement && from.isConnected) from.focus({ preventScroll: true });
    };
  }, []);
  return (
    <aside
      className={`flow-panel${wide ? " flow-panel--wide" : ""}`}
      aria-label={title}
      ref={box}
      tabIndex={-1}
    >
      <div className="flow-panel__head">
        <h2 className="flow-panel__title">{title}</h2>
        <SheetClose onClick={onClose} />
      </div>
      <div className="flow-panel__body">{children}</div>
      <div className="flow-panel__foot">
        {onRemove ? (
          <button type="button" className="g-btn g-btn--danger" onClick={onRemove}>
            {removeLabel}
          </button>
        ) : null}
        <button type="button" className="g-btn g-btn--primary" onClick={onClose}>
          Done
        </button>
      </div>
    </aside>
  );
}

/** Choices as small cards with a drawing, one picked. */
export function Tiles<K extends string>({
  label,
  name,
  value,
  options,
  onPick,
}: {
  label: string;
  name: string;
  value: K;
  options: { key: K; label: string; icon?: FlowIconName }[];
  onPick: (k: K) => void;
}) {
  return (
    <fieldset className="flow-tiles">
      <legend className="field-label">{label}</legend>
      <div className="flow-tiles__grid">
        {options.map((o) => (
          <label className="flow-tile" key={o.key}>
            <input
              type="radio"
              name={name}
              checked={value === o.key}
              onChange={() => onPick(o.key)}
            />
            {o.icon ? <FlowIcon name={o.icon} /> : null}
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function RolePick({
  label,
  value,
  onPick,
  places,
  safe = false,
  none = "Pick a role",
}: {
  label: string;
  value: string;
  onPick: (id: string) => void;
  places: Places;
  /** Only roles a workflow may give or take. */
  safe?: boolean;
  none?: string;
}) {
  return (
    <label className="g-field">
      <span className="field-label">{label}</span>
      <select className="g-input" value={value} onChange={(e) => onPick(e.target.value)}>
        <option value="">{none}</option>
        {places.roles
          .filter((r) => !safe || r.safe || r.id === value)
          .map((r) => (
            <option key={r.id} value={r.id}>
              @{r.name}
            </option>
          ))}
        {value && !places.roles.some((r) => r.id === value) ? (
          <option value={value}>Deleted role</option>
        ) : null}
      </select>
    </label>
  );
}

/** A number from 1 up, with a button on each side. */
export function Stepper({
  id,
  max,
  value,
  onChange,
}: {
  id: string;
  max: number;
  value: string;
  onChange: (value: string) => void;
}) {
  const now = Number(value) || 0;
  const set = (n: number) => onChange(String(Math.min(max, Math.max(1, n))));
  return (
    <div className="flow-count">
      <button type="button" aria-label="One less" onClick={() => set(now - 1)}>
        <FlowIcon name="minus" />
      </button>
      <input
        id={id}
        className="g-input"
        type="number"
        min={1}
        max={max}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button type="button" aria-label="One more" onClick={() => set(now + 1)}>
        <FlowIcon name="plus" />
      </button>
    </div>
  );
}

export function StartFields({
  draft,
  places,
  needs,
  onChange,
}: {
  draft: Draft;
  places: Places;
  needs: Needs;
  onChange: (patch: Partial<Draft>) => void;
}) {
  const wants = WORKFLOW_EVENTS[draft.event].arg;
  const arg = (v: string) => onChange({ arg: v });
  return (
    <>
      <label className="g-field">
        <span className="field-label">Name</span>
        <input
          className="g-input"
          value={draft.name}
          maxLength={WORKFLOW_LIMITS.name}
          placeholder={autoName(draft)}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </label>
      <Tiles
        label="Starts when someone"
        name="flow-event"
        value={draft.event}
        options={WORKFLOW_EVENT_KEYS.map((k) => ({
          key: k,
          label: WORKFLOW_EVENTS[k].label,
          icon: EVENT_ICONS[k],
        }))}
        onPick={(event: WorkflowEvent) => onChange({ event, arg: "" })}
      />
      {needs[draft.event] ? <p className="flow-panel__warn">{needs[draft.event]}</p> : null}
      {wants === "role" ? (
        <RolePick label="Which role" value={draft.arg} onPick={arg} places={places} />
      ) : null}
      {wants === "level" ? (
        <label className="g-field">
          <span className="field-label">Which level</span>
          <input
            className="g-input"
            type="number"
            min={1}
            max={WORKFLOW_LIMITS.level}
            placeholder="Every level"
            value={draft.arg}
            onChange={(e) => arg(e.target.value)}
          />
        </label>
      ) : null}
      {wants === "case" ? (
        <Tiles
          label="Which kind"
          name="flow-case"
          value={draft.arg}
          options={[
            { key: "", label: "Any kind" },
            { key: "warn", label: "Warning" },
            { key: "timeout", label: "Timeout" },
            { key: "kick", label: "Kick" },
            { key: "ban", label: "Ban" },
          ]}
          onPick={arg}
        />
      ) : null}
      {wants === "account" ? (
        <label className="g-field">
          <span className="field-label">Which game</span>
          <select className="g-input" value={draft.arg} onChange={(e) => arg(e.target.value)}>
            <option value="">Any game</option>
            {Object.entries(WORKFLOW_ACCOUNTS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </>
  );
}

export function ConditionFields({
  condition: c,
  places,
  onChange,
}: {
  condition: DraftCondition;
  places: Places;
  onChange: (patch: Partial<DraftCondition>) => void;
}) {
  const kind = WORKFLOW_CONDITIONS[c.kind].value;
  const max =
    c.kind === "level_at_least"
      ? WORKFLOW_LIMITS.level
      : c.kind === "raids_missed"
        ? WORKFLOW_LIMITS.raids
        : WORKFLOW_LIMITS.days;
  return (
    <>
      <Tiles
        label="Only go on if"
        name="flow-if"
        value={c.kind}
        options={(Object.keys(WORKFLOW_CONDITIONS) as WorkflowConditionKind[]).map((k) => ({
          key: k,
          label: WORKFLOW_CONDITIONS[k].label.replace(/ \(days\)|, at least$/g, ""),
          icon: CONDITION_ICONS[k],
        }))}
        onPick={(k) =>
          onChange({ kind: k, value: WORKFLOW_CONDITIONS[k].value === kind ? c.value : "" })
        }
      />
      {kind === "role" ? (
        <RolePick
          label="Which role"
          value={c.value}
          onPick={(value) => onChange({ value })}
          places={places}
        />
      ) : (
        <div className="g-field">
          <label className="field-label" htmlFor="flow-number">
            {c.kind === "level_at_least"
              ? "Level"
              : c.kind === "raids_missed"
                ? "Raids in 30 days"
                : "Days"}
          </label>
          <Stepper
            id="flow-number"
            max={max}
            value={c.value}
            onChange={(value) => onChange({ value })}
          />
        </div>
      )}
      <p className="flow-panel__note">If not, the workflow stops here and nothing else happens.</p>
    </>
  );
}

const WHAT: Partial<Record<WorkflowEvent, string>> = {
  level_reached: "level 20",
  raid_missed: "Friday raid",
  case_made: "Spam",
  ticket_opened: "Report a member",
  account_linked: "Thalia",
};

export function StepFields({
  step: s,
  event,
  server,
  places,
  onChange,
}: {
  step: DraftStep;
  event: WorkflowEvent;
  server: string;
  places: Places;
  onChange: (patch: Partial<DraftStep>) => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  if (s.kind === "wait") {
    const minutes = s.minutes ?? 5;
    return (
      <>
        <label className="g-field">
          <span className="field-label">Wait</span>
          <input
            className="g-input"
            type="number"
            min={1}
            max={WORKFLOW_LIMITS.waitMinutes}
            value={minutes}
            onChange={(e) => onChange({ minutes: Number(e.target.value) })}
          />
        </label>
        <p className="flow-panel__note">
          Garrison keeps the wait if the bot restarts, then runs the next step. A wait counts as one
          of the five steps.
        </p>
      </>
    );
  }
  if (s.kind === "give_role" || s.kind === "take_role") {
    const hours = s.hours ?? null;
    const lasts = HOURS.some(([h]) => h === hours)
      ? HOURS
      : [...HOURS, [hours, `${hours} hours`] as [number | null, string]];
    return (
      <>
        <RolePick
          label={s.kind === "give_role" ? "Role to give" : "Role to take"}
          value={s.roleId ?? ""}
          onPick={(roleId) => onChange({ roleId })}
          places={places}
          safe
        />
        {s.kind === "give_role" ? (
          <Tiles
            label="How long"
            name="flow-hours"
            value={String(hours ?? "")}
            options={lasts.map(([h, label]) => ({ key: String(h ?? ""), label }))}
            onPick={(k) => onChange({ hours: k ? Number(k) : null })}
          />
        ) : null}
        <p className="flow-panel__note">
          Roles with moderation or admin powers, and bots' own roles, aren't in the list.
        </p>
      </>
    );
  }

  const text = s.text ?? "";
  const insert = (token: string) => {
    const el = area.current;
    const from = el?.selectionStart ?? text.length;
    const to = el?.selectionEnd ?? from;
    const next = text.slice(0, from) + token + text.slice(to);
    if (next.length > WORKFLOW_LIMITS.text) return;
    onChange({ text: next });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(from + token.length, from + token.length);
    });
  };
  const sample: Record<string, string> = {
    "{user}": "<@100000000000000000>",
    "{name}": "Thalia",
    "{server}": server,
    "{count}": "128",
    "{what}": WHAT[event] ?? "",
  };
  const shown = `${s.kind === "post" && s.pingRoleId ? `<@&${s.pingRoleId}> ` : ""}${text.replace(
    /\{(user|name|server|count|what)\}/g,
    (t) => sample[t] ?? t,
  )}`;
  return (
    <>
      {s.kind === "post" ? (
        <label className="g-field">
          <span className="field-label">Channel</span>
          <select
            className="g-input"
            value={s.channelId ?? ""}
            onChange={(e) => onChange({ channelId: e.target.value })}
          >
            <option value="">Pick a channel</option>
            {places.channels.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
            {s.channelId && !places.channels.some((c) => c.id === s.channelId) ? (
              <option value={s.channelId}>Deleted channel</option>
            ) : null}
          </select>
        </label>
      ) : null}
      <div className="g-field">
        <label className="field-label flow-panel__count" htmlFor="flow-text">
          Message
          <span>
            {text.length} / {WORKFLOW_LIMITS.text}
          </span>
        </label>
        <textarea
          id="flow-text"
          ref={area}
          className="g-input"
          rows={4}
          value={text}
          maxLength={WORKFLOW_LIMITS.text}
          placeholder={s.kind === "post" ? "{user} missed {what}." : "Thanks, {name}!"}
          onChange={(e) => onChange({ text: e.target.value })}
        />
        <div className="flow-tokens">
          {WORKFLOW_PLACEHOLDERS.map((p) => (
            <button
              key={p.token}
              type="button"
              title={p.about}
              aria-label={`Insert ${p.token}: ${p.about}`}
              onClick={() => insert(p.token)}
            >
              {p.token}
            </button>
          ))}
        </div>
      </div>
      {s.kind === "post" ? (
        <RolePick
          label="Ping"
          value={s.pingRoleId ?? ""}
          onPick={(id) => onChange({ pingRoleId: id || null })}
          places={places}
          none="Nobody"
        />
      ) : null}
      <div className="flow-panel__preview">
        <span className="field-label">Preview</span>
        <DiscordFrame
          channel={
            s.kind === "dm"
              ? "Direct message"
              : places.channels.find((c) => c.id === s.channelId)?.name
          }
        >
          <div className="dc__content">
            <DiscordMarkdown
              text={shown.trim() || "Your message shows here."}
              names={{
                channels: new Map(places.channels.map((c) => [c.id, c.name])),
                roles: new Map(places.roles.map((r) => [r.id, r.name])),
              }}
            />
          </div>
        </DiscordFrame>
      </div>
    </>
  );
}
