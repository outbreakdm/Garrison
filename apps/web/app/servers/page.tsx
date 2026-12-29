import { installRedirectUri, inviteUrl } from "@garrison/brand";
import { listActiveGuilds, listServerPulse, type ServerPulse } from "@garrison/db";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { type ReactNode, ViewTransition } from "react";
import { EmptyState } from "@/components/EmptyState";
import { InviteDialog } from "@/components/InviteDialog";
import { Sparkline } from "@/components/insights/Sparkline";
import { RowInside } from "@/components/ListRow";
import { FilterCount, FilterGroup, FilterItem, ServerFilter } from "@/components/ServerFilter";
import { Topbar } from "@/components/Topbar";
import { unpackPrompt } from "@/lib/build-prompt";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { BUILD_COOKIE, requireSession } from "@/lib/session";
import { listSharedGuilds, type Standing, standingsIn } from "@/lib/shared-servers";
import { currentTheme } from "@/lib/theme";

export const metadata: Metadata = { title: "Servers" };

type ListedGuild = { id: string; name: string; icon: string | null };

function GuildIcon({ guild }: { guild: ListedGuild }) {
  if (guild.icon)
    return (
      // Discord's CDN is allowed by the CSP (img-src); the icon hash was checked at sign-in.
      // biome-ignore lint/performance/noImgElement: tiny remote icon, no optimization needed
      <img
        className="guild-icon"
        src={`https://cdn.discordapp.com/icons/${guild.id}/${guild.icon}.png?size=128`}
        alt=""
        width={40}
        height={40}
      />
    );
  const initials = guild.name
    .split(/[^\p{L}\p{N}]+/u)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
  return (
    <span className="guild-icon guild-icon--text" aria-hidden="true">
      {initials || "?"}
    </span>
  );
}

/**
 * One server someone runs: its name and plan, then two weeks of messages. The whole card is
 * the link. `action` names where it goes when that isn't simply its dashboard.
 */
function ServerCard({
  guild,
  pulse,
  standing,
  href,
  action,
  route,
}: {
  guild: ListedGuild;
  /** Missing when Discord couldn't confirm they run it just now. */
  pulse?: ServerPulse;
  standing?: Standing;
  href: string;
  action?: string;
  /** The link is a route that redirects, not a page: a plain link. */
  route?: boolean;
}) {
  const week = pulse?.messages.slice(-7).reduce((n, v) => n + v, 0) ?? 0;
  const inside = (
    <>
      <span className="srv-card__top">
        <GuildIcon guild={guild} />
        <span className="srv-card__id">
          {/* The name flies into the server's Overview title. */}
          <ViewTransition
            name={`guild-${guild.id}`}
            share={{ nav: "morph", default: "none" }}
            default="none"
          >
            <span className="srv-card__name">{guild.name}</span>
          </ViewTransition>
          {pulse?.lockedDown ? (
            <span className="srv-card__lock">Locked down</span>
          ) : (
            <span className="srv-card__plan">
              {[
                standing === "owner" ? "Owner" : standing === "admin" ? "Administrator" : null,
                pulse ? (pulse.plan === "pro" ? "Pro" : "Free plan") : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          )}
        </span>
        {action ? null : <span className="cue" aria-hidden="true" />}
      </span>
      <span className="srv-card__pulse">
        {!pulse ? (
          <span>Discord isn't answering right now</span>
        ) : week ? (
          <span>
            <strong>{week.toLocaleString("en-US")}</strong> {week === 1 ? "message" : "messages"}{" "}
            this week
          </span>
        ) : (
          <span>No messages this week</span>
        )}
        {pulse ? (
          <Sparkline values={pulse.messages} label="Messages over the last 14 days" />
        ) : null}
      </span>
      {action ? (
        <span className="srv-card__go">
          {action}
          <span className="cue" aria-hidden="true" />
        </span>
      ) : null}
    </>
  );
  const className = `srv-card${action ? " srv-card--pick" : ""}`;
  return route ? (
    <a href={href} className={className}>
      {inside}
    </a>
  ) : (
    <Link href={href} className={className} transitionTypes={["nav"]}>
      {inside}
    </Link>
  );
}

/** A slim row for servers someone doesn't run: what they can do there, and a link or a button. */
function ServerRow({
  guild,
  detail,
  href,
  route,
  meta,
}: {
  guild: ListedGuild;
  detail?: string;
  href?: string;
  route?: boolean;
  meta: ReactNode;
}) {
  const inside = (
    <RowInside lead={<GuildIcon guild={guild} />} name={guild.name} detail={detail} meta={meta} />
  );
  if (!href) return <div className="rec-row__in">{inside}</div>;
  return route ? (
    <a className="rec-row__in" href={href}>
      {inside}
    </a>
  ) : (
    <Link className="rec-row__in" href={href} transitionTypes={["nav"]}>
      {inside}
    </Link>
  );
}

/** What someone can do on a server that was shared with them. */
const sharedAs = (g: { level: string; groups: string[] }) =>
  g.groups.length
    ? g.groups.join(", ")
    : g.level === "editor"
      ? "You can change settings"
      : "You can view";

export default async function ServersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // "Upgrade a server" from the landing page's pricing: each server you run opens its plans.
  const asked = (await searchParams).upgrade;
  const upgrade = asked === "pro" || asked === "agency" ? asked : null;
  const session = await requireSession(upgrade ? `/servers?upgrade=${upgrade}` : "/servers");
  const db = await getDb();
  // Checked live: a server you added Garrison to after signing in shows up here.
  const withGarrison = await listActiveGuilds(db, session.manageableGuildIds);
  const active = new Set(withGarrison.map((g) => g.id));
  const known: ListedGuild[] = session.manageableGuilds.length
    ? session.manageableGuilds
    : withGarrison.map((g) => ({ id: g.id, name: g.name, icon: null }));
  // The list is from sign-in, up to a week old: who still runs what is asked of Discord now, so
  // someone who lost Administrator doesn't see a server's plan and numbers here.
  const standing = await standingsIn([...active], session.userId);
  const stands = (id: string) => standing.get(id) ?? "unknown";
  const installed = known.filter(
    (g) => active.has(g.id) && ["owner", "admin", "unknown"].includes(stands(g.id)),
  );
  const available = known.filter((g) => !active.has(g.id));
  const clientId = env().DISCORD_CLIENT_ID;
  const [pulses, shared, jar, joined] = await Promise.all([
    listServerPulse(
      db,
      installed.filter((g) => stands(g.id) !== "unknown").map((g) => g.id),
    ),
    listSharedGuilds(
      session,
      installed.map((g) => g.id),
    ),
    cookies(),
    // Every server with Garrison they're in (Discord's list at sign-in): their own space there.
    listActiveGuilds(db, session.memberGuildIds),
  ]);
  const elsewhere = new Set([...installed, ...shared].map((g) => g.id));
  const memberOf = joined.filter((g) => !elsewhere.has(g.id) && standing.get(g.id) !== "gone");
  // "Build me a…" from the landing page: a server you can change hands it to its AI assistant.
  const idea = unpackPrompt(jar.get(BUILD_COOKIE)?.value);
  const canBuild = installed.length > 0 || shared.some((g) => g.level === "editor");

  const names = (list: { name: string }[]) => list.map((g) => g.name);

  return (
    <>
      <Topbar username={session.username} theme={await currentTheme()} back="/servers" />
      <main id="content" className="picker srv">
        <ServerFilter
          names={names([...installed, ...shared, ...memberOf, ...available])}
          head={
            <div>
              <h1>Servers</h1>
              <p>Open a server Garrison is in, or add it to another.</p>
            </div>
          }
        >
          {upgrade && !idea ? (
            <div className="build-note" role="status">
              <span className="build-note__mark" aria-hidden="true" />
              <p className="build-note__text">
                <strong>
                  {installed.length
                    ? `Pick the server to ${upgrade === "pro" ? "upgrade to Pro" : "start Agency on"}`
                    : "Add Garrison to a server first, then upgrade it from its Plan page"}
                </strong>
                <span className="build-note__idea">
                  {upgrade === "pro"
                    ? "Pro is per server: its own look, higher limits, a year of history and Smart AI."
                    : "Agency covers up to 15 of your servers; start it on one, then add the others."}
                </span>
              </p>
              <a className="g-btn g-btn--ghost g-btn--sm" href="/servers">
                Never mind
              </a>
            </div>
          ) : null}

          {idea ? (
            <div className="build-note" role="status">
              <span className="build-note__mark" aria-hidden="true" />
              <p className="build-note__text">
                <strong>
                  {canBuild
                    ? "Pick a server to build it in"
                    : "Add Garrison to a server, then build it there"}
                </strong>
                <span className="build-note__idea">“{idea}”</span>
              </p>
              <a className="g-btn g-btn--ghost g-btn--sm" href="/build?clear=1">
                Never mind
              </a>
            </div>
          ) : null}

          {/* Someone who runs no server but is in some skips straight to those. */}
          {installed.length || !memberOf.length ? (
            <FilterGroup names={names(installed)}>
              <section className="block" aria-labelledby="with-garrison">
                <h2 className="block-title" id="with-garrison">
                  Your servers <FilterCount names={names(installed)} />
                </h2>
                {installed.length ? (
                  <ul className="srv-grid">
                    {installed.map((g) => (
                      <FilterItem key={g.id} name={g.name}>
                        <ServerCard
                          guild={g}
                          pulse={pulses.get(g.id)}
                          standing={stands(g.id)}
                          {...(idea
                            ? { href: `/build?to=${g.id}`, action: "Build it here", route: true }
                            : upgrade && !(upgrade === "pro" && pulses.get(g.id)?.plan === "pro")
                              ? {
                                  href: `/servers/${g.id}/plan#plans`,
                                  action:
                                    upgrade === "pro" ? "Upgrade this server" : "Start Agency here",
                                }
                              : { href: `/servers/${g.id}` })}
                        />
                      </FilterItem>
                    ))}
                  </ul>
                ) : (
                  <EmptyState
                    mark="server"
                    title="Garrison isn't in any of your servers yet"
                    headingLevel={3}
                  >
                    {available.length
                      ? "Pick one under Add Garrison below. It asks only for the permissions it uses, never Administrator."
                      : "You need to own a Discord server, or have Administrator in it, to run Garrison there."}
                  </EmptyState>
                )}
              </section>
            </FilterGroup>
          ) : null}

          {shared.length ? (
            <FilterGroup names={names(shared)}>
              <section className="block" aria-labelledby="shared-with-you">
                <h2 className="block-title" id="shared-with-you">
                  Shared with you <FilterCount names={names(shared)} />
                </h2>
                <ul className="srv-rows">
                  {shared.map((g) => {
                    const build = Boolean(idea) && g.level === "editor";
                    return (
                      <FilterItem key={g.id} name={g.name} className="rec-row">
                        <ServerRow
                          guild={{ id: g.id, name: g.name, icon: null }}
                          detail={sharedAs(g)}
                          href={build ? `/build?to=${g.id}` : `/servers/${g.id}`}
                          route={build}
                          meta={
                            <>
                              {build ? "Build it here" : null}
                              <span className="cue" aria-hidden="true" />
                            </>
                          }
                        />
                      </FilterItem>
                    );
                  })}
                </ul>
              </section>
            </FilterGroup>
          ) : null}

          {memberOf.length ? (
            <FilterGroup names={names(memberOf)}>
              <section className="block" aria-labelledby="member-of">
                <h2 className="block-title" id="member-of">
                  Servers you're in <FilterCount names={names(memberOf)} />
                </h2>
                <ul className="srv-rows">
                  {memberOf.map((g) => (
                    <FilterItem key={g.id} name={g.name} className="rec-row">
                      <ServerRow
                        guild={{ id: g.id, name: g.name, icon: null }}
                        detail="Your level, rank card, groups and raids"
                        href={`/play/${g.id}/you`}
                        meta={<span className="cue" aria-hidden="true" />}
                      />
                    </FilterItem>
                  ))}
                </ul>
              </section>
            </FilterGroup>
          ) : null}

          {available.length ? (
            <FilterGroup names={names(available)}>
              <section className="block" aria-labelledby="add-garrison">
                <h2 className="block-title" id="add-garrison">
                  Add Garrison <FilterCount names={names(available)} />
                </h2>
                <ul className="srv-rows">
                  {available.map((g) => (
                    <FilterItem key={g.id} name={g.name} className="rec-row">
                      <ServerRow
                        guild={g}
                        meta={
                          <InviteDialog
                            guildName={g.name}
                            href={inviteUrl(
                              clientId,
                              g.id,
                              installRedirectUri(
                                env().APP_URL,
                                process.env.DISCORD_INSTALL_REDIRECT,
                              ),
                            )}
                          />
                        }
                      />
                    </FilterItem>
                  ))}
                </ul>
              </section>
            </FilterGroup>
          ) : null}
        </ServerFilter>

        <p className="picker__foot">
          Missing a server? Lists come from Discord when you sign in.{" "}
          <a href="/auth/login?next=/servers">Sign in again</a> to refresh it.
        </p>
      </main>
    </>
  );
}
