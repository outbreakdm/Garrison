"use client";

import {
  ALERT_PROVIDERS,
  blankCard,
  STREAM_PANEL,
  STREAM_REQUEST_PROVIDERS,
} from "@garrison/db/cards";
import { useState } from "react";
import { CardPreview, PreviewButtons } from "@/components/cards/CardPreview";
import { EditSheet } from "@/components/EditSheet";
import { FormPreview } from "@/components/panels/FormPreview";
import { PanelWords } from "@/components/panels/PanelWords";
import type { AutoResult } from "@/lib/autosave";

type Action = (form: FormData) => Promise<AutoResult>;
type Words = { title: string; body: string };

const NO_NAMES = { roles: new Map<string, string>(), channels: new Map<string, string>() };

/** The panel members ask from, as they see it. */
export function RequestPanelPreview({ words, channel }: { words: Words; channel: string | null }) {
  return (
    <CardPreview
      card={{
        ...blankCard(words.title.trim() || STREAM_PANEL.title),
        blocks: words.body.trim() ? [{ kind: "text" as const, text: words.body }] : [],
      }}
      channel={channel}
      names={NO_NAMES}
      controls={<PreviewButtons labels={[{ label: STREAM_PANEL.button, emoji: null }]} />}
    />
  );
}

/** The request panel's words, beside the panel and the form its button opens. */
export function RequestPanelEditor(props: {
  guildId: string;
  /** The panel's words as members see them now. */
  saved: Words;
  channel: string | null;
  action: Action;
  undo: Action;
  stamp: string;
}) {
  return (
    <EditSheet
      id="request-panel-edit"
      title="Request panel"
      about="Its button asks where they stream and their channel."
      trigger="Edit"
      triggerLabel="Edit the request panel"
      action={props.action}
      undo={props.undo}
      guildId={props.guildId}
      stamp={props.stamp}
      fields={["requestPanelTitle", "requestPanelBody"]}
      saveLabel="Save panel"
      lazy
    >
      <PanelFields saved={props.saved} channel={props.channel} />
    </EditSheet>
  );
}

function PanelFields({ saved, channel }: { saved: Words; channel: string | null }) {
  const [words, setWords] = useState(saved);
  return (
    <div className="sheet-split">
      <div className="sheet-form">
        <PanelWords
          names={{ title: "requestPanelTitle", body: "requestPanelBody" }}
          value={words}
          onChange={(v) => setWords({ title: v.title, body: v.body })}
        />
      </div>
      <div className="preview-pane">
        <div className="preview-pane__head">
          <span className="g-label">Preview in Discord</span>
          <span className="g-help">The panel, then its form</span>
        </div>
        <RequestPanelPreview words={words} channel={channel} />
        <FormPreview
          title={STREAM_PANEL.button}
          fields={[
            {
              label: "Where you stream",
              required: true,
              choices: STREAM_REQUEST_PROVIDERS.map((p) => ALERT_PROVIDERS[p].label),
            },
            {
              label: "Your channel",
              required: true,
              help: "Your username, @handle or a link to your channel",
            },
            { label: "Anything staff should know?" },
          ]}
        />
      </div>
    </div>
  );
}
