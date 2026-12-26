"use client";

import {
  blankCard,
  SUGGESTION_PANEL,
  VERIFY_LIMITS,
  type VerifyQuestion,
} from "@garrison/db/cards";
import { useState } from "react";
import { CardPreview, PreviewButtons } from "@/components/cards/CardPreview";
import { EditSheet } from "@/components/EditSheet";
import { FormPreview } from "@/components/panels/FormPreview";
import { PanelWords } from "@/components/panels/PanelWords";
import { QuestionRows } from "@/components/panels/QuestionRows";
import { Switch } from "@/components/settings";
import type { AutoResult } from "@/lib/autosave";

type Action = (form: FormData) => Promise<AutoResult>;

interface Props {
  guildId: string;
  /** The panel as members see it now: the server's words, or the standard ones. */
  saved: { title: string; body: string; button: string; questions: VerifyQuestion[] };
  sticky: boolean;
  /** Where suggestions are posted, for the preview's channel name. */
  channel: string | null;
  action: Action;
  undo: Action;
  stamp: string;
}

const NO_NAMES = { roles: new Map<string, string>(), channels: new Map<string, string>() };

/** The panel's words, its form and whether it follows the cards, beside how members see it. */
export function PanelEditor(props: Props) {
  return (
    <EditSheet
      id="panel-edit"
      title="Suggestion panel"
      about="Its button opens a form, and each answer becomes a card members vote on. /suggest opens the same form."
      trigger="Edit"
      triggerLabel="Edit the suggestion panel"
      action={props.action}
      undo={props.undo}
      guildId={props.guildId}
      stamp={props.stamp}
      saveLabel="Save panel"
      lazy
    >
      <PanelFields {...props} />
    </EditSheet>
  );
}

/** The panel as members see it. */
export function PanelPreview({
  words,
  channel,
}: {
  words: { title: string; body: string; button: string };
  channel: string | null;
}) {
  return (
    <CardPreview
      card={{
        ...blankCard(words.title.trim() || SUGGESTION_PANEL.title),
        blocks: words.body.trim() ? [{ kind: "text" as const, text: words.body }] : [],
      }}
      channel={channel}
      names={NO_NAMES}
      controls={
        <PreviewButtons labels={[{ label: words.button.trim() || "Label", emoji: null }]} />
      }
    />
  );
}

function PanelFields({ saved, sticky, channel }: Props) {
  const [words, setWords] = useState({
    title: saved.title,
    body: saved.body,
    button: saved.button,
  });
  const [rows, setRows] = useState<VerifyQuestion[]>(saved.questions);
  const button = words.button.trim();
  const blocked = rows.some((r) => !r.label.trim())
    ? "Give each question its question."
    : !button
      ? "Give the button a label."
      : null;

  return (
    <div className="sheet-split" data-hold={blocked ?? undefined}>
      <input type="hidden" name="questions" value={JSON.stringify(rows)} />
      <div className="sheet-form">
        <PanelWords
          names={{ title: "panelTitle", body: "panelBody", button: "buttonLabel" }}
          value={words}
          onChange={(v) => setWords({ title: v.title, body: v.body, button: v.button ?? "" })}
        />
        <fieldset className="editor-group">
          <legend className="g-label">The form</legend>
          <QuestionRows
            rows={rows}
            onChange={setRows}
            firstLabel="the idea itself"
            note={`${rows.length} of ${VERIFY_LIMITS.parts}. The first is the idea and must be answered; the rest are optional.`}
          />
        </fieldset>
        <Switch
          name="panelSticky"
          defaultChecked={sticky}
          label="Keep the panel at the bottom"
          help="Garrison posts it again under each new suggestion in its channel, so it's always the last message."
        />
      </div>

      <div className="preview-pane">
        <div className="preview-pane__head">
          <span className="g-label">Preview in Discord</span>
          <span className="g-help">The panel, then its form</span>
        </div>
        <PanelPreview words={words} channel={channel} />
        <FormPreview
          title={button || SUGGESTION_PANEL.button}
          fields={rows.map((q, i) => ({
            label: q.label.trim() || `Question ${i + 1}`,
            help: q.help,
            long: q.long,
            required: i === 0,
          }))}
        />
      </div>
    </div>
  );
}
