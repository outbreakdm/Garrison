"use client";

import { type ReactNode, useRef } from "react";
import { SheetClose } from "./SheetClose";

/**
 * A record opened in place: a case, a ticket, a giveaway. The same popup as EditSheet with
 * nothing to save, so a look at one thing doesn't lose your place in the list. `foot` holds
 * what you can do next: a link to the full page, or its own form.
 */
export function RecordSheet({
  id,
  title,
  about,
  row,
  triggerLabel,
  foot,
  children,
}: {
  id: string;
  title: ReactNode;
  about?: ReactNode;
  /** The list row that opens it (ListRow's `RowInside`): the whole row is the button. */
  row: ReactNode;
  /** What it opens, for screen readers: "Open case 12". */
  triggerLabel: string;
  foot?: ReactNode;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pressedOutside = useRef(false);
  const close = () => dialog.current?.close();
  return (
    <>
      <button
        type="button"
        className="rec-row__in"
        aria-haspopup="dialog"
        aria-label={triggerLabel}
        onClick={() => dialog.current?.showModal()}
      >
        {row}
      </button>
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: Esc closes it */}
      <dialog
        ref={dialog}
        id={id}
        className="edit-sheet edit-sheet--narrow"
        aria-labelledby={`${id}-title`}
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
