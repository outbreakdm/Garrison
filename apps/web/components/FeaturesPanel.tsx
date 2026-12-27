import { QM_SETTINGS, type QmSettingsModule } from "@garrison/db";
import Link from "next/link";
import type { ReactNode } from "react";
import { saveFeature } from "@/app/servers/[guildId]/quartermaster/actions";
import { FEATURES, type FeatureValues, featureOn } from "@/lib/qm-builder";
import { StageForm } from "./builder/PanelEdit";
import { NavIcon } from "./NavIcon";

const words = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

export interface Channels {
  text: { id: string; name: string }[];
  categories: { id: string; name: string }[];
}

interface Setting {
  guildId: string;
  module: QmSettingsModule;
  field: string;
  /** Into the draft, for someone who can apply it; otherwise it saves at once. */
  stage: boolean;
}

/** One setting's form: into the draft, or saved as its own page would. */
function SettingForm({
  guildId,
  module,
  field,
  stage,
  className,
  children,
}: Setting & { className: string; children: ReactNode }) {
  const kind = (QM_SETTINGS[module].fields as Record<string, { kind: string }>)[field]?.kind ?? "";
  if (stage)
    return (
      <StageForm guildId={guildId} module={module} field={field} kind={kind} className={className}>
        {children}
      </StageForm>
    );
  return (
    <form action={saveFeature} className={className}>
      <input type="hidden" name="guildId" value={guildId} />
      <input type="hidden" name="module" value={module} />
      <input type="hidden" name="field" value={field} />
      {children}
    </form>
  );
}

/** A switch that saves when flipped: a submit button that sends the opposite value. */
function Switch({ on, label, ...setting }: Setting & { on: boolean; label: string }) {
  return (
    <SettingForm {...setting} className="qm-feat__switch">
      <input type="hidden" name="value" value={on ? "false" : "true"} />
      <button
        type="submit"
        className="g-toggle"
        role="switch"
        aria-checked={on}
        aria-label={label}
      />
    </SettingForm>
  );
}

function Field({
  guildId,
  module,
  name,
  value,
  channels,
  href,
  stage,
}: {
  guildId: string;
  stage: boolean;
  module: QmSettingsModule;
  name: string;
  value: unknown;
  channels: Channels;
  href: string;
}) {
  const spec = (
    QM_SETTINGS[module].fields as Record<
      string,
      { label: string; kind: string; options?: readonly string[]; min?: number; max?: number }
    >
  )[name];
  if (!spec) return null;
  const setting = { guildId, module, field: name, stage };
  const id = `qm-f-${module}-${name}`;
  if (spec.kind === "bool")
    return (
      <div className="qm-feat__row">
        <span className="qm-feat__label">{spec.label}</span>
        <Switch
          {...setting}
          on={value === true}
          label={`${QM_SETTINGS[module].label}: ${spec.label}`}
        />
      </div>
    );
  if (spec.kind === "enum")
    return (
      <div className="qm-feat__field">
        <span className="qm-feat__label">{spec.label}</span>
        <SettingForm {...setting} className="qm-seg">
          {(spec.options ?? []).map((o) => (
            <button
              key={o}
              type="submit"
              name="value"
              value={o}
              className="qm-seg__opt"
              aria-pressed={value === o}
            >
              {words(o)}
            </button>
          ))}
        </SettingForm>
      </div>
    );
  const pickChannel = spec.kind === "textChannel" || spec.kind === "category";
  const freeText = spec.kind === "int" || spec.kind === "text" || spec.kind === "emoji";
  if (!pickChannel && !freeText)
    return (
      <div className="qm-feat__row">
        <span className="qm-feat__label">{spec.label}</span>
        <Link
          className="qm-feat__more"
          href={`/servers/${guildId}${href}`}
          transitionTypes={["nav"]}
        >
          Set on its page
        </Link>
      </div>
    );
  const list = spec.kind === "category" ? channels.categories : channels.text;
  return (
    <SettingForm {...setting} className="qm-feat__field">
      <label className="qm-feat__label" htmlFor={id}>
        {spec.label}
      </label>
      <div className="qm-feat__control">
        {pickChannel ? (
          <select
            className="g-input"
            id={id}
            name="value"
            key={String(value)}
            defaultValue={typeof value === "string" ? value : ""}
          >
            <option value="">None</option>
            {list.map((c) => (
              <option key={c.id} value={c.id}>
                {spec.kind === "category" ? c.name : `#${c.name}`}
              </option>
            ))}
          </select>
        ) : (
          <input
            className="g-input"
            id={id}
            name="value"
            type={spec.kind === "int" ? "number" : "text"}
            min={spec.min}
            max={spec.max}
            maxLength={spec.kind === "text" ? 60 : 32}
            defaultValue={value === null || value === undefined ? "" : String(value)}
          />
        )}
        <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
          Save
        </button>
      </div>
    </SettingForm>
  );
}

/**
 * The assistant's Features panel: the modules the assistant can set up, each with its switch
 * and its settings inside. What the draft sets up comes first. For someone who can apply a
 * draft, a change here goes into it; for an editor it's saved at once, through the same checks
 * and Settings history as the module's own page.
 */
export function FeaturesPanel({
  guildId,
  values,
  channels,
  drafted,
  rest,
  stage,
}: {
  guildId: string;
  /** As the draft leaves them. */
  values: FeatureValues;
  channels: Channels;
  drafted: QmSettingsModule[];
  rest: QmSettingsModule[];
  stage: boolean;
}) {
  const row = (m: QmSettingsModule, inDraft: boolean) => {
    const spec = QM_SETTINGS[m];
    const meta = FEATURES[m];
    const v = values[m] ?? {};
    const on = featureOn(m, values);
    const fields = Object.keys(spec.fields).filter((f) => f !== meta.on);
    return (
      <details className="qm-feat" key={m} data-on={on || undefined}>
        <summary className="qm-feat__head">
          <span className="qm-feat__tile" aria-hidden="true">
            <NavIcon name={meta.icon} />
          </span>
          <span className="qm-feat__name">{spec.label}</span>
          {inDraft ? <span className="sp-new sp-new--moved">In draft</span> : null}
          {meta.on ? (
            <Switch
              guildId={guildId}
              module={m}
              field={meta.on}
              stage={stage}
              on={on}
              label={`${spec.label} on`}
            />
          ) : (
            <span className={`qm-pill ${on ? "qm-pill--go" : ""}`}>{on ? "On" : "Not set up"}</span>
          )}
          <span className="qm-feat__cue" aria-hidden="true" />
        </summary>
        <div className="qm-feat__body">
          {fields.map((f) => (
            <Field
              key={f}
              guildId={guildId}
              stage={stage}
              module={m}
              name={f}
              value={v[f]}
              channels={channels}
              href={meta.href}
            />
          ))}
          <Link
            className="qm-feat__more"
            href={`/servers/${guildId}${meta.href}`}
            transitionTypes={["nav"]}
          >
            All {spec.label} settings
          </Link>
        </div>
      </details>
    );
  };
  return (
    <div className="qm-feats">
      {drafted.length ? (
        <>
          <h3 className="qm-feats__title">In this draft</h3>
          {drafted.map((m) => row(m, true))}
          <h3 className="qm-feats__title">Everything else</h3>
        </>
      ) : null}
      {rest.map((m) => row(m, false))}
      <p className="g-help qm-feats__note">
        {stage
          ? "Changes here wait in the draft with everything else, and use no supplies."
          : "Changes here are saved right away. Undo them in Settings history."}
      </p>
    </div>
  );
}
