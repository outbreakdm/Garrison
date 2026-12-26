"use client";

import {
  DEFAULT_WORDING,
  parseSlots,
  type RallyTemplate,
  type RallyWording,
  renderWording,
  WORDING_LIMITS,
} from "@garrison/db/cards";
import { useState } from "react";
import { ProTag } from "@/components/cards/CardEditor";
import { EditSheet } from "@/components/EditSheet";
import { SlotRows } from "@/components/ListField";
import { CheckList, Switch } from "@/components/settings";
import { TemplateField } from "@/components/TemplateField";
import type { AutoResult } from "@/lib/autosave";
import { type Slot, slotsFromText } from "@/lib/slots";
import { PostPreview } from "../PostPreview";

type Action = (form: FormData) => Promise<AutoResult>;

/** What "@" offers in the wording boxes. */
const GROUP_VARS = [
  { key: "role", label: "Role", about: "the role they pick, like Tank" },
  { key: "group", label: "group", about: "the group's name, as written" },
  { key: "Group", label: "Group", about: "the group's name, capital first" },
];

const WORDING_FIELDS = [
  ["group", "What a group is called", "squad, party, fireteam"],
  ["join", "Join button, with roles", "Join as {role}"],
  ["joinAny", "Join button, no roles", "Join"],
  ["leave", "Leave button", "Leave"],
  ["close", "Close button", "Close {group}"],
  ["full", "When it fills up", "{Group}'s full."],
  ["requirement", "What the note asks for", "Item level, Rank, Power"],
] as const;

/** A group posted from a template, as it looks in Discord. */
export function TemplatePost({
  name,
  game,
  slots,
  wording: w,
  channel,
}: {
  name: string;
  game: string | null;
  slots: { name: string; count: number }[];
  wording: RallyWording;
  channel?: string | null;
}) {
  const open = slots.reduce((n, s) => n + s.count, 0) - 1;
  return (
    <PostPreview
      channel={channel}
      title={game ? `${name} · ${game}` : name}
      status={open === 1 ? "1 left" : `${Math.max(0, open)} open`}
      lead={`Host @you · starts now${w.requirement ? ` · ${w.requirement}: …` : ""}`}
      slots={slots.map((s, i) => ({
        name: s.name || renderWording("{Group}", w),
        count: s.count,
        taken: i === 0 ? 1 : 0,
        button: s.name ? renderWording(w.join, w, { role: s.name }) : renderWording(w.joinAny, w),
      }))}
      actions={[
        { label: renderWording(w.leave, w) || "Leave" },
        { label: "Manage" },
        { label: renderWording(w.close, w) || "Close", danger: true },
      ]}
    />
  );
}

interface Props {
  guildId: string;
  template: RallyTemplate;
  channels: { id: string; name: string }[];
  roles: { id: string; name: string; mentionable: boolean }[];
  /** Pinging a role when a group goes up is Pro. */
  canNotify: boolean;
  action: Action;
  undo: Action;
  remove: Action;
  stamp: number | string;
}

/** A template's settings in the popup, beside the group it posts. */
export function TemplateSheet(props: Props) {
  const { template: t } = props;
  return (
    <EditSheet
      id={`template-${t.id}`}
      openFor={t.id}
      title={t.name}
      about="Groups already up keep the words they were posted with."
      trigger="Edit"
      triggerLabel={`Edit ${t.name}`}
      action={props.action}
      undo={props.undo}
      guildId={props.guildId}
      stamp={props.stamp}
      saveLabel="Save template"
      lazy
      remove={{
        label: "Delete",
        ask: `Delete ${t.name}?`,
        action: props.remove,
      }}
    >
      <Fields {...props} />
    </EditSheet>
  );
}

function Fields({ template: t, channels, roles, canNotify }: Props) {
  const [name, setName] = useState(t.name);
  const [game, setGame] = useState(t.game ?? "");
  const [rows, setRows] = useState<Slot[]>(slotsFromText(t.roles));
  const [size, setSize] = useState(t.size ? String(t.size) : "");
  const [words, setWords] = useState<Record<string, string>>(
    Object.fromEntries(WORDING_FIELDS.map(([k]) => [k, t.wording[k] ?? ""])),
  );
  const own = rows
    .filter((s) => s.name.trim())
    .map((s) => ({ name: s.name.trim(), count: Math.max(1, Number(s.count) || 1) }));
  const plain = parseSlots(null, size ? Number(size) : null);
  // An empty box means the standard words, as saving does (lib/rally-templates.ts).
  const wording = Object.fromEntries(
    WORDING_FIELDS.map(([k]) => [k, words[k]?.trim() || DEFAULT_WORDING[k]]),
  ) as unknown as RallyWording;

  return (
    <div className="sheet-split">
      <input type="hidden" name="templateId" value={t.id} />
      <div className="sheet-form">
        <div className="field-row">
          <label className="g-field">
            <span>Name</span>
            <input
              className="g-input"
              name="name"
              maxLength={32}
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="g-field">
            <span>Game</span>
            <input
              className="g-input"
              name="game"
              maxLength={40}
              value={game}
              onChange={(e) => setGame(e.target.value)}
            />
          </label>
        </div>
        <fieldset className="g-field checklist">
          <legend className="checklist__legend">Roles and how many of each</legend>
          <SlotRows defaultSlots={slotsFromText(t.roles)} onChange={setRows} />
        </fieldset>
        {own.length ? null : (
          <label className="g-field">
            <span>Players, with no roles</span>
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
        )}
        <fieldset className="editor-group">
          <legend className="g-label">Words</legend>
          <span className="g-help">
            Type @ to add the role or the group's name. Plain text only: no mentions or links.
          </span>
          {WORDING_FIELDS.map(([key, label, hint]) => (
            <div className="g-field" key={key}>
              <span aria-hidden="true">{label}</span>
              <TemplateField
                vars={GROUP_VARS}
                hideChips
                aria-label={label}
                name={`w_${key}`}
                maxLength={WORDING_LIMITS[key]}
                value={words[key] ?? ""}
                onChange={(v) => setWords((was) => ({ ...was, [key]: v }))}
                placeholder={hint}
              />
            </div>
          ))}
        </fieldset>
        <CheckList
          name="channelIds"
          label="Only in these channels"
          value={t.channelIds}
          options={channels.map((c) => ({ id: c.id, label: `#${c.name}` }))}
          help="None ticked: any channel."
        />
        <label className="g-field">
          <span>Hours a group stays open after it starts</span>
          <input
            className="g-input"
            name="lifetimeHours"
            type="number"
            min={1}
            max={12}
            defaultValue={t.lifetimeHours}
          />
        </label>
        <label className="g-field">
          <span>
            Ping a role when a group goes up <ProTag on={canNotify} />
          </span>
          <select
            className="g-input"
            name="notifyRoleId"
            defaultValue={t.notifyRoleId ?? ""}
            disabled={!canNotify}
          >
            <option value="">Nobody</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
                {r.mentionable ? "" : " (not mentionable)"}
              </option>
            ))}
          </select>
          <span className="g-help">
            At most once every 15 minutes. The role must be mentionable, or Garrison needs Mention
            Everyone.
          </span>
        </label>
        <Switch
          name="voice"
          defaultChecked={t.voice}
          label="Voice channel when it fills"
          help="Only the group's members can join it."
        />
        <Switch
          name="isDefault"
          defaultChecked={t.isDefault}
          label="Use for every group that names no template"
        />
      </div>
      <div className="preview-pane">
        <div className="preview-pane__head">
          <span className="g-label">Preview in Discord</span>
          <span className="g-help">A group from this template</span>
        </div>
        <TemplatePost
          name={name.trim() || "Template"}
          game={game.trim() || null}
          slots={own.length ? own : plain.ok ? plain.value : []}
          wording={wording}
        />
        <p className="g-help">When it's full: “{renderWording(wording.full, wording)}”</p>
      </div>
    </div>
  );
}
