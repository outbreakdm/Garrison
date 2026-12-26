"use client";

import { checkGroups, fillByRole, LINEUP_LIMITS, type Placement } from "@garrison/db/cards";
import { type DragEvent, useState } from "react";

export interface LineupPlayer {
  userId: string;
  name: string;
  role: string;
  character: string | null;
  availability: string;
}

type Where = Placement;
const keyOf = (w: Where) => (w === null ? "pool" : w === "bench" ? "bench" : `g${w}`);

/**
 * The lineup board: members who answered, dragged (or moved with each one's menu, which also
 * works on phones and keyboards) into a group, onto the bench, or back to Not placed. Fill by
 * role does a first pass. Saving sends the whole board; the server checks it again.
 */
export function LineupBoard({
  guildId,
  eventId,
  players,
  slots,
  initialGroups,
  initialPlaces,
  canEdit,
  save,
}: {
  guildId: string;
  eventId: string;
  players: LineupPlayer[];
  slots: { name: string; count: number }[];
  initialGroups: { count: number; size: number };
  initialPlaces: Record<string, Where>;
  canEdit: boolean;
  save: (form: FormData) => Promise<void>;
}) {
  const [groups, setGroups] = useState(initialGroups);
  const [places, setPlaces] = useState<Record<string, Where>>(initialPlaces);
  const [dragging, setDragging] = useState<string | null>(null);
  const answered = players.filter((p) => p.availability !== "cant");
  const cant = players.filter((p) => p.availability === "cant");

  const placeOf = (userId: string): Where => {
    const w = places[userId] ?? null;
    return typeof w === "number" && w > groups.count ? null : w;
  };
  const inPlace = (w: Where) => answered.filter((p) => placeOf(p.userId) === w);
  const move = (userId: string, w: Where) => {
    if (typeof w === "number" && inPlace(w).length >= groups.size && placeOf(userId) !== w) return;
    setPlaces((prev) => ({ ...prev, [userId]: w }));
  };
  const fill = () =>
    setPlaces(
      Object.fromEntries(
        fillByRole(
          answered.map((p) => ({ userId: p.userId, role: p.role, availability: p.availability })),
          slots,
          groups,
        ),
      ),
    );
  const sent = JSON.stringify(
    Object.fromEntries(answered.map((p) => [p.userId, placeOf(p.userId)])),
  );

  const drop = (w: Where) => (e: DragEvent) => {
    e.preventDefault();
    const userId = e.dataTransfer.getData("text/plain") || dragging;
    if (userId) move(userId, w);
    setDragging(null);
  };
  const sides: { where: Where; title: string }[] = [
    { where: null, title: "Not placed" },
    { where: "bench", title: "Bench" },
  ];
  const numbered = Array.from({ length: groups.count }, (_, i) => ({
    where: i + 1,
    title: `Group ${i + 1}`,
  }));
  const zones: { where: Where; title: string }[] = [
    ...sides.slice(0, 1),
    ...numbered,
    ...sides.slice(1),
  ];
  const chip = (p: LineupPlayer) => (
    <li
      key={p.userId}
      className={`lineup-chip${dragging === p.userId ? " lineup-chip--drag" : ""}`}
      draggable={canEdit}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", p.userId);
        setDragging(p.userId);
      }}
      onDragEnd={() => setDragging(null)}
    >
      <span className="lineup-chip__who">
        <strong>{p.name}</strong>
        {p.availability !== "coming" ? (
          <span className="g-badge g-badge--caution">{p.availability}</span>
        ) : null}
      </span>
      <span className="lineup-chip__what muted">
        {[p.character, p.role].filter(Boolean).join(" · ")}
      </span>
      {canEdit ? (
        <select
          className="g-input g-input--sm"
          aria-label={`Move ${p.name}`}
          value={keyOf(placeOf(p.userId))}
          onChange={(e) => {
            const v = e.target.value;
            move(p.userId, v === "pool" ? null : v === "bench" ? "bench" : Number(v.slice(1)));
          }}
        >
          {zones.map((z) => (
            <option key={keyOf(z.where)} value={keyOf(z.where)}>
              {z.title}
            </option>
          ))}
        </select>
      ) : null}
    </li>
  );

  const seated = numbered.reduce((n, z) => n + inPlace(z.where).length, 0);
  const column = (z: { where: Where; title: string }) => {
    const here = inPlace(z.where);
    const roles = slots
      .map((s) => ({ name: s.name, n: here.filter((p) => p.role === s.name).length }))
      .filter((r) => r.n);
    const group = typeof z.where === "number";
    return (
      <section
        key={keyOf(z.where)}
        className={`lineup-zone${group ? "" : " lineup-zone--side"}`}
        data-full={group && here.length >= groups.size ? "" : undefined}
        aria-label={z.title}
        onDragOver={(e) => canEdit && e.preventDefault()}
        onDrop={drop(z.where)}
      >
        <div className="lineup-zone__head">
          <strong>{z.title}</strong>
          <span className="lineup-zone__n">
            {here.length}
            {group ? `/${groups.size}` : ""}
          </span>
        </div>
        {group && roles.length ? (
          <span className="g-help">{roles.map((r) => `${r.n} ${r.name}`).join(" · ")}</span>
        ) : null}
        {here.length ? (
          <ul className="lineup-zone__list">{here.map(chip)}</ul>
        ) : (
          <p className="lineup-zone__empty">
            {z.where === null ? "Everyone has a place." : canEdit ? "Drag someone here." : "Empty."}
          </p>
        )}
      </section>
    );
  };

  return (
    <form action={save} className="g-card card-col lineup">
      <input type="hidden" name="guildId" value={guildId} />
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="places" value={sent} />
      <div className="lineup-tools">
        <label className="g-field">
          <span>Groups</span>
          <input
            className="g-input"
            name="count"
            type="number"
            min={1}
            max={LINEUP_LIMITS.groups}
            value={groups.count}
            disabled={!canEdit}
            onChange={(e) => {
              const next = checkGroups({ count: e.target.value, size: groups.size });
              if (next) setGroups(next);
            }}
          />
        </label>
        <label className="g-field">
          <span>Players in each</span>
          <input
            className="g-input"
            name="size"
            type="number"
            min={1}
            max={LINEUP_LIMITS.size}
            value={groups.size}
            disabled={!canEdit}
            onChange={(e) => {
              const next = checkGroups({ count: groups.count, size: e.target.value });
              if (next) setGroups(next);
            }}
          />
        </label>
        <span className="lineup-tools__n">
          <strong>{seated}</strong> of {groups.count * groups.size} placed
        </span>
        {canEdit ? (
          <div className="lineup-tools__buttons">
            <button type="button" className="g-btn g-btn--secondary" onClick={fill}>
              Fill by role
            </button>
            <button type="button" className="g-btn g-btn--ghost" onClick={() => setPlaces({})}>
              Clear
            </button>
            <button type="submit" className="g-btn g-btn--secondary">
              Save lineup
            </button>
            <button type="submit" name="post" value="1" className="g-btn g-btn--primary">
              Save and post
            </button>
          </div>
        ) : null}
      </div>
      <div className="lineup-board">
        <div className="lineup-board__side">{sides.map(column)}</div>
        <div className="lineup-board__groups">{numbered.map(column)}</div>
      </div>
      {cant.length ? (
        <p className="g-help">Can't make it: {cant.map((p) => p.name).join(", ")}.</p>
      ) : null}
    </form>
  );
}
