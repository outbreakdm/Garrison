"use client";

import {
  type CustomCard,
  type Entitlements,
  fillWelcome,
  lockedCardFields,
  restoreLockedCard,
  WELCOME_PLACEHOLDERS,
  welcomeImageLines,
} from "@garrison/db/cards";
import { useMemo, useState } from "react";
import { AccentField, CardEditor, ProNotice, ProTag } from "@/components/cards/CardEditor";
import { CardPreview, ImageMessagePreview } from "@/components/cards/CardPreview";
import { WelcomeBannerView } from "@/components/cards/WelcomeBannerView";
import { EditSheet } from "@/components/EditSheet";
import type { AutoResult } from "@/lib/autosave";
import { PART_TITLES } from "./parts";
import type { PickedImage } from "./WelcomeImage";

type Action = (form: FormData) => Promise<AutoResult>;

/** A stand-in member for the preview: the person editing, as if they'd just joined. */
const SAMPLE_ID = "100000000000000000";
/** The member number the preview shows, in the card's text and on the welcome image. */
const SAMPLE_COUNT = 128;

/** The person editing, as the preview's new member: their name here and their avatar. */
export interface SampleMember {
  name: string;
  server: string;
  avatar: string | null;
}

interface PreviewProps {
  part: "join" | "leave" | "dm";
  card: CustomCard;
  channelId: string | null;
  /** The welcome image, when one is drawn: in the card, or on its own as the whole message. */
  image: PickedImage | null;
  channels: { id: string; name: string }[];
  roleNames: [string, string][];
  sample: SampleMember;
}

/** One of the messages as Discord will show it, filled in the way a real join would fill it. */
export function WelcomePreview({
  part,
  card,
  channelId,
  image,
  channels,
  roleNames,
  sample,
}: PreviewProps) {
  const names = useMemo(
    () => ({
      roles: new Map(roleNames),
      channels: new Map(channels.map((c) => [c.id, c.name])),
    }),
    [roleNames, channels],
  );
  const vars = { userId: SAMPLE_ID, name: sample.name, server: sample.server, count: SAMPLE_COUNT };
  const drawn = part === "join" && image?.image != null ? image : null;
  const banner = drawn ? (
    <WelcomeBannerView
      background={drawn.image ?? ""}
      accent={card.accent}
      name={sample.name}
      avatar={sample.avatar}
      {...welcomeImageLines(
        { joinImageTop: drawn.top.trim() || null, joinImageBottom: drawn.bottom.trim() || null },
        vars,
      )}
    />
  ) : null;
  const channel = (channelId && names.channels.get(channelId)) || null;
  return drawn?.alone && banner ? (
    <ImageMessagePreview
      channel={channel}
      text={drawn.ping ? `<@${SAMPLE_ID}>` : null}
      names={names}
      image={banner}
    />
  ) : (
    <CardPreview
      card={fillWelcome(card, vars, { mention: part !== "leave" })}
      channel={part === "dm" ? "Direct message" : channel}
      names={names}
      media={banner ?? undefined}
    />
  );
}

interface Props {
  guildId: string;
  part: "join" | "leave" | "dm";
  saved: { enabled: boolean; channelId: string | null; card: CustomCard };
  ent: Entitlements;
  /** The saved welcome image, when this plan draws it. */
  image: PickedImage | null;
  channels: { id: string; name: string }[];
  roleNames: [string, string][];
  sample: SampleMember;
  /** The whole part is Pro and this server doesn't have it (the DM on Free). */
  locked: boolean;
  planHref: string;
  action: Action;
  undo: Action;
  /** Changes whenever the saved card does: after an Undo, the editor starts again from it. */
  stamp: string;
}

/**
 * One message (join, leave or DM) in its popup: on or off, where it goes, and the card,
 * beside its preview.
 */
export function WelcomeCardForm({ guildId, action, undo, stamp, ...fields }: Props) {
  const title = PART_TITLES[fields.part];
  return (
    <EditSheet
      id={`${fields.part}-edit`}
      title={title}
      trigger="Edit"
      triggerLabel={`Edit the ${title.replace(/^./, (c) => c.toLowerCase())}`}
      action={action}
      undo={undo}
      guildId={guildId}
      stamp={stamp}
      saveLabel="Save card"
      pro={fields.locked && !fields.saved.enabled ? title : null}
      lazy
    >
      <WelcomeCardFields {...fields} />
    </EditSheet>
  );
}

function WelcomeCardFields({
  part,
  saved,
  ent,
  channels,
  roleNames,
  sample,
  locked: partLocked,
  planHref,
  image,
}: Omit<Props, "guildId" | "action" | "undo" | "stamp">) {
  const [enabled, setEnabled] = useState(saved.enabled);
  const [channelId, setChannelId] = useState(saved.channelId ?? "");
  const [card, setCard] = useState(saved.card);
  const alone = part === "join" && image?.image != null && image.alone;

  const lockedCard = lockedCardFields(card, ent, saved.card);
  const lockedLabels = [
    ...lockedCard.map((f) => f.label),
    ...(partLocked && enabled && !saved.enabled ? ["The welcome DM"] : []),
  ];
  const undoPro = () => {
    setCard(restoreLockedCard(card, saved.card, lockedCard));
    if (partLocked && !saved.enabled) setEnabled(false);
  };
  const needsChannel = part !== "dm" && enabled && !channelId;
  const blocked = lockedLabels.length
    ? "Undo the Pro changes to save, or upgrade."
    : needsChannel
      ? "Pick a channel, or turn it off."
      : null;
  const id = (n: string) => `${part}-${n}`;

  return (
    <div className="sheet-split" data-hold={blocked ?? undefined}>
      <input type="hidden" name="part" value={part} />
      <input type="hidden" name="card" value={JSON.stringify(card)} />
      <div className="editor-fields">
        <div className="card-col">
          <label className="switch">
            <input
              type="checkbox"
              name="enabled"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
            />
            <span className="switch__text">
              <span className="field-label">
                {part === "join"
                  ? "Post when someone joins"
                  : part === "leave"
                    ? "Post when someone leaves"
                    : "DM each new member"}
              </span>
              <span className="g-help">
                {part === "dm"
                  ? "Skipped for members whose DMs are closed."
                  : "Skipped during a raid or lockdown, and past 10 a minute."}
              </span>
            </span>
          </label>
          {part !== "dm" ? (
            <label className="g-field" htmlFor={id("channel")}>
              <span>Channel</span>
              <select
                className="g-input"
                id={id("channel")}
                name="channelId"
                value={channelId}
                onChange={(e) => setChannelId(e.target.value)}
              >
                <option value="">Pick a channel</option>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>

        {alone ? (
          <div className="editor-group">
            <p className="g-help">
              The welcome image goes on its own, so this card isn't sent. Its lines and how it's
              posted are under Welcome image on the page.
            </p>
            <AccentField
              id={id("accent")}
              label="Image accent"
              tag={<ProTag on={ent["cards.accent"]} />}
              help="The ring around their avatar and the line above their name."
              value={card.accent}
              onChange={(accent) => setCard({ ...card, accent })}
            />
          </div>
        ) : (
          <>
            <CardEditor
              card={card}
              onChange={setCard}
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
              Type @ to add:{" "}
              {WELCOME_PLACEHOLDERS.filter((p) => part !== "leave" || p.token !== "{user}").map(
                (p, i) => (
                  <span key={p.token}>
                    {i ? ", " : ""}
                    <code className="placeholder">{p.token}</code> {p.about}
                  </span>
                ),
              )}
              {part === "leave" ? ". They've left, so {user} becomes their name." : "."}
            </p>
          </>
        )}

        <ProNotice labels={lockedLabels} onReset={undoPro} planHref={planHref} />
      </div>
      <div className="preview-pane">
        <div className="preview-pane__head">
          <span className="g-label">Preview in Discord</span>
          <span className="g-help">As if you just {part === "leave" ? "left" : "joined"}</span>
        </div>
        <WelcomePreview
          part={part}
          card={card}
          channelId={channelId}
          image={image}
          channels={channels}
          roleNames={roleNames}
          sample={sample}
        />
      </div>
    </div>
  );
}
