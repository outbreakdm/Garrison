"use client";

import {
  APPLICATION_LIMITS,
  type ApplicationForm,
  blankCard,
  newQuestionId,
  VERIFY_LIMITS,
  type VerifyQuestion,
} from "@garrison/db/cards";
import { type ReactNode, useState } from "react";
import { CardPreview, PreviewButtons } from "@/components/cards/CardPreview";
import { EditSheet } from "@/components/EditSheet";
import { FormPreview } from "@/components/panels/FormPreview";
import { PanelWords } from "@/components/panels/PanelWords";
import { QuestionRows } from "@/components/panels/QuestionRows";
import { CheckList } from "@/components/settings";
import type { AutoResult } from "@/lib/autosave";

type Action = (form: FormData) => Promise<AutoResult>;
type Named = { id: string; name: string }[];

const NO_NAMES = { roles: new Map<string, string>(), channels: new Map<string, string>() };

/** A form's panel as members see it: the card with its Apply button. */
export function ApplicationPreview({
  words,
  channel = null,
}: {
  words: { title: string; body: string | null; buttonLabel: string };
  channel?: string | null;
}) {
  return (
    <CardPreview
      card={{
        ...blankCard(words.title.trim() || "Panel title"),
        blocks: words.body?.trim() ? [{ kind: "text" as const, text: words.body }] : [],
      }}
      channel={channel}
      names={NO_NAMES}
      controls={
        <PreviewButtons labels={[{ label: words.buttonLabel.trim() || "Apply", emoji: null }]} />
      }
    />
  );
}

interface Props {
  guildId: string;
  /** The form being edited, or null for a new one. */
  saved: ApplicationForm | null;
  channels: Named;
  roles: Named;
  action: Action;
  undo: Action;
  remove?: Action;
  stamp: string;
  trigger?: ReactNode;
}

/** A form in its popup: its panel, its questions and where answers go, beside how it looks. */
export function FormEditor({ trigger, ...props }: Props) {
  const { saved, remove } = props;
  return (
    <EditSheet
      id={saved ? `${saved.id}-edit` : "new-form"}
      title={saved ? saved.name : "New form"}
      about={saved ? undefined : "The panel members press Apply on, and the form it opens."}
      trigger={trigger ?? "Edit"}
      triggerLabel={saved ? `Edit ${saved.name}` : undefined}
      triggerClass={saved ? undefined : "g-btn g-btn--primary"}
      action={props.action}
      undo={props.undo}
      guildId={props.guildId}
      stamp={props.stamp}
      saveLabel={saved ? "Save form" : "Add form"}
      adds={!saved}
      openFor={saved?.id ?? "new"}
      remove={
        saved && remove
          ? {
              label: "Delete form",
              ask: "Delete it? Its posted panel stops taking applications.",
              action: remove,
            }
          : undefined
      }
      lazy
    >
      <FormFields {...props} />
    </EditSheet>
  );
}

function FormFields({ saved, channels, roles }: Omit<Props, "trigger">) {
  const [name, setName] = useState(saved?.name ?? "");
  const [words, setWords] = useState({
    title: saved?.title ?? "",
    body: saved?.body ?? "",
    button: saved?.buttonLabel ?? "Apply",
  });
  const [intro, setIntro] = useState(saved?.intro ?? "");
  const [review, setReview] = useState(saved?.reviewChannelId ?? "");
  const [rows, setRows] = useState<VerifyQuestion[]>(
    saved?.questions ?? [{ id: newQuestionId(), label: "", help: null, long: false }],
  );
  // Discord's form holds five parts, and the note on top is one of them.
  const room = VERIFY_LIMITS.parts - (intro.trim() ? 1 : 0);
  const blocked = !name.trim()
    ? "Name the form."
    : !words.title.trim()
      ? "Give the panel a title."
      : rows.some((r) => !r.label.trim())
        ? "Write each question, or remove it."
        : rows.length > room
          ? `With a note on top, the form holds ${room} questions.`
          : !review
            ? "Pick the staff channel applications go to."
            : null;

  return (
    <div className="sheet-split" data-hold={blocked ?? undefined}>
      <input type="hidden" name="id" value={saved?.id ?? ""} />
      <input type="hidden" name="questions" value={JSON.stringify(rows)} />
      <div className="sheet-form">
        <label className="g-field" htmlFor="form-name">
          <span className="field-label">Name</span>
          <input
            className="g-input"
            id="form-name"
            name="name"
            value={name}
            maxLength={APPLICATION_LIMITS.name}
            placeholder="Raid team"
            onChange={(e) => setName(e.target.value)}
          />
          <span className="g-help">Staff see it on each application.</span>
        </label>
        <div className="field-row">
          <label className="g-field" htmlFor="form-review">
            <span className="field-label">Applications go to</span>
            <select
              className="g-input"
              id="form-review"
              name="reviewChannelId"
              value={review}
              onChange={(e) => setReview(e.target.value)}
            >
              <option value="">Pick a staff channel</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="editor-group">
          <legend className="g-label">The panel</legend>
          <PanelWords
            names={{ title: "title", body: "body", button: "buttonLabel" }}
            value={words}
            onChange={(v) => setWords({ title: v.title, body: v.body, button: v.button ?? "" })}
          />
        </fieldset>
        <fieldset className="editor-group">
          <legend className="g-label">The form</legend>
          <QuestionRows
            rows={rows}
            onChange={setRows}
            note={`${rows.length} of ${room}. Each one must be answered.`}
          />
          <label className="g-field" htmlFor="form-intro">
            <span className="field-label">Note on top (optional)</span>
            <textarea
              className="g-input"
              id="form-intro"
              name="intro"
              rows={2}
              value={intro}
              maxLength={VERIFY_LIMITS.intro}
              onChange={(e) => setIntro(e.target.value)}
            />
            <span className="g-help">Takes the place of one question.</span>
          </label>
        </fieldset>
        <CheckList
          name="acceptRoleIds"
          label="Roles given on accept"
          value={saved?.acceptRoleIds ?? []}
          options={roles.map((r) => ({ id: r.id, label: `@${r.name}` }))}
          help={`Up to ${APPLICATION_LIMITS.roles}. Roles with staff powers aren't offered.`}
        />
      </div>

      <div className="preview-pane">
        <div className="preview-pane__head">
          <span className="g-label">Preview in Discord</span>
          <span className="g-help">The panel, then its form</span>
        </div>
        <ApplicationPreview
          words={{ title: words.title, body: words.body, buttonLabel: words.button }}
        />
        <FormPreview
          title={name.trim() || "Form"}
          fields={rows.map((q, i) => ({
            label: q.label.trim() || `Question ${i + 1}`,
            help: q.help,
            long: q.long,
            required: true,
          }))}
        />
      </div>
    </div>
  );
}
