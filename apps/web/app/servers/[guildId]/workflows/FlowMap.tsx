"use client";

import { WORKFLOW_CONDITIONS, WORKFLOW_LIMITS, WORKFLOW_STEPS } from "@garrison/db/cards";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import {
  type CardWords,
  conditionWords,
  type Draft,
  type DraftCondition,
  type Needs,
  type Places,
  type StepKind,
  startWords,
  stepWords,
} from "./draft";
import { CONDITION_ICONS, EVENT_ICONS, FlowIcon, type FlowIconName, STEP_ICONS } from "./FlowIcon";

export type Added = { part: "if"; kind: DraftCondition["kind"] } | { part: "step"; kind: StepKind };
export interface MapActions {
  /** The card whose settings are open. */
  open: number | "start" | null;
  onOpen: (card: number | "start") => void;
  /** Add at this place, counting conditions then steps. */
  onAdd: (at: number, what: Added) => void;
  onCopy: (key: number) => void;
  onMove: (key: number, by: -1 | 1) => void;
  onRemove: (key: number) => void;
}

const STEP_ABOUT: Record<StepKind, string> = {
  give_role: "For good, or for a while",
  take_role: "If they have it",
  post: "In any channel, with one ping if you like",
  dm: "A private message from Garrison",
  wait: "Pause, then do the next step",
};

/**
 * A workflow drawn as it runs, top to bottom: what starts it, what must hold (each with where
 * it stops when it doesn't), then what Garrison does. Without `act` it's a picture, for presets.
 */
export function FlowMap({
  draft,
  places,
  needs,
  act,
}: {
  draft: Draft;
  places: Places;
  needs: Needs;
  act?: MapActions;
}) {
  const { conditions, steps } = draft;
  const n = conditions.length;
  const room = { if: n < WORKFLOW_LIMITS.conditions, step: steps.length < WORKFLOW_LIMITS.steps };
  const add = (at: number) =>
    act ? (
      <AddStep
        ifs={at <= n && room.if}
        steps={at >= n && room.step}
        onAdd={(what) => act.onAdd(at, what)}
      />
    ) : null;
  const tools = (key: number, i: number, of: number): CardTools | undefined =>
    act && {
      open: act.open === key,
      onOpen: () => act.onOpen(key),
      menu: [
        { label: "Edit", run: () => act.onOpen(key) },
        ...(of < (i < n && of === n ? WORKFLOW_LIMITS.conditions : WORKFLOW_LIMITS.steps)
          ? [{ label: "Duplicate", run: () => act.onCopy(key) }]
          : []),
        ...(i > 0 ? [{ label: "Move up", run: () => act.onMove(key, -1) }] : []),
        ...(i < of - 1 ? [{ label: "Move down", run: () => act.onMove(key, 1) }] : []),
        { label: "Delete", run: () => act.onRemove(key), danger: true },
      ],
    };

  return (
    <div className="flow-map">
      <Card
        kind="start"
        icon={EVENT_ICONS[draft.event]}
        words={startWords(draft, places)}
        note={needs[draft.event]}
        tools={act && { open: act.open === "start", onOpen: () => act.onOpen("start") }}
      />
      <Line>{add(0)}</Line>
      {conditions.map((c, i) => (
        <Fragment key={c.key}>
          <Card
            kind="if"
            icon={CONDITION_ICONS[c.kind]}
            words={conditionWords(c, places)}
            tools={tools(c.key, i, n)}
          />
          <Branch>{add(i + 1)}</Branch>
        </Fragment>
      ))}
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        return (
          <Fragment key={s.key}>
            <Card
              kind="step"
              icon={STEP_ICONS[s.kind]}
              words={stepWords(s, places)}
              tools={tools(s.key, i, steps.length)}
            />
            {last && (!act || !room.step) ? null : <Line end={last}>{add(n + i + 1)}</Line>}
          </Fragment>
        );
      })}
      {steps.length ? null : (
        <div className="flow-card flow-card--empty">Press + to add what Garrison does</div>
      )}
    </div>
  );
}

export interface CardTools {
  open: boolean;
  onOpen: () => void;
  menu?: { label: string; run: () => void; danger?: boolean }[];
}

/** One card of a map. With `ways` it asks something: its two answers, the second one a way out. */
export function Card({
  kind,
  icon,
  words,
  note,
  ways = ["Yes", "No"],
  tools,
}: {
  kind: "start" | "if" | "step";
  icon: FlowIconName;
  words: CardWords;
  note?: string;
  ways?: [string, string];
  tools?: CardTools;
}) {
  const warn = words.missing ?? note;
  const inside = (
    <>
      <span className="flow-card__icon">
        <FlowIcon name={icon} />
      </span>
      <span className="flow-card__text">
        <span className="flow-card__top">
          <span className="flow-card__title">{words.title}</span>
          {words.chip ? <span className="flow-card__chip">{words.chip}</span> : null}
        </span>
        <span className={`flow-card__line${warn ? " flow-card__line--warn" : ""}`}>
          {warn ?? words.line}
        </span>
      </span>
    </>
  );
  return (
    <div className={`flow-card flow-card--${kind}`} data-open={tools?.open || undefined}>
      <div className="flow-card__row">
        {tools ? (
          <button type="button" className="flow-card__main" onClick={tools.onOpen}>
            {inside}
          </button>
        ) : (
          <div className="flow-card__main">{inside}</div>
        )}
        {tools?.menu ? (
          <Menu
            label={`More for ${words.title}`}
            className="flow-card__more"
            menuClass="flow-menu--card"
            trigger={<FlowIcon name="more" />}
          >
            {(close) =>
              tools.menu?.map((m) => (
                <button
                  key={m.label}
                  type="button"
                  className={`flow-menu__item${m.danger ? " flow-menu__item--danger" : ""}`}
                  onClick={() => {
                    close();
                    m.run();
                  }}
                >
                  {m.label}
                </button>
              ))
            }
          </Menu>
        ) : null}
      </div>
      {kind === "if" ? (
        <div className="flow-card__ways">
          <span>{ways[0]}</span>
          <span>{ways[1]}</span>
        </div>
      ) : null}
    </div>
  );
}

export function Line({ children, end = false }: { children?: ReactNode; end?: boolean }) {
  return <div className={`flow-line${end ? " flow-line--end" : ""}`}>{children}</div>;
}

/** From a condition: Yes goes on down the middle, No stops beside it. */
export function Branch({
  stop = "Stops here",
  children,
}: {
  /** What happens on the way out. */
  stop?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flow-branch">
      <svg viewBox="0 0 280 92" width="280" height="92" fill="none" aria-hidden="true">
        <path d="M70 0v14q0 8 8 8h54q8 0 8 8v62M210 0v22" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="70" cy="1" r="3.5" fill="currentColor" />
        <circle cx="210" cy="1" r="3.5" fill="currentColor" />
      </svg>
      <span className="flow-branch__stop">{stop}</span>
      {children}
    </div>
  );
}

function AddStep({
  ifs,
  steps,
  onAdd,
}: {
  ifs: boolean;
  steps: boolean;
  onAdd: (what: Added) => void;
}) {
  const [find, setFind] = useState("");
  if (!ifs && !steps) return null;
  const hit = (label: string) => label.toLowerCase().includes(find.trim().toLowerCase());
  const conditions = ifs
    ? (Object.keys(WORKFLOW_CONDITIONS) as DraftCondition["kind"][]).filter((k) =>
        hit(WORKFLOW_CONDITIONS[k].label),
      )
    : [];
  const does = steps
    ? (Object.keys(WORKFLOW_STEPS) as StepKind[]).filter((k) => hit(WORKFLOW_STEPS[k]))
    : [];
  return (
    <Menu
      label="Add a step here"
      className="flow-add"
      menuClass="flow-menu--add"
      trigger={<FlowIcon name="plus" />}
      onClose={() => setFind("")}
    >
      {(close) => (
        <>
          <input
            className="flow-menu__find"
            aria-label="Search steps"
            placeholder="Search steps"
            value={find}
            onChange={(e) => setFind(e.target.value)}
          />
          {does.length ? <div className="flow-menu__group">Do something</div> : null}
          {does.map((k) => (
            <button
              key={k}
              type="button"
              className="flow-menu__item"
              onClick={() => {
                close();
                onAdd({ part: "step", kind: k });
              }}
            >
              <FlowIcon name={STEP_ICONS[k]} />
              <span>
                {WORKFLOW_STEPS[k]}
                <small>{STEP_ABOUT[k]}</small>
              </span>
            </button>
          ))}
          {conditions.length ? <div className="flow-menu__group">Only go on if</div> : null}
          {conditions.map((k) => (
            <button
              key={k}
              type="button"
              className="flow-menu__item"
              onClick={() => {
                close();
                onAdd({ part: "if", kind: k });
              }}
            >
              <FlowIcon name={CONDITION_ICONS[k]} />
              <span>{WORKFLOW_CONDITIONS[k].label}</span>
            </button>
          ))}
          {does.length + conditions.length ? null : (
            <p className="flow-menu__none">No step like that.</p>
          )}
        </>
      )}
    </Menu>
  );
}

/** A button and the small menu under it. Esc or a press elsewhere closes it. */
export function Menu({
  label,
  className,
  menuClass = "",
  trigger,
  onClose,
  children,
}: {
  /** For triggers that are only a drawing. */
  label?: string;
  className: string;
  menuClass?: string;
  trigger: ReactNode;
  onClose?: () => void;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const closed = useRef(onClose);
  closed.current = onClose;
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector(".flow-menu")?.scrollIntoView({ block: "nearest" });
    box.current?.querySelector<HTMLElement>(".flow-menu input, .flow-menu button")?.focus();
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      document.removeEventListener("keydown", key, true);
      closed.current?.();
    };
  }, [open]);
  return (
    <div className="flow-pop" ref={box} data-open={open || undefined}>
      <button
        ref={button}
        type="button"
        className={className}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        {trigger}
      </button>
      {open ? (
        <div className={`flow-menu ${menuClass}`}>{children(() => setOpen(false))}</div>
      ) : null}
    </div>
  );
}
