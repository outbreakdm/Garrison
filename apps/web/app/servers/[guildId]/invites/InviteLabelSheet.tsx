"use client";

import {
  INVITE_LIMITS,
  type InviteLabel,
  inviteCode,
  PARTNERS,
  type PartnerDetails,
} from "@garrison/db/cards";
import { type ReactNode, useState } from "react";
import { EditSheet } from "@/components/EditSheet";
import type { AutoResult } from "@/lib/autosave";

type Action = (form: FormData) => Promise<AutoResult>;

interface Shared {
  guildId: string;
  /** The code to label; none to track a link pasted from elsewhere. */
  code: string | null;
  saved: InviteLabel | null;
  categories: string[];
  roles: { id: string; name: string }[];
}

/** One invite's label in the popup: its name, where it belongs and the role it gives. */
export function InviteLabelSheet({
  action,
  remove,
  undo,
  trigger,
  triggerClass,
  stamp,
  ...props
}: Shared & {
  action: Action;
  remove: Action;
  undo: Action;
  trigger: ReactNode;
  triggerClass?: string;
  stamp: string;
}) {
  const { code, saved } = props;
  const id = `invite-${code ?? "new"}`;
  return (
    <EditSheet
      id={id}
      title={saved?.name ?? (code ? `Label ${code}` : "Track an invite")}
      about={code ? undefined : "For links you posted elsewhere, like Disboard or a social bio."}
      trigger={trigger}
      triggerLabel={code ? (saved ? `Edit ${saved.name}` : `Label ${code}`) : undefined}
      triggerClass={triggerClass}
      action={action}
      undo={undo}
      guildId={props.guildId}
      stamp={stamp}
      saveLabel="Save label"
      openFor={code ? undefined : "new"}
      lazy
      remove={
        saved
          ? {
              label: "Remove label",
              ask: "Remove this label? The invite keeps working.",
              action: remove,
            }
          : undefined
      }
    >
      <LabelFields {...props} />
    </EditSheet>
  );
}

function LabelFields({ code, saved, categories, roles }: Shared) {
  const [link, setLink] = useState("");
  const [l, setLabel] = useState<Omit<InviteLabel, "code">>(
    saved ?? {
      name: "",
      color: null,
      description: null,
      category: null,
      roleId: null,
      partner: null,
    },
  );
  const set = (patch: Partial<InviteLabel>) => setLabel({ ...l, ...patch });
  const found = code ?? (link.trim() ? inviteCode(link) : null);
  const partner = (patch: Partial<PartnerDetails>) =>
    set({ partner: { server: "", contact: null, note: null, ...l.partner, ...patch } });
  const hold = !found
    ? "Paste the invite's link."
    : !l.name.trim()
      ? "Give the invite a name."
      : undefined;
  return (
    <div className="sheet-form" data-hold={hold}>
      <input type="hidden" name="code" value={found ?? ""} />
      <input type="hidden" name="label" value={JSON.stringify({ ...l, code: found })} />
      {code ? null : (
        <label className="g-field">
          <span className="field-label">Invite link</span>
          <input
            className="g-input mono"
            value={link}
            placeholder="discord.gg/…"
            autoComplete="off"
            aria-invalid={Boolean(link.trim() && !found)}
            onChange={(e) => setLink(e.target.value)}
          />
        </label>
      )}
      <div className="field-row">
        <label className="g-field">
          <span className="field-label">Name</span>
          <input
            className="g-input"
            value={l.name}
            maxLength={INVITE_LIMITS.name}
            placeholder="Disboard listing"
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
        <label className="g-field">
          <span className="field-label">Category</span>
          <input
            className="g-input"
            list="invite-categories"
            value={l.category ?? ""}
            maxLength={INVITE_LIMITS.category}
            placeholder="Socials, Partners, Ads…"
            onChange={(e) =>
              set({
                category: e.target.value || null,
                partner:
                  e.target.value === PARTNERS
                    ? (l.partner ?? { server: "", contact: null, note: null })
                    : null,
              })
            }
          />
          <datalist id="invite-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
      </div>
      <label className="g-field">
        <span className="field-label">Description</span>
        <input
          className="g-input"
          value={l.description ?? ""}
          maxLength={INVITE_LIMITS.description}
          placeholder="Where this link lives: our Disboard listing, the YouTube bio…"
          onChange={(e) => set({ description: e.target.value || null })}
        />
      </label>
      <div className="field-row">
        <label className="g-field">
          <span className="field-label">Joining gives</span>
          <select
            className="g-input"
            value={l.roleId ?? ""}
            onChange={(e) => set({ roleId: e.target.value || null })}
          >
            <option value="">No role</option>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                @{role.name}
              </option>
            ))}
          </select>
          {l.roleId ? (
            <span className="g-help">
              Given when Garrison can tell this invite was used (not during a rush of joins).
            </span>
          ) : null}
        </label>
        <label className="g-field">
          <span className="field-label">Color</span>
          <input
            className="color-field__swatch"
            type="color"
            value={l.color ?? "#8a8f98"}
            onChange={(e) => set({ color: e.target.value })}
          />
        </label>
      </div>
      {l.category === PARTNERS ? (
        <fieldset className="editor-group">
          <legend className="g-label">Partner</legend>
          <div className="field-row">
            <label className="g-field">
              <span className="field-label">Their server</span>
              <input
                className="g-input"
                value={l.partner?.server ?? ""}
                maxLength={INVITE_LIMITS.server}
                onChange={(e) => partner({ server: e.target.value })}
              />
            </label>
            <label className="g-field">
              <span className="field-label">Contact</span>
              <input
                className="g-input"
                value={l.partner?.contact ?? ""}
                maxLength={INVITE_LIMITS.contact}
                placeholder="Who to talk to there"
                onChange={(e) => partner({ contact: e.target.value || null })}
              />
            </label>
          </div>
          <label className="g-field">
            <span className="field-label">The deal</span>
            <input
              className="g-input"
              value={l.partner?.note ?? ""}
              maxLength={INVITE_LIMITS.note}
              placeholder="What each side posts, when it renews"
              onChange={(e) => partner({ note: e.target.value || null })}
            />
          </label>
        </fieldset>
      ) : null}
    </div>
  );
}

/** Sets a CSS color on the element from script (the dashboard's CSP has no inline styles). */
export function InviteDot({ color }: { color: string | null }) {
  return (
    <span
      className="invite-dot"
      aria-hidden="true"
      ref={(el) => {
        if (color) el?.style.setProperty("--invite", color);
        else el?.style.removeProperty("--invite");
      }}
    />
  );
}
