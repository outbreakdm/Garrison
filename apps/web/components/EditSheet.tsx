"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { AutoResult } from "@/lib/autosave";
import { LockIcon } from "./LockIcon";
import { SheetClose, useOpenFor } from "./SheetClose";
import { toast } from "./Toaster";

type Action = (form: FormData) => Promise<AutoResult>;

/** Everything the form would post, as one string: is it still what it was when it opened? */
const snapshot = (form: HTMLFormElement | null) =>
  form ? JSON.stringify([...new FormData(form)].map(([k, v]) => [k, String(v)])) : "";

/**
 * The editor popup: a button on the page, and the settings behind it in a dialog over the
 * dimmed page (a full screen on phones). For settings that only make sense together (a reward's
 * level and its role) or that want a preview beside them. A lone switch stays on the page and
 * saves itself (AutoSaveCard).
 *
 * Nothing saves until its white button is pressed. It goes through the page's own action, so
 * the checks, Settings history and Undo are the same as everywhere else. Closing with changes
 * asks first. The browser keeps focus inside and gives it back to the button on close.
 *
 * The form stays in the page while closed, as a real POST form, so AccessGuard locks it for
 * viewers; they can still open it and look. Close and Cancel are outside the form for that
 * reason: they must keep working.
 */
export function EditSheet({
  id,
  title,
  about,
  trigger,
  triggerLabel,
  action,
  undo,
  guildId,
  stamp,
  fields,
  saveLabel,
  narrow = false,
  lazy = false,
  openFor,
  triggerClass = "g-btn g-btn--secondary g-btn--sm",
  remove,
  need,
  adds,
  pro,
  children,
}: {
  /** The dialog's id; its form is "<id>-form". */
  id: string;
  title: string;
  about?: ReactNode;
  /** The words on the button that opens it: "Edit". */
  trigger: ReactNode;
  /** What it edits, for screen readers, when `trigger` alone doesn't say: "Edit level rewards". */
  triggerLabel?: string;
  action: Action;
  undo: Action;
  guildId: string;
  /** Changes when the saved values do (contentKey of them): the fields start over from it. */
  stamp: number | string;
  /** The fields it owns, when the action's settings are split over several places. */
  fields?: string[];
  saveLabel: string;
  /** For one or two fields: a smaller popup. */
  narrow?: boolean;
  /** Draw the fields only while it's open: for lists where every item has its own popup. */
  lazy?: boolean;
  /** Opens when the address says ?edit=<this>. */
  openFor?: string;
  triggerClass?: string;
  /** Deletes what the popup edits, from the left of its foot, after asking. */
  remove?: { label: string; ask: string; action: Action };
  /** Only a manager may change it (AccessGuard), as in AutoSaveCard. */
  need?: "manager";
  /** It makes something new, so its starting values are worth saving as they are. */
  adds?: boolean;
  /**
   * What it is, when this server's plan doesn't have it ("XP boosts"): it opens to look around,
   * says nothing saves, and offers Pro where Save would be.
   */
  pro?: string | null;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const opened = useRef("");
  // A press that starts on a field and ends on the backdrop (selecting text) isn't a close.
  const pressedOutside = useRef(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState<"discard" | "remove" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const [shown, setShown] = useState(!lazy);
  const latest = useRef({ action, undo, remove, guildId });
  latest.current = { action, undo, remove, guildId };

  const open = () => {
    const el = dialog.current;
    if (!el || el.open) return;
    // The fields must be in the form before it's read for "has anything changed".
    if (lazy) flushSync(() => setShown(true));
    el.showModal();
    opened.current = snapshot(form.current);
  };
  const changed = () => snapshot(form.current) !== opened.current;
  const close = () => dialog.current?.close();
  /** Cancel, the cross, Esc or a click beside it. */
  const leave = () => {
    if (saving) return;
    if (!pro && changed()) setAsking("discard");
    else close();
  };

  const closed = useOpenFor(openFor, open);

  // The question replaces Cancel and Save: put the focus on its safe answer.
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) keep.current?.focus();
  }, [asking]);

  const runUndo = async (changeId: string) => {
    const data = new FormData();
    data.set("guildId", latest.current.guildId);
    data.set("changeId", changeId);
    data.set("_auto", "1");
    let r: AutoResult;
    try {
      r = await latest.current.undo(data);
    } catch {
      r = { status: "error", message: "Couldn't reach Garrison, so nothing was undone." };
    }
    if (r.status === "saved") toast({ message: "Undone. It's back to how it was." });
    else if (r.status === "error") toast({ message: r.message, tone: "error" });
  };

  /** Send the form to `run`, then close and offer Undo; a refusal stays in the popup. */
  const send = async (run: Action, failed: string) => {
    if (!form.current || saving) return;
    setAsking(null);
    setError(null);
    setSaving(true);
    const data = new FormData(form.current);
    data.set("_auto", "1");
    let r: AutoResult;
    try {
      r = await run(data);
    } catch {
      r = { status: "error", message: failed };
    }
    setSaving(false);
    if (r.status === "error") return setError(r.message);
    close();
    if (r.status === "saved") {
      const changeId = r.changeId;
      toast({
        message: r.message,
        action: changeId ? { label: "Undo", run: () => void runUndo(changeId) } : undefined,
      });
    }
  };

  const save = () => {
    if (pro) return;
    if (!adds && !changed()) return close();
    // Fields that can't be saved as they are say why (data-hold), like in AutoSaveCard.
    const hold = form.current?.querySelector<HTMLElement>("[data-hold]")?.dataset.hold;
    if (hold) return setError(hold);
    void send(latest.current.action, "Couldn't reach Garrison. Nothing was saved; try again.");
  };
  const removeIt = () => {
    const gone = latest.current.remove;
    if (gone) void send(gone.action, "Couldn't reach Garrison. Nothing was deleted; try again.");
  };

  return (
    <>
      <button
        type="button"
        className={triggerClass}
        aria-haspopup="dialog"
        aria-label={triggerLabel}
        onClick={open}
      >
        {trigger}
      </button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Esc closes it (onCancel) */}
      <dialog
        ref={dialog}
        id={id}
        className={`edit-sheet${narrow ? " edit-sheet--narrow" : ""}`}
        aria-labelledby={`${id}-title`}
        onCancel={(e) => {
          // A file or color picker inside fires its own cancel.
          if (e.target !== dialog.current) return;
          e.preventDefault();
          leave();
        }}
        onClose={(e) => {
          if (e.target !== dialog.current) return;
          setAsking(null);
          setError(null);
          // Whatever was typed and not saved goes: next time starts from what's saved.
          setEpoch((n) => n + 1);
          if (lazy) setShown(false);
          closed();
        }}
        onPointerDown={(e) => {
          pressedOutside.current = e.target === dialog.current;
        }}
        onClick={(e) => {
          if (e.target === dialog.current && pressedOutside.current) leave();
        }}
      >
        <div className="edit-sheet__box">
          <div className="edit-sheet__head">
            <div className="edit-sheet__titles">
              <h2 className="edit-sheet__title" id={`${id}-title`}>
                {title}
              </h2>
              {about ? <p className="edit-sheet__about">{about}</p> : null}
            </div>
            <SheetClose onClick={leave} disabled={saving} />
          </div>
          {pro ? (
            <div className="edit-sheet__pro" role="note">
              <LockIcon />
              <span>
                <strong>{pro}: part of Garrison Pro.</strong> Look around and try it; nothing here
                saves or runs until this server upgrades.
              </span>
            </div>
          ) : null}
          <form
            ref={form}
            id={`${id}-form`}
            data-need={need}
            className="edit-sheet__form"
            aria-labelledby={`${id}-title`}
            action={action as unknown as (f: FormData) => void}
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}
          >
            <input type="hidden" name="guildId" value={guildId} />
            {fields ? <input type="hidden" name="_fields" value={fields.join(",")} /> : null}
            <div className="edit-sheet__body" key={`${stamp}-${epoch}`}>
              {shown ? children : null}
            </div>
          </form>
          {error ? (
            <div className="edit-sheet__error" role="alert">
              {error}
            </div>
          ) : null}
          <div className="edit-sheet__foot">
            {asking ? (
              <>
                <span className="edit-sheet__ask" role="alert">
                  {asking === "remove" ? remove?.ask : "Discard your changes?"}
                </span>
                <button
                  ref={keep}
                  type="button"
                  className="g-btn g-btn--ghost"
                  onClick={() => setAsking(null)}
                >
                  {asking === "remove" ? "Keep it" : "Keep editing"}
                </button>
                <button
                  type="button"
                  className="g-btn g-btn--danger"
                  onClick={asking === "remove" ? removeIt : close}
                >
                  {asking === "remove" ? remove?.label : "Discard"}
                </button>
              </>
            ) : (
              <>
                {remove && !pro ? (
                  // Joined to the form, so whoever can't save can't delete either (AccessGuard).
                  <button
                    type="button"
                    form={`${id}-form`}
                    className="g-btn g-btn--danger edit-sheet__remove"
                    disabled={saving}
                    onClick={() => setAsking("remove")}
                  >
                    {remove.label}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="g-btn g-btn--ghost"
                  disabled={saving}
                  onClick={leave}
                >
                  Cancel
                </button>
                {pro ? (
                  <a
                    className="g-btn g-btn--primary"
                    href={`/servers/${guildId}/plan#plans`}
                    data-pro={pro}
                  >
                    See what Pro adds
                  </a>
                ) : (
                  <button
                    type="submit"
                    form={`${id}-form`}
                    className="g-btn g-btn--primary"
                    disabled={saving}
                  >
                    {saving ? "Saving…" : saveLabel}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
