import {
  getTournament,
  listEntrants,
  listMatches,
  roundLabel,
  roundRobinStandings,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RequestsPanel } from "@/components/RequestsPanel";
import { getDb } from "@/lib/db";
import { requireGuildAccess } from "@/lib/session";
import { requestAction } from "../../../requests";

export const metadata: Metadata = { title: "Bracket" };

export default async function TournamentBracketPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId, id } = await params;
  const { guild, role } = await requireGuildAccess(guildId, "rally");
  const query = await searchParams;
  const db = await getDb();
  const cup = await getTournament(db, guild.id, id);
  if (!cup) notFound();
  const [entrants, matches] = await Promise.all([
    listEntrants(db, cup.id),
    listMatches(db, cup.id),
  ]);
  const names = new Map(entrants.map((e) => [e.id, e.name]));
  const last = matches.reduce((n, m) => Math.max(n, m.round), 1);
  const format = cup.format as "single_elim" | "round_robin";
  const canEdit = role === "manager" || role === "editor";
  const standings =
    format === "round_robin"
      ? roundRobinStandings(
          matches.map((m) => ({
            round: m.round,
            slot: m.slot,
            homeId: m.homeId,
            awayId: m.awayId,
            winnerId: m.winnerId,
            status: m.status as "pending" | "reported" | "confirmed" | "bye",
          })),
        )
      : [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{cup.title}</h1>
          <p>
            <Link href={`/servers/${guild.id}/rally/tournaments`}>Tournaments</Link>
            {" · "}
            {cup.status} · {format === "round_robin" ? "Round robin" : "Single elimination"}
          </p>
        </div>
      </div>
      <RequestsPanel
        guildId={guild.id}
        kinds={["tournament_start", "tournament_confirm", "tournament_cancel"]}
        query={query}
      />

      {canEdit && cup.status === "signup" ? (
        <form action={requestAction} className="card-col">
          <input type="hidden" name="guildId" value={guild.id} />
          <input type="hidden" name="page" value="rally/tournaments" />
          <input type="hidden" name="kind" value="tournament_start" />
          <input type="hidden" name="id" value={cup.id} />
          <button type="submit" className="g-btn g-btn--primary">
            Draw the bracket
          </button>
        </form>
      ) : null}

      <section className="g-card card-col" aria-labelledby="entrants-title">
        <div className="card-head">
          <h2 className="card-title" id="entrants-title">
            Signed up <span className="count">{entrants.length}</span>
          </h2>
        </div>
        {entrants.length ? (
          <ol>
            {entrants.map((e) => (
              <li key={e.id}>{e.name}</li>
            ))}
          </ol>
        ) : (
          <p className="g-help">Nobody has signed up yet.</p>
        )}
      </section>

      {matches.length ? (
        <section className="g-card card-col" id="bracket" aria-labelledby="bracket-title">
          <div className="card-head">
            <h2 className="card-title" id="bracket-title">
              Bracket
            </h2>
          </div>
          <div className="bracket">
            {Array.from({ length: last }, (_, i) => i + 1).map((round) => (
              <div key={round} className="bracket__round">
                <h3 className="g-label">{roundLabel(format, round, last)}</h3>
                {matches
                  .filter((m) => m.round === round)
                  .map((m) => {
                    const home = m.homeId ? (names.get(m.homeId) ?? "Unknown") : "TBD";
                    const away = m.awayId
                      ? (names.get(m.awayId) ?? "Unknown")
                      : m.status === "bye"
                        ? "bye"
                        : "TBD";
                    return (
                      <div key={m.id} className="bracket__match">
                        <div>
                          {home} vs {away}
                        </div>
                        <div className="g-help">
                          {m.status === "bye"
                            ? "Advances"
                            : m.status === "confirmed" && m.winnerId
                              ? `Winner: ${names.get(m.winnerId) ?? "Unknown"}`
                              : m.status === "reported" && m.reportedWinnerId
                                ? `Reported: ${names.get(m.reportedWinnerId) ?? "Unknown"}`
                                : "Waiting"}
                        </div>
                        {canEdit &&
                        cup.status === "live" &&
                        (m.status === "reported" || m.status === "pending") &&
                        m.homeId &&
                        m.awayId ? (
                          <form action={requestAction} className="card-col">
                            <input type="hidden" name="guildId" value={guild.id} />
                            <input type="hidden" name="page" value="rally/tournaments" />
                            <input type="hidden" name="kind" value="tournament_confirm" />
                            <input type="hidden" name="matchId" value={m.id} />
                            <select
                              className="g-input"
                              name="winnerId"
                              defaultValue={m.reportedWinnerId ?? m.homeId}
                            >
                              <option value={m.homeId}>{home}</option>
                              <option value={m.awayId}>{away}</option>
                            </select>
                            <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                              Confirm winner
                            </button>
                          </form>
                        ) : null}
                      </div>
                    );
                  })}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {standings.length ? (
        <section className="g-card card-col">
          <h2 className="card-title">Standings</h2>
          <ol>
            {standings.map((s) => (
              <li key={s.id}>
                {names.get(s.id) ?? "Unknown"} · {s.wins}–{s.losses}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      {canEdit && (cup.status === "signup" || cup.status === "live") ? (
        <form action={requestAction}>
          <input type="hidden" name="guildId" value={guild.id} />
          <input type="hidden" name="page" value="rally/tournaments" />
          <input type="hidden" name="kind" value="tournament_cancel" />
          <input type="hidden" name="id" value={cup.id} />
          <button type="submit" className="g-btn g-btn--secondary">
            Cancel tournament
          </button>
        </form>
      ) : null}
    </>
  );
}
