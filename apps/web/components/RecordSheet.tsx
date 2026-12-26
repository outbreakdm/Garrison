"use client";

import { type ReactNode, useRef } from "react";
import { SheetClose, useOpenFor } from "./SheetClose";

/**
 * A record opened in place: a case, a ticket, a giveaway. The same popup as EditSheet with
 * nothing to save, so a look at one thing doesn't lose your place in the list. `foot` holds
 * what you can do next: a link to the full page, or its own form.
 *
 * It also holds the forms that do something once (post a menu, start a giveaway): a plain form
 * as its content, and the form's button in `foot`, joined with form="<the form's id>".
 */
export function RecordSheet({
  id,
  title,
  about,
  row,
  button,
  triggerLabel,
  wide = false,
  openFor,
  foot,
  children,
}: {
  id: string;
  title: ReactNode;
  about?: ReactNode;
  /** The list row that opens it (ListRow's `RowInside`): the whole row is the button. */
  row?: ReactNode;
  /** Or a button of its own: its words, and whether it's the page's white one. */
  button?: { label: ReactNode; primary?: boolean; small?: boolean; disabled?: string };
  /** What it opens, for screen readers: "Open case 12". */
  triggerLabel?: string;
  /** Room for a form with fields side by side. */
  wide?: boolean;
  /** Opens when the address says ?edit=<this>. */
  openFor?: string;
  foot?: ReactNode;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const close = () => dialog.current?.close();
  const open = () => {
    if (!dialog.current?.open) dialog.current?.showModal();
  };
  const closed = useOpenFor(openFor, open);
  return (
    <>
      <button
        type="button"
        className={
          button
            ? `g-btn g-btn--${button.primary ? "primary" : "secondary"}${button.small ? " g-btn--sm" : ""}`
            : "rec-row__in"
        }
        disabled={Boolean(button?.disabled)}
        title={button?.disabled}
        aria-haspopup="dialog"
        aria-label={triggerLabel}
        onClick={open}
      >
        {button ? button.label : row}
      </button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Esc closes it */}
      <dialog
        ref={dialog}
        id={id}
        className={`edit-sheet${wide ? "" : " edit-sheet--narrow"}`}
        aria-labelledby={`${id}-title`}
        onClose={(e) => {
          if (e.target === dialog.current) closed();
        }}
        onPointerDown={(e) => {
          pressedOutside.current = e.target === dialog.current;
        }}
        onClick={(e) => {
          if (e.target === dialog.current && pressedOutside.current) close();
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
            <SheetClose onClick={close} />
          </div>
          <div className="edit-sheet__form">
            <div className="edit-sheet__body">{children}</div>
          </div>
          {foot ? <div className="edit-sheet__foot">{foot}</div> : null}
        </div>
      </dialog>
    </>
  );
}

/** The record's facts, a name and a value a line. */
export function RecordFacts({ facts }: { facts: [string, ReactNode][] }) {
  return (
    <dl className="facts">
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
