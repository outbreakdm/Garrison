import {
  entitlements,
  getGuildPlan,
  getInviteLabels,
  INVITE_LIMITS,
  inviteCategories,
  inviteStats,
  SUGGESTED_CATEGORIES,
} from "@garrison/db";
import type { Metadata } from "next";
import { HowItWorks } from "@/components/HowItWorks";
import { BarList } from "@/components/insights/BarList";
import { ListHead, PlusIcon } from "@/components/ListHead";
import { SettingsNotice } from "@/components/settings";
import { getDb } from "@/lib/db";
import { listGuildRoles, listInvites } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import { undoChange } from "../settings/actions";
import { removeInviteLabel, saveInviteLabel } from "./actions";
import { InviteDot, InviteLabelSheet } from "./InviteLabelSheet";

export const metadata: Metadata = { title: "Invites" };

/** Joins counted over this many days. */
const DAYS = 30;

interface Stat {
  joins: number;
  settled: number;
  stayed: number;
}

const pct = (s: Stat | undefined) =>
  s?.settled ? `${Math.round((s.stayed / s.settled) * 100)}%` : "–";

export default async function InvitesPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "invites");
  const query = await searchParams;
  const db = await getDb();
  const [labels, plan, invites, roles, stats, flash] = await Promise.all([
    getInviteLabels(db, guild.id),
    getGuildPlan(db, guild.id),
    listInvites(guild.id),
    listGuildRoles(guild.id).catch(() => []),
    inviteStats(db, guild.id, DAYS),
    readFlash(),
  ]);
  const byCode: Record<string, Stat> = Object.fromEntries(
    stats.map((s) => [s.code, { joins: s.joins, settled: s.settled, stayed: s.stayed }]),
  );
  const sum = (codes: string[]) =>
    codes.reduce(
      (t, c) => ({
        joins: t.joins + (byCode[c]?.joins ?? 0),
        settled: t.settled + (byCode[c]?.settled ?? 0),
        stayed: t.stayed + (byCode[c]?.stayed ?? 0),
      }),
      { joins: 0, settled: 0, stayed: 0 },
    );
  const categories = inviteCategories(labels).map((c) => ({
    name: c,
    ...sum(labels.filter((l) => l.category === c).map((l) => l.code)),
  }));
  const byLabel = new Map(labels.map((l) => [l.code, l]));
  const listed = invites ?? [];
  // Labelled codes the server no longer lists (expired or deleted) still show, marked.
  const rows = [
    ...listed.map((i) => ({ ...i, gone: false })),
    ...labels
      .filter((l) => !listed.some((i) => i.code === l.code))
      .map((l) => ({
        code: l.code,
        uses: 0,
        maxUses: 0,
        inviter: null,
        channel: null,
        vanity: false,
        gone: invites !== null,
      })),
  ];
  const base = `/servers/${guild.id}/invites`;
  const show = query.show ?? "all";
  const inShow = (code: string, key: string) => {
    const category = byLabel.get(code)?.category ?? null;
    return key === "all" || (key === "none" ? !category : category === key);
  };
  const shown = rows.filter((r) => inShow(r.code, show));
  const limit = Math.min(entitlements(plan)["invites.labels"], INVITE_LIMITS.labels);
  const full = labels.length >= limit;
  // Codes that brought someone, best first: also ones deleted since.
  const brought = stats
    .filter((s) => s.joins > 0)
    .sort((a, b) => b.joins - a.joins)
    .slice(0, 8);
  const sheet = {
    guildId: guild.id,
    categories: [...new Set([...SUGGESTED_CATEGORIES, ...categories.map((c) => c.name)])],
    roles: roles
      .filter((r) => !r.managed && !isDangerousRole(r.permissions))
      .map((r) => ({ id: r.id, name: r.name })),
    action: saveInviteLabel,
    remove: removeInviteLabel,
    undo: undoChange,
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Invites</h1>
          <p>Every invite to the server, who it brings and how many stay.</p>
          <HowItWorks>
            Name invites, sort them into categories, keep partner details beside their link, and
            give a role to everyone who joins with one.
          </HowItWorks>
        </div>
      </div>

      {flash?.ok ? (
        <div className="notice notice--ok" role="status">
          {flash.ok}
        </div>
      ) : flash?.error ? (
        <div className="notice" role="alert">
          {flash.error}
        </div>
      ) : null}
      <SettingsNotice query={query} />

      <section className="g-card card-col" aria-labelledby="sources-title">
        <div className="card-head">
          <h2 className="card-title" id="sources-title">
            Joins by invite
          </h2>
          <span className="g-help">Last {DAYS} days.</span>
        </div>
        {brought.length ? (
          <BarList
            unit="joined"
            items={brought.map((s) => ({
              key: s.code,
              name: byLabel.get(s.code)?.name ?? <span className="mono">{s.code}</span>,
              note: byLabel.get(s.code)?.category,
              value: s.joins,
            }))}
          />
        ) : (
          <p className="g-help">When someone joins with an invite, it shows here.</p>
        )}
        {categories.length ? (
          <ul className="category-sums">
            {categories.map((c) => (
              <li key={c.name}>
                <span className="category-sums__name">{c.name}</span>
                <span>
                  <strong>{c.joins}</strong> joined
                </span>
                <span>
                  <strong>{pct(c)}</strong> stayed a week
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <ListHead
        filters={[
          { key: "all", label: "All" },
          ...categories.map((c) => ({ key: c.name, label: c.name })),
          ...(categories.length ? [{ key: "none", label: "No category" }] : []),
        ].map((f) => ({
          ...f,
          n: rows.filter((r) => inShow(r.code, f.key)).length,
          href: f.key === "all" ? base : `${base}?show=${encodeURIComponent(f.key)}`,
        }))}
        current={show}
        count={`${labels.length} of ${limit} labelled`}
        action={
          full ? (
            <span
              className="g-btn g-btn--secondary"
              aria-disabled="true"
              title={`${limit} of ${limit} labelled.${limit < INVITE_LIMITS.labels ? ` Pro labels up to ${INVITE_LIMITS.labels}.` : ""}`}
            >
              <PlusIcon />
              Track an invite
            </span>
          ) : (
            <InviteLabelSheet
              {...sheet}
              code={null}
              saved={null}
              stamp={contentKey(labels)}
              trigger={
                <>
                  <PlusIcon />
                  Track an invite
                </>
              }
              triggerClass="g-btn g-btn--primary"
            />
          )
        }
      />

      {invites === null ? (
        <p className="notice" role="alert">
          Discord won't list this server's invites to Garrison: give its role Manage Server (Server
          Settings, Roles). Labels you saved still show.
        </p>
      ) : null}

      <section className="g-card" id="labels" aria-labelledby="labels-title">
        <div className="card-head">
          <h2 className="card-title" id="labels-title">
            Your invites <span className="count">{shown.length}</span>
          </h2>
          <span className="g-help">Joins and stays in the last {DAYS} days.</span>
        </div>
        {shown.length ? (
          <ul className="invite-list">
            {shown.map((r) => {
              const l = byLabel.get(r.code) ?? null;
              const s = byCode[r.code];
              const about = r.gone
                ? "Expired or deleted"
                : [
                    r.inviter ? `by ${r.inviter}` : null,
                    r.channel ? `#${r.channel}` : null,
                    invites ? `${r.uses}${r.maxUses ? `/${r.maxUses}` : ""} uses` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ");
              return (
                <li className="invite-row" key={r.code} data-gone={r.gone ? "" : undefined}>
                  <InviteDot color={l?.color ?? null} />
                  <div className="invite-row__text">
                    <span className="invite-row__name">
                      {l ? <strong>{l.name}</strong> : <strong className="mono">{r.code}</strong>}
                      {l?.category ? <span className="g-badge">{l.category}</span> : null}
                    </span>
                    <span className="rec-row__detail">
                      {[r.vanity ? "vanity" : null, l ? r.code : null, about]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {l?.description ? (
                      <span className="rec-row__detail">{l.description}</span>
                    ) : null}
                    {l?.partner ? (
                      <span className="rec-row__detail">
                        {[
                          `Partner: ${l.partner.server}`,
                          l.partner.contact ? `contact ${l.partner.contact}` : null,
                          l.partner.note,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    ) : null}
                  </div>
                  <span className="invite-row__stats">
                    <span>
                      <strong>{s?.joins ?? 0}</strong> joined
                    </span>
                    <span>
                      <strong>{pct(s)}</strong> stayed a week
                    </span>
                  </span>
                  {l || !full ? (
                    <InviteLabelSheet
                      {...sheet}
                      code={r.code}
                      saved={l}
                      stamp={contentKey(l)}
                      trigger={l ? "Edit" : "Label"}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="g-help">
            {rows.length ? "No invites in this category." : "This server has no invites yet."}
          </p>
        )}
      </section>
    </>
  );
}
