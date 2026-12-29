"use client";

import type { Workflow } from "@garrison/db/cards";
import { workflowWords } from "@garrison/db/cards";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { PlusIcon } from "@/components/ListHead";
import { ListRow, ListRows } from "@/components/ListRow";
import { NavIcon } from "@/components/NavIcon";
import { SettingEmpty, SettingRow, SettingRows } from "@/components/SettingRow";
import { removeWorkflow, saveWorkflow } from "./actions";
import {
  BLANK,
  bodyOf,
  conditionWords,
  type Draft,
  load,
  type Needs,
  newKey,
  type Places,
  PRESETS,
  problemOf,
  type Start,
  startOf,
  startWords,
  stepWords,
} from "./draft";
import { FlowIcon } from "./FlowIcon";
import { Canvas, Presets, useCanvas, useFlowSave, useStay } from "./FlowKit";
import { type Added, FlowMap, Menu } from "./FlowMap";
import { ConditionFields, FlowPanel, StartFields, StepFields } from "./FlowPanel";
import { TryIt } from "./TryIt";

export interface RunRow {
  id: string;
  workflowId: string;
  workflowName: string;
  username: string;
  problem: string | null;
  when: string;
}

type Panel = "start" | "runs" | "try" | number | null;

/**
 * The Workflows page: one workflow at a time on a canvas, drawn as it runs, with its settings
 * beside it. List shows them all as lines, with the latest runs. Nothing saves until Save (the
 * on/off switch of an unchanged workflow saves itself). Every save goes through the server's
 * checks and Settings history, like the rest of the dashboard.
 */
export function WorkflowBuilder({
  guildId,
  server,
  flows,
  limit,
  max,
  counts,
  runs,
  places,
  needs,
}: {
  guildId: string;
  server: string;
  flows: Workflow[];
  /** How many this server's plan runs, and how many Pro does. */
  limit: number;
  max: number;
  /** Runs in the last 7 days, by workflow. */
  counts: Record<string, number>;
  runs: RunRow[];
  places: Places;
  needs: Needs;
}) {
  const params = useSearchParams();
  const full = flows.length >= limit;
  const [draft, setDraft] = useState<Draft>(() => {
    if (params.get("edit") === "new" && !full) return load(BLANK);
    const one = flows.find((f) => f.id === params.get("flow")) ?? flows[0];
    return load(one ? startOf(one) : BLANK);
  });
  const [base, setBase] = useState(() => bodyOf(draft));
  const [panel, setPanel] = useState<Panel>(null);
  const [view, setView] = useState<"canvas" | "list">("canvas");
  const canvas = useCanvas(view);
  const [presets, setPresets] = useState(false);
  const { saving, error, setError, send: post } = useFlowSave(guildId);
  /** What waits for the answer to "you have unsaved changes" or "delete it?". */
  const [ask, setAsk] = useState<{ kind: "leave"; go: () => void } | { kind: "delete" } | null>(
    null,
  );

  const body = bodyOf(draft);
  const dirty = body !== base;
  const at = flows.findIndex((f) => f.id === draft.id);
  const paused = at >= limit;
  const now = useRef({ draft, dirty });
  now.current = { draft, dirty };

  const show = (start: Start, from: Start = start) => {
    const next = load(start);
    setDraft(next);
    setBase(bodyOf(load(from)));
    setPanel(null);
    setError(null);
    setAsk(null);
    canvas.top();
  };
  const leave = (go: () => void) => {
    if (dirty) setAsk({ kind: "leave", go });
    else go();
  };
  const pick = (f: Workflow) => {
    setView("canvas");
    if (f.id !== draft.id) leave(() => show(startOf(f)));
  };
  const blank = () =>
    leave(() => {
      setView("canvas");
      show(BLANK);
      setPanel("start");
    });

  // The search palette and links say ?edit=new, also while this page is already open.
  const wantsNew = params.get("edit") === "new";
  const newRef = useRef(blank);
  newRef.current = blank;
  useEffect(() => {
    if (!wantsNew) return;
    if (!full) newRef.current();
    const url = new URL(window.location.href);
    url.searchParams.delete("edit");
    window.history.replaceState(null, "", url);
  }, [wantsNew, full]);

  // What's saved changed (a save, an undo, someone else): follow it, unless something is
  // being written here.
  const stamp = JSON.stringify(flows);
  const seen = useRef(stamp);
  const added = useRef(false);
  const showRef = useRef(show);
  showRef.current = show;
  useEffect(() => {
    if (seen.current === stamp) return;
    const before = new Set((JSON.parse(seen.current) as Workflow[]).map((f) => f.id));
    seen.current = stamp;
    const list = JSON.parse(stamp) as Workflow[];
    const mine = now.current;
    if (added.current) {
      const fresh = list.find((f) => !before.has(f.id));
      added.current = false;
      if (fresh) showRef.current(startOf(fresh));
      return;
    }
    if (mine.dirty || !mine.draft.id) return;
    const same = list.find((f) => f.id === mine.draft.id) ?? list[0];
    showRef.current(same ? startOf(same) : BLANK);
  }, [stamp]);

  useStay(dirty);
  const send = (...[run, fields, done]: Parameters<typeof post>) => {
    setAsk(null);
    return post(run, fields, done, () => {
      added.current = false;
    });
  };
  const save = (d: Draft = draft) => {
    // Open the first card that isn't finished, rather than only saying so.
    const card =
      (startWords(d, places).missing && ("start" as const)) ||
      d.conditions.find((c) => conditionWords(c, places).missing)?.key ||
      d.steps.find((s) => stepWords(s, places).missing)?.key;
    if (card) {
      setView("canvas");
      setPanel(card);
      return setError(problemOf(d, places, {}));
    }
    if (!d.steps.length) return setError("Add at least one thing for Garrison to do.");
    added.current = !d.id;
    const sent = bodyOf(d);
    void send(saveWorkflow, { id: d.id, workflow: sent }, () => {
      setBase(sent);
      setPanel(null);
    });
  };
  const flip = () => {
    const next = { ...draft, enabled: !draft.enabled };
    setDraft(next);
    if (draft.id && !dirty) save(next);
  };
  const discard = () => {
    const go = ask?.kind === "leave" ? ask.go : null;
    if (go) return go();
    const saved = flows.find((f) => f.id === draft.id);
    show(saved ? startOf(saved) : BLANK);
  };

  const patch = (p: Partial<Draft>) => {
    setError(null);
    setDraft((d) => ({ ...d, ...p }));
  };
  const add = (place: number, what: Added) => {
    const key = newKey();
    const n = draft.conditions.length;
    if (what.part === "if")
      patch({
        conditions: draft.conditions.toSpliced(place, 0, { key, kind: what.kind, value: "" }),
      });
    else
      patch({
        steps: draft.steps.toSpliced(place - n, 0, {
          key,
          kind: what.kind,
          ...(what.kind === "wait" ? { minutes: 5 } : {}),
        }),
      });
    setPanel(key);
  };
  /** Run on whichever list holds the card. */
  const edit = (key: number, change: <T extends { key: number }>(l: T[], i: number) => T[]) => {
    const i = draft.conditions.findIndex((c) => c.key === key);
    if (i >= 0) return patch({ conditions: change(draft.conditions, i) });
    patch({
      steps: change(
        draft.steps,
        draft.steps.findIndex((s) => s.key === key),
      ),
    });
  };
  const remove = (key: number) => {
    edit(key, (l, i) => l.toSpliced(i, 1));
    if (panel === key) setPanel(null);
  };

  const condition = draft.conditions.find((c) => c.key === panel);
  const doing = draft.steps.find((s) => s.key === panel);
  const myRuns = draft.id ? runs.filter((r) => r.workflowId === draft.id) : [];
  const title = draft.name.trim() || (draft.id ? "Workflow" : "New workflow");
  const fullNote = `${flows.length} of ${limit} used${limit < max ? `. Pro keeps ${max}` : ""}.`;
  const nameOf = (id: string) => {
    const channel = places.channels.find((c) => c.id === id);
    if (channel) return `#${channel.name}`;
    const role = places.roles.find((r) => r.id === id);
    return role ? `@${role.name}` : "something deleted";
  };

  return (
    <div className="flowpage" id="workflows">
      {/* What changes the server is joined to this form, so AccessGuard locks it for viewers. */}
      <form
        id="flow-form"
        method="post"
        hidden
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      />
      <header className="flow-bar">
        <span className="flow-bar__mark">
          <NavIcon name="workflows" />
        </span>
        <div className="flow-bar__titles">
          <h1>Workflows</h1>
          <Menu
            className="flow-bar__switch"
            menuClass="flow-menu--flows"
            trigger={
              <>
                <span>{title}</span>
                <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                  <path
                    d="M2.5 4.5L6 8l3.5-3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                  />
                </svg>
              </>
            }
          >
            {(close) => (
              <>
                {flows.map((f, i) => (
                  <button
                    key={f.id}
                    type="button"
                    className="flow-menu__item"
                    aria-current={f.id === draft.id || undefined}
                    onClick={() => {
                      close();
                      pick(f);
                    }}
                  >
                    <span className="flow-dot" data-on={(f.enabled && i < limit) || undefined} />
                    <span>
                      {f.name}
                      <small>
                        {i >= limit
                          ? "Paused by your plan"
                          : f.enabled
                            ? `${counts[f.id] ?? 0} run${counts[f.id] === 1 ? "" : "s"} in 7 days`
                            : "Off"}
                      </small>
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  className="flow-menu__item"
                  disabled={full}
                  title={full ? fullNote : undefined}
                  onClick={() => {
                    close();
                    blank();
                  }}
                >
                  <FlowIcon name="plus" />
                  <span>
                    New workflow
                    {full ? <small>{fullNote}</small> : null}
                  </span>
                </button>
              </>
            )}
          </Menu>
        </div>
        <fieldset className="seg seg--inline flow-bar__view" aria-label="View">
          <button
            type="button"
            className="seg__button"
            aria-pressed={view === "canvas"}
            onClick={() => setView("canvas")}
          >
            Visual
          </button>
          <button
            type="button"
            className="seg__button"
            aria-pressed={view === "list"}
            onClick={() => setView("list")}
          >
            List
          </button>
        </fieldset>
        <div className="flow-bar__end">
          <button
            type="button"
            className="g-btn g-btn--secondary g-btn--sm"
            aria-pressed={panel === "runs"}
            onClick={() => {
              setView("canvas");
              setPanel(panel === "runs" ? null : "runs");
            }}
          >
            <FlowIcon name="runs" /> Runs
            <span className="count">{myRuns.length}</span>
          </button>
          <button
            type="button"
            className="g-btn g-btn--secondary g-btn--sm"
            aria-pressed={panel === "try"}
            onClick={() => {
              setView("canvas");
              setPanel(panel === "try" ? null : "try");
            }}
          >
            Try it
          </button>
          <label className="flow-power">
            <span>{paused ? "Paused" : draft.enabled ? "On" : "Off"}</span>
            <span className="switch set-switch">
              <input
                type="checkbox"
                form="flow-form"
                aria-label={`${title} is on`}
                checked={draft.enabled}
                disabled={saving}
                onChange={flip}
              />
            </span>
          </label>
        </div>
      </header>

      {view === "list" ? (
        <div className="flow-list">
          <section className="g-card" aria-labelledby="flows-title">
            <div className="card-head">
              <h2 className="card-title" id="flows-title">
                Your workflows
              </h2>
              <span className="count">
                {flows.length} of {limit}
              </span>
              <button
                type="button"
                className="g-btn g-btn--secondary g-btn--sm"
                disabled={full}
                title={full ? fullNote : undefined}
                onClick={blank}
              >
                <PlusIcon /> New workflow
              </button>
            </div>
            {flows.length ? (
              <SettingRows>
                {flows.map((f, i) => {
                  const off = !f.enabled || i >= limit;
                  const n = counts[f.id] ?? 0;
                  const words = workflowWords(f, nameOf);
                  return (
                    <SettingRow
                      key={f.id}
                      name={f.name}
                      help={
                        <>
                          {words.when}
                          {words.conditions.length ? ` if ${words.conditions.join(" and ")}` : ""}
                          {words.steps.map((s) => ` → ${s}`).join("")}
                        </>
                      }
                      warn={off ? null : problemOf(startOf(f), places, needs)}
                      value={
                        i >= limit
                          ? "Paused"
                          : off
                            ? "Off"
                            : n
                              ? `${n.toLocaleString("en-US")} run${n === 1 ? "" : "s"} · 7 d`
                              : "On"
                      }
                      off={off}
                      control={
                        <button
                          type="button"
                          className="g-btn g-btn--secondary g-btn--sm"
                          aria-label={`Open ${f.name}`}
                          onClick={() => pick(f)}
                        >
                          Open
                        </button>
                      }
                    />
                  );
                })}
              </SettingRows>
            ) : (
              <SettingEmpty>
                Nothing here yet. Start from a preset, or ask the AI assistant for one in your own
                words.
              </SettingEmpty>
            )}
          </section>
          <section className="g-card" aria-labelledby="runs-title">
            <h2 className="card-title" id="runs-title">
              Recent runs
            </h2>
            <Runs runs={runs.slice(0, 12)} named />
          </section>
        </div>
      ) : (
        <div className="flow-stage" data-panel={panel !== null || undefined}>
          <div className="flow-tools">
            <button
              type="button"
              className="g-btn g-btn--secondary g-btn--sm"
              onClick={() => setPresets(true)}
            >
              <FlowIcon name="grid" /> Presets
            </button>
            <button
              type="button"
              className="g-btn g-btn--secondary g-btn--sm"
              aria-pressed={canvas.compact}
              onClick={() => canvas.setCompact((c) => !c)}
            >
              <FlowIcon name="compact" /> Compact
            </button>
            {draft.id ? (
              <button
                type="button"
                form="flow-form"
                className="g-btn g-btn--secondary g-btn--sm"
                onClick={() => setAsk({ kind: "delete" })}
              >
                <FlowIcon name="trash" /> Delete
              </button>
            ) : null}
            <button
              type="button"
              className="g-btn g-btn--secondary g-btn--sm"
              aria-label="New workflow"
              disabled={full}
              title={full ? fullNote : "New workflow"}
              onClick={blank}
            >
              <FlowIcon name="plus" />
            </button>
          </div>

          <Canvas
            state={canvas}
            open={typeof panel === "number" || panel === "start" ? panel : null}
          >
            <FlowMap
              draft={draft}
              places={places}
              needs={needs}
              act={{
                open: typeof panel === "number" || panel === "start" ? panel : null,
                onOpen: setPanel,
                onAdd: add,
                onCopy: (key) =>
                  edit(key, (l, i) =>
                    l.flatMap((x, j) => (j === i ? [x, { ...x, key: newKey() }] : [x])),
                  ),
                onMove: (key, by) =>
                  edit(key, (l, i) => {
                    const next = l.toSpliced(i, 1);
                    next.splice(i + by, 0, ...l.slice(i, i + 1));
                    return next;
                  }),
                onRemove: remove,
              }}
            />
          </Canvas>

          {panel === "start" ? (
            <FlowPanel key="start" title="What starts it" onClose={() => setPanel(null)}>
              <StartFields draft={draft} places={places} needs={needs} onChange={patch} />
            </FlowPanel>
          ) : null}
          {condition ? (
            <FlowPanel
              key={condition.key}
              title="Condition"
              onClose={() => setPanel(null)}
              onRemove={() => remove(condition.key)}
            >
              <ConditionFields
                condition={condition}
                places={places}
                onChange={(p) =>
                  edit(condition.key, (l, i) => l.map((x, j) => (j === i ? { ...x, ...p } : x)))
                }
              />
            </FlowPanel>
          ) : null}
          {doing ? (
            <FlowPanel
              key={doing.key}
              title={stepWords(doing, places).title}
              onClose={() => setPanel(null)}
              onRemove={() => remove(doing.key)}
            >
              <StepFields
                step={doing}
                event={draft.event}
                server={server}
                places={places}
                onChange={(p) =>
                  edit(doing.key, (l, i) => l.map((x, j) => (j === i ? { ...x, ...p } : x)))
                }
              />
            </FlowPanel>
          ) : null}
          {panel === "runs" ? (
            <FlowPanel key="runs" title="Recent runs" onClose={() => setPanel(null)}>
              <Runs runs={myRuns} />
            </FlowPanel>
          ) : null}
          {panel === "try" ? (
            <FlowPanel key="try" title="Try it" onClose={() => setPanel(null)}>
              <TryIt draft={draft} server={server} places={places} />
            </FlowPanel>
          ) : null}
        </div>
      )}

      {dirty || error || ask ? (
        <div className="flow-save" role={error ? "alert" : "status"}>
          <span className={error ? "flow-save__error" : undefined}>
            {ask?.kind === "delete"
              ? `Delete ${title}?`
              : (error ??
                (ask ? "Save or discard your changes first" : "You have unsaved changes"))}
          </span>
          {ask?.kind === "delete" ? (
            <>
              <button
                type="button"
                className="g-btn g-btn--ghost g-btn--sm"
                onClick={() => setAsk(null)}
              >
                Keep it
              </button>
              <button
                type="button"
                form="flow-form"
                className="g-btn g-btn--danger g-btn--sm"
                disabled={saving}
                onClick={() =>
                  void send(removeWorkflow, { id: draft.id }, () => {
                    const next = flows.find((f) => f.id !== draft.id);
                    show(next ? startOf(next) : BLANK);
                  })
                }
              >
                Delete
              </button>
            </>
          ) : dirty ? (
            <>
              <button
                type="button"
                className="g-btn g-btn--ghost g-btn--sm"
                disabled={saving}
                onClick={discard}
              >
                Discard
              </button>
              <button
                type="submit"
                form="flow-form"
                className="g-btn g-btn--primary g-btn--sm"
                disabled={saving}
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="g-btn g-btn--ghost g-btn--sm"
              onClick={() => setError(null)}
            >
              OK
            </button>
          )}
        </div>
      ) : null}

      {presets ? (
        <Presets
          items={PRESETS.map((p) => ({
            key: p.key,
            group: p.group,
            name: p.start.name,
            about: p.about,
            map: <FlowMap draft={load(p.start)} places={places} needs={{}} />,
          }))}
          blocked={full ? fullNote : null}
          onClose={() => setPresets(false)}
          onUse={(key) => {
            const start = PRESETS.find((p) => p.key === key)?.start;
            setPresets(false);
            if (!start) return;
            leave(() => {
              setView("canvas");
              show(start, BLANK);
            });
          }}
        />
      ) : null}
    </div>
  );
}

function Runs({ runs, named = false }: { runs: RunRow[]; named?: boolean }) {
  if (!runs.length)
    return <p className="g-help">Each run shows here with who it ran for. Kept 30 days.</p>;
  return (
    <ListRows>
      {runs.map((r) => (
        <ListRow
          key={r.id}
          name={r.username}
          detail={
            named || r.problem ? (
              <>
                {named ? r.workflowName : null}
                {r.problem ? <span className="flow-problem">{r.problem}</span> : null}
              </>
            ) : (
              "Every step worked"
            )
          }
          meta={r.when}
        />
      ))}
    </ListRows>
  );
}
