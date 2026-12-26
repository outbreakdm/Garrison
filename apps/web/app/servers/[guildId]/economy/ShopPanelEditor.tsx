"use client";

import { blankCard, SHOP_PANEL } from "@garrison/db/cards";
import { useState } from "react";
import { CardPreview, PreviewDropdown } from "@/components/cards/CardPreview";
import { EditSheet } from "@/components/EditSheet";
import { PanelWords } from "@/components/panels/PanelWords";
import type { AutoResult } from "@/lib/autosave";

type Action = (form: FormData) => Promise<AutoResult>;

interface Look {
  /** The panel's words as members see them now: the server's, or the standard ones. */
  saved: { title: string; body: string };
  /** Each item's line on the panel, as the bot writes it (emoji, name, price, what it gives). */
  lines: string[];
  /** The channel the panel is in, for the preview. */
  channel: string | null;
}

const NO_NAMES = { roles: new Map<string, string>(), channels: new Map<string, string>() };

/** The shop panel as members see it: the words, the shop as it's saved and the Buy dropdown. */
export function ShopPanelPreview({ saved: words, lines, channel }: Look) {
  const card = {
    ...blankCard(words.title.trim() || SHOP_PANEL.title),
    blocks: [
      ...(words.body.trim() ? [{ kind: "text" as const, text: words.body }] : []),
      {
        kind: "text" as const,
        text: lines.length ? lines.join("\n") : "The shop is empty for now.",
      },
    ],
  };
  return (
    <CardPreview
      card={card}
      channel={channel}
      names={NO_NAMES}
      controls={lines.length ? <PreviewDropdown placeholder={SHOP_PANEL.pick} /> : undefined}
    />
  );
}

/** The panel's title and text in the popup. The items come from the shop. */
export function ShopPanelEditor({
  guildId,
  action,
  undo,
  stamp,
  ...look
}: Look & { guildId: string; action: Action; undo: Action; stamp: string }) {
  return (
    <EditSheet
      id="shop-panel-edit"
      title="Shop panel"
      about="Members pick an item from its list and see the price and their balance before anything is spent."
      trigger="Edit"
      triggerLabel="Edit the shop panel"
      action={action}
      undo={undo}
      guildId={guildId}
      stamp={stamp}
      saveLabel="Save panel"
      lazy
    >
      <PanelFields {...look} />
    </EditSheet>
  );
}

function PanelFields({ saved, ...look }: Look) {
  const [words, setWords] = useState(saved);
  return (
    <div className="sheet-split">
      <div className="sheet-form">
        <PanelWords
          names={{ title: "shopPanelTitle", body: "shopPanelBody" }}
          value={words}
          onChange={(v) => setWords({ title: v.title, body: v.body })}
        />
      </div>
      <div className="preview-pane">
        <div className="preview-pane__head">
          <span className="g-label">Preview in Discord</span>
          <span className="g-help">With the shop as it's saved</span>
        </div>
        <ShopPanelPreview {...look} saved={words} />
      </div>
    </div>
  );
}
