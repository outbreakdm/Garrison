import { listScrims, listTournaments } from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { HowItWorks } from "@/components/HowItWorks";
import { RequestsPanel } from "@/components/RequestsPanel";
import { getDb } from "@/lib/db";
import { listTextChannels } from "@/lib/discord";
import { requireGuildAccess } from "@/lib/session";
import { requestAction } from "../../requests";

export const metadata: Metadata = { title: "Tournaments" };

const REQUESTS = [
  "tournament_create",
  "tournament_start",
  "tournament_confirm",
  "tournament_cancel",
  "scrim_cancel",
];

export default async function TournamentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild, role } = await requireGuildAccess(guildId, "rally");
  const query = await searchParams;
  const db = await getDb();
  const [cups, scrims, channels] = await Promise.all([
    listTournaments(db, guild.id),
    listScrims(db, guild.id),
    listTextChannels(guild.id).catch(() => []),
  ]);
  const canEdit = role === "manager" || role === "editor";

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Tournaments</h1>
          <p>
            <Link href={`/servers/${guild.id}/rally`}>Groups and raids</Link>
            {" · "}
            Sign-ups, a bracket, and match results.
          </p>
          <HowItWorks>
            Captains report a winner; staff confirm it. Scrims use the same time zone as raids.
          </HowItWorks>
        </div>
      </div>
      <RequestsPanel guildId={guild.id} kinds={REQUESTS} query={query} />

      {canEdit ? (
        <section className="g-card card-col" aria-labelledby="new-cup">
          <div className="card-head">
            <h2 className="card-title" id="new-cup">
              New tournament
            </h2>
          </div>
          <form action={requestAction} className="card-col">
            <input type="hidden" name="guildId" value={guild.id} />
            <input type="hidden" name="page" value="rally/tournaments" />
            <input type="hidden" name="kind" value="tournament_create" />
            <label className="g-field">
              <span>Name</span>
              <input className="g-input" name="title" required maxLength={80} />
            </label>
            <label className="g-field">
              <span>Who signs up</span>
              <select className="g-input" name="cupKind" defaultValue="teams">
                <option value="teams">Teams</option>
                <option value="players">Players</option>
              </select>
            </label>
            <label className="g-field">
              <span>Format</span>
              <select className="g-input" name="format" defaultValue="single_elim">
                <option value="single_elim">Single elimination</option>
                <option value="round_robin">Round robin</option>
              </select>
            </label>
            <label className="g-field">
              <span>Channel</span>
              <select className="g-input" name="channelId" required>
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="g-btn g-btn--primary">
              Open sign-ups
            </button>
          </form>
        </section>
      ) : null}

      <section className="g-card card-col" aria-labelledby="cups-title">
        <div className="card-head">
          <h2 className="card-title" id="cups-title">
            Tournaments <span className="count">{cups.length}</span>
          </h2>
        </div>
        {cups.length ? (
          <ul>
            {cups.map((c) => (
              <li key={c.id}>
                <Link href={`/servers/${guild.id}/rally/tournaments/${c.id}`}>{c.title}</Link>
                {" · "}
                {c.status} · {c.format === "round_robin" ? "Round robin" : "Single elimination"}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState compact mark="leaderboard" title="No tournaments yet">
            Open sign-ups here or with /tournament create in Discord.
          </EmptyState>
        )}
      </section>

      <section className="g-card card-col" aria-labelledby="scrims-title">
        <div className="card-head">
          <h2 className="card-title" id="scrims-title">
            Scrims <span className="count">{scrims.length}</span>
          </h2>
        </div>
        {scrims.length ? (
          <ul>
            {scrims.map((s) => (
              <li key={s.id}>
                {s.homeName} vs {s.awayName} · {s.status}
                {canEdit && (s.status === "pending" || s.status === "accepted") ? (
                  <form action={requestAction}>
                    <input type="hidden" name="guildId" value={guild.id} />
                    <input type="hidden" name="page" value="rally/tournaments" />
                    <input type="hidden" name="kind" value="scrim_cancel" />
                    <input type="hidden" name="id" value={s.id} />
                    <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                      Cancel
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState compact mark="leaderboard" title="No scrims yet">
            Challenge a team with /scrim challenge. The other captain accepts on the card.
          </EmptyState>
        )}
      </section>
    </>
  );
}
