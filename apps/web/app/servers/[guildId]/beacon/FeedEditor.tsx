"use client";

import {
  ALERT_BUTTON,
  ALERT_LIMITS,
  ALERT_PROVIDERS,
  type AlertFeed,
  type AlertProvider,
  alertHeading,
  blankCard,
  DEFAULT_ALERT_TEXT,
  type Entitlements,
  fillAlert,
  normalizeHandle,
  STANDARD_ACCENT,
} from "@garrison/db/cards";
import { useMemo, useState } from "react";
import { HexInput, ProNotice, ProTag } from "@/components/cards/CardEditor";
import { CardPreview, PreviewLinkButtons } from "@/components/cards/CardPreview";
import { EditSheet } from "@/components/EditSheet";
import type { AutoResult } from "@/lib/autosave";

type Action = (form: FormData) => Promise<AutoResult>;
type Choice = { id: string; name: string };
type RoleChoice = Choice & { mentionable: boolean };

const SAMPLE: Record<AlertProvider, { name?: string; title: string; game: string; url: string }> = {
  twitch: { title: "Ranked grind to Diamond", game: "Valorant", url: "https://www.twitch.tv/" },
  kick: { title: "Ranked grind to Diamond", game: "Valorant", url: "https://kick.com/" },
  youtube: {
    name: "Your channel",
    title: "Raid night highlights",
    game: "",
    url: "https://youtu.be/",
  },
  reddit: { title: "Patch notes are out", game: "u/someone", url: "https://www.reddit.com/" },
  bluesky: {
    name: "Your account",
    title: "Server event tonight at 8. Bring snacks.",
    game: "",
    url: "https://bsky.app/",
  },
  rss: { name: "Your feed", title: "Patch 2.4 is live", game: "", url: "https://example.com/" },
};
/** What a sample alert shows, by provider: a stream, a video or a post. */
const SAMPLE_KIND: Record<AlertProvider, string> = {
  twitch: "stream",
  kick: "stream",
  youtube: "video",
  reddit: "post",
  bluesky: "post",
  rss: "post",
};

/** An alert as Discord will show it, with a sample stream, video or post. */
export function FeedPreview({
  feed,
  channels,
  roles,
}: {
  feed: AlertFeed;
  channels: Choice[];
  roles: Choice[];
}) {
  const names = useMemo(
    () => ({
      roles: new Map(roles.map((r) => [r.id, r.name])),
      channels: new Map(channels.map((c) => [c.id, c.name])),
    }),
    [roles, channels],
  );
  const sample = SAMPLE[feed.provider];
  const name = sample.name ?? feed.handle;
  return (
    <CardPreview
      card={{
        ...blankCard(alertHeading(feed.provider, name)),
        blocks: [
          {
            kind: "text",
            text: fillAlert(feed.message || DEFAULT_ALERT_TEXT[feed.provider], {
              name,
              title: sample.title,
              game: sample.game,
              url: sample.url,
            }),
          },
        ],
        accent: !feed.accent || feed.accent === STANDARD_ACCENT ? null : feed.accent,
        footer: "",
      }}
      channel={names.channels.get(feed.channelId) ?? null}
      names={names}
      controls={<PreviewLinkButtons labels={[ALERT_BUTTON[feed.provider]]} />}
    />
  );
}

interface Props {
  guildId: string;
  saved: AlertFeed;
  ent: Entitlements;
  channels: Choice[];
  roles: RoleChoice[];
  planHref: string;
  saveAction: Action;
  removeAction: Action;
  undo: Action;
  stamp: string;
}

/** One alert in its popup: where it posts, who it pings and (Pro) its words and color. */
export function FeedEditor(props: Props) {
  const { saved } = props;
  return (
    <EditSheet
      id={`${saved.id}-edit`}
      title={saved.handle}
      about={`A ${ALERT_PROVIDERS[saved.provider].label} alert.`}
      trigger="Edit"
      triggerLabel={`Edit the alert for ${saved.handle}`}
      action={props.saveAction}
      undo={props.undo}
      guildId={props.guildId}
      stamp={props.stamp}
      saveLabel="Save alert"
      remove={{ label: "Delete alert", ask: "Delete this alert?", action: props.removeAction }}
      openFor={saved.id}
      lazy
    >
      <FeedFields {...props} />
    </EditSheet>
  );
}

function FeedFields({ saved, ent, channels, roles, planHref }: Props) {
  const [feed, setFeed] = useState<AlertFeed>(saved);
  const [handleText, setHandleText] = useState(saved.handle);
  const set = (patch: Partial<AlertFeed>) => setFeed((f) => ({ ...f, ...patch }));
  const id = (name: string) => `${saved.id}-${name}`;
  const handleOk = normalizeHandle(feed.provider, handleText) !== null;

  const locked = ent["alerts.custom"]
    ? []
    : [
        ...(feed.message && feed.message !== saved.message ? ["Your own message"] : []),
        ...(feed.accent && feed.accent !== saved.accent ? ["Accent color"] : []),
      ];
  const undoPro = () =>
    set({
      message: feed.message !== saved.message ? saved.message : feed.message,
      accent: feed.accent !== saved.accent ? saved.accent : feed.accent,
    });
  const blocked = locked.length
    ? "Undo the Pro changes to save, or upgrade."
    : !handleOk
      ? `Enter a ${ALERT_PROVIDERS[feed.provider].example}.`
      : null;

  const ping = feed.roleId ? (roles.find((r) => r.id === feed.roleId)?.name ?? "role") : null;

  return (
    <div className="sheet-split" data-hold={blocked ?? undefined}>
      <input type="hidden" name="feedId" value={saved.id} />
      <input
        type="hidden"
        name="feed"
        value={JSON.stringify({
          ...feed,
          handle: normalizeHandle(feed.provider, handleText) ?? handleText,
        })}
      />
      <div className="sheet-form">
        <div className="field-row">
          <label className="g-field" htmlFor={id("handle")}>
            <span>
              {ALERT_PROVIDERS[feed.provider].label}{" "}
              {feed.provider === "rss"
                ? "address"
                : feed.provider === "reddit"
                  ? "subreddit"
                  : feed.provider === "bluesky"
                    ? "account"
                    : "channel"}
            </span>
            <input
              className={`g-input${handleOk ? "" : " g-input--invalid"}`}
              id={id("handle")}
              value={handleText}
              aria-invalid={!handleOk}
              placeholder={ALERT_PROVIDERS[feed.provider].example}
              onChange={(e) => {
                setHandleText(e.target.value);
                const h = normalizeHandle(feed.provider, e.target.value);
                if (h) set({ handle: h });
              }}
            />
          </label>
          <label className="g-field" htmlFor={id("channel")}>
            <span>Post in</span>
            <select
              className="g-input"
              id={id("channel")}
              value={feed.channelId}
              onChange={(e) => set({ channelId: e.target.value })}
            >
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="g-field" htmlFor={id("role")}>
          <span>Ping</span>
          <select
            className="g-input"
            id={id("role")}
            value={feed.roleId ?? ""}
            onChange={(e) => set({ roleId: e.target.value || null })}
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
            One role, never @everyone. The role must be mentionable, or Garrison needs Mention
            Everyone.
          </span>
        </label>

        <fieldset className="editor-group">
          <legend className="g-label">
            Message <ProTag on={ent["alerts.custom"]} />
          </legend>
          <label className="g-field" htmlFor={id("message")}>
            <span className="sr-only">Message</span>
            <textarea
              className="g-input"
              id={id("message")}
              rows={3}
              maxLength={ALERT_LIMITS.message}
              placeholder="Leave empty for the standard words"
              value={feed.message ?? ""}
              onChange={(e) => set({ message: e.target.value || null })}
            />
            <span className="g-help">
              Use <code>{"{name}"}</code>, <code>{"{title}"}</code>, <code>{"{game}"}</code> and{" "}
              <code>{"{url}"}</code>. Discord formatting works.
            </span>
          </label>
          <div className="g-field">
            <label htmlFor={id("accent")} className="field-label">
              Color <ProTag on={ent["alerts.custom"]} />
            </label>
            <div className="color-field">
              <input
                type="color"
                className="color-field__swatch"
                aria-label="Pick the alert color"
                value={feed.accent ?? STANDARD_ACCENT}
                onChange={(e) =>
                  set({ accent: e.target.value === STANDARD_ACCENT ? null : e.target.value })
                }
              />
              <HexInput
                id={id("accent")}
                label="Alert color, as a hex code"
                value={feed.accent ?? STANDARD_ACCENT}
                onChange={(v) => set({ accent: v === STANDARD_ACCENT ? null : v })}
              />
            </div>
          </div>
        </fieldset>

        <ProNotice labels={locked} onReset={undoPro} planHref={planHref} />
      </div>

      <div className="preview-pane">
        <div className="preview-pane__head">
          <span className="g-label">Preview in Discord</span>
          <span className="g-help">With a sample {SAMPLE_KIND[feed.provider]}</span>
        </div>
        {ping ? <p className="preview-ping mono">@{ping}</p> : null}
        <FeedPreview feed={feed} channels={channels} roles={roles} />
        <p className="g-help">
          The {SAMPLE_KIND[feed.provider]}'s picture shows under the text, when it has one.
        </p>
      </div>
    </div>
  );
}
