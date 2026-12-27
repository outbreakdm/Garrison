"use client";

import { useEffect, useState } from "react";

/** The message box: Enter sends, Shift+Enter starts a new line. On a phone Enter is a new line. */
export function ComposerInput({
  max,
  prefill,
  placeholder,
}: {
  max: number;
  prefill?: string;
  placeholder: string;
}) {
  return (
    <textarea
      className="aib-composer__input"
      id="qm-message"
      name="message"
      rows={1}
      maxLength={max}
      required
      defaultValue={prefill}
      placeholder={placeholder}
      onKeyDown={(e) => {
        if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
        if (window.matchMedia("(pointer: coarse)").matches) return;
        e.preventDefault();
        const send = e.currentTarget.form?.querySelector<HTMLButtonElement>('[type="submit"]');
        if (send && !send.disabled) e.currentTarget.form?.requestSubmit(send);
      }}
    />
  );
}

/** Seconds since a request was sent, counting up while Garrison works on it. */
export function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = now === null ? 0 : Math.max(0, Math.round((now - since) / 1000));
  return s ? (
    <span className="aib-working__time" aria-hidden="true">
      {s} s
    </span>
  ) : null;
}

export function CopyReply({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="qm-rate__btn"
      aria-label={copied ? "Copied" : "Copy this reply"}
      title={copied ? "Copied" : "Copy"}
      onClick={() =>
        void navigator.clipboard
          ?.writeText(text)
          .then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          })
          .catch(() => {})
      }
    >
      <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor">
        <title>{copied ? "Copied" : "Copy"}</title>
        {copied ? (
          <path
            d="m3.5 8.5 3 3 6-7"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          <path d="M5.5 5.5h7v7h-7zM10.5 5.5v-2h-7v7h2" strokeWidth="1.3" strokeLinejoin="round" />
        )}
      </svg>
    </button>
  );
}
