"use client";

import {
  type Entitlements,
  isPresetBackground,
  isRankImage,
  lockedRankCard,
  newId,
  previewableImage,
  RANK_BACKGROUNDS,
  RANK_CARD_LIMITS,
  RANK_DETAIL_SOURCES,
  type RankCardField,
  type RankCardStyle,
  type RankDetailSource,
  STANDARD_ACCENT,
} from "@garrison/db/cards";
import { useState } from "react";
import { HexInput, move, ProNotice, ProTag, RowTools } from "@/components/cards/CardEditor";
import { EditSheet } from "@/components/EditSheet";
import { HowItWorks } from "@/components/HowItWorks";
import { RankCardView } from "@/components/RankCardView";
import type { AutoResult } from "@/lib/autosave";

type Action = (form: FormData) => Promise<AutoResult>;

interface Props {
  guildId: string;
  saved: RankCardStyle;
  ent: Entitlements;
  sampleName: string;
  planHref: string;
  action: Action;
  undo: Action;
  /** Changes whenever the saved card does: after an Undo, the editor starts again from it. */
  stamp: string;
}

/** The rank card's button and its popup: the fields beside a preview of /rank. */
export function RankCardEditor({ guildId, action, undo, stamp, ...fields }: Props) {
  return (
    <EditSheet
      id="card-edit"
      title="Rank card"
      about="The picture /rank posts for each member."
      trigger="Edit"
      triggerLabel="Edit the rank card"
      action={action}
      undo={undo}
      guildId={guildId}
      stamp={stamp}
      saveLabel="Save rank card"
    >
      <RankCardFields {...fields} />
    </EditSheet>
  );
}

/** A sample member for the preview: the signed-in moderator at a made-up level. */
const SAMPLE = { level: 12, position: 3, into: 640, needed: 1420, total: 9140 };
const SAMPLE_ACCOUNT = ["OSRS · Zezima · total 2277 · combat 126"];

/** What the card's details read like for the sample member. */
const sampleDetails = (style: RankCardStyle) =>
  style.fields.map((f, i) => ({
    label: f.label || `Detail ${i + 1}`,
    value: f.from
      ? RANK_DETAIL_SOURCES[f.from].sample
      : f.hint || (["Holy Paladin", "Silvermoon", "Raid leader", "EU evenings"][i] ?? "…"),
  }));

/** /rank for a made-up member, in this style. */
export function RankCardSample({ style, name }: { style: RankCardStyle; name: string }) {
  return (
    <RankCardView
      style={style}
      name={name}
      numbers={SAMPLE}
      details={sampleDetails(style)}
      linked={SAMPLE_ACCOUNT}
    />
  );
}

/**
 * The rank card's look and the details members fill in, beside a preview drawn
 * like the image /rank posts.
 */
function RankCardFields({
  saved,
  ent,
  sampleName,
  planHref,
}: Pick<Props, "saved" | "ent" | "sampleName" | "planHref">) {
  const [style, setStyle] = useState<RankCardStyle>(saved);
  const set = (patch: Partial<RankCardStyle>) => setStyle((s) => ({ ...s, ...patch }));
  const usingImage = !isPresetBackground(style.background);
  const [imageUrl, setImageUrl] = useState(usingImage ? style.background : "");
  const locked = lockedRankCard(style, ent, saved);
  const imageOk =
    !usingImage || (isRankImage(style.background) && new URL(style.background).pathname.length > 1);
  const badLabel = style.fields.some((f) => !f.label.trim());
  const blocked = locked.length
    ? "Undo the Pro changes to save, or upgrade."
    : !imageOk
      ? "Use an image uploaded to Discord."
      : badLabel
        ? "Give each detail a label."
        : null;

  const undoPro = () =>
    setStyle((s) => ({
      background:
        s.background !== saved.background && s.background !== "garrison"
          ? saved.background
          : s.background,
      accent: s.accent !== saved.accent ? saved.accent : s.accent,
      fields: JSON.stringify(s.fields) !== JSON.stringify(saved.fields) ? saved.fields : s.fields,
      showLinked: s.showLinked && !saved.showLinked ? false : s.showLinked,
    }));

  const shownImage = usingImage && previewableImage(style.background);
  const setField = (i: number, patch: Partial<RankCardField>) =>
    set({ fields: style.fields.map((x, j) => (j === i ? { ...x, ...patch } : x)) });

  return (
    <div className="sheet-split" data-hold={blocked ?? undefined}>
      <input type="hidden" name="card" value={JSON.stringify(style)} />
      <div className="editor-fields">
        <fieldset className="editor-group">
          <legend className="g-label">
            Background <ProTag on={ent["ranks.cards"]} />
          </legend>
          <div className="swatches" role="radiogroup" aria-label="Background">
            {Object.entries(RANK_BACKGROUNDS).map(([key, bg]) => (
              <label className="swatch" key={key}>
                <input
                  type="radio"
                  name="rc-background"
                  checked={style.background === key}
                  onChange={() => set({ background: key })}
                />
                <span
                  className="swatch__chip"
                  aria-hidden="true"
                  ref={(el) => {
                    el?.style.setProperty("--rc-from", bg.from);
                    el?.style.setProperty("--rc-to", bg.to);
                  }}
                />
                <span className="swatch__name">{bg.label}</span>
              </label>
            ))}
            <label className="swatch swatch--image">
              <input
                type="radio"
                name="rc-background"
                checked={usingImage}
                onChange={() => set({ background: imageUrl || "https://cdn.discordapp.com/" })}
              />
              <span className="swatch__chip" aria-hidden="true" />
              <span className="swatch__name">Your image</span>
            </label>
          </div>
          {usingImage ? (
            <label className="g-field" htmlFor="rc-image">
              <span>Image link</span>
              <input
                className={`g-input${imageOk ? "" : " g-input--invalid"}`}
                id="rc-image"
                type="url"
                inputMode="url"
                placeholder="https://cdn.discordapp.com/attachments/…"
                value={imageUrl}
                aria-invalid={!imageOk}
                onChange={(e) => {
                  setImageUrl(e.target.value.trim());
                  set({ background: e.target.value.trim() || "https://cdn.discordapp.com/" });
                }}
              />
              <span className={`g-help${imageOk ? "" : " g-help--error"}`}>
                Upload the image to any Discord channel, then copy its link. Garrison only fetches
                images from Discord. 1000 × 300 fits best.
              </span>
            </label>
          ) : null}
        </fieldset>

        <fieldset className="editor-group">
          <legend className="g-label">
            Accent color <ProTag on={ent["ranks.cards"]} />
          </legend>
          <div className="color-field">
            <input
              type="color"
              className="color-field__swatch"
              aria-label="Pick the accent color"
              value={style.accent ?? STANDARD_ACCENT}
              onChange={(e) =>
                set({ accent: e.target.value === STANDARD_ACCENT ? null : e.target.value })
              }
            />
            <HexInput
              id="rc-accent"
              label="Accent color, as a hex code"
              value={style.accent ?? STANDARD_ACCENT}
              onChange={(v) => set({ accent: v === STANDARD_ACCENT ? null : v })}
            />
            {style.accent ? (
              <button
                type="button"
                className="g-btn g-btn--ghost g-btn--sm"
                onClick={() => set({ accent: null })}
              >
                Use volt
              </button>
            ) : null}
          </div>
        </fieldset>

        <fieldset className="editor-group">
          <legend className="g-label">
            Details on the card <ProTag on={ent["ranks.cards"]} />
          </legend>
          <p className="g-help">
            Up to {RANK_CARD_LIMITS.fields} short lines under the name, each a label and a value.
          </p>
          <HowItWorks>
            A value is typed by the member (with <code>/rankcard</code> or on their Account page) or
            read from a game account they share with this server, so it stays up to date.
          </HowItWorks>
          <div className="detail-list">
            {style.fields.map((f, i) => (
              <div className="detail-row" key={f.id}>
                <label className="g-field" htmlFor={`${f.id}-label`}>
                  <span className="field-label">Label</span>
                  <input
                    className="g-input"
                    id={`${f.id}-label`}
                    placeholder="Main, Realm, Class…"
                    value={f.label}
                    maxLength={RANK_CARD_LIMITS.label}
                    onChange={(e) => setField(i, { label: e.target.value })}
                  />
                </label>
                <label className="g-field" htmlFor={`${f.id}-from`}>
                  <span className="field-label">Filled in by</span>
                  <select
                    className="g-input"
                    id={`${f.id}-from`}
                    value={f.from ?? ""}
                    onChange={(e) => {
                      const from = (e.target.value || null) as RankDetailSource | null;
                      setField(i, {
                        from,
                        hint: from ? null : f.hint,
                        label: f.label || (from ? RANK_DETAIL_SOURCES[from].short : ""),
                      });
                    }}
                  >
                    <option value="">The member types it</option>
                    <optgroup label="From a linked game account">
                      {Object.entries(RANK_DETAIL_SOURCES).map(([key, src]) => (
                        <option key={key} value={key}>
                          {src.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </label>
                {f.from ? (
                  <p className="g-help detail-row__note">
                    Read from the first {RANK_DETAIL_SOURCES[f.from].label.split(" ")[0]} account
                    the member shares here. No account linked, no line.
                  </p>
                ) : (
                  <label className="g-field" htmlFor={`${f.id}-hint`}>
                    <span className="field-label">Example</span>
                    <input
                      className="g-input"
                      id={`${f.id}-hint`}
                      placeholder="Shown in the empty box, e.g. Holy Paladin"
                      value={f.hint ?? ""}
                      maxLength={RANK_CARD_LIMITS.hint}
                      onChange={(e) => setField(i, { hint: e.target.value || null })}
                    />
                  </label>
                )}
                <RowTools
                  index={i}
                  count={style.fields.length}
                  what={`detail ${i + 1}`}
                  onMove={(to) => set({ fields: move(style.fields, i, to) })}
                  onRemove={() => set({ fields: style.fields.filter((_, j) => j !== i) })}
                />
              </div>
            ))}
          </div>
          <div className="editor-row">
            <button
              type="button"
              className="g-btn g-btn--secondary g-btn--sm"
              disabled={style.fields.length >= RANK_CARD_LIMITS.fields}
              onClick={() =>
                set({
                  fields: [...style.fields, { id: newId(), label: "", from: null, hint: null }],
                })
              }
            >
              Add detail
            </button>
            <span className="meter mono">
              {style.fields.length} / {RANK_CARD_LIMITS.fields}
            </span>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              checked={style.showLinked}
              onChange={(e) => set({ showLinked: e.target.checked })}
            />
            <span className="switch__text">
              <span className="field-label">
                Show game accounts members share <ProTag on={ent["ranks.cards"]} />
              </span>
              <span className="g-help">
                Only accounts a member chose to share with this server (Game accounts).
              </span>
            </span>
          </label>
        </fieldset>

        <ProNotice labels={locked} onReset={undoPro} planHref={planHref} />
      </div>

      <div className="preview-pane">
        <div className="preview-pane__head">
          <span className="g-label">Preview of /rank</span>
          <span className="g-help">Updates as you type</span>
        </div>
        <RankCardSample style={style} name={sampleName} />
        {usingImage && imageOk && !shownImage ? (
          <p className="g-help">
            This preview only loads images from cdn.discordapp.com. Discord will show yours.
          </p>
        ) : null}
      </div>
    </div>
  );
}
