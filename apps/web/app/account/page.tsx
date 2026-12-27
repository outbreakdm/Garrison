import {
  getMyPreferences,
  listActiveGuilds,
  listAgencyPlans,
  listLinks,
  listMySignIns,
  listPacksIBought,
  listPlansIPay,
  listSharesForUser,
  RANK_CARD_LIMITS,
  signInKey,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { CopyButton } from "@/components/CopyButton";
import { EmptyState } from "@/components/EmptyState";
import { GameMark, linkDetail, providerLabel } from "@/components/GameMark";
import { MemberAvatar } from "@/components/MemberAvatar";
import { PageTabs, TabPanel } from "@/components/PageTabs";
import { RecordSheet } from "@/components/RecordSheet";
import { SettingRow, SettingRows } from "@/components/SettingRow";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Topbar } from "@/components/Topbar";
import { WOW_FLAVORS, WOW_REGIONS } from "@/lib/barracks";
import { battlenetConfigured } from "@/lib/battlenet";
import { billingReady } from "@/lib/billing";
import { getDb } from "@/lib/db";
import { discordProfile } from "@/lib/discord";
import { LEGAL } from "@/lib/legal";
import { rankDetailsForms } from "@/lib/rank-details";
import { requireSession } from "@/lib/session";
import { type Standing, standingsIn } from "@/lib/shared-servers";
import { currentTheme } from "@/lib/theme";
import {
  eraseMine,
  freeSeat,
  manageBilling,
  removeAccountLink,
  removeBirthday,
  saveMyRankDetails,
  signOutBrowser,
  signOutOthers,
  stopSharing,
  voteReminders,
} from "./actions";

export const metadata: Metadata = { title: "Your account" };

const MESSAGES: Record<string, string> = {
  "linked=discord": "Linked the game accounts from your Discord Connections.",
  "linked=wow": "Linked your World of Warcraft characters.",
  "linked=wow-none":
    "Battle.net found no characters for that version and region. Pick the version and region you play on and try again. A new Forever character shows up once it reaches level 10 and you log out.",
  "removed=1": "Removed, and its name and details wiped.",
  "unshared=1": "That server's roster no longer shows your accounts.",
  "rank=saved": "Saved. /rank shows them on your card.",
  "signedout=others": "Signed out everywhere else. This browser stays signed in.",
  "signedout=one": "Signed out that browser.",
  "reminders=on": "Garrison will DM you when you can vote again.",
  "reminders=off": "No more vote reminders.",
  "birthday=removed": "That server no longer has your birthday.",
  "seat=free": "Seat freed. That server is back on Free.",
  "error=state": "That link expired or was tampered with. Try again.",
  "error=battlenet": "Battle.net didn't answer, or the link was refused. Try again.",
  "error=billing": "Stripe didn't answer. Try again in a moment.",
  "error=invalid": "That didn't match anything of yours.",
};

const day = (d: Date | null) =>
  d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";

const birthday = (month: number, d: number) =>
  new Date(Date.UTC(2024, month - 1, d)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });

/** What they are in a server, as Discord says now. Nothing to say when it didn't answer. */
const STANDING: Partial<Record<Standing, string>> = {
  owner: "Owner",
  admin: "Administrator",
  shared: "Shared with you",
  member: "Member",
};
/** Servers whose standing is asked of Discord on one page. */
const MAX_LOOKUPS = 25;

/** Where a paid plan stands, in words: Stripe keeps a plan on while it retries a payment. */
const renewal = (p: {
  status: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean;
}) =>
  p.status === "past_due"
    ? "The last payment failed. Update your card to keep it"
    : p.currentPeriodEnd
      ? p.cancelAtPeriodEnd
        ? `Canceled. Stays on until ${day(p.currentPeriodEnd)}, then nothing more is charged`
        : `Renews ${day(p.currentPeriodEnd)}`
      : "Active";

/** Manage billing and Cancel plan, for whoever pays: `guildId` for a server's Pro, else Agency. */
function BillingButtons({
  guildId,
  what,
  ending,
}: {
  guildId?: string;
  what: string;
  ending: boolean;
}) {
  return (
    <form action={manageBilling} className="acct-billing">
      {guildId ? <input type="hidden" name="guildId" value={guildId} /> : null}
      <button
        type="submit"
        className="g-btn g-btn--secondary g-btn--sm"
        aria-label={`Manage billing for ${what}`}
      >
        Manage billing
      </button>
      {ending ? null : (
        <button
          type="submit"
          name="op"
          value="cancel"
          className="g-btn g-btn--ghost g-btn--sm"
          aria-label={`Cancel ${what}`}
        >
          Cancel plan
        </button>
      )}
    </form>
  );
}

/**
 * The signed-in person's own settings: who they are, their game accounts, the servers they're in and what
 * each one sees, what they pay for, and their data (sign-ins, download, what's kept, erase).
 * Only ever their own: every read is scoped to the session's user ID.
 */
export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const session = await requireSession("/account");
  const q = await searchParams;
  const key = Object.keys(MESSAGES).find((k) => {
    const [name, value] = k.split("=");
    return name && q[name] === value;
  });
  const db = await getDb();
  const [links, shares, rankForms, agency, proPlans, signIns, memberOf, packs, prefs, me] =
    await Promise.all([
      listLinks(db, session.userId),
      listSharesForUser(db, session.userId),
      rankDetailsForms(session.userId).catch(() => []),
      listAgencyPlans(db, session.userId),
      listPlansIPay(db, session.userId),
      listMySignIns(db, session.userId),
      listActiveGuilds(db, session.memberGuildIds),
      listPacksIBought(db, session.userId),
      getMyPreferences(db, session.userId),
      discordProfile(session.userId),
    ]);
  const theme = await currentTheme();
  const wow = battlenetConfigured();
  const canBill = billingReady();

  // One row per server: ones you're in with Garrison, plus any you still share with.
  const shared = new Set(shares.map((s) => s.guildId));
  const inServer = new Set(memberOf.map((g) => g.id));
  const listed = [
    ...memberOf.map((g) => ({ id: g.id, name: g.name })),
    ...shares
      .filter((s) => !inServer.has(s.guildId))
      .map((s) => ({ id: s.guildId, name: s.guildName })),
  ].sort((a, b) => a.name.localeCompare(b.name));
  // What they are in each, live. Servers they pay for come first: billing says if they've left.
  const seats = agency.flatMap((a) => a.servers.map((s) => s.guildId));
  const standing = await standingsIn(
    [...new Set([...proPlans.map((p) => p.guildId), ...seats, ...listed.map((s) => s.id)])].slice(
      0,
      MAX_LOOKUPS,
    ),
    session.userId,
  );
  // One they've left stays only while it still sees their game accounts, so they can stop that.
  const servers = listed.filter((s) => standing.get(s.id) !== "gone" || shared.has(s.id));
  const runs = (id: string) => ["owner", "admin"].includes(standing.get(id) ?? "");
  const others = signIns.filter((s) => s.tokenHash !== session.tokenHash);
  const thisOne = signIns.find((s) => s.tokenHash === session.tokenHash);
  const paysFor = agency.length + proPlans.length;
  // Subscriptions that will charge again: erasing data doesn't stop them.
  const charging = [
    ...proPlans.filter((p) => !p.cancelAtPeriodEnd).map((p) => `Pro on ${p.guildName}`),
    ...agency.filter((a) => a.source === "stripe" && !a.cancelAtPeriodEnd).map(() => "Agency"),
  ];
  const name = me?.name ?? session.username;
  // The page's tabs, the first being the plain address.
  const TABS = ["profile", "accounts", "servers", "billing", "data"];

  return (
    <>
      <Topbar username={session.username} theme={theme} back="/account" />
      <main id="content" className="shell account">
        <div className="main">
          <div className="page-head account-head">
            <div className="account-head__id">
              <MemberAvatar name={name} src={me?.avatar ?? null} size="lg" />
              <div>
                <h1>{name}</h1>
                <p>{me ? `@${me.username} on Discord` : "Signed in with Discord"}</p>
              </div>
            </div>
            {/* On phones the top bar drops Sign out (too easy to hit); it lives here too. */}
            <form method="post" action="/auth/logout">
              <button type="submit" className="g-btn g-btn--secondary">
                Sign out
              </button>
            </form>
          </div>

          {key ? (
            <div
              className={`notice ${key.startsWith("error") ? "" : "notice--ok"}`}
              role={key.startsWith("error") ? "alert" : "status"}
            >
              {MESSAGES[key]}
            </div>
          ) : null}

          <PageTabs
            label="Your account"
            tabs={[
              { id: "profile", label: "Profile" },
              { id: "accounts", label: "Game accounts", count: links.length },
              { id: "servers", label: "Servers", count: servers.length },
              { id: "billing", label: "Billing", count: paysFor },
              { id: "data", label: "Privacy" },
            ]}
          />

          {/* --- Profile ------------------------------------------------------------- */}
          <TabPanel id="profile" tabs={TABS} className="card-col">
            <section className="g-card card-col" id="you" aria-labelledby="you-title">
              <h2 className="card-title" id="you-title">
                Who you are
              </h2>
              <SettingRows>
                <SettingRow
                  name="Name and picture"
                  help="They come from Discord. Change them there and they change here."
                  value={name}
                />
                <SettingRow
                  name="Discord ID"
                  help="Support may ask for this to find your account."
                  value={session.userId}
                  control={<CopyButton text={session.userId} label="Copy ID" />}
                />
                <SettingRow
                  name="Two-factor authentication"
                  help={
                    session.mfa
                      ? "It was on for your Discord account when you signed in."
                      : "It was off for your Discord account when you signed in. Turn it on in Discord under My Account: it protects every server you run."
                  }
                  value={session.mfa ? "On" : "Off"}
                  off={!session.mfa}
                />
              </SettingRows>
            </section>

            <section className="g-card card-col" id="preferences" aria-labelledby="prefs-title">
              <h2 className="card-title" id="prefs-title">
                Preferences
              </h2>
              <SettingRows>
                <SettingRow
                  name="Theme"
                  help="For this browser."
                  value={theme === "dark" ? "Dark" : "Light"}
                  control={<ThemeToggle back="/account" theme={theme} />}
                />
                <SettingRow
                  name="Vote reminders"
                  help={
                    prefs.voteReminders === null
                      ? "Run /vote in a server to vote for Garrison and ask for reminders."
                      : "A DM when you can vote for Garrison again."
                  }
                  value={prefs.voteReminders ? "On" : "Off"}
                  off={!prefs.voteReminders}
                  control={
                    prefs.voteReminders === null ? null : (
                      <form action={voteReminders}>
                        <input type="hidden" name="on" value={prefs.voteReminders ? "0" : "1"} />
                        <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                          {prefs.voteReminders ? "Turn off" : "Turn on"}
                        </button>
                      </form>
                    )
                  }
                />
                {prefs.birthdays.map((b) => (
                  <SettingRow
                    key={b.guildId}
                    name={`Birthday in ${b.guildName}`}
                    help="Month and day only. Change it with /birthday there."
                    value={birthday(b.month, b.day)}
                    control={
                      <form action={removeBirthday}>
                        <input type="hidden" name="guildId" value={b.guildId} />
                        <button
                          type="submit"
                          className="g-btn g-btn--ghost g-btn--sm"
                          aria-label={`Remove your birthday from ${b.guildName}`}
                        >
                          Remove
                        </button>
                      </form>
                    }
                  />
                ))}
              </SettingRows>
            </section>
          </TabPanel>

          {/* --- Game accounts ------------------------------------------------------- */}
          <TabPanel id="accounts" tabs={TABS} className="accounts-layout">
            <section className="g-card table-card" id="linked" aria-labelledby="linked-title">
              <div className="table-card__head card-head">
                <h2 className="card-title" id="linked-title">
                  Linked <span className="count">{links.length}</span>
                </h2>
                <span className="g-help">Verified means Discord or Battle.net proved it.</span>
              </div>
              {links.length ? (
                <ul className="game-list">
                  {links.map((l) => (
                    <li className="game-row" key={l.id}>
                      <GameMark provider={l.provider} />
                      <span className="game-row__name">
                        <strong>{l.displayName}</strong>
                        <span>
                          {[providerLabel(l.provider), linkDetail(l.details)]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </span>
                      <span
                        className={`g-badge ${l.verified ? "g-badge--go" : "g-badge--caution"}`}
                      >
                        {l.verified ? "Verified" : "Claimed"}
                      </span>
                      <form action={removeAccountLink}>
                        <input type="hidden" name="linkId" value={l.id} />
                        <button
                          type="submit"
                          className="g-btn g-btn--ghost g-btn--sm"
                          aria-label={`Remove ${l.displayName}`}
                        >
                          Remove
                        </button>
                      </form>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState mark="accounts" title="No games linked yet" headingLevel={3} compact>
                  Discord Connections brings in everything you've already connected there, in one
                  go.
                </EmptyState>
              )}
              <p className="account-foot g-help">
                A server sees these only after you run /link there. See which ones on{" "}
                <Link href="/account?tab=servers">Servers</Link>.
              </p>
            </section>

            <section className="g-card table-card" id="link-game" aria-labelledby="link-more">
              <div className="table-card__head card-head">
                <h2 className="card-title" id="link-more">
                  Link a game
                </h2>
              </div>
              <div className="link-option">
                <span className="link-option__title">
                  Discord Connections <span className="g-badge g-badge--go">Verified</span>
                </span>
                <p>
                  Steam, Battle.net, Riot, Xbox, PlayStation and more: whatever is under Settings →
                  Connections in Discord. Run it again after you connect something new.
                </p>
                <a className="g-btn g-btn--primary" href="/auth/login?purpose=connections">
                  Link from Discord Connections
                </a>
              </div>
              {wow ? (
                <form className="link-option" method="get" action="/auth/battlenet/login">
                  <span className="link-option__title">
                    World of Warcraft <span className="g-badge g-badge--go">Verified</span>
                  </span>
                  <p>
                    Sign in with Battle.net for your characters' level, class and realm, Forever
                    included. Link each version you play; linking one never removes another.
                  </p>
                  <div className="field-row">
                    <label className="g-field" htmlFor="flavor">
                      <span className="field-label">Version</span>
                      <select className="g-input" id="flavor" name="flavor" defaultValue="retail">
                        {Object.entries(WOW_FLAVORS).map(([k, f]) => (
                          <option key={k} value={k}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="g-field" htmlFor="region">
                      <span className="field-label">Region</span>
                      <select className="g-input" id="region" name="region" defaultValue="us">
                        {WOW_REGIONS.map((r) => (
                          <option key={r} value={r}>
                            {r.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <button type="submit" className="g-btn g-btn--secondary">
                    Link WoW characters
                  </button>
                </form>
              ) : null}
              <div className="link-option">
                <span className="link-option__title">
                  RuneScape and Old School RuneScape{" "}
                  <span className="g-badge g-badge--caution">Claimed</span>
                </span>
                <p>
                  Use /link rs3 or /link osrs in Discord. RuneScape can't prove an account is yours,
                  so these show as claimed.
                </p>
              </div>
            </section>
          </TabPanel>

          {/* --- Servers ------------------------------------------------------------- */}
          <TabPanel id="servers" tabs={TABS} className="card-col">
            <section className="g-card table-card" id="your-servers" aria-labelledby="srv-title">
              <div className="table-card__head card-head">
                <h2 className="card-title" id="srv-title">
                  Your servers <span className="count">{servers.length}</span>
                </h2>
                <span className="g-help">
                  Owners and administrators run the dashboard; they can share it with others.
                </span>
              </div>
              {servers.length ? (
                <ul className="game-list">
                  {servers.map((g) => {
                    const sees = shared.has(g.id);
                    const now = standing.get(g.id) ?? "unknown";
                    const here = inServer.has(g.id) && now !== "gone";
                    return (
                      <li className="game-row acct-server" key={g.id}>
                        <span className="guild-icon guild-icon--text" aria-hidden="true">
                          {(g.name.match(/[\p{L}\p{N}]/u)?.[0] ?? "G").toUpperCase()}
                        </span>
                        <span className="game-row__name">
                          <strong>{g.name}</strong>
                          <span>
                            {STANDING[now] ? `${STANDING[now]} · ` : ""}
                            {sees && here
                              ? "Sees your linked game accounts"
                              : here
                                ? "Doesn't see your game accounts. Run /link there to share."
                                : sees
                                  ? "You've left; it still sees your game accounts"
                                  : "You've left"}
                          </span>
                        </span>
                        <span className="acct-server__actions">
                          {runs(g.id) || now === "shared" ? (
                            <Link
                              className="g-btn g-btn--secondary g-btn--sm"
                              href={`/servers/${g.id}`}
                              aria-label={`Dashboard for ${g.name}`}
                            >
                              Dashboard
                            </Link>
                          ) : null}
                          {here ? (
                            <Link
                              className="g-btn g-btn--ghost g-btn--sm"
                              href={`/play/${g.id}`}
                              aria-label={`Your space in ${g.name}`}
                            >
                              Your space
                            </Link>
                          ) : null}
                          {sees ? (
                            <form action={stopSharing}>
                              <input type="hidden" name="guildId" value={g.id} />
                              <button
                                type="submit"
                                className="g-btn g-btn--ghost g-btn--sm"
                                aria-label={`Stop sharing with ${g.name}`}
                              >
                                Stop sharing
                              </button>
                            </form>
                          ) : null}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <EmptyState mark="server" title="No servers with Garrison" headingLevel={3} compact>
                  Joined one after signing in? Sign out and in again to refresh the list.
                </EmptyState>
              )}
            </section>

            {rankForms.length ? (
              <section className="g-card" id="rank-cards" aria-labelledby="rank-title">
                <div className="card-head">
                  <h2 className="card-title" id="rank-title">
                    Rank card details <span className="count">{rankForms.length}</span>
                  </h2>
                  <span className="g-help">The same as /rankcard in Discord.</span>
                </div>
                <ul className="play-rows">
                  {rankForms.map((r) => {
                    const filled = r.fields.flatMap((f) => r.answers[f.id] ?? []);
                    return (
                      <li className="play-row" key={r.guildId} id={`card-${r.guildId}`}>
                        <span className="rec-row__text">
                          <span className="rec-row__name">{r.guildName}</span>
                          <span className="rec-row__detail">
                            {filled.length ? filled.join(" · ") : "Nothing filled in yet"}
                          </span>
                        </span>
                        <RecordSheet
                          id={`rank-${r.guildId}`}
                          title={`Your card in ${r.guildName}`}
                          about="What this server's rank card shows about you."
                          button={{ label: filled.length ? "Edit" : "Fill in", small: true }}
                          triggerLabel={`Edit your card in ${r.guildName}`}
                          foot={
                            <button
                              type="submit"
                              form={`rank-${r.guildId}-form`}
                              className="g-btn g-btn--primary"
                            >
                              Save details
                            </button>
                          }
                        >
                          <form
                            className="sheet-form"
                            action={saveMyRankDetails}
                            id={`rank-${r.guildId}-form`}
                          >
                            <input type="hidden" name="guildId" value={r.guildId} />
                            {r.fields.map((f) => (
                              <label
                                className="g-field"
                                key={f.id}
                                htmlFor={`${r.guildId}-${f.id}`}
                              >
                                <span className="field-label">{f.label}</span>
                                <input
                                  className="g-input"
                                  id={`${r.guildId}-${f.id}`}
                                  name={`f_${f.id}`}
                                  defaultValue={r.answers[f.id] ?? ""}
                                  placeholder={f.hint ?? undefined}
                                  maxLength={RANK_CARD_LIMITS.value}
                                />
                              </label>
                            ))}
                          </form>
                        </RecordSheet>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}
          </TabPanel>

          {/* --- Billing ------------------------------------------------------------- */}
          <TabPanel id="billing" tabs={TABS} className="card-col">
            {paysFor ? null : (
              <section className="g-card" id="no-plan" aria-label="Plans">
                <EmptyState mark="server" title="You don't pay for a plan" headingLevel={2} compact>
                  Pro is for one server, Agency for up to five.{" "}
                  <Link href="/servers?upgrade=pro">Pick a server to upgrade</Link>. Plans you buy
                  are managed and canceled here.
                </EmptyState>
              </section>
            )}
            {agency.map((plan) => (
              // An Agency plan: Pro on up to N servers. Seats are filled from each server's Plan page.
              <section
                key={plan.id}
                className="g-card card-col"
                id="agency"
                aria-labelledby={`agency-${plan.id}`}
              >
                <div className="card-head">
                  <h2 className="card-title" id={`agency-${plan.id}`}>
                    <span className="tier__foil">Agency</span>{" "}
                    <span className="count">
                      {plan.servers.length} of {plan.seats} seats used
                    </span>
                  </h2>
                  {plan.source === "stripe" && plan.stripeCustomerId && canBill ? (
                    <BillingButtons what="Agency" ending={plan.cancelAtPeriodEnd} />
                  ) : null}
                </div>
                <p className="g-help">
                  {plan.source === "comp"
                    ? `Given by Garrison staff${plan.note ? `: ${plan.note}` : "."}`
                    : renewal({ ...plan, status: plan.stripeStatus })}
                </p>
                <ol className="seats-list">
                  {Array.from({ length: plan.seats }, (_, i) => {
                    const server = plan.servers[i];
                    return (
                      <li
                        key={server?.guildId ?? `empty-${i}`}
                        className={server ? "" : "is-empty"}
                      >
                        <span className="seats-list__num">{i + 1}</span>
                        {server ? (
                          <>
                            {runs(server.guildId) ? (
                              <Link href={`/servers/${server.guildId}/plan`}>{server.name}</Link>
                            ) : (
                              <span>{server.name}</span>
                            )}
                            <form action={freeSeat}>
                              <input type="hidden" name="guildId" value={server.guildId} />
                              <button
                                type="submit"
                                className="g-btn g-btn--ghost g-btn--sm"
                                aria-label={`Remove ${server.name} from its seat`}
                              >
                                Remove
                              </button>
                            </form>
                          </>
                        ) : (
                          <span className="muted">Empty seat</span>
                        )}
                      </li>
                    );
                  })}
                </ol>
                <p className="g-help">
                  To fill a seat, open a server's Plan page and press "Use a seat on this server".
                  Removing a server puts it back on Free straight away.
                </p>
              </section>
            ))}
            {proPlans.length ? (
              <section className="g-card table-card" id="pro-plans" aria-labelledby="pro-title">
                <div className="table-card__head card-head">
                  <h2 className="card-title" id="pro-title">
                    Pro you pay for <span className="count">{proPlans.length}</span>
                  </h2>
                </div>
                <ul className="game-list">
                  {proPlans.map((p) => (
                    <li className="game-row acct-server" key={p.guildId}>
                      <span className="guild-icon guild-icon--text" aria-hidden="true">
                        {(p.guildName.match(/[\p{L}\p{N}]/u)?.[0] ?? "G").toUpperCase()}
                      </span>
                      <span className="game-row__name">
                        <strong>{p.guildName}</strong>
                        <span>
                          {renewal(p)}
                          {["member", "gone"].includes(standing.get(p.guildId) ?? "")
                            ? ". You don't run this server any more, but you still pay for it."
                            : ""}
                        </span>
                      </span>
                      <span className="acct-server__actions">
                        {canBill && p.stripeCustomerId ? (
                          <BillingButtons
                            guildId={p.guildId}
                            what={`Pro on ${p.guildName}`}
                            ending={p.cancelAtPeriodEnd}
                          />
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {packs.length ? (
              <section className="g-card table-card" id="packs" aria-labelledby="packs-title">
                <div className="table-card__head card-head">
                  <h2 className="card-title" id="packs-title">
                    Supply packs you bought <span className="count">{packs.length}</span>
                  </h2>
                  <span className="g-help">Paid once; nothing renews.</span>
                </div>
                <ul className="game-list">
                  {packs.map((p) => (
                    <li className="game-row acct-pack" key={p.id}>
                      <span className="game-row__name">
                        <strong>
                          {p.supplies.toLocaleString("en-US")} supplies for {p.guildName}
                        </strong>
                        <span>
                          Bought {day(p.createdAt)} ·{" "}
                          {p.revokedAt
                            ? "Refunded"
                            : `${(p.supplies - p.used).toLocaleString("en-US")} left, until ${day(p.expiresAt)}`}
                        </span>
                      </span>
                      <span>${(p.amountCents / 100).toFixed(2)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="g-card card-col" id="billing-help" aria-labelledby="bh-title">
              <h2 className="card-title" id="bh-title">
                Receipts, refunds and canceling
              </h2>
              <ul className="acct-points">
                <li>
                  Payments run through Stripe, which emails your receipts. Manage billing has every
                  invoice, your card and your billing address.
                </li>
                <li>
                  Cancel any time. The plan stays on until the end of what you've paid for, and
                  nothing you set up is deleted.
                </li>
                <li>
                  A first payment can be refunded within {LEGAL.refundDays} days: see the{" "}
                  <Link href="/refunds">Refund Policy</Link>, or email{" "}
                  <a href={`mailto:${LEGAL.contact}`}>{LEGAL.contact}</a>.
                </li>
              </ul>
            </section>
          </TabPanel>

          {/* --- Privacy ---------------------------------------------------- */}
          <TabPanel id="data" tabs={TABS} className="card-col">
            <section className="g-card table-card" id="sign-ins" aria-labelledby="signins-title">
              <div className="table-card__head card-head">
                <h2 className="card-title" id="signins-title">
                  Sign-ins <span className="count">{signIns.length}</span>
                </h2>
                {others.length ? (
                  <form action={signOutOthers}>
                    <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                      Sign out everywhere else
                    </button>
                  </form>
                ) : null}
              </div>
              <ul className="game-list">
                {thisOne ? (
                  <li className="game-row acct-signin">
                    <span className="acct-signin__dot is-here" aria-hidden="true" />
                    <span className="game-row__name">
                      <strong>This browser</strong>
                      <span>
                        Signed in {day(thisOne.createdAt)} · ends {day(thisOne.expiresAt)}
                      </span>
                    </span>
                    <span className="g-badge g-badge--go">Here now</span>
                  </li>
                ) : null}
                {others.map((s) => (
                  <li className="game-row acct-signin" key={s.tokenHash.slice(0, 12)}>
                    <span className="acct-signin__dot" aria-hidden="true" />
                    <span className="game-row__name">
                      <strong>Another browser</strong>
                      <span>
                        Signed in {day(s.createdAt)} · last used {day(s.lastSeenAt)}
                      </span>
                    </span>
                    <form action={signOutBrowser}>
                      <input type="hidden" name="key" value={signInKey(s.tokenHash)} />
                      <button
                        type="submit"
                        className="g-btn g-btn--ghost g-btn--sm"
                        aria-label={`Sign out the browser last used ${day(s.lastSeenAt)}`}
                      >
                        Sign out
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
              <p className="account-foot g-help">
                A sign-in lasts 7 days. Garrison keeps no device or location details, and never
                keeps your Discord or Battle.net token.
              </p>
            </section>

            <section className="g-card card-col" id="download" aria-labelledby="dl-title">
              <div className="card-head">
                <h2 className="card-title" id="dl-title">
                  Download your data
                </h2>
                <a className="g-btn g-btn--primary g-btn--sm" href="/account/export" download>
                  Download
                </a>
              </div>
              <p>
                One JSON file with everything that's yours: linked accounts (removed ones too),
                which servers see them, rank card details, levels, wallets, giveaway entries, group
                and raid sign-ups, suggestions, appeals, birthdays, plans and supply packs you pay
                for, and your AI assistant use.
              </p>
            </section>

            <section className="g-card table-card" id="kept" aria-labelledby="kept-title">
              <div className="table-card__head card-head">
                <h2 className="card-title" id="kept-title">
                  What Garrison keeps
                </h2>
                <span className="g-help">
                  The full list is in the <Link href="/privacy#keep">Privacy Policy</Link>.
                </span>
              </div>
              <div className="table-wrap">
                <table className="g-table acct-kept">
                  <thead>
                    <tr>
                      <th scope="col">What</th>
                      <th scope="col">Kept for</th>
                      <th scope="col">Who can remove it</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">Linked game accounts</th>
                      <td data-label="Kept for">Until you remove them</td>
                      <td data-label="Removed by">You, on Game accounts</td>
                    </tr>
                    <tr>
                      <th scope="row">Which servers see them</th>
                      <td data-label="Kept for">Until you stop sharing</td>
                      <td data-label="Removed by">You, on Servers</td>
                    </tr>
                    <tr>
                      <th scope="row">Rank card details</th>
                      <td data-label="Kept for">While the server has Garrison</td>
                      <td data-label="Removed by">You, on Servers</td>
                    </tr>
                    <tr>
                      <th scope="row">Birthdays and vote reminders</th>
                      <td data-label="Kept for">Until you remove them</td>
                      <td data-label="Removed by">You, on Profile</td>
                    </tr>
                    <tr>
                      <th scope="row">Dashboard sign-ins</th>
                      <td data-label="Kept for">7 days, or until you sign out</td>
                      <td data-label="Removed by">You, above</td>
                    </tr>
                    <tr>
                      <th scope="row">XP, levels and wallets</th>
                      <td data-label="Kept for">While the server has Garrison</td>
                      <td data-label="Removed by">The server's staff</td>
                    </tr>
                    <tr>
                      <th scope="row">Cases, staff notes, tickets, event log</th>
                      <td data-label="Kept for">Set by each server</td>
                      <td data-label="Removed by">The server's staff, or us on request</td>
                    </tr>
                    <tr>
                      <th scope="row">Billing records</th>
                      <td data-label="Kept for">Up to 7 years, for tax law</td>
                      <td data-label="Removed by">No one, until then</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <section
              className="g-card card-col acct-erase"
              id="erase"
              aria-labelledby="erase-title"
            >
              <h2 className="card-title" id="erase-title">
                Erase your data
              </h2>
              <p>
                Deletes every linked game account, stops every server seeing them, clears your rank
                card details everywhere, forgets your birthdays and votes, and signs you out on
                every browser. Your XP and anything a server's staff keep about you stay with that
                server.
              </p>
              <p className="g-help">
                To have those deleted too, email{" "}
                <a href={`mailto:${LEGAL.contact}`}>{LEGAL.contact}</a> from the Discord account
                it's about. We answer within 30 days.
              </p>
              {charging.length ? (
                <div className="notice" role="note">
                  You still pay for {charging.join(" and ")}. Erasing your data doesn't cancel it:{" "}
                  <Link href="/account?tab=billing">cancel it first</Link>.
                </div>
              ) : null}
              <div>
                <RecordSheet
                  id="erase-ask"
                  title="Erase your data?"
                  about="This can't be undone."
                  button={{ label: "Erase my data" }}
                  foot={
                    <button type="submit" form="erase-form" className="g-btn g-btn--danger">
                      Erase it and sign me out
                    </button>
                  }
                >
                  <form action={eraseMine} id="erase-form">
                    <input type="hidden" name="confirm" value="erase" />
                    <p>
                      Your linked games, what servers saw of them, your rank card details and your
                      saved birthdays go for good. You'd need to link your games again.
                    </p>
                    {charging.length ? (
                      <p>
                        <strong>
                          You will keep being charged for {charging.join(" and ")} until you cancel
                          it on Billing.
                        </strong>
                      </p>
                    ) : null}
                  </form>
                </RecordSheet>
              </div>
            </section>
          </TabPanel>
        </div>
      </main>
    </>
  );
}
