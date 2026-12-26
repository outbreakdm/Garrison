"use client";

import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { compact, ghost, niceMax } from "./scale";

export interface ChartPoint {
  /** What the column is: "Nov 14". Unique in its chart. */
  label: string;
  value: number;
  /** Drawn below the baseline: leaves under joins. */
  down?: number;
  /** The same day of the period before. In bars it's drawn as room behind the bar: a raid's spots. */
  before?: number;
  /** One more line in the readout: "38 members posted". */
  note?: string;
}

const START_W = 600;
/** Never fills its slot on a short range: seven bars are bars, not blocks. */
const MAX_BAR = 24;

/**
 * Every chart in the dashboard: a count per day or hour, as a line (`line`) or bars, with the
 * period before it behind it. Pointing, tapping or the arrow keys read one column out; a hidden
 * table holds every number for screen readers. With nothing counted it draws a faint shape and
 * says what will be there, so it never passes for data.
 *
 * Geometry is attributes and the readout is placed through the CSSOM: the CSP forbids inline
 * styles. It draws at a guessed width on the server and at its real one once it's measured.
 */
export function Chart({
  label,
  points,
  names,
  kind = "bars",
  height = 160,
  empty,
}: {
  /** Accessible name for the chart. */
  label: string;
  points: ChartPoint[];
  names: { value: string; down?: string; before?: string };
  kind?: "line" | "bars";
  height?: number;
  /** Shown over the ghost when everything is zero. */
  empty: string;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(START_W);
  const [at, setAt] = useState<number | null>(null);

  useEffect(() => {
    const el = plot.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setW(el.clientWidth);
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const n = points.length;
  const slot = w / Math.max(1, n);
  const center = (i: number) => (i + 0.5) * slot;
  // The readout sits over its column, and stays inside the plot at either end.
  useEffect(() => {
    const el = tip.current;
    if (!el || at === null) return;
    const half = el.offsetWidth / 2;
    const x = Math.min(Math.max((at + 0.5) * slot, half), Math.max(half, w - half));
    el.style.setProperty("left", `${x}px`);
  }, [at, slot, w]);

  const nothing = points.every((p) => !p.value && !p.down);
  const compared = !nothing && names.before !== undefined && points.some((p) => p.before);
  const mirrored = names.down !== undefined;
  const max = niceMax(
    Math.max(...points.map((p) => Math.max(p.value, p.down ?? 0, compared ? (p.before ?? 0) : 0))),
  );
  const base = mirrored ? height / 2 : height;
  const room = mirrored ? height / 2 : height;
  const tall = (v: number) => (v > 0 ? Math.max(2, (v / max) * room) : 0);
  const y = (v: number) => base - (v / max) * room;
  const barW = Math.max(1, Math.min(MAX_BAR, slot - Math.min(2, slot * 0.25)));
  const radius = Math.min(4, barW / 3);
  const path = (of: (p: ChartPoint) => number) =>
    points.map((p, i) => `${i ? "L" : "M"}${center(i).toFixed(1)},${y(of(p)).toFixed(1)}`).join("");

  const pick = (e: PointerEvent) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box?.width || nothing) return;
    setAt(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * n))));
  };
  const onKey = (e: KeyboardEvent) => {
    const now = at ?? n - 1;
    const to =
      e.key === "ArrowLeft"
        ? now - (at === null ? 0 : 1)
        : e.key === "ArrowRight"
          ? now + 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? n - 1
              : null;
    if (e.key === "Escape") return setAt(null);
    if (to === null || nothing) return;
    e.preventDefault();
    setAt(Math.min(n - 1, Math.max(0, to)));
  };
  const on = at === null ? undefined : points[at];
  const num = (v: number) => v.toLocaleString("en-US");
  const ticks = mirrored ? [max, 0, max] : [max, max / 2, 0];

  return (
    <figure className="chart" data-empty={nothing ? "" : undefined}>
      <div className="chart__frame">
        {nothing ? null : (
          <div className="chart__ticks" aria-hidden="true">
            {ticks.map((t, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: three fixed places, top to bottom
              <span key={i}>{compact(t)}</span>
            ))}
          </div>
        )}
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset is for form fields */}
        <div
          ref={plot}
          className="chart__plot"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the arrow keys walk the columns
          tabIndex={nothing ? undefined : 0}
          role="group"
          aria-label={nothing ? `${label}: ${empty}` : label}
          onPointerMove={pick}
          onPointerDown={pick}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse") setAt(null);
          }}
          onBlur={() => setAt(null)}
          onKeyDown={onKey}
        >
          <svg
            className="chart__svg"
            viewBox={`0 0 ${w} ${height}`}
            preserveAspectRatio="none"
            height={height}
            aria-hidden="true"
          >
            {[0, 0.5, 1].map((f) => (
              <line
                key={f}
                className={`chart__grid${f * height === base ? " chart__grid--base" : ""}`}
                x1={0}
                x2={w}
                y1={f * height}
                y2={f * height}
              />
            ))}
            {nothing ? (
              <path className="chart__ghost" d={ghost(w, height)} />
            ) : (
              <>
                {at !== null && kind === "bars" ? (
                  <rect className="chart__here" x={at * slot} y={0} width={slot} height={height} />
                ) : null}
                {kind === "line" ? (
                  <>
                    <path
                      className="chart__area"
                      d={`${path((p) => p.value)}L${center(n - 1)},${base}L${center(0)},${base}Z`}
                    />
                    {compared ? (
                      <path
                        className="chart__line chart__line--before"
                        d={path((p) => p.before ?? 0)}
                      />
                    ) : null}
                    <path className="chart__line" d={path((p) => p.value)} />
                  </>
                ) : (
                  points.map((p, i) => {
                    const x = center(i) - barW / 2;
                    const up = tall(p.value);
                    const down = tall(p.down ?? 0);
                    const state = i === at ? " is-on" : "";
                    return (
                      <g key={p.label}>
                        {compared && p.before ? (
                          <path
                            className="chart__room"
                            d={column(x, base, barW, -tall(p.before), radius)}
                          />
                        ) : null}
                        {up ? (
                          <path
                            className={`chart__bar${state}`}
                            d={column(x, base, barW, -up, radius)}
                          />
                        ) : null}
                        {down ? (
                          <path
                            className={`chart__bar chart__bar--down${state}`}
                            d={column(x, base, barW, down, radius)}
                          />
                        ) : null}
                      </g>
                    );
                  })
                )}
                {at !== null && on && kind === "line" ? (
                  <>
                    <line
                      className="chart__cross"
                      x1={center(at)}
                      x2={center(at)}
                      y1={0}
                      y2={height}
                    />
                    {compared ? (
                      <circle
                        className="chart__dot chart__dot--before"
                        cx={center(at)}
                        cy={y(on.before ?? 0)}
                        r={4}
                      />
                    ) : null}
                    <circle className="chart__dot" cx={center(at)} cy={y(on.value)} r={5} />
                  </>
                ) : null}
              </>
            )}
          </svg>
          {nothing ? (
            <p className="chart__empty">
              <span>{empty}</span>
            </p>
          ) : null}
          {on ? (
            <div ref={tip} className="chart__tip" aria-hidden="true">
              <span className="chart__when">{on.label}</span>
              <span className="chart__row">
                <i className="chart__key" />
                <strong>{num(on.value)}</strong> {names.value}
              </span>
              {names.down ? (
                <span className="chart__row">
                  <i className="chart__key chart__key--down" />
                  <strong>{num(on.down ?? 0)}</strong> {names.down}
                </span>
              ) : null}
              {compared ? (
                <span className="chart__row">
                  <i className="chart__key chart__key--before" />
                  <strong>{num(on.before ?? 0)}</strong> {names.before}
                </span>
              ) : null}
              {on.note ? <span className="chart__note">{on.note}</span> : null}
            </div>
          ) : null}
        </div>
        {nothing ? null : (
          <div className="chart__axis" aria-hidden="true">
            <span>{points[0]?.label}</span>
            <span>{points[Math.floor((n - 1) / 2)]?.label}</span>
            <span>{points[n - 1]?.label}</span>
          </div>
        )}
      </div>
      {nothing ? null : (
        <>
          {mirrored || compared ? (
            <figcaption className="chart-legend">
              <span className="chart-legend__item">
                <i className="chart__key" aria-hidden="true" /> {cap(names.value)}
              </span>
              {names.down ? (
                <span className="chart-legend__item">
                  <i className="chart__key chart__key--down" aria-hidden="true" /> {cap(names.down)}
                </span>
              ) : null}
              {compared ? (
                <span className="chart-legend__item">
                  <i className="chart__key chart__key--before" aria-hidden="true" />{" "}
                  {cap(names.before ?? "")}
                </span>
              ) : null}
            </figcaption>
          ) : null}
          {/* Clipped in a box of its own: a table ignores a width smaller than its words. */}
          <div className="sr-only">
            <table>
              <caption>{label}</caption>
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">{names.value}</th>
                  {names.down ? <th scope="col">{names.down}</th> : null}
                  {compared ? <th scope="col">{names.before}</th> : null}
                </tr>
              </thead>
              <tbody>
                {points.map((p) => (
                  <tr key={p.label}>
                    <th scope="row">{p.label}</th>
                    <td>{num(p.value)}</td>
                    {names.down ? <td>{num(p.down ?? 0)}</td> : null}
                    {compared ? <td>{num(p.before ?? 0)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </figure>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A bar from the baseline, square there and rounded at its data end; `h` is negative going up. */
function column(x: number, base: number, w: number, h: number, r: number) {
  const s = Math.sign(h);
  const c = Math.min(r, Math.abs(h));
  const end = base + h;
  return `M${x},${base}V${end - s * c}Q${x},${end} ${x + c},${end}H${x + w - c}Q${x + w},${end} ${x + w},${end - s * c}V${base}Z`;
}
