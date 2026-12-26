"use client";

import { checkMessageText } from "@garrison/db/cards";
import { useEffect, useRef, useState } from "react";

type Kind = "spam" | "mentions" | "words";
interface Example {
  text: string;
  caught: boolean;
}

const NAMES = ["@Kel", "@Mira", "@Fenn", "@Sable"];
const people = (n: number) =>
  n <= NAMES.length
    ? NAMES.slice(0, n).join(" ")
    : `${NAMES.join(" ")} and ${n - NAMES.length} more`;
const messages = (n: number) => `${n} ${n === 1 ? "message" : "messages"}`;

function examples(kind: Kind, form: HTMLFormElement): Example[] {
  const all = (name: string) =>
    [...form.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)]
      .map((i) => i.value.trim())
      .filter(Boolean);
  const num = (name: string) => Math.max(0, Math.floor(Number(all(name)[0]) || 0));
  if (kind === "spam") {
    const [count, seconds] = [num("spamCount"), num("spamSeconds")];
    if (!count || !seconds) return [];
    return [
      { text: `${messages(count + 1)} in ${seconds} seconds`, caught: true },
      { text: `${messages(count)} in ${seconds} seconds`, caught: false },
    ];
  }
  if (kind === "mentions") {
    const most = num("mentionLimit");
    if (!most) return [];
    return [
      { text: people(most + 1), caught: true },
      { text: people(most), caught: false },
    ];
  }
  const words = all("words").map((w) => w.toLowerCase());
  const word = words[0];
  if (!word) return [];
  return [`you ${word}`, word.toUpperCase(), `${word}ish`].map((text) => ({
    text,
    caught: caughtWord(words, text) !== null,
  }));
}

/** The same check the bot runs on a posted message. */
function caughtWord(words: string[], text: string) {
  const hit = checkMessageText({ words, invites: false, mentionLimit: 0 }, { text, mentions: 0 });
  return hit?.rule === "word" ? hit.detail : null;
}

/**
 * Beside a rule's fields: messages it removes and messages it leaves, worked out from what's
 * typed right now, saved or not. Blocked words can be tried on a message of your own.
 */
export function RuleExamples({ kind, off }: { kind: Kind; off: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<Example[]>([]);
  const [words, setWords] = useState<string[]>([]);
  const [text, setText] = useState("");
  useEffect(() => {
    const form = root.current?.closest("form");
    if (!form) return;
    const read = () => {
      setRows(examples(kind, form));
      setWords(
        [...form.querySelectorAll<HTMLInputElement>('input[name="words"]')]
          .map((i) => i.value.trim().toLowerCase())
          .filter(Boolean),
      );
    };
    // A removed word changes the list after the click: read once it's drawn.
    const soon = () => requestAnimationFrame(read);
    read();
    for (const e of ["input", "change", "click"]) form.addEventListener(e, soon);
    return () => {
      for (const e of ["input", "change", "click"]) form.removeEventListener(e, soon);
    };
  }, [kind]);
  const hit = text.trim() ? caughtWord(words, text) : null;
  return (
    <div className="rule-try" ref={root}>
      <span className="field-label">What it catches</span>
      {rows.length ? (
        <ul className="rule-try__list">
          {rows.map((r) => (
            <li key={r.text} data-caught={r.caught ? "" : undefined}>
              <span className="rule-try__text">{r.text}</span>
              <span className={`g-badge ${r.caught ? "g-badge--alert" : "g-badge--off"}`}>
                {r.caught ? "Removed" : "Stays"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="g-help">{off}</p>
      )}
      {kind === "words" ? (
        <label className="g-field" htmlFor="word-try">
          <span className="field-label">Try a message</span>
          <input
            className="g-input"
            id="word-try"
            value={text}
            maxLength={2000}
            autoComplete="off"
            placeholder="Type what a member might send"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.preventDefault();
            }}
          />
          <span className="g-help" role="status">
            {text.trim()
              ? hit
                ? `Removed: it has “${hit}” in it.`
                : "Stays: no blocked word in it."
              : "Nothing you type here is saved."}
          </span>
        </label>
      ) : null}
    </div>
  );
}
