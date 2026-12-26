"use client";

import {
  blankCard,
  type CustomCard,
  DEFAULT_WELCOME,
  type Entitlements,
  isPresetBackground,
  JOIN_ROLES_MAX,
  lockedCardFields,
  parseCard,
  RANK_BACKGROUNDS,
  restoreLockedCard,
  WELCOME_IMAGE_BOTTOM,
  WELCOME_IMAGE_TOP,
  WELCOME_PLACEHOLDERS,
  type WelcomeConfig,
} from "@garrison/db/cards";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AccentField, CardEditor, ProNotice, ProTag } from "@/components/cards/CardEditor";
import { NavIcon } from "@/components/NavIcon";
import type { Places } from "../workflows/draft";
import { FlowIcon, type FlowIconName } from "../workflows/FlowIcon";
import {
  Canvas,
  type PresetItem,
  Presets,
  useCanvas,
  useFlowSave,
  useFollow,
  useStay,
} from "../workflows/FlowKit";
import { Card, type CardTools, Line, Menu } from "../workflows/FlowMap";
import { FlowPanel } from "../workflows/FlowPanel";
import { saveWelcome } from "./actions";
import { WelcomeImageFields } from "./WelcomeImage";
import { type PickedImage, type SampleMember, WelcomePreview } from "./WelcomePreview";

/** What happens on a join, in the bot's order; then what happens when someone leaves. */
const JOINS = ["roles", "join", "image", "dm"] as const;
type Step = (typeof JOINS)[number] | "leave";
type View = "joins" | "leaves";
type Panel = Step | "start" | null;
type CardStep = "join" | "leave" | "dm";

const STEP: Record<Step, { label: string; about: string; icon: FlowIconName }> = {
  roles: { label: "Give roles", about: "As soon as they join", icon: "give" },
  join: { label: "Welcome card", about: "Posted in a channel", icon: "hash" },
  image: { label: "Welcome image", about: "Their avatar and name, drawn", icon: "image" },
  dm: { label: "Welcome DM", about: "A private message from Garrison", icon: "mail" },
  leave: { label: "Leave card", about: "Posted in a channel", icon: "hash" },
};
const CARDS = {
  join: { on: "joinEnabled", card: "joinCard", channel: "joinChannelId" },
  leave: { on: "leaveEnabled", card: "leaveCard", channel: "leaveChannelId" },
  dm: { on: "dmEnabled", card: "dmCard", channel: null },
} as const;
const isCard = (s: Step): s is CardStep => s === "join" || s === "leave" || s === "dm";

const has = (d: WelcomeConfig, s: Step) =>
  s === "roles"
    ? d.joinRoleIds.length > 0
    : s === "image"
      ? d.joinEnabled && d.joinImage !== null
      : d[CARDS[s].on];

const line = (v: string | null, standard: string) => {
  const t = (v ?? "").replace(/\s+/g, " ").trim();
  return t && t !== standard ? t : null;
};
/** A card as the server tidies it (spaces at the ends go); one it would refuse stays as typed. */
const tidy = (card: CustomCard) => {
  const parsed = parseCard(card);
  return parsed.ok ? parsed.value : card;
};
/** The draft as it would be saved, so two of them can be compared. */
const bodyOf = (d: WelcomeConfig): WelcomeConfig => ({
  ...d,
  joinCard: tidy(d.joinCard),
  leaveCard: tidy(d.leaveCard),
  dmCard: tidy(d.dmCard),
  joinRoleIds: [...new Set(d.joinRoleIds.filter(Boolean))],
  joinImageTop: line(d.joinImageTop, WELCOME_IMAGE_TOP),
  joinImageBottom: line(d.joinImageBottom, WELCOME_IMAGE_BOTTOM),
});
const KEYS = Object.keys(DEFAULT_WELCOME) as (keyof WelcomeConfig)[];

export interface WelcomeRole {
  id: string;
  name: string;
  /** Has no moderation or admin powers, and isn't a bot's own. */
  safe: boolean;
  /** Sits above Garrison's own role, so it can't be given. */
  above: boolean;
}

interface Preset {
  key: string;
  group: string;
  name: string;
  about: string;
  title?: string;
  text: string;
  /** Pro parts. */
  image?: "card" | "alone";
  dm?: boolean;
  roles?: boolean;
}
const PRESETS: Preset[] = [
  {
    key: "hello",
    group: "Quick",
    name: "A simple hello",
    about: "One card with their name and member number.",
    text: "Glad you're here, {user}. You're member {count}.",
  },
  {
    key: "rules",
    group: "Quick",
    name: "Hello and a first role",
    about: "They get a role at once, and the card says what to do next.",
    text: "Hey {user}. Read the rules, then say hello and tell us what you play.",
    roles: true,
  },
  {
    key: "picture",
    group: "With a picture",
    name: "Just the picture",
    about: "Their avatar and name on a drawn banner, with a mention above it.",
    text: "Glad you're here, {user}. You're member {count}.",
    image: "alone",
  },
  {
    key: "full",
    group: "With a picture",
    name: "The full welcome",
    about: "A role, a card with their picture, and a DM with what to do first.",
    text: "Everyone say hi to {user}, member {count}.",
    image: "card",
    dm: true,
    roles: true,
  },
];
const FIRST_IMAGE = Object.keys(RANK_BACKGROUNDS)[0] ?? "garrison";

function fromPreset(d: WelcomeConfig, p: Preset): WelcomeConfig {
  return {
    ...d,
    joinEnabled: true,
    joinCard: {
      ...blankCard(p.title ?? "Welcome to {server}"),
      blocks: [{ kind: "text", text: p.text }],
    },
    joinImage: p.image ? d.joinImage || FIRST_IMAGE : null,
    joinImageAlone: p.image === "alone",
    joinRoleIds: p.roles ? (d.joinRoleIds.length ? d.joinRoleIds : [""]) : [],
    dmEnabled: Boolean(p.dm),
  };
}

interface Props {
  guildId: string;
  saved: WelcomeConfig;
  ent: Entitlements;
  channels: Places["channels"];
  roles: WelcomeRole[];
  /** The role verification gives, when it's on. */
  verifyRole: string | null;
  sample: SampleMember;
}

/**
 * Welcome on a canvas: what happens when someone joins and when someone leaves, with each
 * step's settings beside it. Same canvas as Workflows. Nothing saves until Save; both flows save
 * as one change, so one Undo takes it all back. Turning a card off keeps its wording.
 */
export function WelcomeFlow({ guildId, saved, ent, channels, roles, verifyRole, sample }: Props) {
  const [draft, setDraft] = useState(saved);
  const [view, setView] = useState<View>("joins");
  const [panel, setPanel] = useState<Panel>(null);
  const [presets, setPresets] = useState(false);
  const canvas = useCanvas(view);
  const { saving, error, setError, send } = useFlowSave(guildId);

  const now = bodyOf(draft);
  const was = bodyOf(saved);
  const same = (k: keyof WelcomeConfig) => JSON.stringify(now[k]) === JSON.stringify(was[k]);
  // A step just added and still empty (a role not picked yet) also counts as a change.
  const changed = KEYS.filter((k) => !same(k));
  const dirty = changed.length > 0 || draft.joinRoleIds.length !== now.joinRoleIds.length;
  useStay(dirty);
  const follow = useFollow(saved, draft, bodyOf, setDraft);

  const patch = (p: Partial<WelcomeConfig>) => {
    setError(null);
    setDraft((d) => ({ ...d, ...p }));
  };
  const lockedIn = (s: CardStep) =>
    lockedCardFields(draft[CARDS[s].card], ent, saved[CARDS[s].card]);

  /** What keeps a step from being saved, in a sentence. */
  const wrong = (s: Step): string | undefined => {
    if (!has(draft, s)) return undefined;
    if (s === "roles") return now.joinRoleIds.length ? undefined : "Pick a role";
    if (s === "image") return draft.joinImage ? undefined : "Paste the image's link";
    const channel = CARDS[s].channel;
    if (channel && !draft[channel]) return "Pick a channel";
    return lockedIn(s).length ? "Undo the Pro changes to save" : undefined;
  };
  /** What stops a saved step from working. */
  const note = (s: Step): string | undefined => {
    if (!has(draft, s)) return undefined;
    if (s === "roles") {
      const picked = now.joinRoleIds.map((id) => roles.find((r) => r.id === id));
      if (roles.length && picked.some((r) => !r)) return "A role was deleted. Pick another";
      const high = picked.find((r) => r?.above);
      if (high) return `Garrison's role sits below @${high.name}, so it can't give it`;
      if (now.joinRoleIds.length > ent["welcome.roles"])
        return `Only the first ${ent["welcome.roles"] === 1 ? "is" : `${ent["welcome.roles"]} are`} given on Free`;
      return undefined;
    }
    if (s === "image") return ent["welcome.image"] ? undefined : "Saved on Pro, paused on Free";
    if (s === "dm") return ent["welcome.dm"] ? undefined : "Saved on Pro, paused on Free";
    const id = draft[CARDS[s].channel as "joinChannelId" | "leaveChannelId"];
    return id && channels.length && !channels.some((c) => c.id === id)
      ? "That channel was deleted. Pick another"
      : undefined;
  };

  const open = (s: Step) => {
    setView(s === "leave" ? "leaves" : "joins");
    setPanel(s);
  };
  const add = (s: Step) => {
    if (s === "roles") patch({ joinRoleIds: [""] });
    else if (s === "image") patch({ joinEnabled: true, joinImage: FIRST_IMAGE });
    else patch({ [CARDS[s].on]: true });
    open(s === "image" && !draft.joinEnabled ? "join" : s);
  };
  const remove = (s: Step) => {
    if (s === "roles") patch({ joinRoleIds: [] });
    else if (s === "image") patch({ joinImage: null });
    else {
      const { on, card } = CARDS[s];
      patch({
        [on]: false,
        [card]: restoreLockedCard(draft[card], saved[card], lockedIn(s)),
        // A link never pasted isn't worth keeping.
        ...(s === "join" && draft.joinImage === "" ? { joinImage: null } : {}),
      });
    }
    setPanel(null);
  };

  const save = () => {
    const first = [...JOINS, "leave" as const].find(wrong);
    if (first) {
      open(first);
      return setError(`${wrong(first)}.`);
    }
    follow.sent();
    void send(
      saveWelcome,
      { welcome: JSON.stringify(Object.fromEntries(changed.map((k) => [k, now[k]]))) },
      () => setPanel(null),
    );
  };

  // Links from elsewhere name a step: #join, #image, #roles, #dm, #leave.
  const openRef = useRef(open);
  openRef.current = open;
  const hasRef = useRef((s: Step) => has(draft, s));
  hasRef.current = (s) => has(draft, s);
  useEffect(() => {
    const read = () => {
      const s = window.location.hash.slice(1);
      if (!Object.hasOwn(STEP, s)) return;
      if (hasRef.current(s as Step)) openRef.current(s as Step);
      else setView(s === "leave" ? "leaves" : "joins");
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  const image: PickedImage | null =
    draft.joinImage !== null && ent["welcome.image"]
      ? {
          image: draft.joinImage,
          alone: draft.joinImageAlone,
          ping: draft.joinImagePing,
          top: draft.joinImageTop ?? WELCOME_IMAGE_TOP,
          bottom: draft.joinImageBottom ?? WELCOME_IMAGE_BOTTOM,
        }
      : null;
  const preview = (part: CardStep) => {
    const { card, channel } = CARDS[part];
    return (
      <div className="flow-panel__preview">
        <span className="field-label">Preview</span>
        <WelcomePreview
          part={part}
          card={draft[card]}
          channelId={channel ? draft[channel] : null}
          image={image}
          channels={channels}
          roleNames={roles.map((r) => [r.id, r.name])}
          sample={sample}
        />
      </div>
    );
  };
  const map = (d: WelcomeConfig, v: View, live: boolean) => (
    <WelcomeMap
      draft={d}
      view={v}
      channels={channels}
      roles={roles}
      wrong={live ? wrong : () => undefined}
      note={live ? note : () => undefined}
      act={live ? { open: panel, onOpen: setPanel, onAdd: add, onRemove: remove, ent } : undefined}
    />
  );
  const items: PresetItem[] = PRESETS.map((p) => ({
    key: p.key,
    group: p.group,
    name: p.name,
    about: p.about,
    map: map(fromPreset(draft, p), "joins", false),
    blocked:
      (p.image && !ent["welcome.image"]) || (p.dm && !ent["welcome.dm"])
        ? "This one needs Garrison Pro."
        : null,
  }));
  const step = panel === "start" || panel === null || !has(draft, panel) ? null : panel;

  return (
    <div className="flowpage" id="welcome">
      {/* What changes the server is joined to this form, so AccessGuard locks it for viewers. */}
      <form
        id="welcome-flow-form"
        method="post"
        hidden
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      />
      <header className="flow-bar flow-bar--plain">
        <span className="flow-bar__mark">
          <NavIcon name="welcome" />
        </span>
        <div className="flow-bar__titles">
          <h1>Welcome</h1>
          <p>Greet people, see them off, give first roles</p>
        </div>
        <fieldset className="seg seg--inline flow-bar__view" aria-label="When">
          {(
            [
              ["joins", "Someone joins"],
              ["leaves", "Someone leaves"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              className="seg__button"
              aria-pressed={view === v}
              onClick={() => {
                setView(v);
                setPanel(null);
              }}
            >
              {label}
            </button>
          ))}
        </fieldset>
      </header>

      <div className="flow-stage" data-panel={panel !== null || undefined}>
        <div className="flow-tools">
          {view === "joins" ? (
            <button
              type="button"
              className="g-btn g-btn--secondary g-btn--sm"
              onClick={() => setPresets(true)}
            >
              <FlowIcon name="grid" /> Presets
            </button>
          ) : null}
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
          {map(draft, view, true)}
        </Canvas>

        {panel === "start" ? (
          <FlowPanel
            key="start"
            title={view === "joins" ? "Someone joins" : "Someone leaves"}
            onClose={() => setPanel(null)}
          >
            <p className="flow-panel__note">
              Bots are skipped. So is everyone during a raid or lockdown, so raiders get no roles
              and the channel doesn't flood. At most 10 cards are posted a minute.
            </p>
            {view === "joins" && verifyRole ? (
              <p className="flow-panel__note">
                Verification is on. This happens as they join, before they press Verify for @
                {verifyRole}. <a href={`/servers/${guildId}/gatehouse?tab=verification`}>Open it</a>
              </p>
            ) : null}
          </FlowPanel>
        ) : null}
        {step === "roles" ? (
          <FlowPanel
            key="roles"
            title="Give roles"
            onClose={() => setPanel(null)}
            onRemove={() => remove("roles")}
          >
            <RoleFields
              ids={draft.joinRoleIds}
              roles={roles}
              limit={ent["welcome.roles"]}
              onChange={(joinRoleIds) => patch({ joinRoleIds })}
            />
            {note("roles") ? (
              <p className="flow-panel__warn">
                {note("roles")}.
                {now.joinRoleIds.some((id) => roles.find((r) => r.id === id)?.above)
                  ? " Drag Garrison above it in Server Settings → Roles."
                  : ""}
              </p>
            ) : null}
            {verifyRole ? (
              <p className="flow-panel__warn">
                Verification is on (it gives @{verifyRole}). These roles are given before someone
                verifies, so pick ones that don't open the channels it guards.
              </p>
            ) : null}
            <p className="flow-panel__note">
              Roles with moderation or admin powers, and bots' own roles, aren't in the list.
            </p>
          </FlowPanel>
        ) : null}
        {step === "image" ? (
          <FlowPanel
            key="image"
            title="Welcome image"
            wide
            onClose={() => setPanel(null)}
            onRemove={() => remove("image")}
          >
            {preview("join")}
            <WelcomeImageFields
              saved={{
                image: draft.joinImage,
                alone: draft.joinImageAlone,
                ping: draft.joinImagePing,
                top: draft.joinImageTop ?? WELCOME_IMAGE_TOP,
                bottom: draft.joinImageBottom ?? WELCOME_IMAGE_BOTTOM,
              }}
              pro={ent["welcome.image"]}
              onChange={(i) =>
                patch({
                  joinImage: i.image ?? "",
                  joinImageAlone: i.alone,
                  joinImagePing: i.ping,
                  joinImageTop: i.top,
                  joinImageBottom: i.bottom,
                })
              }
            />
          </FlowPanel>
        ) : null}
        {step && isCard(step) ? (
          <FlowPanel
            key={step}
            title={STEP[step].label}
            wide
            onClose={() => setPanel(null)}
            onRemove={() => remove(step)}
            removeLabel="Turn off"
          >
            <CardFields
              part={step}
              card={draft[CARDS[step].card]}
              onCard={(card) => patch({ [CARDS[step].card]: card })}
              channelId={
                CARDS[step].channel
                  ? draft[CARDS[step].channel as "joinChannelId" | "leaveChannelId"]
                  : null
              }
              onChannel={(id) => patch({ [CARDS[step].channel ?? ""]: id })}
              channels={channels}
              alone={step === "join" && Boolean(image?.image) && draft.joinImageAlone}
              ent={ent}
              preview={preview(step)}
              locked={
                <ProNotice
                  labels={lockedIn(step).map((f) => f.label)}
                  onReset={() =>
                    patch({
                      [CARDS[step].card]: restoreLockedCard(
                        draft[CARDS[step].card],
                        saved[CARDS[step].card],
                        lockedIn(step),
                      ),
                    })
                  }
                  planHref={`/servers/${guildId}/plan`}
                />
              }
            />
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
                  setDraft(saved);
                  setPanel(null);
                  setError(null);
                }}
              >
                Discard
              </button>
              <button
                type="submit"
                form="welcome-flow-form"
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
          items={items}
          onClose={() => setPresets(false)}
          onUse={(key) => {
            const p = PRESETS.find((x) => x.key === key);
            setPresets(false);
            if (!p) return;
            patch(fromPreset(draft, p));
            setPanel(null);
            canvas.top();
          }}
        />
      ) : null}
    </div>
  );
}

interface MapActions {
  open: Panel;
  onOpen: (card: Panel) => void;
  onAdd: (s: Step) => void;
  onRemove: (s: Step) => void;
  ent: Entitlements;
}

function WelcomeMap({
  draft: d,
  view,
  channels,
  roles,
  wrong,
  note,
  act,
}: {
  draft: WelcomeConfig;
  view: View;
  channels: Places["channels"];
  roles: WelcomeRole[];
  wrong: (s: Step) => string | undefined;
  note: (s: Step) => string | undefined;
  act?: MapActions;
}) {
  const order: readonly Step[] = view === "joins" ? JOINS : ["leave"];
  const shown = order.filter((s) => has(d, s));
  const channel = (id: string | null) => {
    const c = channels.find((x) => x.id === id);
    return c ? `#${c.name}` : undefined;
  };
  const words = (s: Step) => {
    if (s === "roles") {
      const names = d.joinRoleIds.flatMap((id) => {
        const r = roles.find((x) => x.id === id);
        return r ? [`@${r.name}`] : [];
      });
      return {
        title: names.length > 1 ? `Give ${names.length} roles` : "Give a role",
        chip: names[0],
        line: names.length > 1 ? `and ${names.slice(1).join(", ")}` : "First, before any message",
      };
    }
    if (s === "image")
      return {
        title: "Welcome image",
        chip:
          d.joinImage && isPresetBackground(d.joinImage)
            ? RANK_BACKGROUNDS[d.joinImage]?.label
            : "Yours",
        line: !d.joinImageAlone
          ? "Drawn in the welcome card"
          : d.joinImagePing
            ? "Posted on its own, with a mention"
            : "Posted on its own",
      };
    if (s === "join" && d.joinImage && d.joinImageAlone && (!act || act.ent["welcome.image"]))
      return {
        title: "Welcome post",
        chip: channel(d.joinChannelId),
        line: "Only the picture is posted",
      };
    const { card, channel: where } = CARDS[s];
    return {
      title: STEP[s].label,
      chip: where ? channel(d[where]) : undefined,
      line: d[card].title || "Your message",
    };
  };
  const tools = (s: Step): CardTools | undefined =>
    act && {
      open: act.open === s,
      onOpen: () => act.onOpen(s),
      menu: [
        { label: "Edit", run: () => act.onOpen(s) },
        {
          label: isCard(s) ? "Turn off" : "Delete",
          run: () => act.onRemove(s),
          danger: true,
        },
      ],
    };
  /** The + after a card: the missing steps that happen between it and the next one. */
  const addAfter = (s: Step | null): ReactNode => {
    if (!act) return null;
    const from = s ? order.indexOf(s) + 1 : 0;
    const next = order.findIndex((x, i) => i >= from && has(d, x));
    const missing = order.slice(from, next < 0 ? undefined : next);
    if (!missing.length) return null;
    return (
      <Menu
        label="Add a step here"
        className="flow-add"
        menuClass="flow-menu--add"
        trigger={<FlowIcon name="plus" />}
      >
        {(close) =>
          missing.map((x) => {
            const pro =
              (x === "image" && !act.ent["welcome.image"]) ||
              (x === "dm" && !act.ent["welcome.dm"]);
            return (
              <button
                key={x}
                type="button"
                className="flow-menu__item"
                data-pro={pro ? `${STEP[x].label}: ${STEP[x].about.toLowerCase()}.` : undefined}
                onClick={() => {
                  close();
                  if (!pro) act.onAdd(x);
                }}
              >
                <FlowIcon name={STEP[x].icon} />
                <span>
                  {STEP[x].label} {pro ? <ProTag on={false} /> : null}
                  <small>{STEP[x].about}</small>
                </span>
              </button>
            );
          })
        }
      </Menu>
    );
  };
  const start = addAfter(null);

  return (
    <div className="flow-map">
      <Card
        kind="start"
        icon={view === "joins" ? "join" : "leave"}
        words={
          view === "joins"
            ? { title: "Someone joins", line: "Not bots, and not during a raid" }
            : { title: "Someone leaves", line: "Or is kicked or banned" }
        }
        tools={act && { open: act.open === "start", onOpen: () => act.onOpen("start") }}
      />
      <Line>{start}</Line>
      {shown.map((s, i) => {
        const last = i === shown.length - 1;
        const more = addAfter(s);
        return (
          <div className="flow-step" key={s}>
            <Card
              kind="step"
              icon={STEP[s].icon}
              words={{ ...words(s), missing: wrong(s) }}
              note={note(s)}
              tools={tools(s)}
            />
            {last && !more ? null : <Line end={last}>{more}</Line>}
          </div>
        );
      })}
      {shown.length ? null : (
        <div className="flow-card flow-card--empty">
          {view === "joins"
            ? "Nothing happens yet. Press + to greet them"
            : "Press + to say goodbye"}
        </div>
      )}
    </div>
  );
}

function RoleFields({
  ids,
  roles,
  limit,
  onChange,
}: {
  ids: string[];
  roles: WelcomeRole[];
  /** How many this server's plan gives. */
  limit: number;
  onChange: (ids: string[]) => void;
}) {
  const set = (i: number, id: string) => onChange(ids.map((x, j) => (j === i ? id : x)));
  return (
    <div className="g-field">
      <span className="field-label">{ids.length > 1 ? "Roles they get" : "Role they get"}</span>
      {ids.map((id, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: rows are places in the list
        <div className="flow-row" key={i}>
          <select
            className="g-input"
            aria-label={`Role ${i + 1}${i >= limit ? " (paused: Pro)" : ""}`}
            value={id}
            onChange={(e) => set(i, e.target.value)}
          >
            <option value="">Pick a role</option>
            {roles
              .filter((r) => r.id === id || (r.safe && !ids.includes(r.id)))
              .map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.name}
                  {r.above ? " (above Garrison)" : ""}
                </option>
              ))}
            {id && !roles.some((r) => r.id === id) ? (
              <option value={id}>Deleted role</option>
            ) : null}
          </select>
          {ids.length > 1 ? (
            <button
              type="button"
              className="flow-card__more"
              aria-label={`Remove role ${i + 1}`}
              onClick={() => onChange(ids.filter((_, j) => j !== i))}
            >
              <FlowIcon name="trash" />
            </button>
          ) : null}
        </div>
      ))}
      {ids.length < limit ? (
        <button
          type="button"
          className="g-btn g-btn--secondary g-btn--sm flow-row__add"
          onClick={() => onChange([...ids, ""])}
        >
          <FlowIcon name="plus" /> Add a role
        </button>
      ) : limit < JOIN_ROLES_MAX ? (
        <span className="g-help">
          Free servers give {limit} role. Pro gives up to {JOIN_ROLES_MAX}.
        </span>
      ) : null}
    </div>
  );
}

function CardFields({
  part,
  card,
  onCard,
  channelId,
  onChannel,
  channels,
  alone,
  ent,
  preview,
  locked,
}: {
  part: CardStep;
  card: CustomCard;
  onCard: (card: CustomCard) => void;
  channelId: string | null;
  onChannel: (id: string | null) => void;
  channels: Places["channels"];
  /** The welcome image is the whole message, so the card isn't sent. */
  alone: boolean;
  ent: Entitlements;
  preview: ReactNode;
  locked: ReactNode;
}) {
  return (
    <>
      {part === "dm" ? (
        <p className="flow-panel__note">Skipped for members whose DMs are closed.</p>
      ) : (
        <label className="g-field">
          <span className="field-label">Channel</span>
          <select
            className="g-input"
            value={channelId ?? ""}
            onChange={(e) => onChannel(e.target.value || null)}
          >
            <option value="">Pick a channel</option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
            {channelId && !channels.some((c) => c.id === channelId) ? (
              <option value={channelId}>Deleted channel</option>
            ) : null}
          </select>
        </label>
      )}
      {preview}
      {locked}
      <div className="editor-fields flow-editor">
        {alone ? (
          <div className="editor-group">
            <p className="g-help">
              The welcome image goes on its own, so this card isn't sent. To send both, open Welcome
              image and pick "In the welcome card".
            </p>
            <AccentField
              id={`${part}-accent`}
              label="Image accent"
              tag={<ProTag on={ent["cards.accent"]} />}
              help="The ring around their avatar and the line above their name."
              value={card.accent}
              onChange={(accent) => onCard({ ...card, accent })}
            />
          </div>
        ) : (
          <>
            <CardEditor
              card={card}
              onChange={onCard}
              idPrefix={part}
              vars={WELCOME_PLACEHOLDERS.map((p) => ({
                key: p.token.slice(1, -1),
                label: p.token.slice(1, -1).replace(/^./, (c) => c.toUpperCase()),
                about:
                  part === "leave" && p.token === "{user}" ? "their name (they've left)" : p.about,
              }))}
              plan={{
                accent: ent["cards.accent"],
                images: ent["cards.images"],
                footer: ent["cards.footer"],
                embed: ent["cards.embed"],
              }}
            />
            <p className="g-help">
              Type @ to add their name, this server's name or the member count.
              {part === "leave" ? " They've left, so nobody is mentioned." : ""}
            </p>
          </>
        )}
      </div>
    </>
  );
}
