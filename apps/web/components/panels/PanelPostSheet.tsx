import { requestAction } from "@/app/servers/[guildId]/requests";
import { RecordSheet } from "@/components/RecordSheet";

/** Where a panel is now, or null. */
export type Posted = { channelId: string; messageId: string } | null;

/**
 * Posts a panel from a popup: pick the channel, press the button. Posting is a request to the
 * bot, which takes the old panel down: one panel per module per server.
 */
export function PanelPostSheet({
  id,
  guildId,
  page,
  kind,
  channels,
  posted,
  suggested,
  blocked,
}: {
  id: string;
  guildId: string;
  /** The page the request reports back to. */
  page: string;
  kind: string;
  channels: { id: string; name: string }[];
  posted: Posted;
  /** Where it would usually go, picked to start with. */
  suggested: string | null;
  /** Why it can't be posted yet, or null. */
  blocked: string | null;
}) {
  const start = posted?.channelId ?? suggested ?? "";
  return (
    <RecordSheet
      id={id}
      title={posted ? "Post the panel again" : "Post the panel"}
      about={
        posted
          ? "It moves to the channel you pick, and the old one is taken down."
          : "Garrison posts it as itself."
      }
      button={{
        label: posted ? "Post again" : "Post in Discord",
        small: true,
        disabled: blocked ?? undefined,
      }}
      foot={
        <button type="submit" form={`${id}-form`} className="g-btn g-btn--primary">
          {posted ? "Post again" : "Post the panel"}
        </button>
      }
    >
      {/* Keyed by where it would go, so a channel saved elsewhere on the page shows at once. */}
      <form action={requestAction} id={`${id}-form`} className="sheet-form" key={start}>
        <input type="hidden" name="guildId" value={guildId} />
        <input type="hidden" name="page" value={page} />
        <input type="hidden" name="kind" value={kind} />
        <label className="g-field" htmlFor={`${id}-channel`}>
          <span className="field-label">Channel</span>
          <select
            className="g-input"
            id={`${id}-channel`}
            name="channelId"
            required
            defaultValue={start}
          >
            <option value="" disabled>
              Pick a channel
            </option>
            {channels.map((c) => (
              <option key={c.id} value={c.id}>
                #{c.name}
              </option>
            ))}
          </select>
        </label>
      </form>
    </RecordSheet>
  );
}
