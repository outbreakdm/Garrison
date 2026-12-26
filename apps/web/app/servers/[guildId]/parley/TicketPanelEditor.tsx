"use client";

import {
  type Entitlements,
  isCustomEmoji,
  isEmoji,
  lockedCardFields,
  newCustomEmoji,
  newId,
  restoreLockedCard,
  TICKET_LIMITS,
  type TicketPanel,
  type TicketTopic,
} from "@garrison/db/cards";
import { useMemo, useState } from "react";
import { CardEditor, move, ProNotice, ProTag, RowTools } from "@/components/cards/CardEditor";
import { CardPreview, PreviewButtons } from "@/components/cards/CardPreview";
import { EmojiInput, type ServerEmojiChoice } from "@/components/cards/EmojiInput";
import { EditSheet } from "@/components/EditSheet";
import { ListRows } from "@/components/ListField";
import type { AutoResult } from "@/lib/autosave";

type Action = (form: FormData) => Promise<AutoResult>;
type Named = { id: string; name: string }[];

const sameQuestions = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b);

/** A panel as Discord shows it: the card with one button per topic. */
export function TicketPanelPreview({
  panel,
  limit,
  channel,
  roles,
  channels,
}: {
  panel: TicketPanel;
  /** Topics this plan shows. */
  limit: number;
  channel: string | null;
  roles: Named;
  channels: Named;
}) {
  const names = useMemo(
    () => ({
      roles: new Map(roles.map((r) => [r.id, r.name])),
      channels: new Map(channels.map((c) => [c.id, c.name])),
    }),
    [roles, channels],
  );
  return (
    <CardPreview
      card={panel.card}
      channel={channel}
      names={names}
      controls={
        <PreviewButtons
          labels={panel.topics
            .slice(0, limit)
            .map((t) => ({ label: t.label || "Topic", emoji: t.emoji }))}
        />
      }
    />
  );
}

interface Props {
  guildId: string;
  saved: TicketPanel;
  ent: Entitlements;
  channels: Named;
  roles: Named;
  /** The channel it's posted in, by name. */
  postedIn: string | null;
  posted: boolean;
  planHref: string;
  saveAction: Action;
  removeAction: Action;
  undo: Action;
  stamp: string;
  serverEmoji: ServerEmojiChoice[];
}

/**
 * One ticket panel in its popup: the card (shared editor), its topics (one button each, with
 * an optional form on Pro), beside the Discord preview. Saving sends the whole panel as JSON;
 * posting is a separate request, so Discord only ever gets the saved panel.
 */
export function TicketPanelEditor(props: Props) {
  const { saved } = props;
  return (
    <EditSheet
      id={`${saved.id}-edit`}
      title={saved.name}
      trigger="Edit"
      triggerLabel={`Edit ${saved.name}`}
      action={props.saveAction}
      undo={props.undo}
      guildId={props.guildId}
      stamp={props.stamp}
      saveLabel="Save panel"
      remove={{
        label: "Delete panel",
        ask: props.posted
          ? "Delete it? Its buttons in Discord stop working."
          : "Delete this panel?",
        action: props.removeAction,
      }}
      openFor={saved.id}
      lazy
    >
      <TicketPanelFields {...props} />
    </EditSheet>
  );
}

function TicketPanelFields({
  saved,
  ent,
  channels,
  roles,
  postedIn,
  planHref,
  serverEmoji,
}: Props) {
  const [panel, setPanel] = useState<TicketPanel>(saved);
  const set = (patch: Partial<TicketPanel>) => setPanel((p) => ({ ...p, ...patch }));
  const setTopics = (topics: TicketTopic[]) => set({ topics });
  const id = (name: string) => `${saved.id}-${name}`;
  const limit = ent["tickets.topics"];
  const lockedCard = lockedCardFields(panel.card, ent, saved.card);
  const formLocked =
    !ent["tickets.forms"] &&
    panel.topics.some((t) => {
      const was = saved.topics.find((s) => s.id === t.id);
      return t.questions.length > 0 && !sameQuestions(t.questions, was?.questions ?? []);
    });
  const emojiLocked =
    !ent["emoji.custom"] &&
    newCustomEmoji(
      panel.topics.map((t) => t.emoji),
      saved.topics.map((t) => t.emoji),
    ).length > 0;
  const topicsLocked = panel.topics.length > limit && panel.topics.length > saved.topics.length;
  const locked = [
    ...lockedCard.map((f) => f.label),
    ...(formLocked ? ["A form before a ticket opens"] : []),
    ...(topicsLocked ? [`More than ${limit} topics`] : []),
    ...(emojiLocked ? ["A server emoji"] : []),
  ];
  const undoPro = () =>
    setPanel((p) => {
      const card = restoreLockedCard(p.card, saved.card, lockedCard);
      const topics = p.topics
        .map((t) => {
          const was = saved.topics.find((s) => s.id === t.id);
          const kept = formLocked ? { ...t, questions: was?.questions ?? [] } : t;
          return emojiLocked && isCustomEmoji(kept.emoji)
            ? { ...kept, emoji: was?.emoji ?? null }
            : kept;
        })
        .slice(0, topicsLocked ? Math.max(limit, saved.topics.length) : undefined);
      return { ...p, card, topics };
    });

  const badEmoji = panel.topics.some((t) => t.emoji && !isEmoji(t.emoji));
  const longQuestion = panel.topics.some((t) =>
    t.questions.some((q) => q.length > TICKET_LIMITS.question),
  );
  const blocked = locked.length
    ? "Undo the Pro changes to save, or upgrade."
    : badEmoji
      ? "Fix the emoji to save."
      : longQuestion
        ? `Questions can be ${TICKET_LIMITS.question} characters.`
        : null;

  return (
    <div className="sheet-split" data-hold={blocked ?? undefined}>
      <input type="hidden" name="panelId" value={saved.id} />
      <input type="hidden" name="panel" value={JSON.stringify(panel)} />
      <div className="editor-fields">
        <label className="g-field" htmlFor={id("name")}>
          <span>Panel name</span>
          <input
            className="g-input"
            id={id("name")}
            value={panel.name}
            maxLength={TICKET_LIMITS.name}
            required
            onChange={(e) => set({ name: e.target.value })}
          />
          <span className="g-help">Only the dashboard shows this. Members see the card.</span>
        </label>

        <CardEditor
          card={panel.card}
          onChange={(card) => set({ card })}
          idPrefix={saved.id}
          plan={{
            accent: ent["cards.accent"],
            images: ent["cards.images"],
            footer: ent["cards.footer"],
            embed: ent["cards.embed"],
          }}
        />

        <fieldset className="editor-group">
          <legend className="g-label">Topics</legend>
          <p className="g-help">
            Each topic is a button under the card. The ticket channel shows which one the member
            picked.
          </p>
          <div className="option-list">
            {panel.topics.map((t, i) => {
              const emojiOk = !t.emoji || isEmoji(t.emoji);
              const update = (patch: Partial<TicketTopic>) =>
                setTopics(panel.topics.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div className="option option--topic" key={t.id}>
                  <input
                    className="g-input option__label"
                    aria-label={`Label for topic ${i + 1}`}
                    placeholder="Label, like Get help"
                    value={t.label}
                    maxLength={TICKET_LIMITS.label}
                    required
                    onChange={(e) => update({ label: e.target.value })}
                  />
                  <EmojiInput
                    label={`Emoji for topic ${i + 1}`}
                    value={t.emoji}
                    serverEmoji={serverEmoji}
                    onChange={(emoji) => update({ emoji })}
                  />
                  <RowTools
                    index={i}
                    count={panel.topics.length}
                    what={`topic ${i + 1}`}
                    onMove={(to) => setTopics(move(panel.topics, i, to))}
                    onRemove={() => setTopics(panel.topics.filter((_, j) => j !== i))}
                  />
                  <fieldset className="g-field option__desc checklist">
                    <legend className="field-label">
                      Questions before it opens <ProTag on={ent["tickets.forms"]} />
                    </legend>
                    <ListRows
                      noun="question"
                      items={t.questions}
                      max={TICKET_LIMITS.questions}
                      maxLength={TICKET_LIMITS.question}
                      placeholder="e.g. What's your in-game name?"
                      onChange={(questions) => update({ questions })}
                      onDone={(rows) =>
                        update({ questions: rows.map((q) => q.trim()).filter(Boolean) })
                      }
                    />
                    {i === 0 ? (
                      // Said once, under the first topic: every topic's list works the same.
                      <span className="g-help">
                        Asked in a form when the member presses the button. Leave a topic's list
                        empty to open its ticket straight away.
                      </span>
                    ) : null}
                  </fieldset>
                  {i >= limit ? (
                    <p className="g-help g-help--warn option__note">
                      Free panels show {limit} topics, so this one is paused.
                    </p>
                  ) : null}
                  {!emojiOk ? (
                    <p className="g-help g-help--error option__note">
                      Use one emoji, like 🎫, or type one of this server's as :name:.
                    </p>
                  ) : null}
                  {t.questions.some((q) => q.length > TICKET_LIMITS.question) ? (
                    <p className="g-help g-help--error option__note">
                      Discord's form labels hold {TICKET_LIMITS.question} characters.
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div className="editor-row">
            <button
              type="button"
              className="g-btn g-btn--secondary g-btn--sm"
              disabled={panel.topics.length >= 10}
              onClick={() =>
                setTopics([...panel.topics, { id: newId(), label: "", emoji: null, questions: [] }])
              }
            >
              Add topic
            </button>
            <span className="meter mono">
              {panel.topics.length} / {limit}
            </span>
          </div>
        </fieldset>

        <ProNotice labels={locked} onReset={undoPro} planHref={planHref} />
        {blocked && !locked.length ? (
          <p className="g-help g-help--warn" role="status">
            {blocked}
          </p>
        ) : null}
      </div>

      <div className="preview-pane">
        <div className="preview-pane__head">
          <span className="g-label">Preview in Discord</span>
          <span className="g-help">Updates as you type</span>
        </div>
        <TicketPanelPreview
          panel={panel}
          limit={limit}
          channel={postedIn}
          roles={roles}
          channels={channels}
        />
      </div>
    </div>
  );
}
