import { RESPONDER_LIMITS, type Responder } from "@garrison/db";
import { removeResponder, saveResponder } from "@/app/servers/[guildId]/dispatch/responder-actions";
import { undoChange } from "@/app/servers/[guildId]/settings/actions";
import { contentKey } from "@/lib/flash";
import { EditSheet } from "./EditSheet";
import { PlusIcon } from "./ListHead";
import { SettingEmpty, SettingRow, SettingRows } from "./SettingRow";
import { CheckList, Switch } from "./settings";

const TRIGGER_WORDS: Record<Responder["trigger"], string> = {
  word: "Says the word",
  phrase: "Says the phrase",
  command: "Runs /tag",
};

/** One responder's fields: blank for a new one, filled for an edit. */
function Fields({
  r,
  channels,
}: {
  r: Responder | null;
  channels: { id: string; name: string }[];
}) {
  return (
    <div className="sheet-form">
      <input type="hidden" name="id" value={r?.id ?? ""} />
      <label className="g-field">
        <span className="field-label">Name</span>
        <input
          className="g-input"
          name="name"
          defaultValue={r?.name ?? ""}
          maxLength={RESPONDER_LIMITS.name}
          placeholder="Server rules"
          required
        />
      </label>
      <div className="field-row">
        <label className="g-field">
          <span className="field-label">When someone</span>
          <select className="g-input" name="trigger" defaultValue={r?.trigger ?? "word"}>
            {(Object.keys(TRIGGER_WORDS) as Responder["trigger"][]).map((t) => (
              <option key={t} value={t}>
                {TRIGGER_WORDS[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="g-field">
          <span className="field-label">Word, phrase or tag name</span>
          <input
            className="g-input"
            name="text"
            defaultValue={r?.text ?? ""}
            maxLength={RESPONDER_LIMITS.text}
            placeholder="rules"
            required
          />
        </label>
      </div>
      <label className="g-field">
        <span className="field-label">Garrison replies</span>
        <textarea
          className="g-input"
          name="reply"
          rows={3}
          defaultValue={r?.reply ?? ""}
          maxLength={RESPONDER_LIMITS.reply}
          placeholder="Read the rules in #rules before posting. Mentions show but never ping."
          required
        />
      </label>
      <CheckList
        name="channelIds"
        label="Only in (words and phrases)"
        value={r?.channelIds ?? []}
        options={channels.map((c) => ({ id: c.id, label: `#${c.name}` }))}
        help="None picked: every channel."
      />
      <label className="g-field">
        <span className="field-label">Wait between replies</span>
        <select
          className="g-input"
          name="cooldownSeconds"
          defaultValue={String(r?.cooldownSeconds ?? 30)}
        >
          {[0, 10, 30, 60, 300, 900, 3600].map((s) => (
            <option key={s} value={s}>
              {s === 0
                ? "No wait"
                : s < 60
                  ? `${s} seconds`
                  : s < 3600
                    ? `${s / 60} min`
                    : "1 hour"}
            </option>
          ))}
        </select>
      </label>
      {r ? <Switch name="enabled" defaultChecked={r.enabled} label="On" /> : null}
    </div>
  );
}

/**
 * Auto-responders and /tag commands on the Messages page, a row each with its popup: Garrison answers a word or a
 * phrase in chat, or posts a tag when someone runs /tag. Free keeps 10, Pro 100.
 */
export function RespondersPanel({
  guildId,
  list,
  limit,
  channels,
}: {
  guildId: string;
  list: Responder[];
  limit: number;
  channels: { id: string; name: string }[];
}) {
  const full = list.length >= limit;
  const saves = { action: saveResponder, undo: undoChange, guildId };
  return (
    <section className="g-card" id="responders" aria-labelledby="resp-title">
      <div className="card-head">
        <h2 className="card-title" id="resp-title">
          Auto-responders and tags
        </h2>
        <span className="count">
          {list.length} of {limit}
        </span>
        {full ? (
          <button
            type="button"
            className="g-btn g-btn--secondary g-btn--sm"
            disabled
            title={`${limit} of ${limit} used${limit < RESPONDER_LIMITS.max ? `. Pro keeps ${RESPONDER_LIMITS.max}` : ""}.`}
          >
            <PlusIcon /> Add one
          </button>
        ) : (
          <EditSheet
            {...saves}
            id="new-responder"
            title="New auto-responder or tag"
            trigger={
              <>
                <PlusIcon /> Add one
              </>
            }
            stamp={`new-${list.length}`}
            saveLabel="Add it"
            adds
            openFor="new-responder"
            narrow
            lazy
          >
            <Fields r={null} channels={channels} />
          </EditSheet>
        )}
      </div>
      {list.length ? (
        <SettingRows>
          {list.map((r, i) => (
            <SettingRow
              key={r.id}
              name={r.name}
              help={
                <span className="clip-line">
                  {r.trigger === "command" ? `/tag ${r.text}` : `“${r.text}”`}: {r.reply}
                </span>
              }
              value={i >= limit ? "Paused" : r.enabled ? "On" : "Off"}
              off={i >= limit || !r.enabled}
              control={
                <EditSheet
                  {...saves}
                  id={`responder-${r.id}`}
                  title={r.name}
                  trigger="Edit"
                  triggerLabel={`Edit ${r.name}`}
                  stamp={contentKey(r)}
                  saveLabel="Save"
                  remove={{ label: "Delete", ask: `Delete ${r.name}?`, action: removeResponder }}
                  narrow
                  lazy
                >
                  <Fields r={r} channels={channels} />
                </EditSheet>
              }
            />
          ))}
        </SettingRows>
      ) : (
        <SettingEmpty>
          Garrison answers a word or a phrase in chat, or posts a tag when someone runs /tag. A
          common first one: someone says "rules", Garrison points them to #rules.
        </SettingEmpty>
      )}
    </section>
  );
}
