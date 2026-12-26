import type { listRecentCases } from "@garrison/db";
import Link from "next/link";
import type { ReactNode } from "react";
import { requestAction } from "@/app/servers/[guildId]/requests";
import { ActionBadge, formatDuration, formatTime, plainMentions } from "./format";
import { RowInside } from "./ListRow";
import { RecordFacts, RecordSheet } from "./RecordSheet";

export type Case = Awaited<ReturnType<typeof listRecentCases>>[number];

/** Cases Discord can reverse: a warning is withdrawn, a timeout lifted, a ban removed. */
const UNDO_LABEL: Partial<Record<Case["action"], string>> = {
  warn: "Withdraw the warning",
  timeout: "Lift the timeout",
  ban: "Unban them",
};
export const canUndo = (c: Case) => !c.revokedAt && Boolean(UNDO_LABEL[c.action]);

export const caseBy = (c: Case) =>
  c.source === "manual"
    ? c.moderatorTag
    : c.source === "escalation"
      ? "Escalation rule"
      : "Automod";

/** "3 h ago" from the page's own clock, passed in so every row agrees. */
export type Ago = (at: Date) => string;

/**
 * A case in a list, opened in place: who, why, by whom, and its undo. The Overview, Moderation
 * and a member's page all show cases this way. React escapes everything typed by people.
 */
export function CaseRow({
  c,
  guildId,
  ago,
  undoFrom,
  pick,
  onMember = false,
  foot,
}: {
  c: Case;
  guildId: string;
  ago: Ago;
  /** The page an undo goes back to ("watch"); without it the case can only be read. */
  undoFrom?: string;
  /** A checkbox for the list's bulk form, for cases that can be undone. */
  pick?: string;
  /** On the member's own page: the row leads with the reason, not their name. */
  onMember?: boolean;
  foot?: ReactNode;
}) {
  const who = c.targetTag ?? c.targetId ?? (c.action === "purge" ? "A channel" : "Someone");
  const reason = c.reason ? plainMentions(c.reason) : "No reason given";
  const lasts = formatDuration(c.durationSeconds);
  return (
    <li
      className={`rec-row${pick ? " rec-row--pick" : ""}${c.revokedAt ? " rec-row--undone" : ""}`}
    >
      {pick ? (
        canUndo(c) ? (
          <input
            type="checkbox"
            form={pick}
            name="caseNumber"
            value={c.caseNumber}
            aria-label={`Select case #${c.caseNumber}`}
          />
        ) : (
          <span className="rec-row__nopick" />
        )
      ) : null}
      <RecordSheet
        id={`case-${c.caseNumber}`}
        title={`Case #${c.caseNumber}`}
        triggerLabel={`Open case ${c.caseNumber}: ${c.action}, ${who}`}
        row={
          <RowInside
            lead={<ActionBadge action={c.action} />}
            name={onMember ? reason : who}
            detail={
              onMember ? `Case #${c.caseNumber} · by ${caseBy(c)}` : `#${c.caseNumber} · ${reason}`
            }
            meta={`${c.revokedAt ? "Undone · " : lasts ? `${lasts} · ` : ""}${ago(c.createdAt)}`}
          />
        }
        foot={
          foot ??
          (c.targetId && !onMember ? (
            <Link
              className="g-btn g-btn--secondary"
              href={`/servers/${guildId}/watch/member/${c.targetId}`}
              prefetch={false}
              transitionTypes={["nav"]}
            >
              Everything on {who}
            </Link>
          ) : undefined)
        }
      >
        <RecordFacts
          facts={[
            ["Action", <ActionBadge key="action" action={c.action} />],
            [c.targetId ? "Member" : "Where", who],
            ["Reason", reason],
            ["By", caseBy(c)],
            ["When", formatTime(c.createdAt)],
            ...(lasts ? [["Lasts", lasts] as [string, string]] : []),
            ...(c.revokedAt ? [["Undone", formatTime(c.revokedAt)] as [string, string]] : []),
          ]}
        />
        {undoFrom && canUndo(c) ? (
          // Undoing reaches back into Discord (an unban is public), so it asks once.
          <div className="rec-acts">
            <details className="confirm">
              <summary className="confirm__toggle g-btn g-btn--secondary g-btn--sm">Undo…</summary>
              <form action={requestAction}>
                <input type="hidden" name="guildId" value={guildId} />
                <input type="hidden" name="page" value={undoFrom} />
                <input type="hidden" name="kind" value="undo_case" />
                <input type="hidden" name="caseNumber" value={c.caseNumber} />
                <button type="submit" className="g-btn g-btn--danger g-btn--sm">
                  {UNDO_LABEL[c.action]}
                </button>
              </form>
            </details>
          </div>
        ) : null}
      </RecordSheet>
    </li>
  );
}
