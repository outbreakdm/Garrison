"use client";

import type { QmEditPayload, QmHandFields, QmOperation } from "@garrison/db";
import { QM_ROLE_PERMISSIONS } from "@garrison/db/cards";
import { useRouter } from "next/navigation";
import {
  createContext,
  type FormEvent,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
} from "react";
import { handEdit } from "@/app/servers/[guildId]/quartermaster/actions";
import type { ItemValues } from "@/lib/qm-builder";
import { toast } from "../Toaster";

/**
 * Editing the server by hand in the Your server panel: add a channel, category or role, open
 * any of them to set it up, delete it or keep it. Each goes into the draft like the AI's own
 * changes do, waits there until it's applied, and uses no supplies.
 */

export interface EditItems {
  guildId: string;
  items: Record<string, ItemValues>;
  categories: { id: string; name: string }[];
  /** Roles a channel can be opened to: real ones and ones the draft makes. */
  roles: { id: string; name: string }[];
}
type Adding = { what: "channel" | "category" | "role"; parent: string | null } | null;

const Edit = createContext<(EditItems & { adding: Adding; setAdding: (a: Adding) => void }) | null>(
  null,
);

export function PanelEditing({ value, children }: { value: EditItems; children: ReactNode }) {
  const [adding, setAdding] = useState<Adding>(null);
  return <Edit.Provider value={{ ...value, adding, setAdding }}>{children}</Edit.Provider>;
}

/** Send one change to the draft; `done` runs once it's on its way. */
function useSend(guildId: string) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const send = useCallback(
    (change: QmEditPayload, done?: () => void) =>
      start(async () => {
        const r = await handEdit(guildId, change);
        if (!r.ok) {
          toast({ message: r.error, tone: "error" });
          return;
        }
        done?.();
        router.refresh();
      }),
    [guildId, router],
  );
  return [busy, send] as const;
}

const Plus = () => (
  <svg viewBox="0 0 16 16" width="13" height="13" stroke="currentColor" aria-hidden="true">
    <path d="M8 3v10M3 8h10" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
);

/** Find a row, and add one: the strip above the channels and the roles. */
export function PanelTools({ version }: { version: string }) {
  const edit = useContext(Edit);
  const field = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState("");
  // Rows are drawn by the server, so finding one hides the rest; a new draft is filtered again.
  // biome-ignore lint/correctness/useExhaustiveDependencies: version stands for the rows
  useEffect(() => {
    const panel = field.current?.closest("#qm-plan");
    if (!panel) return;
    const want = q.trim().toLowerCase().replace(/^[#@]/, "");
    for (const row of panel.querySelectorAll<HTMLElement>(".sp-row")) {
      const name = row.querySelector(".sp-row__name")?.textContent?.toLowerCase() ?? "";
      row.classList.toggle("is-off", Boolean(want) && !name.includes(want));
    }
    for (const cat of panel.querySelectorAll<HTMLDetailsElement>("details.sp-cat")) {
      const name = cat.querySelector(".sp-cat__name")?.textContent?.toLowerCase() ?? "";
      const inside = cat.querySelector(".sp-row:not(.is-off)") !== null;
      cat.classList.toggle("is-off", Boolean(want) && !inside && !name.includes(want));
      if (want && inside) cat.open = true;
    }
  }, [q, version]);
  return (
    <div className="aib-tools">
      <div className="aib-tools__row">
        <input
          ref={field}
          type="search"
          className="g-input aib-tools__find"
          placeholder="Find a channel or role"
          aria-label="Find a channel or role"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        {edit ? (
          <>
            {(["channel", "category", "role"] as const).map((what) => (
              <button
                key={what}
                type="button"
                className="aib-tools__add"
                data-what={what}
                aria-expanded={edit.adding?.what === what}
                aria-label={`New ${what}`}
                onClick={() =>
                  edit.setAdding(edit.adding?.what === what ? null : { what, parent: null })
                }
              >
                <Plus />
                {what[0]?.toUpperCase()}
                {what.slice(1)}
              </button>
            ))}
          </>
        ) : null}
      </div>
      {edit?.adding ? <AddForm key={`${edit.adding.what}${edit.adding.parent}`} /> : null}
    </div>
  );
}

function AddForm() {
  const edit = useContext(Edit);
  const [busy, send] = useSend(edit?.guildId ?? "");
  const id = useId();
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => {
    name.current?.focus();
    name.current?.scrollIntoView({ block: "nearest" });
  }, []);
  if (!edit?.adding) return null;
  const { what, parent } = edit.adding;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const kind: QmOperation["kind"] =
      what === "role"
        ? "create_role"
        : what === "category"
          ? "create_category"
          : f.get("type") === "voice"
            ? "create_voice_channel"
            : "create_text_channel";
    send(
      {
        change: "create",
        kind,
        name: String(f.get("name") ?? ""),
        parent: String(f.get("parent") ?? "") || null,
      },
      () => edit.setAdding(null),
    );
  };
  return (
    <form className="aib-add" onSubmit={submit}>
      <label className="g-field" htmlFor={`${id}n`}>
        <span className="field-label">New {what}</span>
        <input
          ref={name}
          className="g-input"
          id={`${id}n`}
          name="name"
          required
          maxLength={100}
          placeholder={what === "channel" ? "raid-signups" : what === "role" ? "Raider" : "Raids"}
        />
      </label>
      {what === "channel" ? (
        <div className="aib-form__pair">
          <label className="g-field" htmlFor={`${id}t`}>
            <span className="field-label">Type</span>
            <select className="g-input" id={`${id}t`} name="type">
              <option value="text">Text</option>
              <option value="voice">Voice</option>
            </select>
          </label>
          <CategoryPick id={`${id}p`} value={parent} />
        </div>
      ) : null}
      <div className="aib-form__do">
        <button
          type="button"
          className="g-btn g-btn--ghost g-btn--sm"
          onClick={() => edit.setAdding(null)}
        >
          Cancel
        </button>
        <button type="submit" className="g-btn g-btn--primary g-btn--sm" disabled={busy}>
          {busy ? "Adding…" : "Add to draft"}
        </button>
      </div>
    </form>
  );
}

function CategoryPick({ id, value }: { id: string; value: string | null }) {
  const edit = useContext(Edit);
  return (
    <label className="g-field" htmlFor={id}>
      <span className="field-label">Category</span>
      <select className="g-input" id={id} name="parent" defaultValue={value ?? ""}>
        <option value="">None</option>
        {edit?.categories.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The + on a category: a new channel, in it. */
export function AddHere({ parent, name }: { parent: string; name: string }) {
  const edit = useContext(Edit);
  if (!edit) return null;
  return (
    <button
      type="button"
      className="sp-tool"
      aria-label={`New channel in ${name}`}
      title="New channel here"
      onClick={(e) => {
        e.preventDefault();
        edit.setAdding({ what: "channel", parent });
      }}
    >
      <Plus />
    </button>
  );
}

/** Keep something the draft deletes, right on its row. */
export function KeepButton({ target, name }: { target: string; name: string }) {
  const edit = useContext(Edit);
  const [busy, send] = useSend(edit?.guildId ?? "");
  if (!edit) return null;
  return (
    <button
      type="button"
      className="aib-keep"
      disabled={busy}
      aria-label={`Keep ${name}`}
      onClick={(e) => {
        e.preventDefault();
        send({ change: "keep", target });
      }}
    >
      Keep
    </button>
  );
}

const onHash = (f: () => void) => {
  window.addEventListener("hashchange", f);
  return () => window.removeEventListener("hashchange", f);
};
const useHash = () =>
  useSyncExternalStore(
    onHash,
    () => window.location.hash.slice(1),
    () => "",
  );

/** Slow mode's steps, as Discord offers them. */
const SLOW: [number, string][] = [
  [0, "Off"],
  [5, "5 seconds"],
  [10, "10 seconds"],
  [15, "15 seconds"],
  [30, "30 seconds"],
  [60, "1 minute"],
  [120, "2 minutes"],
  [300, "5 minutes"],
  [600, "10 minutes"],
  [900, "15 minutes"],
  [1800, "30 minutes"],
  [3600, "1 hour"],
  [7200, "2 hours"],
  [21600, "6 hours"],
];
/** Most roles one channel can be opened to in a draft (the bot's MAX_PRIVATE_ROLES). */
const MAX_ROLES = 5;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * One item's settings, in its details: only the open one is drawn. Saving sends just what
 * changed into the draft, then goes back to the list, where the item shows what's new about it.
 */
export function ItemForm({ item: key, id }: { item: string; id: string }) {
  const edit = useContext(Edit);
  const open = useHash() === id;
  const v = edit?.items[key];
  if (!edit || !v || !open) return null;
  if (v.gone)
    return (
      <div className="aib-form__gone">
        <p>This draft deletes it. What's in it can't be brought back once it's applied.</p>
        <KeepButton target={v.target} name={v.name} />
      </div>
    );
  if (v.locked) return <p className="g-help">{v.locked}</p>;
  return <Fields key={`${key}${JSON.stringify(v)}`} v={v} edit={edit} />;
}

function Fields({ v, edit }: { v: ItemValues; edit: EditItems }) {
  const id = useId();
  const [busy, send] = useSend(edit.guildId);
  const [asking, setAsking] = useState(false);
  const [who, setWho] = useState(v.access.privateTo.length ? "some" : "all");
  const [post, setPost] = useState(v.access.readOnly ? "some" : "all");
  const [colored, setColored] = useState(v.color !== 0);
  const [error, setError] = useState<string | null>(null);
  const channel = v.type === "text" || v.type === "voice" || v.type === "other";
  const setUp = v.type === "text" || v.type === "voice";
  const back = () => {
    window.location.hash = "qm-plan";
  };

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (k: string) => String(f.get(k) ?? "").trim();
    const picked = (k: string) => f.getAll(k).map(String);
    const next: Partial<ItemValues> = { name: text("name") };
    if (channel) next.parent = text("parent") || null;
    if (v.type === "text") {
      next.topic = text("topic");
      next.slowmodeSeconds = Number(text("slow"));
      if (!v.isNew) next.nsfw = f.has("nsfw");
    }
    if (v.type === "voice") next.userLimit = Number(text("limit") || 0);
    if (setUp) {
      const privateTo = who === "some" ? picked("see") : [];
      const posters = post === "some" ? picked("post") : [];
      if (who === "some" && !privateTo.length)
        return setError("Pick at least one role that can see it.");
      if (privateTo.length > MAX_ROLES || posters.length > MAX_ROLES)
        return setError(`Pick up to ${MAX_ROLES} roles.`);
      next.access = { privateTo, readOnly: post === "some", posters };
    }
    if (v.type === "role") {
      next.color = colored ? Number.parseInt(text("color").slice(1), 16) : 0;
      next.hoist = f.has("hoist");
      next.mentionable = f.has("mentionable");
      next.permissions = picked("perm");
    }
    const sorted = (x: unknown) => (Array.isArray(x) ? [...x].sort() : x);
    const fields = Object.fromEntries(
      Object.entries(next).filter(([k, x]) => {
        const was = v[k as keyof ItemValues];
        if (k !== "access") return !same(sorted(x), sorted(was));
        const [a, b] = [x, was] as ItemValues["access"][];
        return (
          a?.readOnly !== b?.readOnly ||
          !same(sorted(a?.privateTo), sorted(b?.privateTo)) ||
          !same(sorted(a?.posters), sorted(b?.posters))
        );
      }),
    ) as QmHandFields;
    if (!Object.keys(fields).length) return back();
    setError(null);
    send({ change: "set", target: v.target, fields }, back);
  };
  const remove = () => send({ change: "delete", target: v.target }, back);
  const what = v.type === "role" ? "role" : v.type === "category" ? "category" : "channel";

  const roles = (name: string, chosen: string[], legend: string) => (
    <fieldset className="aib-form__roles">
      <legend className="sr-only">{legend}</legend>
      {edit.roles.map((r) => (
        <label key={r.id}>
          <input type="checkbox" name={name} value={r.id} defaultChecked={chosen.includes(r.id)} />
          <span>@{r.name}</span>
        </label>
      ))}
    </fieldset>
  );

  return (
    <form className="aib-form" onSubmit={submit}>
      <label className="g-field" htmlFor={`${id}n`}>
        <span className="field-label">Name</span>
        <input
          className="g-input"
          id={`${id}n`}
          name="name"
          defaultValue={v.name}
          maxLength={100}
          required
        />
      </label>
      {v.type === "text" ? (
        <label className="g-field" htmlFor={`${id}t`}>
          <span className="field-label">Topic</span>
          <textarea
            className="g-input"
            id={`${id}t`}
            name="topic"
            rows={2}
            maxLength={v.isNew ? 300 : 1000}
            defaultValue={v.topic}
            placeholder="Shown at the top of the channel"
          />
        </label>
      ) : null}
      {channel ? (
        <div className="aib-form__pair">
          <CategoryPick id={`${id}p`} value={v.parent} />
          {v.type === "text" ? (
            <label className="g-field" htmlFor={`${id}s`}>
              <span className="field-label">Slow mode</span>
              <select
                className="g-input"
                id={`${id}s`}
                name="slow"
                defaultValue={v.slowmodeSeconds}
              >
                {(SLOW.some(([n]) => n === v.slowmodeSeconds)
                  ? SLOW
                  : [...SLOW, [v.slowmodeSeconds, `${v.slowmodeSeconds} seconds`] as const]
                ).map(([n, label]) => (
                  <option key={n} value={n}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          ) : v.type === "voice" ? (
            <label className="g-field" htmlFor={`${id}l`}>
              <span className="field-label">Most people</span>
              <input
                className="g-input"
                id={`${id}l`}
                name="limit"
                type="number"
                min={0}
                max={99}
                defaultValue={v.userLimit || ""}
                placeholder="No limit"
              />
            </label>
          ) : null}
        </div>
      ) : null}
      {setUp ? (
        <>
          <div className="aib-form__block">
            <label className="g-field" htmlFor={`${id}w`}>
              <span className="field-label">Who can see it</span>
              <select
                className="g-input"
                id={`${id}w`}
                value={who}
                onChange={(e) => setWho(e.target.value)}
              >
                <option value="all">Everyone</option>
                <option value="some">Only some roles</option>
              </select>
            </label>
            {who === "some" ? roles("see", v.access.privateTo, "Roles that can see it") : null}
          </div>
          <div className="aib-form__block">
            <label className="g-field" htmlFor={`${id}o`}>
              <span className="field-label">
                {v.type === "voice" ? "Who can speak" : "Who can post"}
              </span>
              <select
                className="g-input"
                id={`${id}o`}
                value={post}
                onChange={(e) => setPost(e.target.value)}
              >
                <option value="all">Everyone who can see it</option>
                <option value="some">Staff, and roles you pick</option>
              </select>
            </label>
            {post === "some" ? roles("post", v.access.posters, "Roles that can post") : null}
          </div>
        </>
      ) : null}
      {v.type === "text" && !v.isNew ? (
        <Check name="nsfw" on={v.nsfw}>
          Age-restricted
        </Check>
      ) : null}
      {v.type === "role" ? (
        <>
          <div className="aib-form__color">
            <Check name="colored" on={colored} change={setColored}>
              Color
            </Check>
            {colored ? (
              <input
                type="color"
                name="color"
                aria-label="Role color"
                defaultValue={`#${(v.color || 0x99aab5).toString(16).padStart(6, "0")}`}
              />
            ) : null}
          </div>
          <Check name="hoist" on={v.hoist}>
            Show its members separately
          </Check>
          <Check name="mentionable" on={v.mentionable}>
            Anyone can mention it
          </Check>
          <fieldset className="aib-form__perms">
            <legend className="field-label">Server-wide permissions</legend>
            {Object.entries(QM_ROLE_PERMISSIONS).map(([k, p]) => (
              <Check key={k} name="perm" value={k} on={v.permissions.includes(k)}>
                {p.label}
              </Check>
            ))}
            <p className="g-help">Staff powers are only ever given in Discord.</p>
          </fieldset>
        </>
      ) : null}
      {error ? (
        <p className="notice" role="alert">
          {error}
        </p>
      ) : null}
      {asking ? (
        <div
          className="aib-form__ask"
          ref={(el) => el?.scrollIntoView({ block: "nearest" })}
          role="alertdialog"
          aria-label={`Delete ${v.name}?`}
        >
          <p>
            {v.type === "category"
              ? "The category goes when you apply the draft; its channels stay, outside any category."
              : v.type === "role"
                ? "The role goes from everyone who has it when you apply the draft. Undo can't bring it back."
                : "The channel and every message in it go when you apply the draft. Undo can't bring them back."}
          </p>
          <span>
            <button
              type="button"
              className="g-btn g-btn--ghost g-btn--sm"
              onClick={() => setAsking(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="g-btn g-btn--danger g-btn--sm"
              disabled={busy}
              onClick={remove}
            >
              Delete in this draft
            </button>
          </span>
        </div>
      ) : (
        <div className="aib-form__do">
          <button
            type="button"
            className="g-btn g-btn--ghost g-btn--sm aib-form__delete"
            disabled={busy}
            onClick={() => (v.isNew ? remove() : setAsking(true))}
          >
            {v.isNew ? "Take out of the draft" : `Delete ${what}`}
          </button>
          {v.touched ? (
            <button
              type="button"
              className="g-btn g-btn--ghost g-btn--sm"
              disabled={busy}
              onClick={() => send({ change: "keep", target: v.target }, back)}
            >
              Undo changes
            </button>
          ) : null}
          <button type="submit" className="g-btn g-btn--primary g-btn--sm" disabled={busy}>
            {busy ? "Saving…" : "Save to draft"}
          </button>
        </div>
      )}
    </form>
  );
}

function Check({
  name,
  value,
  on,
  change,
  children,
}: {
  name: string;
  value?: string;
  on: boolean;
  change?: (on: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="aib-check">
      <input
        type="checkbox"
        name={name}
        value={value}
        defaultChecked={on}
        onChange={change ? (e) => change(e.target.checked) : undefined}
      />
      <span>{children}</span>
    </label>
  );
}

/**
 * One feature setting's form, saved into the draft instead of live. The control inside is a
 * field named "value", or buttons that carry it.
 */
export function StageForm({
  guildId,
  module,
  field,
  kind,
  className,
  children,
}: {
  guildId: string;
  module: string;
  field: string;
  kind: string;
  className: string;
  children: ReactNode;
}) {
  const [busy, send] = useSend(guildId);
  return (
    <form
      className={className}
      data-busy={busy || undefined}
      action={(form) => {
        const raw = String(form.get("value") ?? "").trim();
        const value =
          kind === "bool"
            ? raw === "true"
            : kind === "int"
              ? raw === ""
                ? null
                : Number(raw)
              : raw || null;
        send({ change: "settings", module, values: { [field]: value } } as QmEditPayload);
      }}
    >
      {children}
    </form>
  );
}
