"use client";

import {
  newQuestionId,
  questionRoom,
  VERIFY_LIMITS,
  type VerifyQuestion,
} from "@garrison/db/cards";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { DiscordFrame } from "@/components/cards/CardPreview";
import { DiscordMarkdown } from "@/components/cards/markdown";
import { saveVerification } from "../settings/actions";
import type { Places } from "../workflows/draft";
import { FlowIcon, type FlowIconName } from "../workflows/FlowIcon";
import { Canvas, Presets, useCanvas, useFlowSave, useStay } from "../workflows/FlowKit";
import { Branch, Card, type CardTools, Line, Menu } from "../workflows/FlowMap";
import { FlowPanel, RolePick, Stepper, Tiles } from "../workflows/FlowPanel";

export interface VerifySaved {
  roleId: string;
  web: boolean;
  minAge: number;
  intro: string;
  questions: VerifyQuestion[];
  review: boolean;
  channelId: string;
}
interface VerifyDraft extends Omit<VerifySaved, "minAge"> {
  /** Null: no age check. A string while it's typed. */
  age: string | null;
}

/** The steps that can come and go. The bot always runs them in this order. */
const PARTS = ["age", "questions", "review"] as const;
type Part = (typeof PARTS)[number];
type Panel = "start" | Part | "role" | null;

const PART: Record<Part, { label: string; about: string; icon: FlowIconName }> = {
  age: { label: "Account age", about: "Turns brand-new accounts away", icon: "clock" },
  questions: { label: "Questions", about: "A short form, answers go to staff", icon: "form" },
  review: { label: "Staff approval", about: "Staff read the answers and decide", icon: "approved" },
};

const question = (label = "", help: string | null = null, long = false): VerifyQuestion => ({
  id: newQuestionId(),
  label,
  help,
  long,
});

const PRESETS: {
  key: string;
  group: string;
  name: string;
  about: string;
  age: string | null;
  asks?: [label: string, help: string | null, long: boolean][];
  review?: boolean;
}[] = [
  {
    key: "button",
    group: "Quick",
    name: "Just the button",
    about: "One press and they're in. Stops bots that never press anything.",
    age: null,
  },
  {
    key: "age",
    group: "Quick",
    name: "No brand-new accounts",
    about: "Accounts under a week old have to come back later.",
    age: "7",
  },
  {
    key: "ask",
    group: "Get to know them",
    name: "A few questions",
    about: "They answer, get in, and staff can read the answers.",
    age: null,
    asks: [
      ["What is your in-game name?", "Exactly as it shows in the game", false],
      ["How did you find us?", null, false],
    ],
  },
  {
    key: "review",
    group: "Get to know them",
    name: "Staff let them in",
    about: "Nobody gets in until staff approve their answers.",
    age: "7",
    asks: [
      ["What is your in-game name?", "Exactly as it shows in the game", false],
      ["Who invited you, or how did you find us?", null, false],
      ["Why do you want to join?", null, true],
    ],
    review: true,
  },
];

const load = (s: VerifySaved): VerifyDraft => {
  const { minAge, ...rest } = s;
  return { ...rest, age: minAge ? String(minAge) : null };
};
const fromPreset = (d: VerifyDraft, key: string): VerifyDraft => {
  const p = PRESETS.find((x) => x.key === key);
  if (!p) return d;
  const questions = (p.asks ?? []).map((q) => question(...q));
  return {
    ...d,
    age: p.age,
    questions,
    intro: questions.length ? d.intro : "",
    review: Boolean(p.review),
  };
};

const has = (d: VerifyDraft, part: Part) =>
  part === "age" ? d.age !== null : part === "questions" ? d.questions.length > 0 : d.review;

/** What the save action reads, as text, so two of them can be compared. */
function fieldsOf(d: VerifyDraft): Record<string, string> {
  return {
    verifyRoleId: d.roleId,
    verifyMinAccountAgeDays: d.age ?? "0",
    verifyWeb: d.web ? "on" : "",
    verifyQuestions: JSON.stringify(
      d.questions.map((q) => ({
        id: q.id,
        label: q.label.trim(),
        help: q.help?.trim() || null,
        long: q.long,
      })),
    ),
    verifyIntro: d.intro.trim(),
    verifyReview: d.review ? "on" : "",
    verifyAnswersChannelId: d.channelId,
  };
}
/** Saved together: the server checks them against each other. */
const ASKING = ["verifyQuestions", "verifyIntro", "verifyReview", "verifyAnswersChannelId"];

const SWITCHES = ["verifyWeb", "verifyReview"];

/** What keeps a step from being saved, in a sentence. */
function problems(d: VerifyDraft, places: Places): Partial<Record<Part, string>> {
  const out: Partial<Record<Part, string>> = {};
  const age = Number(d.age);
  if (d.age !== null && !(Number.isInteger(age) && age >= 1 && age <= 365))
    out.age = "Pick 1 to 365 days";
  if (d.questions.length) {
    const room = questionRoom(d.intro);
    if (d.questions.some((q) => !q.label.trim())) out.questions = "Write each question";
    else if (d.questions.length > room)
      out.questions = "Discord's form holds the intro and four questions";
    else if (!d.channelId) out.questions = "Pick where the answers go";
    else if (places.channels.length && !places.channels.some((c) => c.id === d.channelId))
      out.questions = "The answers channel was deleted. Pick another";
  }
  return out;
}

/**
 * Verification on a canvas: what a new member goes through, from pressing Verify to getting
 * the role, with each step's settings beside it. Same canvas as Workflows. Nothing saves until
 * Save; everything saves as one change, so one Undo takes it all back.
 */
export function VerifyFlow({
  guildId,
  saved,
  places,
}: {
  guildId: string;
  saved: VerifySaved;
  places: Places;
}) {
  const [draft, setDraft] = useState(() => load(saved));
  const [panel, setPanel] = useState<Panel>(null);
  const [presets, setPresets] = useState(false);
  const canvas = useCanvas();
  const { saving, error, setError, send } = useFlowSave(guildId);

  const now = fieldsOf(draft);
  const was = fieldsOf(load(saved));
  const changed = Object.keys(now).filter((k) => now[k] !== was[k]);
  const dirty = changed.length > 0;
  useStay(dirty);

  // What's saved changed (an undo, someone else): follow it, unless something is being
  // written here.
  const stamp = JSON.stringify(saved);
  const seen = useRef(stamp);
  const mine = useRef(now);
  mine.current = now;
  useEffect(() => {
    if (seen.current === stamp) return;
    const before = fieldsOf(load(JSON.parse(seen.current)));
    seen.current = stamp;
    if (JSON.stringify(before) === JSON.stringify(mine.current)) setDraft(load(JSON.parse(stamp)));
  }, [stamp]);

  const patch = (p: Partial<VerifyDraft>) => {
    setError(null);
    setDraft((d) => ({ ...d, ...p }));
  };
  const role = places.roles.find((r) => r.id === draft.roleId);
  const deleted = Boolean(draft.roleId) && places.roles.length > 0 && !role;
  const wrong = problems(draft, places);

  const save = (d: VerifyDraft = draft) => {
    const bad = problems(d, places);
    const first = PARTS.find((p) => bad[p]);
    if (first) {
      setPanel(first);
      return setError(`${bad[first]}.`);
    }
    const next = fieldsOf(d);
    const diff = Object.keys(next).filter((k) => next[k] !== was[k]);
    const own = diff.some((k) => ASKING.includes(k)) ? [...new Set([...diff, ...ASKING])] : diff;
    void send(
      saveVerification,
      {
        // A switch that's off isn't sent at all, as in a plain form.
        ...Object.fromEntries(
          own.flatMap((k) => (next[k] || !SWITCHES.includes(k) ? [[k, next[k] ?? ""]] : [])),
        ),
        _fields: own.join(","),
      },
      () => setPanel(null),
    );
  };
  /** The role is the switch: with none to give, verification is off. */
  const lastRole = useRef(saved.roleId);
  if (draft.roleId) lastRole.current = draft.roleId;
  const flip = () => {
    const next = { ...draft, roleId: draft.roleId ? "" : lastRole.current };
    if (!draft.roleId && !lastRole.current) return setPanel("role");
    patch({ roleId: next.roleId });
    if (!dirty) save(next);
  };

  const add = (part: Part) => {
    const questions = draft.questions.length ? draft.questions : [question()];
    patch(
      part === "age"
        ? { age: "7" }
        : part === "questions"
          ? { questions }
          : { questions, review: true },
    );
    setPanel(part === "review" && !draft.questions.length ? "questions" : part);
  };
  const remove = (part: Part) => {
    patch(
      part === "age"
        ? { age: null }
        : part === "questions"
          ? { questions: [], intro: "", review: false }
          : { review: false },
    );
    setPanel(null);
  };

  return (
    <section className="flowpage flowpage--tab" id="verification" aria-labelledby="verify-title">
      {/* What changes the server is joined to this form, so AccessGuard locks it for viewers. */}
      <form
        id="verify-flow-form"
        method="post"
        hidden
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      />
      <header className="flow-bar">
        <span className="flow-bar__mark">
          <FlowIcon name="shield" />
        </span>
        <div className="flow-bar__titles">
          <h2 id="verify-title">Verification</h2>
          <p>
            {draft.roleId ? "What new members go through to get in" : "Off: nobody is asked yet"}
          </p>
        </div>
        <div className="flow-bar__end">
          <label className="flow-power">
            <span>{draft.roleId ? "On" : "Off"}</span>
            <span className="switch set-switch">
              <input
                type="checkbox"
                form="verify-flow-form"
                aria-label="Verification is on"
                checked={Boolean(draft.roleId)}
                disabled={saving}
                onChange={flip}
              />
            </span>
          </label>
        </div>
      </header>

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
        </div>

        <Canvas state={canvas} open={panel}>
          <VerifyMap
            draft={draft}
            places={places}
            wrong={wrong}
            act={{ open: panel, onOpen: setPanel, onAdd: add, onRemove: remove }}
          />
        </Canvas>

        {panel === "start" ? (
          <FlowPanel key="start" title="Verify button" onClose={() => setPanel(null)}>
            <StartFields
              draft={draft}
              places={places}
              onChange={patch}
              hold={
                !saved.roleId
                  ? "Pick a role and save first, then post the button."
                  : dirty
                    ? "Save your changes first, then post the button."
                    : null
              }
            />
          </FlowPanel>
        ) : null}
        {panel === "age" && draft.age !== null ? (
          <FlowPanel
            key="age"
            title="Account age"
            onClose={() => setPanel(null)}
            onRemove={() => remove("age")}
          >
            <div className="g-field">
              <label className="field-label" htmlFor="verify-age">
                At least this many days old
              </label>
              <Stepper
                id="verify-age"
                max={365}
                value={draft.age}
                onChange={(age) => patch({ age })}
              />
            </div>
            <p className="flow-panel__note">
              Younger accounts are told when they can try again. Staff approval lets them in anyway.
            </p>
          </FlowPanel>
        ) : null}
        {panel === "questions" && draft.questions.length ? (
          <FlowPanel
            key="questions"
            title="Questions"
            onClose={() => setPanel(null)}
            onRemove={() => remove("questions")}
          >
            <QuestionFields draft={draft} places={places} onChange={patch} />
          </FlowPanel>
        ) : null}
        {panel === "review" && draft.review ? (
          <FlowPanel
            key="review"
            title="Staff approval"
            onClose={() => setPanel(null)}
            onRemove={() => remove("review")}
          >
            <p className="flow-panel__note">
              Each member's answers arrive in the staff channel with Approve and Deny. The role
              waits for Approve. You can also decide on this page.
            </p>
            <AnswersChannel draft={draft} places={places} onChange={patch} />
            <div className="flow-panel__preview">
              <span className="field-label">What staff see</span>
              <DiscordFrame channel={places.channels.find((c) => c.id === draft.channelId)?.name}>
                <div className="dc__content">
                  <strong>Verification answers</strong>
                  <br />
                  Waiting for staff
                  {draft.questions.slice(0, 2).map((q, i) => (
                    <p key={q.id}>
                      <strong>{q.label.trim() || `Question ${i + 1}`}</strong>
                      <br />
                      Their answer
                    </p>
                  ))}
                </div>
                <div className="verify-buttons">
                  <span className="verify-button verify-button--go">Approve</span>
                  <span className="verify-button verify-button--no">Deny</span>
                </div>
              </DiscordFrame>
            </div>
          </FlowPanel>
        ) : null}
        {panel === "role" ? (
          <FlowPanel key="role" title="Give a role" onClose={() => setPanel(null)}>
            <RolePick
              label="Role they get"
              value={draft.roleId}
              onPick={(roleId) => patch({ roleId })}
              places={places}
              safe
              none="Nothing: verification off"
            />
            {deleted ? (
              <p className="flow-panel__warn">
                That role was deleted, so nobody can verify. Pick another.
              </p>
            ) : null}
            <p className="flow-panel__note">
              Hide your channels from @everyone and open them to this role, so the rest of the
              server shows only after verifying. Roles with admin or moderation powers aren't in the
              list.
            </p>
          </FlowPanel>
        ) : null}
      </div>

      {dirty || error ? (
        <div className="flow-save" role={error ? "alert" : "status"}>
          <span className={error ? "flow-save__error" : undefined}>
            {error ?? "You have unsaved changes"}
          </span>
          {dirty ? (
            <>
              <button
                type="button"
                className="g-btn g-btn--ghost g-btn--sm"
                disabled={saving}
                onClick={() => {
                  setDraft(load(saved));
                  setPanel(null);
                  setError(null);
                }}
              >
                Discard
              </button>
              <button
                type="submit"
                form="verify-flow-form"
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
          items={PRESETS.map((p) => {
            const shown = fromPreset(draft, p.key);
            return { ...p, map: <VerifyMap draft={shown} places={places} wrong={{}} /> };
          })}
          onClose={() => setPresets(false)}
          onUse={(key) => {
            setPresets(false);
            patch(fromPreset(draft, key));
            setPanel(null);
            canvas.top();
          }}
        />
      ) : null}
    </section>
  );
}

interface MapActions {
  open: Panel;
  onOpen: (card: Panel) => void;
  onAdd: (part: Part) => void;
  onRemove: (part: Part) => void;
}

function VerifyMap({
  draft: d,
  places,
  wrong,
  act,
}: {
  draft: VerifyDraft;
  places: Places;
  wrong: Partial<Record<Part, string>>;
  act?: MapActions;
}) {
  const role = places.roles.find((r) => r.id === d.roleId);
  const channel = places.channels.find((c) => c.id === d.channelId);
  const n = d.questions.length;
  const tools = (card: Panel, part?: Part): CardTools | undefined =>
    act && {
      open: act.open === card,
      onOpen: () => act.onOpen(card),
      menu: part && [
        { label: "Edit", run: () => act.onOpen(card) },
        { label: "Delete", run: () => act.onRemove(part), danger: true },
      ],
    };
  /** The + after a card: the missing steps that run between it and the next one. */
  const addAfter = (part: Part | null): ReactNode => {
    if (!act) return null;
    const from = part ? PARTS.indexOf(part) + 1 : 0;
    const next = PARTS.findIndex((p, i) => i >= from && has(d, p));
    const missing = PARTS.slice(from, next < 0 ? undefined : next);
    if (!missing.length) return null;
    return (
      <Menu
        label="Add a step here"
        className="flow-add"
        menuClass="flow-menu--add"
        trigger={<FlowIcon name="plus" />}
      >
        {(close) =>
          missing.map((p) => (
            <button
              key={p}
              type="button"
              className="flow-menu__item"
              onClick={() => {
                close();
                act.onAdd(p);
              }}
            >
              <FlowIcon name={PART[p].icon} />
              <span>
                {PART[p].label}
                <small>{PART[p].about}</small>
              </span>
            </button>
          ))
        }
      </Menu>
    );
  };

  return (
    <div className="flow-map">
      <Card
        kind="start"
        icon="shield"
        words={{
          title: "Presses Verify",
          chip: d.web ? "Website" : "Discord",
          line: d.web ? "Signs in on a web page to finish" : "On the button you post in a channel",
        }}
        tools={tools("start")}
      />
      <Line>{addAfter(null)}</Line>
      {d.age !== null ? (
        <>
          <Card
            kind="if"
            icon={PART.age.icon}
            words={{
              title: "Account age",
              line: `At least ${d.age} ${d.age === "1" ? "day" : "days"} old`,
              missing: wrong.age,
            }}
            tools={tools("age", "age")}
          />
          <Branch stop="Try again later">{addAfter("age")}</Branch>
        </>
      ) : null}
      {n ? (
        <>
          <Card
            kind="step"
            icon={PART.questions.icon}
            words={{
              title: n === 1 ? "1 question" : `${n} questions`,
              chip: channel ? `#${channel.name}` : undefined,
              line: d.questions[0]?.label.trim() || "A short form",
              missing: wrong.questions,
            }}
            tools={tools("questions", "questions")}
          />
          <Line>{addAfter("questions")}</Line>
        </>
      ) : null}
      {d.review ? (
        <>
          <Card
            kind="if"
            icon={PART.review.icon}
            words={{ title: "Staff approval", line: "The role waits for a yes" }}
            ways={["Approve", "Deny"]}
            tools={tools("review", "review")}
          />
          <Branch stop="No role" />
        </>
      ) : null}
      <Card
        kind="step"
        icon="give"
        words={{
          title: "Give a role",
          chip: role ? `@${role.name}` : undefined,
          line: "Opens the rest of the server",
          missing: !d.roleId
            ? act && "Pick a role to turn this on"
            : !role && places.roles.length
              ? "That role was deleted. Pick another"
              : undefined,
        }}
        tools={tools("role")}
      />
    </div>
  );
}

interface FieldsProps {
  draft: VerifyDraft;
  places: Places;
  onChange: (p: Partial<VerifyDraft>) => void;
}

function StartFields({
  draft,
  places,
  onChange,
  hold,
}: FieldsProps & {
  /** Why the button can't be posted yet. */
  hold: string | null;
}) {
  const [channel, setChannel] = useState("");
  const names = {
    roles: new Map(places.roles.map((r) => [r.id, r.name])),
    channels: new Map<string, string>(),
  };
  const text = [
    `Press Verify to get ${draft.roleId ? `<@&${draft.roleId}>` : "the role"} and open the rest of the server.`,
    ...(Number(draft.age) > 0
      ? [`-# Accounts must be at least ${Number(draft.age)} days old.`]
      : []),
  ].join("\n");
  return (
    <>
      <Tiles
        label="They verify"
        name="verify-where"
        value={draft.web ? "web" : "discord"}
        options={[
          { key: "discord", label: "In Discord", icon: "hash" },
          { key: "web", label: "On the website", icon: "link" },
        ]}
        onPick={(k) => onChange({ web: k === "web" })}
      />
      {draft.web ? (
        <p className="flow-panel__note">
          The button opens a page where they sign in with Discord, with a captcha if the host set
          one up.
        </p>
      ) : null}
      <label className="g-field">
        <span className="field-label">Post the button in</span>
        <select
          className="g-input"
          name="channelId"
          form="post-verify-form"
          required
          value={channel}
          onChange={(e) => setChannel(e.target.value)}
        >
          <option value="">Pick a channel</option>
          {places.channels.map((c) => (
            <option key={c.id} value={c.id}>
              #{c.name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        form="post-verify-form"
        className="g-btn g-btn--secondary"
        disabled={Boolean(hold) || !channel}
      >
        Post Verify button
      </button>
      <p className="flow-panel__note">
        {hold ?? "Pick a channel new members can see. A button you posted before keeps working."}
      </p>
      <div className="flow-panel__preview">
        <span className="field-label">Preview</span>
        <DiscordFrame channel={places.channels.find((c) => c.id === channel)?.name}>
          <div className="dc__content">
            <strong>Verify to join in</strong>
            <br />
            <DiscordMarkdown text={text} names={names} />
          </div>
          <div className="verify-buttons">
            <span className="verify-button">Verify</span>
          </div>
        </DiscordFrame>
      </div>
    </>
  );
}

function AnswersChannel({ draft, places, onChange }: FieldsProps) {
  const gone = draft.channelId && !places.channels.some((c) => c.id === draft.channelId);
  return (
    <label className="g-field">
      <span className="field-label">Answers go to</span>
      <select
        className="g-input"
        value={draft.channelId}
        onChange={(e) => onChange({ channelId: e.target.value })}
      >
        <option value="">Pick a staff channel</option>
        {places.channels.map((c) => (
          <option key={c.id} value={c.id}>
            #{c.name}
          </option>
        ))}
        {gone ? <option value={draft.channelId}>Deleted channel</option> : null}
      </select>
      <span className="g-help">Only staff should see it. Answers are kept 30 days.</span>
    </label>
  );
}

const NO_NAMES = { roles: new Map<string, string>(), channels: new Map<string, string>() };

function QuestionFields({ draft, places, onChange }: FieldsProps) {
  const { questions: rows, intro } = draft;
  // A question just added takes the cursor, ready to type.
  const [added, setAdded] = useState<string | null>(null);
  const room = questionRoom(intro);
  const set = (i: number, patch: Partial<VerifyQuestion>) =>
    onChange({ questions: rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  return (
    <>
      <AnswersChannel draft={draft} places={places} onChange={onChange} />
      <ol className="verify-questions">
        {rows.map((q, i) => (
          <li key={q.id}>
            <div className="verify-questions__head">
              <span className="field-label">Question {i + 1}</span>
              {rows.length > 1 ? (
                <button
                  type="button"
                  className="flow-card__more"
                  aria-label={`Remove question ${i + 1}`}
                  onClick={() => onChange({ questions: rows.filter((_, j) => j !== i) })}
                >
                  <FlowIcon name="trash" />
                </button>
              ) : null}
            </div>
            <input
              className="g-input"
              aria-label={`Question ${i + 1}`}
              value={q.label}
              maxLength={VERIFY_LIMITS.label}
              placeholder="What is your in-game name?"
              // biome-ignore lint/a11y/noAutofocus: the question just added by the button below
              autoFocus={q.id === added}
              onChange={(e) => set(i, { label: e.target.value })}
            />
            <input
              className="g-input"
              aria-label={`Line under question ${i + 1}`}
              value={q.help ?? ""}
              maxLength={VERIFY_LIMITS.help}
              placeholder="A line under it (optional)"
              onChange={(e) => set(i, { help: e.target.value || null })}
            />
            <label className="check">
              <input
                type="checkbox"
                checked={q.long}
                onChange={(e) => set(i, { long: e.target.checked })}
              />
              <span>A paragraph to answer</span>
            </label>
          </li>
        ))}
      </ol>
      <div className="verify-questions__foot">
        <button
          type="button"
          className="g-btn g-btn--secondary g-btn--sm"
          disabled={rows.length >= room}
          onClick={() => {
            const q = question();
            onChange({ questions: [...rows, q] });
            setAdded(q.id);
          }}
        >
          <FlowIcon name="plus" /> Add a question
        </button>
        <span className="g-help">
          {rows.length} of {room}
        </span>
      </div>
      <label className="g-field">
        <span className="field-label">Intro (optional)</span>
        <textarea
          className="g-input"
          rows={3}
          maxLength={VERIFY_LIMITS.intro}
          value={intro}
          placeholder="Welcome! A few quick questions so we know who's joining."
          onChange={(e) => onChange({ intro: e.target.value })}
        />
        <span className="g-help">
          Shows above the questions and takes one of the form's five places. **Bold**, *italic* and
          links work.
        </span>
      </label>
      <div className="flow-panel__preview">
        <span className="field-label">Preview</span>
        <figure className="dc dc-form">
          <figcaption className="sr-only">Discord's form, as members see it</figcaption>
          <p className="dc-form__title">Before you join</p>
          {intro.trim() ? (
            <div className="dc-form__intro">
              <DiscordMarkdown text={intro} names={NO_NAMES} />
            </div>
          ) : null}
          {rows.map((q, i) => (
            <div className="dc-form__field" key={q.id}>
              <span className="dc-form__label">
                {q.label.trim() || `Question ${i + 1}`}
                <span className="dc-form__req" aria-hidden="true">
                  *
                </span>
              </span>
              {q.help ? <span className="dc-form__help">{q.help}</span> : null}
              <span className={q.long ? "dc-form__box dc-form__box--long" : "dc-form__box"} />
            </div>
          ))}
          <div className="dc-form__foot">
            <span className="dc-form__cancel">Cancel</span>
            <span className="dc-form__submit">Submit</span>
          </div>
        </figure>
      </div>
    </>
  );
}
