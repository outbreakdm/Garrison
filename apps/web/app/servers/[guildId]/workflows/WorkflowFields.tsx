"use client";

import {
  WORKFLOW_ACCOUNTS,
  WORKFLOW_CASES,
  WORKFLOW_CONDITIONS,
  WORKFLOW_EVENT_KEYS,
  WORKFLOW_EVENTS,
  WORKFLOW_LIMITS,
  WORKFLOW_PLACEHOLDERS,
  WORKFLOW_STEPS,
  type WorkflowConditionKind,
  type WorkflowEvent,
} from "@garrison/db/cards";
import { type ReactNode, useId, useRef, useState } from "react";

/** One as it's being written: every choice may still be empty. */
export interface WorkflowDraft {
  id: string;
  name: string;
  enabled: boolean;
  event: WorkflowEvent;
  arg: string;
  conditions: { kind: WorkflowConditionKind; value: string }[];
  steps: DraftStep[];
}
export interface DraftStep {
  kind: keyof typeof WORKFLOW_STEPS;
  roleId?: string;
  hours?: number | null;
  channelId?: string;
  text?: string;
  pingRoleId?: string | null;
}
export interface WorkflowPlaces {
  channels: { id: string; name: string }[];
  /** `safe`: a workflow may give or take it. */
  roles: { id: string; name: string; safe: boolean }[];
}

const CASE_NAMES = { warn: "A warning", timeout: "A timeout", kick: "A kick", ban: "A ban" };
const HOURS: [string, string][] = [
  ["", "For good"],
  ["1", "For 1 hour"],
  ["24", "For a day"],
  ["168", "For a week"],
  ["720", "For 30 days"],
];

/**
 * A workflow's three parts, in the order they happen: When, If, Then. The form posts it as one
 * JSON field ("workflow"), which the save action checks like the bot reads it.
 */
export function WorkflowFields({
  draft,
  places,
  needs,
}: {
  draft: WorkflowDraft;
  places: WorkflowPlaces;
  /** Events that won't happen as the server is set up, and why. */
  needs: Partial<Record<WorkflowEvent, string>>;
}) {
  const uid = useId();
  const nextKey = useRef(0);
  const keyed = <T,>(v: T) => ({ key: nextKey.current++, v });
  const [name, setName] = useState(draft.name);
  const [enabled, setEnabled] = useState(draft.enabled);
  const [event, setEvent] = useState(draft.event);
  const [arg, setArg] = useState(draft.arg);
  const [conditions, setConditions] = useState(() => draft.conditions.map(keyed));
  const [steps, setSteps] = useState(() => draft.steps.map(keyed));
  const wants = WORKFLOW_EVENTS[event].arg;

  const setCondition = (key: number, v: WorkflowDraft["conditions"][number]) =>
    setConditions((all) => all.map((c) => (c.key === key ? { key, v } : c)));
  const setStep = (key: number, patch: Partial<DraftStep>) =>
    setSteps((all) => all.map((s) => (s.key === key ? { key, v: { ...s.v, ...patch } } : s)));

  const role = (
    value: string,
    set: (id: string) => void,
    label: string,
    { safe = false, none }: { safe?: boolean; none?: string } = {},
  ) => (
    <select
      className="g-input"
      aria-label={label}
      value={value}
      required={!none}
      onChange={(e) => set(e.target.value)}
    >
      <option value="">{none ?? "Pick a role"}</option>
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
  );

  return (
    <div className="flow">
      <input type="hidden" name="id" value={draft.id} />
      <input
        type="hidden"
        name="workflow"
        value={JSON.stringify({
          name,
          enabled,
          event,
          arg: arg || null,
          conditions: conditions.map((c) => c.v),
          steps: steps.map((s) => s.v),
        })}
      />
      <label className="g-field">
        <span className="field-label">Name</span>
        <input
          className="g-input"
          value={name}
          maxLength={WORKFLOW_LIMITS.name}
          placeholder="Tell officers about a missed raid"
          required
          onChange={(e) => setName(e.target.value)}
        />
      </label>

      <Part word="When" id={`${uid}-when`}>
        <div className="flow__item">
          <select
            className="g-input"
            aria-label="What starts it"
            value={event}
            onChange={(e) => {
              setEvent(e.target.value as WorkflowEvent);
              setArg("");
            }}
          >
            {WORKFLOW_EVENT_KEYS.map((k) => (
              <option key={k} value={k}>
                {WORKFLOW_EVENTS[k].label}
              </option>
            ))}
          </select>
          {wants === "role" ? role(arg, setArg, "Which role") : null}
          {wants === "level" ? (
            <input
              className="g-input"
              type="number"
              min={1}
              max={WORKFLOW_LIMITS.level}
              aria-label="Which level"
              placeholder="Every level"
              value={arg}
              onChange={(e) => setArg(e.target.value)}
            />
          ) : null}
          {wants === "case" ? (
            <select
              className="g-input"
              aria-label="Which kind of case"
              value={arg}
              onChange={(e) => setArg(e.target.value)}
            >
              <option value="">Any kind</option>
              {(Object.keys(WORKFLOW_CASES) as (keyof typeof WORKFLOW_CASES)[]).map((k) => (
                <option key={k} value={k}>
                  {CASE_NAMES[k]}
                </option>
              ))}
            </select>
          ) : null}
          {wants === "account" ? (
            <select
              className="g-input"
              aria-label="Which kind of account"
              value={arg}
              onChange={(e) => setArg(e.target.value)}
            >
              <option value="">Any game</option>
              {Object.entries(WORKFLOW_ACCOUNTS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        {needs[event] ? <p className="flow__needs">{needs[event]}</p> : null}
      </Part>

      <Part
        word="If"
        id={`${uid}-if`}
        note={conditions.length ? (conditions.length > 1 ? "All of these hold" : null) : "Always"}
      >
        {conditions.map(({ key, v }) => {
          const kind = WORKFLOW_CONDITIONS[v.kind].value;
          return (
            <div className="flow__item flow__item--row" key={key}>
              <select
                className="g-input"
                aria-label="Condition"
                value={v.kind}
                onChange={(e) => {
                  const next = e.target.value as WorkflowConditionKind;
                  setCondition(key, {
                    kind: next,
                    value: WORKFLOW_CONDITIONS[next].value === kind ? v.value : "",
                  });
                }}
              >
                {(Object.keys(WORKFLOW_CONDITIONS) as WorkflowConditionKind[]).map((k) => (
                  <option key={k} value={k}>
                    {WORKFLOW_CONDITIONS[k].label}
                  </option>
                ))}
              </select>
              {kind === "role" ? (
                role(v.value, (id) => setCondition(key, { ...v, value: id }), "Which role")
              ) : (
                <input
                  className="g-input"
                  type="number"
                  min={1}
                  max={WORKFLOW_LIMITS.days}
                  aria-label={WORKFLOW_CONDITIONS[v.kind].label}
                  value={v.value}
                  required
                  onChange={(e) => setCondition(key, { ...v, value: e.target.value })}
                />
              )}
              <Remove
                label="Remove this condition"
                onClick={() => setConditions((all) => all.filter((c) => c.key !== key))}
              />
            </div>
          );
        })}
        {conditions.length < WORKFLOW_LIMITS.conditions ? (
          <button
            type="button"
            className="g-btn g-btn--ghost g-btn--sm flow__add"
            onClick={() =>
              setConditions((all) => [...all, keyed({ kind: "has_role" as const, value: "" })])
            }
          >
            Add a condition
          </button>
        ) : null}
      </Part>

      <Part word="Then" id={`${uid}-then`} note={steps.length > 1 ? "In this order" : null}>
        {steps.map(({ key, v }) => (
          <div className="flow__item flow__item--step" key={key}>
            <div className="flow__item--row">
              <select
                className="g-input"
                aria-label="What Garrison does"
                value={v.kind}
                onChange={(e) => setStep(key, { kind: e.target.value as DraftStep["kind"] })}
              >
                {(Object.keys(WORKFLOW_STEPS) as DraftStep["kind"][]).map((k) => (
                  <option key={k} value={k}>
                    {WORKFLOW_STEPS[k]}
                  </option>
                ))}
              </select>
              {v.kind === "give_role" || v.kind === "take_role"
                ? role(v.roleId ?? "", (id) => setStep(key, { roleId: id }), "Which role", {
                    safe: true,
                  })
                : null}
              {v.kind === "post" ? (
                <select
                  className="g-input"
                  aria-label="Which channel"
                  value={v.channelId ?? ""}
                  required
                  onChange={(e) => setStep(key, { channelId: e.target.value })}
                >
                  <option value="">Pick a channel</option>
                  {places.channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                  {v.channelId && !places.channels.some((c) => c.id === v.channelId) ? (
                    <option value={v.channelId}>Deleted channel</option>
                  ) : null}
                </select>
              ) : null}
              {steps.length > 1 ? (
                <Remove
                  label="Remove this step"
                  onClick={() => setSteps((all) => all.filter((s) => s.key !== key))}
                />
              ) : null}
            </div>
            {v.kind === "give_role" ? (
              <select
                className="g-input"
                aria-label="For how long"
                value={v.hours ? String(v.hours) : ""}
                onChange={(e) =>
                  setStep(key, { hours: e.target.value ? Number(e.target.value) : null })
                }
              >
                {HOURS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
                {v.hours && !HOURS.some(([h]) => h === String(v.hours)) ? (
                  <option value={String(v.hours)}>For {v.hours} hours</option>
                ) : null}
              </select>
            ) : null}
            {v.kind === "post" || v.kind === "dm" ? (
              <textarea
                className="g-input"
                rows={3}
                aria-label="Message"
                value={v.text ?? ""}
                maxLength={WORKFLOW_LIMITS.text}
                placeholder={
                  v.kind === "post" ? "{name} missed {what}." : "Thanks for boosting {server}!"
                }
                required
                onChange={(e) => setStep(key, { text: e.target.value })}
              />
            ) : null}
            {v.kind === "post"
              ? role(v.pingRoleId ?? "", (id) => setStep(key, { pingRoleId: id || null }), "Ping", {
                  none: "Ping nobody",
                })
              : null}
          </div>
        ))}
        {steps.length < WORKFLOW_LIMITS.steps ? (
          <button
            type="button"
            className="g-btn g-btn--ghost g-btn--sm flow__add"
            onClick={() => setSteps((all) => [...all, keyed({ kind: "post" as const, text: "" })])}
          >
            Add a step
          </button>
        ) : null}
        {steps.some((s) => s.v.kind === "post" || s.v.kind === "dm") ? (
          <p className="flow__tokens">
            {WORKFLOW_PLACEHOLDERS.map((p) => (
              <span key={p.token}>
                <code>{p.token}</code> {p.about}
              </span>
            ))}
          </p>
        ) : null}
      </Part>

      {draft.id ? (
        <label className="check">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          On
        </label>
      ) : null}
    </div>
  );
}

function Part({
  word,
  id,
  note,
  children,
}: {
  word: string;
  id: string;
  note?: string | null;
  children: ReactNode;
}) {
  return (
    <fieldset className="flow__part" aria-labelledby={id}>
      <div className="flow__word" id={id}>
        {word}
        {note ? <span className="flow__note">{note}</span> : null}
      </div>
      <div className="flow__body">{children}</div>
    </fieldset>
  );
}

function Remove({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="flow__remove" aria-label={label} onClick={onClick}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path
          d="M4 4l8 8M12 4l-8 8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}
