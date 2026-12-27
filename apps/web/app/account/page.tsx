import {
  getMyPreferences,
  groupLinks,
  type LinkedAccount,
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
import { GameRow, linkDetail } from "@/components/GameMark";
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
  linkRunescape,
  manageBilling,
  removeAccountLink,
  removeBirthday,
  removeCharacters,
  saveMyRankDetails,
  shareGames,
  signOutBrowser,
  signOutOthers,
  voteReminders,
} from "./actions";

export const metadata: Metadata = { title: "Your account" };

const MESSAGES: Record<string, string> = {
  "linked=discord": "Your games are up to date with Discord.",
  "linked=wow": "Added your World of Warcraft characters.",
  "linked=wow-none":
    "Battle.net found no characters for that version and region. Pick the version and region you play on and try again. A new Forever character shows up once it reaches level 10 and you log out.",
  "removed=1":
    "Removed. One that's still connected in Discord comes back if you update from Discord.",
  "removed=wow": "Removed those characters.",
  "shared=on": "That server can see your games now.",
  "shared=off": "Hidden. That server no longer sees your games.",
  "linked=discord-none":
    "Discord has no game accounts to bring in. Connect them in Discord under Settings → Connections, then try again.",
  "linked=rs": "Added. It shows as claimed, because RuneScape can't prove whose it is.",
  "error=canceled": "Nothing was added: the sign-in was canceled.",
  "error=discord": "Discord didn't answer. Try again in a moment.",
  "error=rs-invalid":
    "RuneScape names are 1 to 12 letters, numbers, spaces, hyphens or underscores.",
  "error=rs-not_found":
    "The hiscores don't have that name. Check the spelling and the game; a new account needs some training before it appears.",
  "error=rs-unavailable": "The hiscores aren't answering. Try again in a minute.",
  "error=rs-wait": "One lookup every 10 seconds. Try again in a moment.",
  "error=rs-many": "That's the most RuneScape names one person can add. Remove one first.",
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

function RemoveLink({ id, name }: { id: string; name: string }) {
  return (
    <form action={removeAccountLink}>
      <input type="hidden" name="linkId" value={id} />
      <button type="submit" className="g-btn g-btn--ghost g-btn--sm" aria-label={`Remove ${name}`}>
        Remove
      </button>
    </form>
  );
}

/** The characters of one WoW version and region: look, update them all, or remove some or all. */
function Characters({
  wow,
  name,
  links,
  canUpdate,
}: {
  wow: { flavor: string; region: string };
  name: string;
  links: LinkedAccount[];
  canUpdate: boolean;
}) {
  const id = `wow-${wow.flavor}-${wow.region}`;
  const which = (
    <>
      <input type="hidden" name="flavor" value={wow.flavor} />
      <input type="hidden" name="region" value={wow.region} />
    </>
  );
  return (
    <RecordSheet
      id={id}
      title={name}
      about="Updating brings back any character you removed that's still on Battle.net."
      button={{ label: "Manage", small: true }}
      triggerLabel={`Manage ${name} characters`}
      foot={
        <>
          <form action={removeCharacters}>
            {which}
            <button type="submit" className="g-btn g-btn--danger">
              Remove all
            </button>
          </form>
          {canUpdate ? (
            <form method="get" action="/auth/battlenet/login">
              {which}
              <button type="submit" className="g-btn g-btn--primary">
                Update from Battle.net
              </button>
            </form>
          ) : null}
        </>
      }
    >
      <ul className="game-list acct-chars">
        {links.map((l) => (
          <li className="game-row" key={l.id}>
            <span className="game-row__name">
              <strong>{l.displayName}</strong>
              <span>{linkDetail(l.details)}</span>
            </span>
            <RemoveLink id={l.id} name={l.displayName} />
          </li>
        ))}
      </ul>
    </RecordSheet>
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
  const servers = listed.filter((s) => inServer.has(s.id) && standing.get(s.id) !== "gone");
  // Who can see their games: every server they're in, and one they've left that still does.
  const seen = listed.filter((s) => standing.get(s.id) !== "gone" || shared.has(s.id));
  const games = groupLinks(links);
  const fromDiscord = links.some((l) => l.source === "discord");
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
          <TabPanel id="accounts" tabs={TABS} className="card-col">
            <section className="g-card table-card" id="linked" aria-labelledby="linked-title">
              <div className="table-card__head card-head">
                <h2 className="card-title" id="linked-title">
                  Your games <span className="count">{links.length}</span>
                </h2>
                {links.length ? (
                  <span className="g-help">Stats refresh every few hours.</span>
                ) : null}
              </div>
              {games.length ? (
                <ul className="game-list">
                  {games.map((g) => (
                    <GameRow group={g} key={g.key}>
                      {g.wow ? (
                        <Characters
                          wow={g.wow}
                          name={`WoW ${g.wow.label}`}
                          links={g.links}
                          canUpdate={wow}
                        />
                      ) : (
                        <RemoveLink id={g.links[0].id} name={g.links[0].displayName} />
                      )}
                    </GameRow>
                  ))}
                </ul>
              ) : (
                <EmptyState mark="accounts" title="No games linked yet" headingLevel={3} compact>
                  Start with Discord: it brings in every game already connected to it, in one go.
                </EmptyState>
              )}
              <ul className="add-games" aria-label="Add a game">
                <li>
                  <strong>Steam, Riot, Xbox and more</strong>
                  <span>Everything in Discord under Settings → Connections.</span>
                  <a
                    className={`g-btn g-btn--sm g-btn--${links.length ? "secondary" : "primary"}`}
                    href="/auth/login?purpose=connections"
                  >
                    {fromDiscord ? "Update from Discord" : "Add from Discord"}
                  </a>
                </li>
                {wow ? (
                  <li>
                    <strong>World of Warcraft</strong>
                    <span>Your characters, through Battle.net.</span>
                    <RecordSheet
                      id="add-wow"
                      title="Add WoW characters"
                      about="You'll sign in with Battle.net. Garrison never sees your password."
                      button={{ label: "Add characters", small: true }}
                      foot={
                        <button type="submit" form="add-wow-form" className="g-btn g-btn--primary">
                          Continue to Battle.net
                        </button>
                      }
                    >
                      <form
                        className="sheet-form"
                        id="add-wow-form"
                        method="get"
                        action="/auth/battlenet/login"
                      >
                        <div className="field-row">
                          <label className="g-field" htmlFor="flavor">
                            <span className="field-label">Version</span>
                            <select
                              className="g-input"
                              id="flavor"
                              name="flavor"
                              defaultValue="retail"
                            >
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
                        <p className="g-help">
                          Play more than one version? Add each; they stay side by side.
                        </p>
                      </form>
                    </RecordSheet>
                  </li>
                ) : null}
                <li>
                  <strong>RuneScape</strong>
                  <span>Old School or RuneScape 3, by name.</span>
                  <RecordSheet
                    id="add-runescape"
                    title="Add a RuneScape name"
                    about="Garrison finds it on the hiscores. RuneScape can't prove whose it is, so it shows as claimed."
                    button={{ label: "Add a name", small: true }}
                    openFor="runescape"
                    foot={
                      <button type="submit" form="add-rs-form" className="g-btn g-btn--primary">
                        Add name
                      </button>
                    }
                  >
                    <form className="sheet-form" id="add-rs-form" action={linkRunescape}>
                      {q.edit === "runescape" && key ? (
                        <p className="notice" role="alert">
                          {MESSAGES[key]}
                        </p>
                      ) : null}
                      <label className="g-field" htmlFor="rs-game">
                        <span className="field-label">Game</span>
                        <select className="g-input" id="rs-game" name="game" defaultValue="osrs">
                          <option value="osrs">Old School RuneScape</option>
                          <option value="rs3">RuneScape 3</option>
                        </select>
                      </label>
                      <label className="g-field" htmlFor="rs-name">
                        <span className="field-label">Character name</span>
                        <input
                          className="g-input"
                          id="rs-name"
                          name="name"
                          required
                          maxLength={12}
                          pattern="[A-Za-z0-9 _\-]{1,12}"
                          title="Up to 12 letters, numbers, spaces, hyphens or underscores"
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </label>
                    </form>
                  </RecordSheet>
                </li>
              </ul>
            </section>

            {links.length || shares.length ? (
              <section className="g-card table-card" id="who-sees" aria-labelledby="sees-title">
                <div className="table-card__head card-head">
                  <h2 className="card-title" id="sees-title">
                    Who sees them{" "}
                    <span className="count">
                      {shares.length} of {seen.length}
                    </span>
                  </h2>
                  <span className="g-help">For its roster, your rank card and stat roles.</span>
                </div>
                {seen.length ? (
                  <ul className="game-list">
                    {seen.map((g) => {
                      const on = shared.has(g.id);
                      return (
                        <li className="game-row acct-share" key={g.id}>
                          <span className="game-row__name">
                            <strong>{g.name}</strong>
                            {standing.get(g.id) === "gone" ? <span>You've left it</span> : null}
                          </span>
                          <span className={`set-chip${on ? "" : " set-chip--off"}`}>
                            {on ? "Shown" : "Hidden"}
                          </span>
                          <form action={shareGames}>
                            <input type="hidden" name="guildId" value={g.id} />
                            <input type="hidden" name="on" value={on ? "0" : "1"} />
                            <button
                              type="submit"
                              className="g-btn g-btn--secondary g-btn--sm"
                              aria-label={`${on ? "Hide your games from" : "Show your games in"} ${g.name}`}
                            >
                              {on ? "Hide" : "Show"}
                            </button>
                          </form>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <EmptyState
                    mark="server"
                    title="No servers with Garrison"
                    headingLevel={3}
                    compact
                  >
                    Joined one after signing in? Sign out and in again to refresh the list.
                  </EmptyState>
                )}
              </section>
            ) : null}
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
                    const now = standing.get(g.id) ?? "unknown";
                    return (
                      <li className="game-row acct-server" key={g.id}>
                        <span className="guild-icon guild-icon--text" aria-hidden="true">
                          {(g.name.match(/[\p{L}\p{N}]/u)?.[0] ?? "G").toUpperCase()}
                        </span>
                        <span className="game-row__name">
                          <strong>{g.name}</strong>
                          <span>{STANDING[now] ?? "In this server"}</span>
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
                          <Link
                            className="g-btn g-btn--ghost g-btn--sm"
                            href={`/play/${g.id}`}
                            aria-label={`Your space in ${g.name}`}
                          >
                            Your space
                          </Link>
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
                      <td data-label="Removed by">You, on Game accounts</td>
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
