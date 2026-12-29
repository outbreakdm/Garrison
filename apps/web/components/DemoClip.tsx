"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A short screen recording for the landing page: muted and looping, loaded only once it's
 * near the screen and playing only while it's in view, so a page of them costs nothing until
 * someone scrolls there. Anyone can pause it. A click opens it larger so the dashboard text
 * can be read. Less motion asked for: it stays on its poster (the end of the recording) until
 * Play is pressed.
 */
export function DemoClip({
  src,
  poster,
  width,
  height,
  label,
  description,
}: {
  src: string;
  poster: string;
  width: number;
  height: number;
  /** What the recording shows, in a few words: the video's name. */
  label: string;
  /** What happens in it, step by step, for people who can't see it. */
  description: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const large = useRef<HTMLVideoElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState(false);
  // Paused by the person (or never started, for less motion): scrolling doesn't restart it.
  const held = useRef(false);
  const inView = useRef(false);
  const descId = `${src.replace(/\W+/g, "-")}-about`;

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.muted = true;
    held.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const load = () => {
      if (!v.getAttribute("src")) v.setAttribute("src", src);
    };
    if (typeof IntersectionObserver === "undefined") {
      load();
      return;
    }
    // Fetch a screen ahead; play while at least a third of it shows.
    const near = new IntersectionObserver(
      ([e]) => {
        if (e?.isIntersecting) {
          load();
          near.disconnect();
        }
      },
      { rootMargin: "300px 0px" },
    );
    const seen = new IntersectionObserver(
      ([e]) => {
        inView.current = Boolean(e?.isIntersecting);
        if (open) return;
        if (inView.current && !held.current) {
          load();
          v.play().catch(() => {});
        } else if (!inView.current) v.pause();
      },
      { threshold: 0.35 },
    );
    near.observe(v);
    seen.observe(v);
    return () => {
      near.disconnect();
      seen.disconnect();
    };
  }, [src, open]);

  const toggle = () => {
    const v = video.current;
    if (!v) return;
    if (v.paused) {
      held.current = false;
      if (!v.getAttribute("src")) v.setAttribute("src", src);
      v.play().catch(() => {});
    } else {
      held.current = true;
      v.pause();
    }
  };

  const openLarge = () => {
    const v = video.current;
    if (v && !v.getAttribute("src")) v.setAttribute("src", src);
    v?.pause();
    setOpen(true);
    dialog.current?.showModal();
    const big = large.current;
    if (!big) return;
    big.muted = true;
    if (!big.getAttribute("src")) big.setAttribute("src", src);
    if (v) big.currentTime = v.currentTime;
    big.play().catch(() => {});
  };

  const closeLarge = () => {
    const big = large.current;
    const v = video.current;
    big?.pause();
    if (v && big) v.currentTime = big.currentTime;
    dialog.current?.close();
    setOpen(false);
    if (v && inView.current && !held.current) v.play().catch(() => {});
  };

  return (
    <div className={`demo-clip${playing ? " is-playing" : ""}`}>
      <button
        type="button"
        className="demo-clip__open"
        onClick={openLarge}
        aria-label={`Enlarge: ${label}`}
      >
        <video
          ref={video}
          className="demo-clip__video"
          muted
          loop
          playsInline
          preload="none"
          poster={poster}
          width={width}
          height={height}
          aria-label={label}
          aria-describedby={descId}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
        />
      </button>
      <p className="sr-only" id={descId}>
        {description}
      </p>
      <button
        type="button"
        className="demo-clip__toggle"
        onClick={toggle}
        aria-label={playing ? `Pause: ${label}` : `Play: ${label}`}
      >
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
          {playing ? (
            <path d="M4 2.5h2.6v11H4zM9.4 2.5H12v11H9.4z" fill="currentColor" />
          ) : (
            <path d="M4.5 2.3v11.4L13.4 8z" fill="currentColor" />
          )}
        </svg>
      </button>
      <dialog
        ref={dialog}
        className="demo-clip__dialog"
        aria-label={label}
        onClose={() => setOpen(false)}
      >
        <video
          ref={large}
          className="demo-clip__large"
          muted
          loop
          playsInline
          controls
          poster={poster}
          width={width}
          height={height}
        />
        <button type="button" className="demo-clip__close" onClick={closeLarge}>
          Close
        </button>
      </dialog>
    </div>
  );
}
