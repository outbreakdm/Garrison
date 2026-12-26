"use client";

import {
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { SheetClose } from "@/components/SheetClose";
import { toast } from "@/components/Toaster";
import type { AutoResult } from "@/lib/autosave";
import { undoChange } from "../settings/actions";
import { FlowIcon } from "./FlowIcon";

/** What the canvases share (Workflows, Verification): moving around, saving and presets. */

const ZOOMS = [50, 60, 75, 90, 100, 125, 150];

/** The canvas's zoom, compact cards and scroll place. `view` changes when it's drawn anew. */
export function useCanvas(view: string = "canvas") {
  const ref = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(100);
  const [compact, setCompact] = useState(false);
  // Middle of the map in view when the canvas is narrower than it (phones, zoomed in).
  // biome-ignore lint/correctness/useExhaustiveDependencies: again when the zoom or view changes
  useLayoutEffect(() => {
    const el = ref.current;
    if (el) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [zoom, view]);
  const top = () => ref.current?.scrollTo({ top: 0 });
  const fit = () => {
    const el = ref.current;
    const map = el?.querySelector(".flow-map");
    if (!el || !map) return;
    const height = (map.getBoundingClientRect().height * 100) / zoom;
    const room = el.clientHeight - 150;
    setZoom(ZOOMS.findLast((z) => z <= 100 && (height * z) / 100 <= room) ?? 50);
    top();
  };
  return { ref, zoom, setZoom, compact, setCompact, top, fit };
}
type CanvasState = ReturnType<typeof useCanvas>;

/** The dotted canvas around a map, with its zoom buttons. */
export function Canvas({
  state,
  open,
  children,
}: {
  state: CanvasState;
  /** Whose settings are open: that card is kept in view. */
  open: string | number | null;
  children: ReactNode;
}) {
  const { ref, zoom, setZoom, compact, fit } = state;
  const step = (by: 1 | -1) => setZoom((z) => ZOOMS[ZOOMS.indexOf(z) + by] ?? z);

  // biome-ignore lint/correctness/useExhaustiveDependencies: again when another card opens
  useEffect(() => {
    const el = ref.current;
    const card = el?.querySelector(".flow-card[data-open]")?.getBoundingClientRect();
    if (!el || !card) return;
    const view = el.getBoundingClientRect();
    const over = card.top - (view.top + 60);
    const under = card.bottom - (view.bottom - 130);
    if (over < 0) el.scrollTop += over;
    else if (under > 0) el.scrollTop += under;
  }, [open]);

  /** Drag the empty canvas to move around, as with any map. */
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || e.button !== 0) return;
    if ((e.target as Element).closest(".flow-card, .flow-pop")) return;
    const from = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop };
    const move = (m: globalThis.PointerEvent) =>
      el.scrollTo({ left: from.x - m.clientX, top: from.y - m.clientY });
    const end = () => {
      delete el.dataset.dragging;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
    };
    el.dataset.dragging = "";
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
  };

  return (
    <>
      <div
        className="flow-canvas"
        ref={ref}
        data-zoom={zoom}
        data-compact={compact || undefined}
        onPointerDown={drag}
      >
        {children}
      </div>
      <fieldset className="flow-zoom" aria-label="Zoom">
        <button
          type="button"
          aria-label="Zoom out"
          disabled={zoom === ZOOMS[0]}
          onClick={() => step(-1)}
        >
          <FlowIcon name="minus" />
        </button>
        <button type="button" aria-label="Back to 100%" onClick={() => setZoom(100)}>
          {zoom}%
        </button>
        <button
          type="button"
          aria-label="Zoom in"
          disabled={zoom === ZOOMS.at(-1)}
          onClick={() => step(1)}
        >
          <FlowIcon name="plus" />
        </button>
        <button type="button" aria-label="Fit it all" onClick={fit}>
          <FlowIcon name="fit" />
        </button>
      </fieldset>
    </>
  );
}

/** Asks before the browser leaves the page with changes that aren't saved. */
export function useStay(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const stay = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stay);
    return () => window.removeEventListener("beforeunload", stay);
  }, [dirty]);
}

/**
 * What's saved changed (this save, an undo, someone else): follow it, unless something else is
 * being written here. `body` is a draft as it would be saved.
 */
export function useFollow<S, D>(
  saved: S,
  draft: D,
  body: (d: D) => unknown,
  take: (s: D) => void,
  load = (s: S) => s as unknown as D,
) {
  const stamp = JSON.stringify(saved);
  const seen = useRef(stamp);
  const sent = useRef<string | null>(null);
  const mine = JSON.stringify(body(draft));
  const now = useRef({ mine, body, take, load });
  now.current = { mine, body, take, load };
  useEffect(() => {
    if (seen.current === stamp) return;
    const at = now.current;
    const before = JSON.stringify(at.body(at.load(JSON.parse(seen.current) as S)));
    seen.current = stamp;
    if (at.mine === before || at.mine === sent.current) at.take(at.load(JSON.parse(stamp) as S));
    sent.current = null;
  }, [stamp]);
  /** Call when saving: what comes back may be tidied by the server, and is taken as it is. */
  return {
    sent: () => {
      sent.current = mine;
    },
  };
}

type Action = (f: FormData) => Promise<AutoResult>;

/** Sends a change through a server action, with a toast that can undo it. */
export function useFlowSave(guildId: string) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const post = async (run: Action, fields: Record<string, string>): Promise<AutoResult> => {
    const data = new FormData();
    for (const [k, v] of Object.entries({ guildId, _auto: "1", ...fields })) data.set(k, v);
    try {
      return await run(data);
    } catch {
      return {
        status: "error",
        message: "Couldn't reach Garrison. Nothing changed; try again.",
      };
    }
  };
  const undo = async (changeId: string) => {
    const r = await post(undoChange, { changeId });
    if (r.status === "saved") toast({ message: "Undone. It's back to how it was." });
    else if (r.status === "error") toast({ message: r.message, tone: "error" });
  };
  const send = async (
    run: Action,
    fields: Record<string, string>,
    done?: () => void,
    failed?: () => void,
  ) => {
    if (saving) return;
    setSaving(true);
    setError(null);
    const r = await post(run, fields);
    setSaving(false);
    if (r.status === "error") {
      failed?.();
      return setError(r.message);
    }
    done?.();
    if (r.status === "saved") {
      const id = r.changeId;
      toast({
        message: r.message,
        action: id ? { label: "Undo", run: () => void undo(id) } : undefined,
      });
    }
  };
  return { saving, error, setError, send };
}

export interface PresetItem {
  key: string;
  group: string;
  name: string;
  about: string;
  /** The preset drawn as a map. */
  map: ReactNode;
  /** Why this one can't be used. */
  blocked?: string | null;
}

/** Presets by group, each drawn before it's used. */
export function Presets({
  items,
  blocked = null,
  onClose,
  onUse,
}: {
  items: PresetItem[];
  /** Why none can be used right now. */
  blocked?: string | null;
  onClose: () => void;
  onUse: (key: string) => void;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [key, setKey] = useState(items[0]?.key);
  useEffect(() => box.current?.showModal(), []);
  const one = items.find((p) => p.key === key);
  const why = blocked ?? one?.blocked;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Esc closes it (onClose)
    <dialog
      ref={box}
      className="edit-sheet flow-presets"
      aria-labelledby="presets-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === box.current) onClose();
      }}
    >
      <div className="edit-sheet__box">
        <div className="edit-sheet__head">
          <h2 className="edit-sheet__title" id="presets-title">
            Presets
          </h2>
          <SheetClose onClick={onClose} />
        </div>
        <div className="flow-presets__body">
          <div className="flow-presets__list">
            {[...new Set(items.map((p) => p.group))].map((g) => (
              <div key={g}>
                <div className="flow-menu__group">{g}</div>
                {items
                  .filter((p) => p.group === g)
                  .map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      className="flow-menu__item"
                      aria-current={p.key === key || undefined}
                      onClick={() => setKey(p.key)}
                    >
                      {p.name}
                    </button>
                  ))}
              </div>
            ))}
          </div>
          {one ? (
            <div className="flow-presets__show">
              <div className="flow-canvas" data-zoom="60">
                {one.map}
              </div>
              <strong>{one.name}</strong>
              <p>{one.about}</p>
            </div>
          ) : null}
        </div>
        <div className="edit-sheet__foot">
          {why ? <span className="edit-sheet__ask">{why}</span> : null}
          <button type="button" className="g-btn g-btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="g-btn g-btn--primary"
            disabled={Boolean(why) || !one}
            onClick={() => one && onUse(one.key)}
          >
            Use preset
          </button>
        </div>
      </div>
    </dialog>
  );
}
