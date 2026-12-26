import {
  defaultGroups,
  getOpsEvent,
  isRosterGame,
  listLineupLayouts,
  listRosterMembers,
  listRosterTeams,
  listSignups,
  memberNames,
  type Placement,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/EmptyState";
import { formatTime } from "@/components/format";
import { HowItWorks } from "@/components/HowItWorks";
import { HeadStatus } from "@/components/ModuleHead";
import { RecordSheet } from "@/components/RecordSheet";
import { SettingRow, SettingRows } from "@/components/SettingRow";
import { getDb } from "@/lib/db";
import { readFlash } from "@/lib/flash";
import { requireGuildAccess } from "@/lib/session";
import {
  applyLayoutAction,
  deleteLayoutAction,
  saveLayoutAction,
  saveLineupAction,
} from "../actions";
import { LineupBoard, type LineupPlayer } from "../LineupBoard";

export const metadata: Metadata = { title: "Lineup" };

/**
 * An organized raid's lineup: officers put the members who answered into groups or on the
 * bench, save lineups to reuse, and post it to the raid's card. Viewers see it; editors change it.
 */
export default async function LineupPage({
  params,
}: {
  params: Promise<{ guildId: string; eventId: string }>;
}) {
  const { guildId, eventId } = await params;
  const { guild, role } = await requireGuildAccess(guildId, "rally");
  if (!/^[0-9a-f-]{36}$/.test(eventId)) notFound();
  const db = await getDb();
  const event = await getOpsEvent(db, guild.id, eventId);
  if (!event || event.style !== "organized") notFound();
  const [signups, teams, layouts, flash] = await Promise.all([
    listSignups(db, event.id),
    listRosterTeams(db, guild.id),
    listLineupLayouts(db, guild.id),
    readFlash(),
  ]);
  const team = teams.find((t) => t.id === event.teamId) ?? null;
  const [names, members] = await Promise.all([
    memberNames(
      db,
      guild.id,
      signups.map((s) => s.userId),
    ),
    team ? listRosterMembers(db, guild.id, [team.id]) : Promise.resolve([]),
  ]);
  const nameOf = (id: string) =>
    names.get(id) ??
    members.find((m) => m.userId === id && m.username)?.username ??
    `Member ${id.slice(-4)}`;
  const groups =
    event.groups ?? defaultGroups(event.slots, team && isRosterGame(team.game) ? team.game : null);
  const players: LineupPlayer[] = signups
    .filter((s) => s.availability)
    .map((s) => ({
      userId: s.userId,
      name: nameOf(s.userId),
      role: s.role,
      character: s.spec,
      availability: s.availability ?? "coming",
    }));
  const places: Record<string, Placement> = Object.fromEntries(
    signups.map((s) => [
      s.userId,
      s.groupNo ?? (s.bench && s.availability !== "cant" ? "bench" : null),
    ]),
  );
  const canEdit = role !== "viewer" && event.status === "scheduled";
  const hidden = (
    <>
      <input type="hidden" name="guildId" value={guild.id} />
      <input type="hidden" name="eventId" value={event.id} />
    </>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <p className="g-help">
            <Link href={`/servers/${guild.id}/rally?tab=raids`}>Raids</Link> /
          </p>
          <h1 className="own-name">Lineup · {event.title}</h1>
          <p>
            {formatTime(event.startsAt, event.timezone)}
            {team ? ` · ${team.name}` : ""}
          </p>
          <HowItWorks>
            Drag people between columns, or use the menu under each name. Fill by role places Coming
            first, then Late, then Tentative, up to each role's count. Save and post shows the
            groups on the raid's card and pings the players picked; anyone not in a group sits on
            the bench.
          </HowItWorks>
        </div>
        <HeadStatus
          on={Boolean(event.lineupPostedAt)}
          word={null}
          text={event.lineupPostedAt ? "Posted. Post again to show changes" : "Not posted yet"}
        />
      </div>
      {flash?.ok ? (
        <div className="notice notice--ok" role="status">
          {flash.ok}
        </div>
      ) : null}
      {flash?.error ? (
        <div className="notice" role="alert">
          {flash.error}
        </div>
      ) : null}
      {players.length ? (
        <LineupBoard
          guildId={guild.id}
          eventId={event.id}
          players={players}
          slots={event.slots}
          initialGroups={groups}
          initialPlaces={places}
          canEdit={canEdit}
          save={saveLineupAction}
        />
      ) : (
        <EmptyState mark="raids" title="Nobody has answered yet">
          The board fills in as people answer the raid's card in Discord.
        </EmptyState>
      )}

      {canEdit ? (
        <section className="g-card" aria-labelledby="layouts-title">
          <div className="card-head">
            <h2 className="card-title" id="layouts-title">
              Saved lineups <span className="count">{layouts.length}</span>
            </h2>
            <RecordSheet
              id="save-layout"
              title="Save this lineup"
              about="To use again: each member goes back to their group. Save the board first."
              button={{ label: "Save this one", small: true }}
              foot={
                <button type="submit" form="save-layout-form" className="g-btn g-btn--primary">
                  Save lineup
                </button>
              }
            >
              <form action={saveLayoutAction} id="save-layout-form" className="sheet-form">
                {hidden}
                <label className="g-field">
                  <span>Name</span>
                  <input
                    className="g-input"
                    name="name"
                    maxLength={40}
                    required
                    placeholder="Farm night"
                  />
                </label>
              </form>
            </RecordSheet>
          </div>
          {layouts.length ? (
            <SettingRows>
              {layouts.map((l) => (
                <SettingRow
                  key={l.id}
                  name={l.name}
                  help={`${l.groups.count} groups of ${l.groups.size} · ${l.places.length} people`}
                  control={
                    <span className="rec-acts">
                      <form action={deleteLayoutAction}>
                        {hidden}
                        <input type="hidden" name="layoutId" value={l.id} />
                        <button
                          type="submit"
                          className="g-btn g-btn--ghost g-btn--sm"
                          aria-label={`Delete ${l.name}`}
                        >
                          Delete
                        </button>
                      </form>
                      <form action={applyLayoutAction}>
                        {hidden}
                        <input type="hidden" name="layoutId" value={l.id} />
                        <button
                          type="submit"
                          className="g-btn g-btn--secondary g-btn--sm"
                          aria-label={`Use ${l.name}`}
                        >
                          Use it
                        </button>
                      </form>
                    </span>
                  }
                />
              ))}
            </SettingRows>
          ) : (
            <p className="queue__empty muted">
              None yet. Save one and next week's raid starts from it.
            </p>
          )}
        </section>
      ) : null}
    </>
  );
}
