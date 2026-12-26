"use client";

import {
  STAT_KIND_LIST,
  STAT_KINDS,
  STATS_LIMITS,
  type StatCounter,
  type StatKind,
  statName,
} from "@garrison/db/cards";
import { type ReactNode, useState } from "react";
import { EditSheet } from "@/components/EditSheet";
import { TemplateField, type TemplateVar } from "@/components/TemplateField";
import type { AutoResult } from "@/lib/autosave";
import { ChannelList } from "./ChannelList";

const COUNT_VAR: TemplateVar = { key: "count", label: "Count", about: "the number, like 372" };
const ROLE_VAR: TemplateVar = { key: "role", label: "Role", about: "the role's name" };

type Action = (form: FormData) => Promise<AutoResult>;
type Named = { id: string; name: string };

interface Props {
  guildId: string;
  /** The counter being edited, or null for a new one. */
  saved: StatCounter | null;
  /** Every counter: a kind is counted once, and each counter has its own channel. */
  counters: StatCounter[];
  roles: Named[];
  voice: Named[];
  /** The category Garrison's channels go in, by name. */
  category: string;
  /** What each kind counts now, where the dashboard knows it. */
  known: Partial<Record<StatKind, number>>;
  /** What this counter last showed in Discord. */
  shown: number | null;
  action: Action;
  remove?: Action;
  undo: Action;
  stamp: string;
  trigger?: ReactNode;
}

/** One counter in its popup: what it counts, its channel's name and where it shows. */
export function CounterEditor(props: Props) {
  const { saved, remove } = props;
  const label = saved ? STAT_KINDS[saved.kind].label : null;
  return (
    <EditSheet
      id={saved ? `counter-${saved.key}` : "new-counter"}
      title={label ?? "New counter"}
      about={saved ? STAT_KINDS[saved.kind].about : "A voice channel named with a live count."}
      trigger={props.trigger ?? "Edit"}
      triggerLabel={saved ? `Edit the ${label} counter` : undefined}
      triggerClass={saved ? undefined : "g-btn g-btn--primary g-btn--sm"}
      action={props.action}
      undo={props.undo}
      guildId={props.guildId}
      stamp={props.stamp}
      saveLabel={saved ? "Save counter" : "Add counter"}
      adds={!saved}
      openFor={saved?.key ?? "new"}
      remove={
        saved && remove
          ? {
              label: "Remove counter",
              ask: saved.channelId
                ? "Remove it? Your channel stays as it is."
                : "Remove it? The channel Garrison made is deleted.",
              action: remove,
            }
          : undefined
      }
      narrow
      lazy
    >
      <CounterFields {...props} />
    </EditSheet>
  );
}

function CounterFields({ saved, counters, roles, voice, category, known, shown }: Props) {
  const taken = new Set(counters.filter((c) => c.kind !== "role").map((c) => c.kind));
  const [kind, setKind] = useState<StatKind>(
    saved?.kind ?? STAT_KIND_LIST.find((k) => !taken.has(k)) ?? "role",
  );
  const [roleId, setRoleId] = useState(saved?.roleId ?? "");
  const [template, setTemplate] = useState(saved?.template ?? STAT_KINDS[kind].template);
  const [channelId, setChannelId] = useState(saved?.channelId ?? "");
  const blocked =
    kind === "role" && !roleId
      ? "Pick the role to count."
      : template.trim() && !template.includes("{count}")
        ? "The name needs the number: type @ in it and pick Count."
        : null;
  const count = shown ?? (kind === "role" ? null : (known[kind] ?? null));
  const others = counters.filter((c) => c.key !== saved?.key);

  return (
    <div className="sheet-form" data-hold={blocked ?? undefined}>
      <input type="hidden" name="key" value={saved?.key ?? ""} />
      <input type="hidden" name="template" value={template} />
      {saved ? (
        <input type="hidden" name="kind" value={kind} />
      ) : (
        <label className="g-field" htmlFor="counter-kind">
          <span className="field-label">Count</span>
          <select
            className="g-input"
            id="counter-kind"
            name="kind"
            value={kind}
            onChange={(e) => {
              const next = e.target.value as StatKind;
              // The standard name follows the kind; one you wrote stays.
              if (template === STAT_KINDS[kind].template) setTemplate(STAT_KINDS[next].template);
              setKind(next);
            }}
          >
            {STAT_KIND_LIST.map((k) => (
              <option key={k} value={k} disabled={taken.has(k)}>
                {STAT_KINDS[k].label}
                {taken.has(k) ? " (already counted)" : ""}
              </option>
            ))}
          </select>
          <span className="g-help">{STAT_KINDS[kind].about}.</span>
        </label>
      )}
      {kind === "role" ? (
        <label className="g-field" htmlFor="counter-role">
          <span className="field-label">Role</span>
          <select
            className="g-input"
            id="counter-role"
            name="roleId"
            value={roleId}
            onChange={(e) => setRoleId(e.target.value)}
          >
            <option value="">Pick a role</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="g-field">
        <span className="field-label" aria-hidden="true">
          Channel name
        </span>
        <TemplateField
          key={kind}
          aria-label="Channel name"
          vars={kind === "role" ? [COUNT_VAR, ROLE_VAR] : [COUNT_VAR]}
          value={template}
          maxLength={STATS_LIMITS.template}
          placeholder={STAT_KINDS[kind].template}
          aria-invalid={Boolean(template.trim() && !template.includes("{count}"))}
          onChange={setTemplate}
        />
      </div>
      <label className="g-field" htmlFor="counter-channel">
        <span className="field-label">Shows in</span>
        <select
          className="g-input"
          id="counter-channel"
          name="channelId"
          value={channelId}
          onChange={(e) => setChannelId(e.target.value)}
        >
          <option value="">A channel Garrison makes</option>
          {voice.map((c) => (
            <option key={c.id} value={c.id} disabled={others.some((x) => x.channelId === c.id)}>
              🔊 {c.name}
            </option>
          ))}
        </select>
        {channelId ? <span className="g-help">Garrison renames it to the count.</span> : null}
      </label>
      <ChannelList
        category={category}
        counters={[
          {
            key: "this",
            name: statName(
              template.trim() || STAT_KINDS[kind].template,
              count,
              roles.find((r) => r.id === roleId)?.name,
            ),
            own: Boolean(channelId),
          },
        ]}
      />
    </div>
  );
}
