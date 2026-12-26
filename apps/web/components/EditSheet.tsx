"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { AutoResult } from "@/lib/autosave";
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
  children,
}: {
  /** The dialog's id; its form is "<id>-form". */
  id: string;
  title: string;
  about?: ReactNode;
  /** The words on the button that opens it: "Edit". */
  trigger: string;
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
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const opened = useRef("");
  // A press that starts on a field and ends on the backdrop (selecting text) isn't a close.
  const pressedOutside = useRef(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [epoch, setEpoch] = useState(0);
  const latest = useRef({ action, undo, guildId });
  latest.current = { action, undo, guildId };

  const open = () => {
    const el = dialog.current;
    if (!el) return;
    if (!el.open) el.showModal();
    opened.current = snapshot(form.current);
  };
  const changed = () => snapshot(form.current) !== opened.current;
  const close = () => dialog.current?.close();
  /** Cancel, the cross, Esc or a click beside it. */
  const leave = () => {
    if (saving) return;
    if (changed()) setAsking(true);
    else close();
  };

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

  const save = async () => {
    if (!form.current || saving) return;
    if (!changed()) return close();
    setAsking(false);
    setError(null);
    setSaving(true);
    const data = new FormData(form.current);
    data.set("_auto", "1");
    let r: AutoResult;
    try {
      r = await latest.current.action(data);
    } catch {
      r = { status: "error", message: "Couldn't reach Garrison. Nothing was saved; try again." };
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

  return (
    <>
      <button
        type="button"
        className="g-btn g-btn--secondary g-btn--sm"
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
        className="edit-sheet"
        aria-labelledby={`${id}-title`}
        onCancel={(e) => {
          // A file or color picker inside fires its own cancel.
          if (e.target !== dialog.current) return;
          e.preventDefault();
          leave();
        }}
        onClose={(e) => {
          if (e.target !== dialog.current) return;
          setAsking(false);
          setError(null);
          // Whatever was typed and not saved goes: next time starts from what's saved.
          setEpoch((n) => n + 1);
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
            <button
              type="button"
              className="edit-sheet__close"
              aria-label="Close"
              disabled={saving}
              onClick={leave}
            >
              <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </button>
          </div>
          <form
            ref={form}
            id={`${id}-form`}
            className="edit-sheet__form"
            aria-labelledby={`${id}-title`}
            action={action as unknown as (f: FormData) => void}
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <input type="hidden" name="guildId" value={guildId} />
            {fields ? <input type="hidden" name="_fields" value={fields.join(",")} /> : null}
            <div className="edit-sheet__body" key={`${stamp}-${epoch}`}>
              {children}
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
                  Discard your changes?
                </span>
                <button
                  ref={keep}
                  type="button"
                  className="g-btn g-btn--ghost"
                  onClick={() => setAsking(false)}
                >
                  Keep editing
                </button>
                <button type="button" className="g-btn g-btn--danger" onClick={close}>
                  Discard
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="g-btn g-btn--ghost"
                  disabled={saving}
                  onClick={leave}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form={`${id}-form`}
                  className="g-btn g-btn--primary"
                  disabled={saving}
                >
                  {saving ? "Saving…" : saveLabel}
                </button>
              </>
            )}
          </div>
        </div>
      </dialog>
    </>
  );
}
