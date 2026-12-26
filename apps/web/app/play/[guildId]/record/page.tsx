import { appealsOpen, listCasesForTarget } from "@garrison/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/EmptyState";
import { ActionBadge, formatTime } from "@/components/format";
import { ListRows, RowInside } from "@/components/ListRow";
import { RecordFacts, RecordSheet } from "@/components/RecordSheet";
import { getDb } from "@/lib/db";
import { memberSpace } from "@/lib/member";

export const metadata: Metadata = { title: "Your record" };

/** "1 h", "3 d": how long a timeout or temporary ban ran. */
const span = (seconds: number) =>
  seconds < 3600
    ? `${Math.round(seconds / 60)} min`
    : seconds < 172_800
      ? `${Math.round(seconds / 3600)} h`
      : `${Math.round(seconds / 86_400)} d`;

/**
 * A member's own warnings, timeouts, kicks and bans in this server, newest first, and how to
 * appeal. Only their own, and only when the server shows it. Who acted is left out, the same
 * as in the DM Garrison sends.
 */
export default async function RecordPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { session, guild, show } = await memberSpace(guildId);
  if (!show.record) notFound();
  const db = await getDb();
  const [cases, appeals] = await Promise.all([
    listCasesForTarget(db, guild.id, session.userId, 50),
    appealsOpen(db, guild.id),
  ]);
  const standing = cases.filter((c) => !c.revokedAt);

  return (
    <div className="member__page">
      <div className="page-head">
        <div>
          <h1>Your record</h1>
          <p>
            {cases.length
              ? `${standing.length} of ${cases.length} ${cases.length === 1 ? "case stands" : "cases stand"}. Undone cases stay listed, marked as undone.`
              : "Your warnings, timeouts, kicks and bans in this server."}
          </p>
        </div>
      </div>

      {cases.length ? (
        <section className="g-card" aria-labelledby="record-title">
          <div className="card-head">
            <h2 className="card-title" id="record-title">
              Cases <span className="count">{cases.length}</span>
            </h2>
            {appeals && standing.length ? (
              <a className="g-btn g-btn--secondary g-btn--sm" href={`/appeal/${guild.id}`}>
                Appeal a case
              </a>
            ) : null}
          </div>
          <ListRows tags="short">
            {cases.map((c) => (
              <li className="rec-row" key={c.id}>
                <RecordSheet
                  id={`case-${c.caseNumber}`}
                  title={`Case #${c.caseNumber}`}
                  about={formatTime(c.createdAt)}
                  triggerLabel={`Open case ${c.caseNumber}`}
                  row={
                    <RowInside
                      lead={<ActionBadge action={c.action} />}
                      name={c.reason ?? "No reason given"}
                      detail={`#${c.caseNumber}${c.durationSeconds ? ` · ${span(c.durationSeconds)}` : ""}`}
                      meta={
                        <>
                          {c.revokedAt ? <span className="g-badge">Undone</span> : null}{" "}
                          {formatTime(c.createdAt)}
                        </>
                      }
                    />
                  }
                  foot={
                    appeals && !c.revokedAt ? (
                      <a className="g-btn g-btn--secondary" href={`/appeal/${guild.id}`}>
                        Appeal it
                      </a>
                    ) : undefined
                  }
                >
                  <RecordFacts
                    facts={[
                      ["What", <ActionBadge key="a" action={c.action} />],
                      ...(c.durationSeconds
                        ? ([["For", span(c.durationSeconds)]] as [string, string][])
                        : []),
                      ["Reason", c.reason ?? "No reason given"],
                      ["Now", c.revokedAt ? "Undone, it no longer counts" : "Stands"],
                    ]}
                  />
                </RecordSheet>
              </li>
            ))}
          </ListRows>
        </section>
      ) : null}

      {cases.length ? (
        <p className="g-help">
          {appeals
            ? "The server's staff read every appeal."
            : "This server doesn't take appeals here. Ask its staff in Discord if something looks wrong."}
        </p>
      ) : (
        <EmptyState mark="cases" title="A clean record">
          Warnings, timeouts and bans you get here would show in this list.
        </EmptyState>
      )}
    </div>
  );
}
