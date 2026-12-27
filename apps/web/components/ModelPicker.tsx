"use client";

import { AI_MODES } from "@garrison/db/cards";
import { type ReactNode, useEffect, useRef, useState } from "react";

/**
 * The AI's mode, Fast or Smart, for the AI assistant's next message: a menu in the composer. It
 * says what a message costs on each and about how many are left, and the first time Smart is sent from this
 * browser asks once, since one Smart message can hold up to a few hundred supplies. Smart is
 * Pro and Agency; on Free it's shown locked with Upgrade. The choice is a radio named
 * "model" in the composer's form, and is copied into the quick replies' form too
 * ([data-model-sync]).
 */

export interface ModelPrice {
  /** Supplies a typical message uses. */
  typical: number;
  /** The most one message holds while it runs. */
  hold: number;
}

const CONFIRMED = "garrison:smart-confirmed";
/** A Smart message that could hold more than this asks first. */
const ASK_ABOVE = 100;

function confirmedBefore() {
  try {
    return localStorage.getItem(CONFIRMED) === "1";
  } catch {
    return false;
  }
}
function remember() {
  try {
    localStorage.setItem(CONFIRMED, "1");
  } catch {
    // Private windows: it just asks again next time.
  }
}

export function ModelPicker({
  form,
  initial,
  smartAllowed,
  fast,
  smart,
  suppliesLeft,
  upgradeHref,
  children,
}: {
  /** The composer form's id. */
  form: string;
  initial: "fast" | "smart";
  smartAllowed: boolean;
  fast: ModelPrice;
  smart: ModelPrice;
  suppliesLeft: number;
  upgradeHref: string;
  /** What's left this month, under the choice. */
  children?: ReactNode;
}) {
  const [model, setModel] = useState<"fast" | "smart">(smartAllowed ? initial : "fast");
  const [asking, setAsking] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  const price = model === "smart" ? smart : fast;
  const left = Math.floor(suppliesLeft / price.typical);

  // The quick replies send the same choice.
  useEffect(() => {
    for (const el of document.querySelectorAll<HTMLInputElement>("input[data-model-sync]"))
      el.value = model;
  }, [model]);

  // A first Smart message asks before it goes.
  useEffect(() => {
    const composer = document.getElementById(form);
    if (!(composer instanceof HTMLFormElement)) return;
    const onSubmit = (e: SubmitEvent) => {
      if (model !== "smart" || smart.hold <= ASK_ABOVE || confirmedBefore()) return;
      e.preventDefault();
      setAsking(true);
    };
    composer.addEventListener("submit", onSubmit);
    return () => composer.removeEventListener("submit", onSubmit);
  }, [form, model, smart.hold]);

  const option = (id: "fast" | "smart", p: ModelPrice, locked = false) => (
    <label className={`aib-model__opt${locked ? " is-locked" : ""}`}>
      <input
        className="aib-model__radio"
        type="radio"
        name="model"
        form={form}
        value={id}
        checked={model === id}
        disabled={locked}
        onChange={() => {
          setModel(id);
          if (menu.current) menu.current.open = false;
        }}
      />
      <span className="aib-model__name">{AI_MODES[id].label}</span>
      <span className="aib-model__about">
        {AI_MODES[id].about}. About {p.typical} {p.typical === 1 ? "supply" : "supplies"} a message,
        up to {p.hold}.
      </span>
    </label>
  );

  return (
    <fieldset className="aib-model">
      <legend className="sr-only">AI mode for this message</legend>
      <details className="aib-menu" data-menu ref={menu}>
        <summary className="aib-composer__pick">
          {AI_MODES[model].label}
          <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor">
            <title>Choose the AI mode</title>
            <path d="m4 6 4 4 4-4" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
        </summary>
        <div className="aib-menu__sheet aib-model__sheet">
          {option("fast", fast)}
          {option("smart", smart, !smartAllowed)}
          {smartAllowed ? null : (
            <a className="aib-model__up" href={upgradeHref}>
              Smart is on Pro
            </a>
          )}
          {children}
        </div>
      </details>
      <span className="aib-composer__left">
        About {left.toLocaleString("en-US")} {left === 1 ? "message" : "messages"} left
      </span>
      {asking ? (
        <div className="qm-model__ask" role="alertdialog" aria-label="Send with Smart?">
          <p className="qm-model__ask-text">
            Smart uses about {smart.typical} supplies a message, and can hold up to {smart.hold}{" "}
            while it works. What it doesn't use comes back.
          </p>
          <div className="qm-model__ask-do">
            <button
              type="button"
              className="g-btn g-btn--primary g-btn--sm"
              onClick={() => {
                remember();
                setAsking(false);
                const composer = document.getElementById(form);
                if (composer instanceof HTMLFormElement) composer.requestSubmit();
              }}
            >
              Send with Smart
            </button>
            <button
              type="button"
              className="g-btn g-btn--ghost g-btn--sm"
              onClick={() => {
                setAsking(false);
                setModel("fast");
              }}
            >
              Use Fast
            </button>
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}
