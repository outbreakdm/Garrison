import { brand } from "@garrison/brand";
import {
  cleanRef,
  FEATURES,
  formatPrice,
  recordReferral,
  SUPPLY_PACKS,
  type SupplyPack,
} from "@garrison/db";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { artSrc } from "@/components/Art";
import { BuildBox } from "@/components/BuildBox";
import { DemoClip } from "@/components/DemoClip";
import { HeroApp } from "@/components/HeroApp";
import { Logo } from "@/components/Logo";
import { NavIcon, type NavIconName } from "@/components/NavIcon";
import { PlanCards } from "@/components/PlanCards";
import { SettingRow, SettingRows } from "@/components/SettingRow";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BUILD_IDEAS } from "@/lib/build-prompt";
import { getDb } from "@/lib/db";
import { siteUrl } from "@/lib/hosts";
import { LEGAL } from "@/lib/legal";
import { publicMetrics } from "@/lib/public-metrics";
import { publicProof } from "@/lib/public-proof";
import { SESSION_COOKIE } from "@/lib/session";
import { currentTheme } from "@/lib/theme";
import { SeatLine } from "./servers/[guildId]/rally/Seats";
import { Branch, Card, Line } from "./servers/[guildId]/workflows/FlowMap";
import "./landing.css";

const LANDING_TITLE = "Garrison · The AI all-in-one Discord bot for gaming communities";
const LANDING_DESCRIPTION =
  "Garrison is the AI all-in-one Discord bot for guilds, clans, LFG hubs and raid teams. Quartermaster builds the server, Rally fills squads, Ops runs raid rosters, and safety tools stay free.";

const OG_IMAGE = artSrc("og");

export const metadata: Metadata = {
  title: { absolute: LANDING_TITLE },
  description: LANDING_DESCRIPTION,
  robots: { index: true, follow: true },
  openGraph: {
    title: LANDING_TITLE,
    description: LANDING_DESCRIPTION,
    ...(OG_IMAGE ? { images: [OG_IMAGE] } : {}),
  },
  twitter: {
    card: "summary_large_image",
    title: LANDING_TITLE,
    description: LANDING_DESCRIPTION,
    ...(OG_IMAGE ? { images: [OG_IMAGE] } : {}),
  },
};

type Tint = "cobalt" | "orchid" | "volt" | "steel";
/**
 * Every module, in the dashboard menu's groups, order, names, icons and colors
 * (components/ServerNav.tsx). The page quotes this list's length.
 */
const CATALOG: { group: string; tint: Tint; items: [NavIconName, string, string][] }[] = [
  {
    group: "Your server",
    tint: "steel",
    items: [
      [
        "ai",
        "AI assistant",
        "Quartermaster: describe the server, review the plan, then apply. Free servers can build too, and any build can be undone.",
      ],
      [
        "workflows",
        "Workflows",
        "When something happens, Garrison gives a role, posts or sends a DM by itself.",
      ],
      [
        "insights",
        "Insights",
        "Messages, active members, joins and leaves, and the busiest hours. Counts only.",
      ],
    ],
  },
  {
    group: "Gaming",
    tint: "volt",
    items: [
      [
        "groups",
        "Groups and raids",
        "Rally LFG with auto-voice when the squad fills, and Ops raid rosters with caps, a bench and reminders.",
      ],
      [
        "voice",
        "Voice rooms",
        "Join “New room” to get a voice channel of your own. It's deleted once empty.",
      ],
    ],
  },
  {
    group: "Safety",
    tint: "cobalt",
    items: [
      [
        "moderation",
        "Moderation",
        "Warnings, timeouts and bans as numbered cases, an escalation ladder, and automod.",
      ],
      [
        "security",
        "Security",
        "Anti-raid lockdowns, verification for newcomers, and anti-nuke for a rogue admin.",
      ],
      [
        "logs",
        "Logs",
        "Who did what and when, kept 7 to 365 days, with deleted and edited messages if you want them.",
      ],
    ],
  },
  {
    group: "Members",
    tint: "orchid",
    items: [
      [
        "welcome",
        "Welcome",
        "Greet people as they join, see them off, and give new members their first roles.",
      ],
      [
        "roles",
        "Role menus",
        "Buttons or a dropdown, so members pick their own games, pings and colors.",
      ],
      ["invites", "Invites", "Which invite each member came from, and how many of them stayed."],
      [
        "accounts",
        "Game accounts",
        "Barracks: members link Steam, Xbox, WoW and more. WoW is proven through Battle.net; RuneScape names show as claimed.",
      ],
      [
        "utilities",
        "Utilities",
        "Sticky messages, timed roles, channels that clear themselves, and roles back on rejoin.",
      ],
    ],
  },
  {
    group: "Engagement",
    tint: "orchid",
    items: [
      [
        "leveling",
        "Leveling",
        "XP and a leaderboard, off until you turn them on. Rewards can't carry admin powers.",
      ],
      [
        "economy",
        "Economy",
        "Your server's own currency, earned by taking part and spent in your shop.",
      ],
      [
        "giveaways",
        "Giveaways",
        "Post a prize with an Enter button. Garrison draws the winners and announces them.",
      ],
      [
        "starboard",
        "Starboard",
        "Messages that collect enough of one emoji are reposted to a channel of their own.",
      ],
      [
        "suggestions",
        "Suggestions",
        "Members post ideas and vote For or Against. Staff mark the outcome.",
      ],
      ["fun", "Fun", "Birthdays, a counting channel and trivia."],
    ],
  },
  {
    group: "Posts",
    tint: "orchid",
    items: [
      [
        "messages",
        "Messages",
        "Announcements, rules and reminders as cards, posted now or on a schedule.",
      ],
      [
        "alerts",
        "Stream alerts",
        "A post when a Twitch or Kick channel goes live, or YouTube, Reddit, Bluesky or a feed has something new.",
      ],
      ["stats", "Server stats", "Voice channels named with a live count, like Members: 372."],
    ],
  },
  {
    group: "Support",
    tint: "orchid",
    items: [
      [
        "tickets",
        "Tickets",
        "Private channels between a member and your staff, with transcripts and an inbox.",
      ],
      [
        "applications",
        "Applications",
        "Recruitment and staff forms: members apply in Discord, staff accept or decline.",
      ],
    ],
  },
];

/** How many modules Garrison has, from the catalog above. */
const MODULE_COUNT = CATALOG.reduce((n, g) => n + g.items.length, 0);

const limit = (v: number | boolean) =>
  typeof v === "boolean" ? (v ? "Yes" : "—") : v.toLocaleString("en-US");

const SECURITY = [
  "Garrison asks only for the permissions it uses, never Administrator, and /health tells you when something's off.",
  "Anti-nuke and its trusted list are owner-only, so a compromised admin can't switch them off first.",
  "The AI assistant can add, change and delete channels and roles. New roles get only member permissions, a person reviews and applies every plan, and Undo puts back what a build created or changed. Deletions can't be brought back.",
  "Message text is kept only where it's the point: tickets, suggestions and appeals, and logs if you turn it on. Ticket and log text expires on a schedule.",
  "The dashboard signs in with Discord, keeps no Discord token, and re-checks your permissions on every page.",
];

const FAQ: { q: string; a: string }[] = [
  {
    q: "Does Garrison need Administrator?",
    a: "No. The invite asks only for the permissions Garrison uses, and /health warns you if it was given Administrator anyway. Drag Garrison's role above the roles it should manage.",
  },
  {
    q: "How does the dashboard change things in Discord?",
    a: "It never acts in Discord itself. It queues a request, and Garrison checks your permission again before doing it, usually within seconds. The result shows on the page you asked from.",
  },
  {
    q: "What if a moderator makes a mistake?",
    a: "Warnings, timeouts and bans each have an Undo, lockdowns restore every channel exactly, and dashboard settings keep a history with one-click undo. Kicks and cleared messages can't be reversed.",
  },
  {
    q: "What does Garrison store about my members?",
    a: "Who did what and when, for cases and logs, kept 30 days by default (you choose 7 to 365). Logs keep the text of deleted and edited messages only if you turn that on. Tickets keep their transcript for 30 days after closing, or 365 on Pro. With AI moderation on, OpenAI's moderation model checks messages; Garrison keeps none of that. The Privacy Policy lists everything.",
  },
  {
    q: "Can players use it too?",
    a: "Yes. Players join groups, sign up for raids and check their rank from Discord or the dashboard, and link their game accounts on their Account page.",
  },
  {
    q: "Can a Free server use the AI builder?",
    a: "Yes. Quartermaster is on every plan. Free servers get 100 supplies a month on Fast: describe the layout, review the channels and roles, apply what you approve, and undo the build if you need to.",
  },
  {
    q: "Does Garrison replace a raid bot and an LFG bot?",
    a: "Yes. Rally posts LFG cards with role slots and opens a voice channel when the squad fills. Ops runs raid signups and rosters, with a bench that promotes itself. Game accounts live in the same bot, so a guild does not need a separate stack for groups, raids and linking.",
  },
];

const COST_ANSWER = `Every module works on Free, for any number of servers, and everything a server needs to stay safe stays free. Pro adds your own look, higher limits and history for one server; Agency covers up to 15 you run. A new subscription can be refunded within ${LEGAL.refundDays} days, as the Refund Policy explains.`;

/** The Discord shot: real commands, as Discord's picker lists them after a "/". */
const DEMO_COMMANDS: [name: string, what: string][] = [
  ["lockdown", "Stop members posting, and pause invites, while you deal with a raid."],
  ["warn", "Warn a member. Warnings count toward escalation rules."],
  ["lfg", "Find a group: post an LFG card people can join."],
  ["raid", "Schedule raids and events with role signups and a bench."],
  ["health", "Check Garrison's permissions, role position and settings in this server."],
];

/**
 * "Watch it work": three short 1080p60 clips of the dashboard's real screens, labels and steps,
 * made in HyperFrames, each with a poster of where it ends. One player shows them; each id has
 * a rule in landing.css (.lp-watch__player) that shows its recording when its step is picked.
 */
const WATCH: {
  id: string;
  tab: string;
  title: string;
  line: string;
  video: string;
  poster: string;
  alt: string;
}[] = [
  {
    id: "ai",
    tab: "Ask Quartermaster",
    title: "Say what the guild needs. See it before it happens.",
    line: "Type it in plain words and pick Fast or Smart. Your server marks every channel and role the draft adds, and nothing changes in Discord until you press Apply. Free servers can do this too.",
    video: "/media/garrison-ai-assistant.mp4",
    poster: "/media/garrison-ai-assistant.webp",
    alt: "On the AI assistant page, a request for a Valorant section is typed and sent with Bastion v1 Smart. The reply describes the plan, and the Your server panel beside the chat marks the new Valorant category, its three channels and the Gold+ role as New. The pointer presses Apply 5 changes, and the panel says the 5 changes were made.",
  },
  {
    id: "fix",
    tab: "Fix what needs you",
    title: "See what needs you, and fix it there.",
    line: "The Overview lists what's switched on but can't work, and why. One click to the page, one pick, and its light in the menu turns green.",
    video: "/media/garrison-fix-it.mp4",
    poster: "/media/garrison-fix-it.webp",
    alt: "The Overview says Suggestions isn't working because no channel is picked. Pick a channel opens Suggestions; the pointer picks #suggestions in a popup and saves. The warning clears, its light in the menu turns green and a toast offers Undo.",
  },
  {
    id: "saves",
    tab: "Try it, undo it",
    title: "Pick a level. See what it catches.",
    line: "Presets fill in the numbers and show which messages would go. Garrison's recommendation is one click away, and Undo is there after every save.",
    video: "/media/garrison-saves-itself.mp4",
    poster: "/media/garrison-saves-itself.webp",
    alt: "Edit opens the spam rule in a popup. Picking Strict fills in 4 messages in 8 seconds, and the examples change: 5 messages are removed, 4 stay. The rule is saved, then Undo puts back 6 messages.",
  },
];

/** Where landing links send people for help. */
const HELP: { title: string; text: string; href: string; link: string }[] = [
  {
    title: "Start with /health",
    text: "Run it in your server: Garrison checks its own permissions, role position and settings, and says what to fix. The FAQ covers the rest.",
    href: "#faq",
    link: "Read the FAQ",
  },
  {
    title: "Is it just me?",
    text: "The status page shows how fast Garrison answers right now, and its uptime over the last day.",
    href: "/status",
    link: "Open the status page",
  },
  {
    title: "Ask in the support server",
    text: "Questions, setup help and feature ideas: the Garrison Discord has the team and other server owners in it.",
    href: brand.supportUrl,
    link: "Join the support server",
  },
  {
    title: "Write to a person",
    text: `Billing, a bug, or something Garrison did that it shouldn't have: email ${LEGAL.contact} and a person answers.`,
    href: `mailto:${LEGAL.contact}`,
    link: "Email support",
  },
];

/** A real dashboard component on the dashboard's own sheet, in its section's color. */
function Shot({ label, tint, children }: { label: string; tint: Tint; children: ReactNode }) {
  return (
    <figure className="lp-shot" data-tint={tint} aria-label={`Example: ${label}`}>
      <div className="lp-shot__in">{children}</div>
    </figure>
  );
}

/** Discord's own message layout, with Garrison's embed. */
function DiscordWindow({
  channel,
  className = "",
  children,
}: {
  channel: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <figure
      className={`lp-dc ${className}`}
      aria-label={`Example: Garrison's message in #${channel}`}
    >
      <div className="lp-dc__bar" aria-hidden="true">
        <span className="lp-dc__hash">#</span>
        {channel}
      </div>
      <div className="lp-dc__msg">
        <span className="lp-dc__avatar" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="22" height="22" aria-hidden="true">
            <path
              d="M58 20V12L52 6H12L6 12V38C6 50 18 56 32 61C46 56 58 50 58 38V34H33"
              fill="none"
              stroke="currentColor"
              strokeWidth="7"
            />
          </svg>
        </span>
        <div className="lp-dc__content">
          <div className="lp-dc__author">
            Garrison <span className="lp-dc__app">App</span>
            <span className="lp-dc__time">Today at 9:04 PM</span>
          </div>
          {children}
        </div>
      </div>
    </figure>
  );
}

function Embed({
  tone,
  title,
  lines,
  field,
  foot,
}: {
  tone: "alert" | "caution" | "volt";
  title: string;
  lines: string[];
  field?: [string, string];
  foot: string;
}) {
  return (
    <div className={`lp-embed lp-embed--${tone}`}>
      <div className="lp-embed__title">{title}</div>
      {lines.map((l) => (
        <div className="lp-embed__line" key={l}>
          {l}
        </div>
      ))}
      {field ? (
        <div className="lp-embed__field">
          <span>{field[0]}</span>
          {field[1]}
        </div>
      ) : null}
      <div className="lp-embed__foot">{foot}</div>
    </div>
  );
}

function Feature({
  id,
  icon,
  tint,
  title,
  children,
  visual,
  wide = false,
}: {
  id: string;
  icon: NavIconName;
  tint: Tint;
  title: string;
  children: ReactNode;
  visual: ReactNode;
  /** A row of its own, copy beside the picture. */
  wide?: boolean;
}) {
  return (
    <article className={`lp-feature${wide ? " lp-feature--wide" : ""}`} id={id} data-tint={tint}>
      <div className="lp-feature__copy">
        <span className="lp-gem">
          <NavIcon name={icon} />
        </span>
        <h3>{title}</h3>
        {children}
      </div>
      <div className="lp-feature__visual">{visual}</div>
    </article>
  );
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const signedIn = Boolean((await cookies()).get(SESSION_COOKIE));
  // On garrisonbot.com the dashboard lives at dash.garrisonbot.com; locally it's this host.
  const appUrl = process.env.APP_URL;
  const app = siteUrl(appUrl) && appUrl ? appUrl : "";
  const dashboard = `${app}/servers`;
  const ideaHref = (prompt: string) => `${app}/build?idea=${encodeURIComponent(prompt)}`;
  const clientId = process.env.DISCORD_CLIENT_ID;
  const raw = (await searchParams).ref;
  // Marketing links (?ref=tiktok): count the visit, and carry the ref through Add to Discord.
  const ref = cleanRef(Array.isArray(raw) ? raw[0] : raw);
  const invite = clientId && /^\d+$/.test(clientId) ? (ref ? `/add?ref=${ref}` : "/add") : null;
  const [metrics, proof, theme] = await Promise.all([
    publicMetrics(),
    publicProof(),
    currentTheme(),
    ref
      ? getDb()
          .then((db) => recordReferral(db, ref, "visit"))
          .catch(() => null)
      : null,
  ]);
  const openLabel = signedIn ? "Open your dashboard" : "Open the dashboard";
  const faq = [...FAQ, { q: "What does it cost?", a: COST_ANSWER }];

  const upgrade = (tier: "pro" | "agency", label: string) => (
    <div className="lp-upgrade">
      <Link
        className={`g-btn ${tier === "pro" ? "g-btn--primary" : "g-btn--secondary"}`}
        href={`${dashboard}?upgrade=${tier}`}
      >
        {label}
      </Link>
      <span className="g-help">Sign in, pick the server, then Checkout.</span>
    </div>
  );
  const actions = (
    <div className="lp-actions">
      {invite ? (
        <a className="g-btn g-btn--primary" href={invite} rel="nofollow">
          Add to Discord
        </a>
      ) : null}
      <Link className="g-btn g-btn--secondary" href={dashboard}>
        {openLabel}
      </Link>
    </div>
  );

  return (
    <div className="lp">
      <header className="lp-nav">
        <div className="lp-nav__inner">
          <Link href="/" className="lp-nav__brand" aria-label="Garrison home">
            <Logo />
          </Link>
          <nav className="lp-nav__links" aria-label="Site">
            <a href="#features">Features</a>
            <a href="#ideas">Ideas</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <a href="#help">Help</a>
          </nav>
          <span className="lp-nav__spacer" />
          <ThemeToggle back="/" theme={theme} />
          <Link className="lp-nav__signin" href={dashboard}>
            {signedIn ? "Dashboard" : "Sign in"}
          </Link>
          {invite ? (
            <a className="g-btn g-btn--primary" href={invite} rel="nofollow">
              Add to Discord
            </a>
          ) : null}
        </div>
      </header>

      <main>
        <section className="lp-hero" aria-labelledby="lp-title">
          <div className="lp-hero__copy">
            {metrics?.latency ? (
              <a className="lp-live" href="/status">
                <span className="lp-live__dot" aria-hidden="true" />
                Commands answered in <strong>{metrics.latency.p95Ms} ms</strong>
                <span className="lp-live__sep">p95, last 24 h</span>
                {metrics.uptimePct !== null ? (
                  <span className="lp-live__sep">{metrics.uptimePct.toFixed(2)}% uptime</span>
                ) : null}
              </a>
            ) : null}
            <h1 id="lp-title">
              The AI <span className="lp-nowrap">all-in-one</span> bot for gaming communities.
            </h1>
            <p className="lp-lede">
              Built for guilds, clans, LFG hubs and raid teams. Describe the server and
              Quartermaster drafts channels and roles you can apply or undo. Rally fills squads, Ops
              runs raid rosters, and moderation, anti-raid and logs stay free.
            </p>
            <BuildBox action={`${app}/build`} signedIn={signedIn} />
            <div className="lp-actions lp-hero__actions">
              {invite ? (
                <a className="g-btn g-btn--primary" href={invite} rel="nofollow">
                  Add to Discord
                </a>
              ) : null}
              <Link
                className={`g-btn ${invite ? "g-btn--secondary" : "g-btn--primary"}`}
                href={dashboard}
              >
                Open dashboard
              </Link>
            </div>
            <p className="lp-assure">
              Safety tools stay free · AI builder on Free · Never asks for Administrator
            </p>
          </div>

          <HeroApp />
        </section>

        <section className="lp-section lp-watch" id="watch" aria-labelledby="lp-watch">
          <div className="lp-section__head">
            <h2 className="lp-h2" id="lp-watch">
              Watch it work
            </h2>
            <p>The dashboard's own screens and steps, up close, on a test server.</p>
          </div>
          {/* One player: pick a step, its recording shows. Radios underneath, so it works before
              scripts load; a hidden recording isn't on screen, so it neither loads nor plays. */}
          <div className="lp-watch__player">
            <fieldset className="lp-watch__steps">
              <legend className="lp-watch__legend">Pick a recording</legend>
              {WATCH.map((w, i) => (
                <label className="lp-watch__step" key={w.id}>
                  <input
                    className="lp-watch__pick"
                    type="radio"
                    name="watch"
                    value={w.id}
                    defaultChecked={i === 0}
                  />
                  <span className="lp-watch__tab">{w.tab}</span>
                  <span className="lp-watch__more">
                    <span className="lp-watch__title">{w.title}</span>
                    <span className="lp-watch__line">{w.line}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="lp-watch__win">
              {WATCH.map((w) => (
                <div className="lp-watch__clip" data-clip={w.id} key={w.id}>
                  <DemoClip
                    src={w.video}
                    poster={w.poster}
                    width={1920}
                    height={1080}
                    label={w.title}
                    description={w.alt}
                  />
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section" id="features" aria-labelledby="lp-features">
          <div className="lp-section__head">
            <h2 className="lp-h2" id="lp-features">
              Replace <span className="lp-nowrap">3–4</span> bots with one
            </h2>
            <p>
              Gaming servers often stitch together a moderation and leveling bot, a raid or LFG bot,
              and a ticket bot. Garrison puts {MODULE_COUNT} modules on one dashboard: Quartermaster
              to build the server, Rally and Ops for groups and raids, Barracks for game accounts,
              and the safety tools generic bots still paywall or skip.
            </p>
          </div>

          <div className="lp-features">
            <Feature
              id="quartermaster"
              icon="ai"
              tint="steel"
              wide
              title="Quartermaster builds the server. You approve it."
              visual={
                <DemoClip
                  src="/media/garrison-ai-assistant.mp4"
                  poster="/media/garrison-ai-assistant.webp"
                  width={1920}
                  height={1080}
                  label="Quartermaster plans a Valorant section"
                  description="On the AI assistant page, a request for a Valorant section is typed and sent with Bastion v1 Smart. The reply describes the plan, and the Your server panel beside the chat marks the new Valorant category, its three channels and the Gold+ role as New. The pointer presses Apply 5 changes, and the panel says the 5 changes were made."
                />
              }
            >
              <p>
                Describe the guild, clan or raid team in plain words. Quartermaster drafts channels,
                roles and features, shows the plan on your server, and applies only what you
                approve. Free servers can plan and build too, on Fast, and any build can be undone.
              </p>
            </Feature>

            <Feature
              id="groups"
              icon="groups"
              tint="volt"
              title="Rally fills the squad. Ops runs the raid."
              visual={
                <Shot label="a group looking for players" tint="volt">
                  <div className="lp-stack">
                    <article className="g-card raid" aria-label="Example group">
                      <div className="raid__head">
                        <div className="raid__what">
                          <h3 className="raid__title">Mythic+ 12, Ara-Kara</h3>
                          <p className="raid__facts">
                            Starts in 38 min · #looking-for-group · host Taz
                          </p>
                          <p className="raid__note">io 2500+</p>
                        </div>
                        <span className="g-badge g-badge--accent">1 left</span>
                      </div>
                      <ul className="seat-lines">
                        <SeatLine
                          name="Tank"
                          count={1}
                          taken={1}
                          people={[{ id: "1", name: "Taz", you: false }]}
                        />
                        <SeatLine
                          name="Healer"
                          count={1}
                          taken={1}
                          people={[{ id: "2", name: "ostara", you: false }]}
                        />
                        <SeatLine
                          name="DPS"
                          count={3}
                          taken={2}
                          people={[
                            { id: "3", name: "kestrel", you: false },
                            { id: "4", name: "ravn", you: false },
                          ]}
                        />
                      </ul>
                      <div className="raid__foot">
                        <span className="act-row">
                          <span className="g-input g-input--sm lp-fake-select">DPS</span>
                          <span className="g-btn g-btn--secondary g-btn--sm">Join</span>
                        </span>
                      </div>
                    </article>
                  </div>
                </Shot>
              }
            >
              <p>
                Rally posts LFG cards with role slots. When the squad fills, Garrison opens a voice
                channel only they can join. Ops runs raid signups and rosters with caps, a bench
                that promotes itself, and reminders that ping only the roster.
              </p>
            </Feature>

            <Feature
              id="accounts"
              icon="accounts"
              tint="orchid"
              title="Barracks links the accounts that matter"
              visual={
                <DiscordWindow channel="roster">
                  <Embed
                    tone="volt"
                    title="Game accounts"
                    lines={[
                      "kestrel · World of Warcraft · Verified",
                      "ostara · Steam · Verified",
                      "ravn · Old School RuneScape · Claimed",
                    ]}
                    foot="Barracks · /link"
                  />
                </DiscordWindow>
              }
            >
              <p>
                Members link Steam, Xbox, Battle.net, WoW and more. WoW characters are proven
                through Battle.net. RuneScape names are found on the hiscores and show as claimed,
                because RuneScape can't prove whose they are.
              </p>
            </Feature>

            <Feature
              id="moderation"
              icon="moderation"
              tint="cobalt"
              title="Safety stays free, including anti-raid and anti-nuke"
              visual={
                <Shot label="the Moderation page" tint="cobalt">
                  <div className="lp-stack">
                    <div className="g-card">
                      <div className="card-head">
                        <h3 className="card-title">Escalation ladder</h3>
                        <span className="g-btn g-btn--secondary g-btn--sm">Edit</span>
                      </div>
                      <SettingRows>
                        <SettingRow name="1 or 2 warnings" value="Recorded" off />
                        <SettingRow name="3 warnings in 24 hours" value="Timeout, 1 hour" />
                        <SettingRow name="5 warnings in 7 days" value="Ban" />
                      </SettingRows>
                    </div>
                  </div>
                </Shot>
              }
            >
              <p>
                Moderation, verification, anti-raid lockdowns, owner-only anti-nuke and logs stay
                free. Cases are numbered, every action can be undone, and automod removes scam links
                before anyone has to.
              </p>
            </Feature>

            <Feature
              id="workflows"
              icon="workflows"
              tint="steel"
              title="Draw Welcome, Verification and Workflows once"
              visual={
                <Shot label="a workflow for missed raids" tint="steel">
                  <div className="lp-flow flow-map">
                    <Card
                      kind="start"
                      icon="raid"
                      words={{ title: "Misses a raid", line: "Signed up, didn't show" }}
                    />
                    <Line />
                    <Card
                      kind="if"
                      icon="clock"
                      words={{ title: "Missed raids", line: "Missed 2 or more in 30 days" }}
                    />
                    <Branch />
                    <Card
                      kind="step"
                      icon="hash"
                      words={{ title: "Post", chip: "#officers", line: "{user} missed {what}." }}
                    />
                  </div>
                </Shot>
              }
            >
              <p>
                Welcome, Verification and Workflows are drawn on the same canvas: pick what starts
                it, what has to be true, and what Garrison does. A missed raid can post to officers
                without a second bot watching the roster.
              </p>
            </Feature>

            <Feature
              id="from-discord"
              icon="ai"
              tint="steel"
              title="Run raids and LFG from Discord too"
              visual={
                <figure
                  className="lp-dc lp-slash"
                  aria-label="Example: Garrison's commands in Discord"
                >
                  <div className="lp-dc__bar" aria-hidden="true">
                    <span className="lp-dc__hash">#</span>
                    staff-room
                  </div>
                  <div className="lp-slash__picker">
                    <div className="lp-slash__head">Garrison</div>
                    <ul className="lp-slash__list">
                      {DEMO_COMMANDS.map(([name, what], i) => (
                        <li
                          key={name}
                          className={i === 0 ? "lp-slash__row is-on" : "lp-slash__row"}
                        >
                          <span className="lp-slash__name">/{name}</span>
                          <span className="lp-slash__what">{what}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div className="lp-slash__input" aria-hidden="true">
                    <span className="lp-slash__typed">/</span>
                    <span className="lp-slash__caret" />
                  </div>
                </figure>
              }
            >
              <p>
                Lock the server, warn a member, post a group or schedule a raid with a slash
                command. Discord's own permissions decide who sees each one, Garrison checks them
                again before acting, and /health says what to fix when something's off.
              </p>
            </Feature>
          </div>

          <div className="lp-catalog" id="modules">
            <div className="lp-catalog__head">
              <h3>All {MODULE_COUNT} modules</h3>
              <p>Every one works on the Free plan, with the standard look and limits.</p>
            </div>
            <div className="lp-catalog__groups">
              {CATALOG.map((g) => (
                <section
                  key={g.group}
                  className="lp-catalog__group"
                  data-tint={g.tint}
                  aria-labelledby={`lp-cat-${g.group.toLowerCase().replace(" ", "-")}`}
                >
                  <h4
                    className="lp-catalog__name"
                    id={`lp-cat-${g.group.toLowerCase().replace(" ", "-")}`}
                  >
                    {g.group}
                  </h4>
                  <ul className="lp-catalog__list">
                    {g.items.map(([icon, name, what]) => (
                      <li key={name}>
                        <NavIcon name={icon} />
                        <strong>{name}</strong>
                        <span>{what}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section lp-wall" id="ideas" aria-labelledby="lp-ideas">
          <div className="lp-section__head">
            <h2 className="lp-h2" id="lp-ideas">
              Start from a gaming server idea
            </h2>
            <p>
              Pick a guild, clan, LFG hub or raid team. Quartermaster plans the channels and roles,
              shows your server with the changes, and builds only what you approve.
            </p>
          </div>
          {/* Two copies side by side, so the scroll loops without a seam; the second is hidden from
              screen readers and the keyboard. It pauses under the pointer and for focus, and
              stands still as a wrapped grid with reduced motion. */}
          <div className="lp-wall__view">
            <div className="lp-wall__track">
              {[0, 1].map((copy) => (
                <ul className="lp-wall__row" key={copy} aria-hidden={copy === 1 ? true : undefined}>
                  {BUILD_IDEAS.map((idea) => (
                    <li key={idea.name}>
                      <a
                        className="lp-wall__card"
                        href={ideaHref(idea.prompt)}
                        tabIndex={copy === 1 ? -1 : undefined}
                      >
                        <span className="lp-wall__name">{idea.name}</span>
                        <span className="lp-wall__prompt">{idea.prompt}</span>
                        <span className="lp-wall__tree">
                          {idea.channels.map((c) => (
                            <span key={c} className="lp-wall__chan">
                              {/^[a-z0-9-]+$/.test(c) ? (
                                <span className="lp-wall__hash" aria-hidden="true">
                                  #
                                </span>
                              ) : (
                                <svg
                                  className="lp-wall__hash"
                                  viewBox="0 0 16 16"
                                  width="13"
                                  height="13"
                                  aria-hidden="true"
                                >
                                  <path d="M2 6h3l4-3v10l-4-3H2z" fill="currentColor" />
                                  <path
                                    d="M11.5 5.5a3.5 3.5 0 0 1 0 5"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.5"
                                    strokeLinecap="round"
                                  />
                                </svg>
                              )}
                              {c}
                            </span>
                          ))}
                        </span>
                        <span className="lp-wall__go">
                          Build this
                          <span aria-hidden="true"> →</span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          </div>
        </section>

        {proof ? (
          <section className="lp-section lp-proof" id="proof" aria-labelledby="lp-proof">
            <div className="lp-section__head">
              <h2 className="lp-h2" id="lp-proof">
                Garrison in the wild
              </h2>
              <p>Real counts from servers Garrison is in. Nothing here is estimated.</p>
            </div>
            <dl className="lp-proof__counts">
              {proof.servers !== null ? (
                <div>
                  <dt>Servers</dt>
                  <dd>{proof.servers.toLocaleString("en-US")}</dd>
                </div>
              ) : null}
              {proof.members !== null ? (
                <div>
                  <dt>Members</dt>
                  <dd>{proof.members.toLocaleString("en-US")}</dd>
                </div>
              ) : null}
            </dl>
            {proof.voteUrl ? (
              <p className="lp-proof__vote">
                <a className="g-btn g-btn--secondary" href={proof.voteUrl} rel="nofollow">
                  Vote for Garrison on Top.gg
                </a>
              </p>
            ) : null}
          </section>
        ) : null}

        <section className="lp-section lp-trust" id="security" aria-labelledby="lp-security">
          <div className="lp-trust__copy">
            <h2 className="lp-h2" id="lp-security">
              Built so one bad login can't wreck your server
            </h2>
            <p>
              Garrison is careful by default. The checks are written down, so you can see exactly
              what it will and won't do.
            </p>
            <DiscordWindow channel="mod-log" className="lp-trust__dc">
              <Embed
                tone="alert"
                title="Server locked"
                lines={[
                  "Posting is off in 23 channels.",
                  "Invites are paused.",
                  "Lifts in 15 minutes, or run /lockdown end.",
                ]}
                field={["Reason", "Raid in progress"]}
                foot="Security · lockdown 3f2a9c"
              />
            </DiscordWindow>
          </div>
          <ul className="lp-trust__list">
            {SECURITY.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </section>

        <section className="lp-section lp-price" id="pricing" aria-labelledby="lp-pricing">
          <div className="lp-price__head">
            <h2 className="lp-h2" id="lp-pricing">
              Pricing
            </h2>
            <p>
              Everything a gaming server needs to stay safe is free. Pay for the look, the limits
              and the history.
            </p>
          </div>
          <PlanCards
            live
            actions={{
              free: invite ? (
                <a className="g-btn g-btn--secondary" href={invite} rel="nofollow">
                  Add to Discord, free
                </a>
              ) : null,
              pro: upgrade("pro", "Upgrade a server"),
              agency: upgrade("agency", "Get Agency"),
            }}
          />
          <details className="lp-compare">
            <summary>Compare all {Object.keys(FEATURES).length} features</summary>
            <div className="table-wrap">
              <table className="g-table g-table--fit limits-table">
                <thead>
                  <tr>
                    <th scope="col">Feature</th>
                    <th scope="col">Free</th>
                    <th scope="col">Pro and Agency</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.values(FEATURES).map((f) => (
                    <tr key={f.about}>
                      <td>{f.about}</td>
                      <td>{limit(f.free)}</td>
                      <td className={f.pro !== f.free ? "limits-table__up" : undefined}>
                        {limit(f.pro)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
          <div className="lp-price__packs">
            <p>
              <strong>Need more AI?</strong> Supply packs for any server, Free included. They're
              used after the month's supplies and last a year.
            </p>
            <ul className="lp-packs" aria-label="Supply packs">
              {(Object.keys(SUPPLY_PACKS) as SupplyPack[]).map((key) => {
                const pack = SUPPLY_PACKS[key];
                const popular = "popular" in pack && pack.popular;
                return (
                  <li key={key} className={`lp-pack${popular ? " lp-pack--popular" : ""}`}>
                    <strong>
                      {pack.name}
                      {popular ? " · Most Popular" : ""}
                    </strong>
                    <span>
                      {pack.supplies.toLocaleString("en-US")} supplies · {formatPrice(pack.price)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="lp-price__foot">
            Prices in US dollars, before tax. Plans belong to servers, so moderators share them.
            Going back to Free never deletes anything: extras pause until you upgrade again.
          </p>
        </section>

        <section className="lp-section lp-faq" id="faq" aria-labelledby="lp-faq">
          <h2 className="lp-h2" id="lp-faq">
            Questions owners ask
          </h2>
          <div className="lp-faq__list">
            {faq.map((f) => (
              <details key={f.q}>
                <summary>{f.q}</summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="lp-section lp-help" id="help" aria-labelledby="lp-help">
          <h2 className="lp-h2" id="lp-help">
            Need a hand?
          </h2>
          <ul className="lp-help__list">
            {HELP.map((h) => (
              <li key={h.title} className="lp-help__card">
                <h3>{h.title}</h3>
                <p>{h.text}</p>
                <a href={h.href}>{h.link}</a>
              </li>
            ))}
          </ul>
        </section>

        <section className="lp-cta" aria-labelledby="lp-cta">
          <div className="lp-cta__copy">
            <h2 className="lp-h2" id="lp-cta">
              Add Garrison to your guild, clan or raid team
            </h2>
            <p>
              Free to start, on as many servers as you like. It asks only for the permissions it
              uses, and every change it makes can be undone.
            </p>
            {actions}
          </div>
        </section>
      </main>

      <footer className="lp-foot">
        <div className="lp-foot__inner">
          <div className="lp-foot__brand">
            <Logo />
            <p>{brand.tagline}</p>
          </div>
          <nav aria-label="Footer">
            <a href="#features">Features</a>
            <a href="#security">Security</a>
            <a href="#pricing">Pricing</a>
            <a href="#help">Help</a>
            <a href={brand.supportUrl}>Support server</a>
            <a href="/status">Status</a>
            <Link href={dashboard}>Dashboard</Link>
            <a href="/terms">Terms</a>
            <a href="/privacy">Privacy</a>
            <a href="/refunds">Refunds</a>
          </nav>
        </div>
      </footer>
    </div>
  );
}
