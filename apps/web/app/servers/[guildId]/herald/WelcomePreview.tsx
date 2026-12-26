"use client";

import { type CustomCard, fillWelcome, welcomeImageLines } from "@garrison/db/cards";
import { useMemo } from "react";
import { CardPreview, ImageMessagePreview } from "@/components/cards/CardPreview";
import { WelcomeBannerView } from "@/components/cards/WelcomeBannerView";

/** The welcome image as it's set up right now on the page. */
export interface PickedImage {
  /** Null when it's off; a preset background's key, an image link, or "" while "Your image"
   * waits for its link. */
  image: string | null;
  /** Posted on its own, as the whole message, instead of in the welcome card. */
  alone: boolean;
  /** On its own: the new member is mentioned above it. */
  ping: boolean;
  /** The lines around their name, as typed (empty is the standard line). */
  top: string;
  bottom: string;
}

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
