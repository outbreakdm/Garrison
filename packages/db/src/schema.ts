import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { AccessGrant, AccessGroup } from "./access";
import type { AlertFeed } from "./alerts";
import type { ApplicationForm } from "./applications";
import type { ServerBackup } from "./backups";
import type { CustomCard } from "./cards";
import type { Currency, EarnRules, ShopItem } from "./economy";
import type { BonusRole } from "./giveaways";
import type { InviteLabel } from "./invite-labels";
import type { SavedMessage } from "./messages";
import type { GuildPlan } from "./plans";
import type { QmWrite } from "./qm-writes";
import type { LineupGroups } from "./raids";
import type { RallyTemplate, RallyWording } from "./rally";
import type { RankBoost } from "./rank-boosts";
import type { RankCardStyle } from "./rank-cards";
import type { Responder } from "./responders";
import type { RoleMenu } from "./role-menus";
import type { StatCounter } from "./server-stats";
import type { StatRole } from "./stat-roles";
import type { TicketPanel } from "./tickets";
import type { ClearRule, Sticky } from "./utilities";
import type { VerifyAnswer, VerifyQuestion } from "./verify-questions";
import type { Workflow } from "./workflows";

/**
 * Every table enables row-level security with no policies. The bot and the
 * dashboard's server code connect as a privileged role, so Supabase's public
 * REST API (anon/authenticated keys) can read nothing until we add policies.
 */

/** One row per Discord server Garrison has joined. IDs are Discord snowflakes. */
export const guilds = pgTable("guilds", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** Last case number handed out. Incremented atomically when a case is created. */
  caseCounter: integer("case_counter").notNull().default(0),
  joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  leftAt: timestamp("left_at", { withTimezone: true }),
}).enableRLS();

/** Watch (moderation) settings, one row per guild. */
export const watchSettings = pgTable("watch_settings", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  /** Channel that receives a log embed for every case. Null means no log. */
  logChannelId: text("log_channel_id"),
  /** DM members when they are warned, timed out, kicked or banned. */
  dmMembers: boolean("dm_members").notNull().default(true),
  /** Shown in moderation DMs under "How to appeal". */
  appealText: text("appeal_text"),
  /** Members with a case here can appeal on the dashboard's public appeal page. */
  appealsEnabled: boolean("appeals_enabled").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export const caseAction = pgEnum("case_action", ["warn", "timeout", "kick", "ban", "purge"]);
export const caseSource = pgEnum("case_source", ["manual", "escalation", "automod"]);
export const escalationAction = pgEnum("escalation_action", ["timeout", "kick", "ban"]);

/** A moderation case. Case numbers are per guild and never reused. */
export const modCases = pgTable(
  "mod_cases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    caseNumber: integer("case_number").notNull(),
    action: caseAction("action").notNull(),
    source: caseSource("source").notNull().default("manual"),
    /** Member the action targets. Null for channel-wide actions such as purge. */
    targetId: text("target_id"),
    targetTag: text("target_tag"),
    moderatorId: text("moderator_id").notNull(),
    moderatorTag: text("moderator_tag").notNull(),
    reason: text("reason"),
    durationSeconds: integer("duration_seconds"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** Action-specific details, e.g. { channelId, deleted } for purge. */
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    /** Set when a case is undone. Revoked warnings stop counting toward escalation. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    revokedById: text("revoked_by_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mod_cases_guild_case_number").on(t.guildId, t.caseNumber),
    index("mod_cases_guild_target_created").on(t.guildId, t.targetId, t.createdAt),
  ],
).enableRLS();

/**
 * Escalation rules: when a member collects `warnCount` active warnings within
 * `windowMinutes`, Garrison applies `action` automatically.
 */
export const escalationRules = pgTable(
  "escalation_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    warnCount: integer("warn_count").notNull(),
    windowMinutes: integer("window_minutes").notNull(),
    action: escalationAction("action").notNull(),
    /** Required for timeout; ignored for kick and ban. */
    durationSeconds: integer("duration_seconds"),
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("escalation_rules_guild_count").on(t.guildId, t.warnCount),
    index("escalation_rules_guild").on(t.guildId).where(sql`${t.enabled}`),
    check("escalation_warn_count", sql`${t.warnCount} BETWEEN 1 AND 50`),
    check("escalation_window", sql`${t.windowMinutes} BETWEEN 1 AND 525600`),
    // Discord caps a timeout at 28 days.
    check(
      "escalation_duration",
      sql`${t.durationSeconds} IS NULL OR ${t.durationSeconds} BETWEEN 1 AND 2419200`,
    ),
    check(
      "escalation_timeout_needs_duration",
      sql`${t.action} <> 'timeout' OR ${t.durationSeconds} IS NOT NULL`,
    ),
  ],
).enableRLS();

export type Guild = typeof guilds.$inferSelect;
export type WatchSettings = typeof watchSettings.$inferSelect;
export type ModCase = typeof modCases.$inferSelect;
export type NewModCase = Omit<typeof modCases.$inferInsert, "id" | "caseNumber" | "createdAt">;
export type EscalationRule = typeof escalationRules.$inferSelect;
export type CaseAction = (typeof caseAction.enumValues)[number];
export type EscalationAction = (typeof escalationAction.enumValues)[number];

// ---------------------------------------------------------------------------
// Gatehouse (security)
// ---------------------------------------------------------------------------

export const raidResponse = pgEnum("raid_response", ["alert", "lockdown"]);
export const lockdownSource = pgEnum("lockdown_source", ["manual", "anti_raid"]);

/** Gatehouse settings, one row per guild. */
export const gatehouseSettings = pgTable(
  "gatehouse_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    /** Channel for raid alerts, lockdown notices and new-account flags. Null falls back to the Watch log channel. */
    alertChannelId: text("alert_channel_id"),
    antiRaidEnabled: boolean("anti_raid_enabled").notNull().default(true),
    /** A raid is `raidJoinCount` joins within `raidWindowSeconds`. */
    raidJoinCount: integer("raid_join_count").notNull().default(10),
    raidWindowSeconds: integer("raid_window_seconds").notNull().default(30),
    raidResponse: raidResponse("raid_response").notNull().default("lockdown"),
    /** Anti-raid lockdowns lift on their own after this long. */
    autoUnlockMinutes: integer("auto_unlock_minutes").notNull().default(15),
    /** Flag joining accounts younger than this many days. 0 turns flags off. */
    flagAccountAgeDays: integer("flag_account_age_days").notNull().default(7),
    /** Roles that keep talking during a lockdown. */
    staffRoleIds: text("staff_role_ids").array().notNull().default(sql`'{}'::text[]`),
    /** Role the verification button gives. Null means verification is off. */
    verifyRoleId: text("verify_role_id"),
    verifyMinAccountAgeDays: integer("verify_min_account_age_days").notNull().default(0),
    /** Verify on the website (sign in with Discord, captcha when configured) instead of in Discord. */
    verifyWeb: boolean("verify_web").notNull().default(false),
    /** Questions a member answers before getting the role (docs/COMMUNITY_REQUESTS.md). */
    verifyQuestions: jsonb("verify_questions")
      .$type<VerifyQuestion[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /** Markdown at the top of the questions form. */
    verifyIntro: text("verify_intro"),
    /** Staff approve each member from the answers card; off: answering is enough. */
    verifyReview: boolean("verify_review").notNull().default(false),
    /** The staff channel answers go to. */
    verifyAnswersChannelId: text("verify_answers_channel_id"),
    /** Pro: take a server backup every week. */
    backupWeekly: boolean("backup_weekly").notNull().default(false),
    /** Anti-nuke: stop one actor deleting channels/roles or mass-banning. Owner-only to change. */
    antiNukeEnabled: boolean("anti_nuke_enabled").notNull().default(true),
    /** Users and bots anti-nuke never acts on. The owner is always trusted. Owner-only to change. */
    antiNukeTrustedIds: text("anti_nuke_trusted_ids").array().notNull().default(sql`'{}'::text[]`),
    /** Channel or role deletions by one actor within the window that count as a nuke. */
    nukeDeleteThreshold: integer("nuke_delete_threshold").notNull().default(3),
    /** Bans plus kicks by one actor within the window that count as a nuke. */
    nukeBanThreshold: integer("nuke_ban_threshold").notNull().default(5),
    nukeWindowSeconds: integer("nuke_window_seconds").notNull().default(60),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("gatehouse_verify_age", sql`${t.verifyMinAccountAgeDays} BETWEEN 0 AND 365`),
    check("gatehouse_staff_roles", sql`cardinality(${t.staffRoleIds}) <= 10`),
    check(
      "gatehouse_verify_questions",
      sql`jsonb_typeof(${t.verifyQuestions}) = 'array' AND jsonb_array_length(${t.verifyQuestions}) <= 5`,
    ),
  ],
).enableRLS();

/** One permission overwrite as it was before a lockdown. `before: null` means there was none. */
export interface LockdownSnapshotEntry {
  channelId: string;
  targetId: string;
  /** 0 = role, 1 = member (Discord's overwrite types). */
  type: 0 | 1;
  before: { allow: string; deny: string } | null;
}

/** A lockdown, with the exact overwrites needed to restore every channel. */
export const lockdowns = pgTable(
  "lockdowns",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    source: lockdownSource("source").notNull(),
    reason: text("reason"),
    startedById: text("started_by_id").notNull(),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    /** When it lifts on its own. Null means it waits for /lockdown end. */
    endsAt: timestamp("ends_at", { withTimezone: true }),
    invitesPaused: boolean("invites_paused").notNull().default(false),
    snapshot: jsonb("snapshot").$type<LockdownSnapshotEntry[]>().notNull().default([]),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    endedById: text("ended_by_id"),
  },
  (t) => [
    uniqueIndex("lockdowns_one_active_per_guild").on(t.guildId).where(sql`${t.endedAt} is null`),
    index("lockdowns_active_ends_at").on(t.endsAt).where(sql`${t.endedAt} is null`),
  ],
).enableRLS();

export type GatehouseSettings = typeof gatehouseSettings.$inferSelect;
export type Lockdown = typeof lockdowns.$inferSelect;
export type RaidResponse = (typeof raidResponse.enumValues)[number];

/**
 * A member anti-nuke stripped of roles (or a bot it kicked). `removedRoleIds`
 * lets the owner put the roles back if it was a false alarm.
 */
export const quarantines = pgTable(
  "quarantines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    userTag: text("user_tag").notNull(),
    reason: text("reason").notNull(),
    removedRoleIds: text("removed_role_ids").array().notNull().default(sql`'{}'::text[]`),
    /** True when the actor was a bot and was kicked instead. */
    kicked: boolean("kicked").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    restoredAt: timestamp("restored_at", { withTimezone: true }),
    restoredById: text("restored_by_id"),
  },
  (t) => [index("quarantines_guild_user").on(t.guildId, t.userId)],
).enableRLS();

export type Quarantine = typeof quarantines.$inferSelect;

// ---------------------------------------------------------------------------
// Rally (LFG)
// ---------------------------------------------------------------------------

export const lfgStatus = pgEnum("lfg_status", ["open", "full", "closed", "expired"]);

/** A slot group on an LFG post, e.g. { name: "Tank", count: 1 }. Unnamed groups use "". */
export interface LfgSlotGroup {
  name: string;
  count: number;
}

export const lfgPosts = pgTable(
  "lfg_posts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    /** The card message. Set right after posting it. */
    messageId: text("message_id"),
    hostId: text("host_id").notNull(),
    title: text("title").notNull(),
    note: text("note"),
    slots: jsonb("slots").$type<LfgSlotGroup[]>().notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    status: lfgStatus("status").notNull().default("open"),
    /** Voice channel Garrison created for the full squad. Garrison deletes only channels recorded here. */
    /** Post again a week later (same local time) once this one has run. */
    repeatWeekly: boolean("repeat_weekly").notNull().default(false),
    /** When next week's post was made, or the repeat was stopped. */
    repeatedAt: timestamp("repeated_at", { withTimezone: true }),
    voiceChannelId: text("voice_channel_id"),
    /** The Rally template it was posted from, if any. */
    templateId: text("template_id"),
    /** The wording at posting time, so editing a template never rewrites live cards. Null: defaults. */
    wording: jsonb("wording").$type<RallyWording & { voice: boolean }>(),
    /** When Garrison notified the template's role about this post (Pro). */
    notifiedAt: timestamp("notified_at", { withTimezone: true }),
    /** The host locked it: nobody new can join until it's unlocked. */
    locked: boolean("locked").notNull().default(false),
    /** When the host last pinged the group (one ping every 10 minutes). */
    pingedAt: timestamp("pinged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
  },
  (t) => [
    index("lfg_posts_guild_status").on(t.guildId, t.status),
    // One open group per host per server keeps /lfg from being a spam vector.
    uniqueIndex("lfg_posts_one_open_per_host")
      .on(t.guildId, t.hostId)
      .where(sql`${t.status} in ('open', 'full')`),
  ],
).enableRLS();

/** Who joined which post. Leaving sets `leftAt` instead of deleting, so the bot needs no DELETE. */
export const lfgMembers = pgTable(
  "lfg_members",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => lfgPosts.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    slotName: text("slot_name").notNull(),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
    /** Showed up (seen in voice). Null: not tracked or not decided yet. */
    attended: boolean("attended"),
  },
  (t) => [primaryKey({ columns: [t.postId, t.userId] })],
).enableRLS();

export type LfgPost = typeof lfgPosts.$inferSelect;
export type LfgMember = typeof lfgMembers.$inferSelect;
export type LfgStatus = (typeof lfgStatus.enumValues)[number];

// ---------------------------------------------------------------------------
// Ops (events and raids)
// ---------------------------------------------------------------------------

export const opsStatus = pgEnum("ops_status", ["scheduled", "cancelled", "done"]);

export const opsSettings = pgTable("ops_settings", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  /** IANA time zone used when /raid create gets a date without one. */
  timezone: text("timezone").notNull().default("UTC"),
  /** The language Garrison speaks to members in (i18n.ts): en, es, pt, de or fr. */
  language: text("language").notNull().default("en"),
  /** The secret in the calendar feed's link (ICS). Null: no feed. Reset to cut off old links. */
  calendarToken: text("calendar_token"),
  /** Pro: mark who showed up to raids and groups by whether they were in voice. */
  trackAttendance: boolean("track_attendance").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export const opsEvents = pgTable(
  "ops_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Weekly repeats share a series ID. */
    seriesId: uuid("series_id").notNull().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id"),
    hostId: text("host_id").notNull(),
    title: text("title").notNull(),
    note: text("note"),
    slots: jsonb("slots").$type<LfgSlotGroup[]>().notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    timezone: text("timezone").notNull(),
    repeatWeekly: boolean("repeat_weekly").notNull().default(false),
    status: opsStatus("status").notNull().default("scheduled"),
    /**
     * "simple": first come, first served by role, a full role benches you. "organized": members
     * answer Coming, Tentative, Late or Can't with a character, and officers pick the lineup.
     */
    style: text("style").notNull().default("simple"),
    /** The roster team it's for: its members show as "No reply yet" until they answer. */
    teamId: uuid("team_id").references(() => rosterTeams.id, { onDelete: "set null" }),
    /** Organized raids: how many groups, and how big (raids.ts LineupGroups). Null: not set yet. */
    groups: jsonb("groups").$type<LineupGroups>(),
    /** When officers posted the lineup: the card shows the groups from then on. */
    lineupPostedAt: timestamp("lineup_posted_at", { withTimezone: true }),
    reminded24hAt: timestamp("reminded_24h_at", { withTimezone: true }),
    reminded30mAt: timestamp("reminded_30m_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ops_events_guild_starts").on(t.guildId, t.startsAt),
    index("ops_events_scheduled_starts").on(t.startsAt).where(sql`${t.status} = 'scheduled'`),
    // A series has at most one scheduled occurrence, so a repeat is created once.
    uniqueIndex("ops_events_one_scheduled_per_series")
      .on(t.seriesId)
      .where(sql`${t.status} = 'scheduled'`),
    check("ops_events_style", sql`${t.style} IN ('simple', 'organized')`),
  ],
).enableRLS();

/** A signup. `role` is the role they want; `bench` is true while they wait for a spot. Withdrawing sets `leftAt`. */
export const opsSignups = pgTable(
  "ops_signups",
  {
    eventId: uuid("event_id")
      .notNull()
      .references(() => opsEvents.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    role: text("role").notNull(),
    spec: text("spec"),
    bench: boolean("bench").notNull().default(false),
    /**
     * Organized raids: coming, tentative, late or cant. A "cant" answer is kept on the bench, so
     * reminders and attendance (which count only those not benched) leave it out.
     */
    availability: text("availability"),
    /** Organized raids: the roster character they're bringing. */
    characterId: uuid("character_id").references(() => rosterCharacters.id, {
      onDelete: "set null",
    }),
    /** Organized raids: the group officers put them in (1 is the first). Null: not placed. */
    groupNo: integer("group_no"),
    signedUpAt: timestamp("signed_up_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
    /** Showed up (seen in voice, or marked by staff). Null: not tracked or not decided yet. */
    attended: boolean("attended"),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.userId] }),
    check(
      "ops_signups_availability",
      sql`${t.availability} IS NULL OR ${t.availability} IN ('coming', 'tentative', 'late', 'cant')`,
    ),
  ],
).enableRLS();

/** A lineup saved to reuse: the group layout and who goes where, by member. */
export const opsLineups = pgTable(
  "ops_lineups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    groups: jsonb("groups").$type<LineupGroups>().notNull(),
    /** [{ userId, group }]: group 0 is the bench. */
    places: jsonb("places").$type<{ userId: string; group: number }[]>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ops_lineups_guild").on(t.guildId),
    check("ops_lineups_name", sql`length(${t.name}) BETWEEN 1 AND 40`),
  ],
).enableRLS();

export type OpsLineup = typeof opsLineups.$inferSelect;
export type OpsEvent = typeof opsEvents.$inferSelect;
export type OpsSignup = typeof opsSignups.$inferSelect;
export type OpsSettings = typeof opsSettings.$inferSelect;

// ---------------------------------------------------------------------------
// Roster (raid teams and members' characters)
// ---------------------------------------------------------------------------

/** A team on the raid roster, e.g. "Main raid". `game` picks presets (roster.ts); null is any game. */
export const rosterTeams = pgTable(
  "roster_teams",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    game: text("game"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("roster_teams_guild").on(t.guildId),
    check("roster_teams_name", sql`length(${t.name}) BETWEEN 1 AND 32`),
  ],
).enableRLS();

/** Who is on a team and where they stand. The note is for officers: never shown to members. */
export const rosterMembers = pgTable(
  "roster_members",
  {
    teamId: uuid("team_id")
      .notNull()
      .references(() => rosterTeams.id, { onDelete: "cascade" }),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    /** Last-known name, for the roster. */
    username: text("username").notNull().default(""),
    status: text("status").notNull().default("core"),
    note: text("note"),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.userId] }),
    index("roster_members_member").on(t.guildId, t.userId),
    check("roster_members_status", sql`${t.status} IN ('core', 'trial', 'bench', 'social')`),
    check("roster_members_note", sql`${t.note} IS NULL OR length(${t.note}) <= 300`),
  ],
).enableRLS();

/** A member's character in one server, their main or an alt. Members add their own; officers can edit. */
export const rosterCharacters = pgTable(
  "roster_characters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    /** Last-known name, for the roster. */
    username: text("username").notNull().default(""),
    name: text("name").notNull(),
    className: text("class_name"),
    spec: text("spec"),
    /** What it plays in a raid, e.g. "Tank"; matched against a raid's roles. */
    role: text("role"),
    main: boolean("main").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("roster_characters_member").on(t.guildId, t.userId),
    // One main per member per server; adding or choosing a main clears the old one first.
    uniqueIndex("roster_characters_one_main").on(t.guildId, t.userId).where(sql`${t.main}`),
    check("roster_characters_name", sql`length(${t.name}) BETWEEN 1 AND 32`),
    check(
      "roster_characters_fields",
      sql`coalesce(length(${t.className}), 0) <= 24 AND coalesce(length(${t.spec}), 0) <= 24 AND coalesce(length(${t.role}), 0) <= 20`,
    ),
  ],
).enableRLS();

export type RosterTeam = typeof rosterTeams.$inferSelect;
export type RosterMember = typeof rosterMembers.$inferSelect;
export type RosterCharacter = typeof rosterCharacters.$inferSelect;

// ---------------------------------------------------------------------------
// Dashboard sessions
// ---------------------------------------------------------------------------

/**
 * Dashboard login sessions. The cookie holds a random 256-bit token; only its
 * SHA-256 hash is stored, so a database leak can't be replayed as sessions.
 * Discord OAuth tokens are never stored.
 */
export const webSessions = pgTable(
  "web_sessions",
  {
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id").notNull(),
    username: text("username").notNull(),
    /** Servers the user could manage at login, for the server picker only. Access is re-checked live. */
    manageableGuildIds: text("manageable_guild_ids").array().notNull().default(sql`'{}'::text[]`),
    /** Name and icon of each of those servers, as Discord reported them at login. Display only. */
    manageableGuilds: jsonb("manageable_guilds")
      .$type<{ id: string; name: string; icon: string | null }[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    /**
     * Every server the user was in at login, for listing servers someone gave them access to
     * by role. Display only: access is re-checked live, membership included.
     */
    memberGuildIds: text("member_guild_ids").array().notNull().default(sql`'{}'::text[]`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    /**
     * The Discord account had two-factor authentication on at sign-in (Discord's mfa_enabled).
     * The staff pages require it; sessions from before migration 0112 read false.
     */
    mfa: boolean("mfa").notNull().default(false),
  },
  (t) => [index("web_sessions_user").on(t.userId)],
).enableRLS();

export type WebSession = typeof webSessions.$inferSelect;

// ---------------------------------------------------------------------------
// Settings history (dashboard edits)
// ---------------------------------------------------------------------------

export const settingsModule = pgEnum("settings_module", [
  "watch",
  "gatehouse",
  "ops",
  "ranks",
  "ledger",
  "escalation",
  "rally",
  "rewards",
  "roles",
  "welcome",
  "messages",
  "tickets",
  "alerts",
  "starboard",
  "automod",
  "barracks",
  "voice",
  "suggestions",
  "access",
  "members",
  "stats",
  "invites",
  "economy",
  "applications",
  "utilities",
  "fun",
  "workflows",
]);

/** Field-level before/after, e.g. { dmMembers: { from: true, to: false } }. */
export type SettingsDiff = Record<string, { from: unknown; to: unknown }>;

/**
 * Append-only history of dashboard settings changes. Nobody but the database
 * owner can edit or delete a row, so it's a trustworthy record of who
 * changed what. An undo is a new row pointing at the change it reverts.
 */
export const settingsChanges = pgTable(
  "settings_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    module: settingsModule("module").notNull(),
    changes: jsonb("changes").$type<SettingsDiff>().notNull(),
    userId: text("user_id").notNull(),
    username: text("username").notNull(),
    revertsChangeId: uuid("reverts_change_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("settings_changes_guild_created").on(t.guildId, t.createdAt),
    // A change can be undone once.
    uniqueIndex("settings_changes_one_revert")
      .on(t.revertsChangeId)
      .where(sql`${t.revertsChangeId} is not null`),
  ],
).enableRLS();

export type SettingsChange = typeof settingsChanges.$inferSelect;

/**
 * Who else may use a server's dashboard, and how (src/access.ts): one list per server,
 * changed only through applySettingsChange so every grant is in Settings history.
 */
export const dashboardAccess = pgTable(
  "dashboard_access",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    grants: jsonb("grants").$type<AccessGrant[]>().notNull().default(sql`'[]'::jsonb`),
    /** Access groups (src/access.ts AccessGroup): areas and switches for their people and roles. */
    groups: jsonb("groups").$type<AccessGroup[]>().notNull().default(sql`'[]'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "access_grants_list",
      sql`jsonb_typeof(${t.grants}) = 'array' AND jsonb_array_length(${t.grants}) <= 25`,
    ),
    check(
      "access_groups_list",
      sql`jsonb_typeof(${t.groups}) = 'array' AND jsonb_array_length(${t.groups}) <= 15`,
    ),
    index("dashboard_access_grants").using("gin", t.grants),
  ],
).enableRLS();

/**
 * Which member pages a server shows (docs/MEMBER_PAGES.md): a member's own level and rank
 * card ("You", on by default) and their own cases ("Your record", off until an owner turns it
 * on). Only the dashboard reads or writes it, through Settings history.
 */
export const memberPages = pgTable(
  "member_pages",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    showYou: boolean("show_you").notNull().default(true),
    showRecord: boolean("show_record").notNull().default(false),
    /** The server's public page (public-page.ts): off until the owner turns it on. */
    publicPage: boolean("public_page").notNull().default(false),
    publicLeaderboard: boolean("public_leaderboard").notNull().default(false),
    /** Pro: the page's own name, /s/<slug>. Lower case. */
    publicSlug: text("public_slug"),
    publicAbout: text("public_about"),
    publicInvite: text("public_invite"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("member_pages_public_slug").on(t.publicSlug),
    check("member_pages_public_about", sql`char_length(${t.publicAbout}) <= 300`),
  ],
).enableRLS();
export type SettingsModule = (typeof settingsModule.enumValues)[number];

// ---------------------------------------------------------------------------
// Ranks (leveling)
// ---------------------------------------------------------------------------

export const announceMode = pgEnum("announce_mode", ["off", "same_channel", "channel"]);

export const ranksSettings = pgTable("ranks_settings", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  /** Off by default: counting messages is the server's choice. */
  enabled: boolean("enabled").notNull().default(false),
  announce: announceMode("announce").notNull().default("same_channel"),
  announceChannelId: text("announce_channel_id"),
  /** The rank card's look and detail fields (rank-cards.ts). Null: Garrison's standard card. */
  card: jsonb("card").$type<RankCardStyle>(),
  /** XP for time in voice (with someone else, not deafened, not in the AFK channel). */
  voiceXp: boolean("voice_xp").notNull().default(false),
  /** Pro: XP multipliers by role, channel or category (rank-boosts.ts). */
  boosts: jsonb("boosts").$type<RankBoost[]>().notNull().default(sql`'[]'::jsonb`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

/** What a member wrote on their rank card, keyed by the server's field IDs. */
export const rankProfiles = pgTable(
  "rank_profiles",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    details: jsonb("details").$type<Record<string, string>>().notNull().default(sql`'{}'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId] }),
    check("rank_profiles_object", sql`jsonb_typeof(${t.details}) = 'object'`),
  ],
).enableRLS();

/** Role given at a level. A removed reward keeps its row with `roleId` null, so the bot needs no DELETE. */
export const rankRewards = pgTable(
  "rank_rewards",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    level: integer("level").notNull(),
    roleId: text("role_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.level] }),
    check("rank_rewards_level", sql`${t.level} BETWEEN 1 AND 500`),
  ],
).enableRLS();

export const memberXp = pgTable(
  "member_xp",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    /** Last seen username, so the dashboard can show names without asking Discord. */
    username: text("username").notNull().default(""),
    xp: integer("xp").notNull().default(0),
    level: integer("level").notNull().default(0),
    messages: integer("messages").notNull().default(0),
    voiceMinutes: integer("voice_minutes").notNull().default(0),
    lastXpAt: timestamp("last_xp_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId] }),
    index("member_xp_guild_xp").on(t.guildId, t.xp),
  ],
).enableRLS();

/** One row per finished season: its final standings (top 100), kept after XP is reset. */
export interface SeasonStanding {
  userId: string;
  username: string;
  xp: number;
  level: number;
}

export const rankSeasons = pgTable(
  "rank_seasons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    name: text("name").notNull(),
    /** When it began: the previous season's end, or null for the first. */
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }).notNull().defaultNow(),
    endedById: text("ended_by_id"),
    endedByName: text("ended_by_name"),
    standings: jsonb("standings").$type<SeasonStanding[]>().notNull(),
    members: integer("members").notNull().default(0),
  },
  (t) => [uniqueIndex("rank_seasons_guild_number").on(t.guildId, t.number)],
).enableRLS();

export type RankSeason = typeof rankSeasons.$inferSelect;
export type RanksSettings = typeof ranksSettings.$inferSelect;
export type RankReward = typeof rankRewards.$inferSelect;
export type MemberXp = typeof memberXp.$inferSelect;

// ---------------------------------------------------------------------------
// Ledger (logs)
// ---------------------------------------------------------------------------

export const ledgerSettings = pgTable(
  "ledger_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    /** Channel that gets a line for each event. Null keeps events in the dashboard only. */
    channelId: text("channel_id"),
    /** Events older than this are removed by ledger_prune(). */
    retentionDays: integer("retention_days").notNull().default(30),
    /**
     * Keep the text of deleted and edited messages in their events (off by default).
     * The text lives in the event's data and goes with it at retention.
     */
    keepMessageText: boolean("keep_message_text").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("ledger_retention_range", sql`${t.retentionDays} BETWEEN 7 AND 365`)],
).enableRLS();

/**
 * Server events: who did what, when. Message text only when the server turns on
 * keep_message_text (deleted and edited messages, in `data`). Rows are
 * insert-only for the bot; only ledger_prune() removes them, and only once
 * they're past the server's retention.
 */
export const ledgerEvents = pgTable(
  "ledger_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    /** e.g. member_join, member_ban, role_update, message_delete, voice_join. */
    type: text("type").notNull(),
    actorId: text("actor_id"),
    targetId: text("target_id"),
    channelId: text("channel_id"),
    /** Short, human summary written by the bot, e.g. "Added @Raider". Never message text. */
    summary: text("summary").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ledger_events_guild_id").on(t.guildId, t.id),
    index("ledger_events_guild_target").on(t.guildId, t.targetId, t.id),
    index("ledger_events_guild_actor").on(t.guildId, t.actorId, t.id),
    index("ledger_events_created").on(t.createdAt),
  ],
).enableRLS();

export type LedgerSettings = typeof ledgerSettings.$inferSelect;
export type LedgerEvent = typeof ledgerEvents.$inferSelect;
export type NewLedgerEvent = Omit<typeof ledgerEvents.$inferInsert, "id" | "createdAt">;

// ---------------------------------------------------------------------------
// Quartermaster (AI assistant)
// ---------------------------------------------------------------------------

export const qmStatus = pgEnum("qm_status", [
  "pending",
  "applied",
  "cancelled",
  "expired",
  "failed",
  "rolled_back",
]);

/** One validated operation of a build plan. Additive only: Quartermaster never edits or deletes existing things. */
export interface QmOperation {
  kind: "create_category" | "create_text_channel" | "create_voice_channel" | "create_role";
  ref: string;
  name: string;
  /** A category ref from this plan, or an existing category ID. */
  parent: string | null;
  topic: string | null;
  slowmodeSeconds: number | null;
  userLimit: number | null;
  /** Role refs from this plan or existing role IDs. When set, the channel is hidden from everyone else. */
  privateTo: string[];
  color: number | null;
  hoist: boolean;
  mentionable: boolean;
  /**
   * Channels: members can read (text) or listen (voice) but not post or speak, except the
   * `posters` roles. Absent on plans from before 2026-11-15.
   */
  readOnly?: boolean;
  posters?: string[];
  /** Roles: member-level permissions from QM_ROLE_PERMISSIONS. Absent means none. */
  permissions?: string[];
  /**
   * Text channels: made as an announcement channel (Community servers) or a forum instead.
   * Absent: a plain text channel.
   */
  textKind?: "announcement" | "forum";
  /** "admin": added by hand in the Your server panel. It costs no supplies, like QmEdit's. */
  by?: "admin";
}

/**
 * A change to something that already exists, or its deletion (the AI assistant, since
 * 2026-11-19). `id` is the existing item; anything left out stays as it is. Edits are undone
 * from what the build recorded before it changed them (QmCreated "edit"); deletes are
 * permanent. Every check is in validatePlan (apps/bot quartermaster/plan.ts).
 */
export interface QmEdit {
  kind:
    | "edit_channel"
    | "edit_category"
    | "edit_role"
    | "delete_channel"
    | "delete_category"
    | "delete_role";
  id: string;
  /** Its name when the plan was drafted, for the preview. */
  was: string;
  name?: string;
  /** Text channels. "" clears it. */
  topic?: string;
  slowmodeSeconds?: number;
  /** Voice channels. 0 is no limit. */
  userLimit?: number;
  nsfw?: boolean;
  /** Channels: a category id or a category ref from this plan; null takes it out of any category. */
  parent?: string | null;
  /**
   * Channels and categories: who sees it and who posts or speaks. privateTo empty and readOnly
   * false makes it open to everyone. Refs or ids, like a new channel's.
   */
  access?: { privateTo: string[]; readOnly: boolean; posters: string[] };
  /** Channels: take the category's permissions again. */
  syncWithCategory?: boolean;
  /** Roles. */
  color?: number;
  hoist?: boolean;
  mentionable?: boolean;
  /** Roles: the member-level permissions from QM_ROLE_PERMISSIONS it should have. */
  permissions?: string[];
  /**
   * "admin": made by hand in the Your server panel, not by the AI. It costs no supplies, and
   * an AI redraft keeps it.
   */
  by?: "admin";
}

/**
 * A new order a plan sets, top to bottom: the server's categories, the channels inside one
 * category, or roles. Items are ids, or refs of things the same plan creates. They swap
 * among the places they already hold, so nothing outside the list moves: roles with admin or
 * moderation powers, managed roles and roles above Garrison's own are never in it.
 */
export interface QmOrder {
  scope: "categories" | "channels" | "roles";
  /** For "channels": the category (an id, or a ref this plan creates). */
  parent: string | null;
  items: string[];
  /** The items' names when the plan was drafted, for the preview. */
  names: string[];
  /** "admin": set by hand (dragged or moved), like QmEdit's. */
  by?: "admin";
}

/**
 * One setting a plan changes: one field of one module (qm-settings.ts), as the admin saw it.
 * `to` may name items the same plan creates by their ref; they become ids when it's built.
 */
export interface QmSettingChange {
  module: SettingsModule;
  field: string;
  from: unknown;
  to: unknown;
  /** "admin": set by hand in the panel's Features. It costs no supplies, like QmEdit's. */
  by?: "admin";
}

/**
 * Something a plan posts: a role menu, ticket panel or saved message the server already has,
 * into a channel (an id, or the ref of a channel the same plan creates).
 */
export interface QmPost {
  kind:
    | "role_menu"
    | "ticket_panel"
    | "message"
    | "suggestion_panel"
    | "lfg_panel"
    | "shop_panel"
    | "stream_panel";
  itemId: string;
  /** The item's name when the plan was drafted, for the preview. */
  name: string;
  channel: string;
}

/**
 * Something a build created or changed, recorded as it happens so Undo works even after a
 * partial failure. A setting is one entry per field, all with the settings change's id, and
 * named "module.field". A post is the channel it went to; posts aren't undone.
 */
export interface QmCreated {
  /**
   * An order: id is its scope ("roles", "categories", "channels:<id>"), name the order before.
   * An edit: id is the item, name its state before as JSON (Undo puts it back). Deleted: id and
   * name of what's gone; Undo can't bring it back.
   */
  kind: "category" | "channel" | "role" | "setting" | "post" | "order" | "edit" | "deleted";
  id: string;
  name: string;
  /** Made from a hand change (QmEdit "by"): it costs no supplies. */
  by?: "admin";
}

/**
 * One row per AI call (repo/ai-usage.ts): it holds supplies before the call and is charged
 * what the call really cost after. Supplies, the hourly attempt limit and the global daily
 * budget all count these. Written only by the bot.
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    feature: text("feature").notNull(),
    requestedBy: text("requested_by").notNull(),
    /** The Agency plan whose shared pool the call counted against, when it did. */
    bundleId: uuid("bundle_id").references(() => planBundles.id, { onDelete: "set null" }),
    model: text("model").notNull(),
    /** Uncached input; cached input is in the two cache columns. */
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    /** Held against the day's budget until the real cost is known. */
    reservedMicros: integer("reserved_micros").notNull(),
    /** Millionths of a dollar. Null while the call runs. */
    costMicros: integer("cost_micros"),
    /** What the call holds while it runs, then what it was charged: 1 per $0.001 of AI. */
    supplies: integer("supplies").notNull().default(0),
    /** Of its charge, how much supply packs paid for (the pool ran out). */
    packSupplies: integer("pack_supplies").notNull().default(0),
    /** True: answered. False: failed (charged what it used). Null: running. */
    ok: boolean("ok"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_usage_guild_day").on(t.guildId, t.feature, t.createdAt),
    index("ai_usage_day").on(t.createdAt),
    index("ai_usage_bundle").on(t.bundleId, t.createdAt),
  ],
).enableRLS();

export type AiUsage = typeof aiUsage.$inferSelect;

export const qmBuilds = pgTable(
  "qm_builds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    /** Per-server version number: "v15". */
    version: integer("version").notNull(),
    requestedById: text("requested_by_id").notNull(),
    requestedByTag: text("requested_by_tag").notNull(),
    prompt: text("prompt").notNull(),
    summary: text("summary").notNull(),
    plan: jsonb("plan").$type<QmOperation[]>().notNull(),
    /** Settings it changes, applied after the structure. Each field is one change. */
    settings: jsonb("settings").$type<QmSettingChange[]>().notNull().default([]),
    /** Saved items it posts, last, once its channels exist. Each is one change. */
    posts: jsonb("posts").$type<QmPost[]>().notNull().default([]),
    /** New orders it sets (categories, channels in a category, roles), after the structure. */
    orders: jsonb("orders").$type<QmOrder[]>().notNull().default([]),
    /** Changes to what already exists and deletions, after the structure (QmEdit). */
    edits: jsonb("edits").$type<QmEdit[]>().notNull().default([]),
    /** Text it writes: welcome cards and saved messages (qm-writes.ts), before its posts. */
    writes: jsonb("writes").$type<QmWrite[]>().notNull().default([]),
    /** What the model left out or would add next, shown with the plan and used to continue it. */
    notes: text("notes"),
    /** The build this one continues: a revised plan, or more added onto a built one. */
    continuesId: uuid("continues_id").references((): AnyPgColumn => qmBuilds.id, {
      onDelete: "set null",
    }),
    model: text("model").notNull(),
    status: qmStatus("status").notNull().default("pending"),
    created: jsonb("created").$type<QmCreated[]>().notNull().default([]),
    error: text("error"),
    /** Of the changes it made, how many supply packs paid for (the pool ran out). */
    packSupplies: integer("pack_supplies").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
    rolledBackAt: timestamp("rolled_back_at", { withTimezone: true }),
    rolledBackById: text("rolled_back_by_id"),
  },
  (t) => [
    uniqueIndex("qm_builds_guild_version").on(t.guildId, t.version),
    index("qm_builds_guild_created").on(t.guildId, t.createdAt),
    // For the continues_id foreign key (Supabase performance advisor).
    index("qm_builds_continues").on(t.continuesId),
  ],
).enableRLS();

export type QmBuild = typeof qmBuilds.$inferSelect;

/**
 * The AI assistant's chat: one row per message, grouped by thread. Each person has their own
 * threads on a server. Written only by the bot; the dashboard reads them.
 */
export const qmMessages = pgTable(
  "qm_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    threadId: uuid("thread_id").notNull(),
    /** The person whose conversation this is. */
    authorId: text("author_id").notNull(),
    /** `user` or `assistant`. */
    role: text("role").notNull(),
    text: text("text").notNull(),
    /** Quick replies the assistant offered. */
    choices: jsonb("choices").$type<string[]>().notNull().default([]),
    /** The plan this reply drafted. */
    buildId: uuid("build_id").references(() => qmBuilds.id, { onDelete: "set null" }),
    /** Supplies the message that produced this reply was charged. Null on older replies. */
    supplies: integer("supplies"),
    /** The model that wrote this reply ("claude-haiku-5-5"). Null on older replies. */
    model: text("model"),
    /** The admin's rating of this reply: 1 (helpful) or -1 (not). Written by the dashboard. */
    feedback: smallint("feedback"),
    /** What was wrong, in the admin's words, with a thumbs down. */
    feedbackNote: text("feedback_note"),
    feedbackAt: timestamp("feedback_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("qm_messages_thread").on(t.guildId, t.threadId, t.createdAt),
    index("qm_messages_author").on(t.guildId, t.authorId, t.createdAt),
    index("qm_messages_build").on(t.buildId),
  ],
).enableRLS();

export type QmMessage = typeof qmMessages.$inferSelect;
export type QmStatus = (typeof qmStatus.enumValues)[number];

// ---------------------------------------------------------------------------
// Barracks (linked game accounts)
// ---------------------------------------------------------------------------

export const linkSource = pgEnum("link_source", ["discord", "battlenet", "claimed"]);

/**
 * A game account a member linked. User-level, not per server: whether a
 * server can see it is decided by roster_shares. Never stores tokens.
 * Removing a link sets removed_at.
 */
export const linkedAccounts = pgTable(
  "linked_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id").notNull(),
    /** steam, battlenet, riotgames, xbox, playstation, epicgames, osrs, wow, ... */
    provider: text("provider").notNull(),
    /** The provider's ID, or for OSRS the lowercased name, or for WoW region:realm:name. */
    accountId: text("account_id").notNull(),
    displayName: text("display_name").notNull(),
    /** True when the provider proved ownership (Discord Connections, Battle.net sign-in). */
    verified: boolean("verified").notNull(),
    source: linkSource("source").notNull(),
    /** Game details shown in rosters, e.g. OSRS total level, WoW level and class. */
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
    refreshedAt: timestamp("refreshed_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("linked_accounts_unique").on(t.userId, t.provider, t.accountId),
    index("linked_accounts_user").on(t.userId),
  ],
).enableRLS();

/** A member's consent to show their linked accounts in one server's roster. */
export const rosterShares = pgTable(
  "roster_shares",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    /** Last-known username, for rosters. */
    username: text("username").notNull().default(""),
    sharedAt: timestamp("shared_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.userId] }), index("roster_shares_user").on(t.userId)],
).enableRLS();

/** Barracks settings: roles that follow game stats (Pro, stat-roles.ts). */
export const barracksSettings = pgTable("barracks_settings", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  statRoles: jsonb("stat_roles").$type<StatRole[]>().notNull().default(sql`'[]'::jsonb`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export type BarracksSettings = typeof barracksSettings.$inferSelect;
export type LinkedAccount = typeof linkedAccounts.$inferSelect;
export type RosterShare = typeof rosterShares.$inferSelect;

// ---------------------------------------------------------------------------
// Health, activity and service metrics
// ---------------------------------------------------------------------------

/**
 * One /health check as stored. key, title and fix came in 2026-11-23: snapshots written before
 * have only status and text. fix.to is a dashboard path under the server ("/watch#settings") or
 * "permissions" (Discord's page that gives Garrison the permissions it uses).
 */
export interface StoredHealthCheck {
  status: "ok" | "warn" | "fix";
  text: string;
  key?: string;
  title?: string;
  fix?: { to: string; action: string };
}

/** The latest /health result per server, written by the bot so the dashboard can show it. */
export const healthSnapshots = pgTable("health_snapshots", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  checks: jsonb("checks").$type<StoredHealthCheck[]>().notNull(),
  problems: integer("problems").notNull(),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

/** Messages per server per day. Counts only, never content. */
export const guildActivityDaily = pgTable(
  "guild_activity_daily",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    messages: integer("messages").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.day] })],
).enableRLS();

/** Messages per channel per day. Counts only; a thread counts toward its parent channel. */
export const channelActivityDaily = pgTable(
  "channel_activity_daily",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    channelId: text("channel_id").notNull(),
    messages: integer("messages").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.day, t.channelId] })],
).enableRLS();

/** Messages per server per hour (UTC), for "busiest hours". Counts only. */
export const guildActivityHourly = pgTable(
  "guild_activity_hourly",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    hour: timestamp("hour", { withTimezone: true }).notNull(),
    messages: integer("messages").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.hour] })],
).enableRLS();

/**
 * Who posted on which day and how many messages, for active members. Kept 35 days;
 * insights_prune() folds each day into active_members_daily first.
 */
export const memberActivityDaily = pgTable(
  "member_activity_daily",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    userId: text("user_id").notNull(),
    messages: integer("messages").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.day, t.userId] })],
).enableRLS();

/** How many members posted each day: a count, kept a year after the per-member rows go. */
export const activeMembersDaily = pgTable(
  "active_members_daily",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    members: integer("members").notNull(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.day] })],
).enableRLS();

/** Joins and leaves, with the invite a join came through when Garrison could tell. */
export const memberFlow = pgTable(
  "member_flow",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    inviteCode: text("invite_code"),
    inviterId: text("inviter_id"),
    inviterName: text("inviter_name"),
  },
  (t) => [
    index("member_flow_guild_at").on(t.guildId, t.at),
    index("member_flow_guild_user").on(t.guildId, t.userId, t.at),
    check("member_flow_kind", sql`${t.kind} IN ('join', 'leave')`),
  ],
).enableRLS();

/** When each member last posted, for "active members". Updated at most every 15 minutes per member. */
export const memberLastSeen = pgTable(
  "member_last_seen",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId] }),
    index("member_last_seen_guild_time").on(t.guildId, t.lastSeenAt),
  ],
).enableRLS();

/**
 * How fast commands are answered, per hour: time from the interaction's
 * creation (Discord's timestamp) to Garrison's first response. guild_id ''
 * is all servers together.
 */
export const commandLatencyHourly = pgTable(
  "command_latency_hourly",
  {
    hour: timestamp("hour", { withTimezone: true }).notNull(),
    guildId: text("guild_id").notNull().default(""),
    count: integer("count").notNull(),
    p50Ms: integer("p50_ms").notNull(),
    p95Ms: integer("p95_ms").notNull(),
  },
  (t) => [primaryKey({ columns: [t.hour, t.guildId] })],
).enableRLS();

/** Minutes the bot was up, per day, for the status page. */
export const botUptimeDaily = pgTable("bot_uptime_daily", {
  day: date("day").primaryKey(),
  minutesUp: integer("minutes_up").notNull().default(0),
  /** When the first heartbeat of the day landed, so a partial first day is not counted as downtime. */
  firstBeatAt: timestamp("first_beat_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

/** One row: the bot's latest heartbeat. */
export const botStatus = pgTable("bot_status", {
  id: integer("id").primaryKey().default(1),
  lastBeatAt: timestamp("last_beat_at", { withTimezone: true }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
}).enableRLS();

export type HealthSnapshot = typeof healthSnapshots.$inferSelect;

// ---------------------------------------------------------------------------
// Dashboard actions (an outbox the bot works through)
// ---------------------------------------------------------------------------

export const dashboardActionKind = pgEnum("dashboard_action_kind", [
  "create_raid",
  "move_signup",
  "call_signups",
  "lockdown_start",
  "lockdown_end",
  "release_quarantine",
  "undo_case",
  "cancel_raid",
  "close_lfg",
  "undo_build",
  "run_health",
  "post_verify_panel",
  "anti_nuke",
  "mod_action",
  "purge",
  "create_lfg",
  "lfg_join",
  "lfg_leave",
  "raid_signup",
  "raid_withdraw",
  "qm_plan",
  "qm_apply",
  "qm_cancel",
  "post_role_menu",
  "bot_profile",
  "post_message",
  "post_ticket_panel",
  "ticket_action",
  "start_giveaway",
  "giveaway_action",
  "test_alert",
  "web_verify",
  "backup_create",
  "backup_restore",
  "season_start",
  "template_save",
  "template_apply",
  "suggestion_status",
  "qm_chat",
  "qm_remove",
  "qm_edit",
  "verify_decide",
  "economy_adjust",
  "economy_buy",
  "economy_purchase",
  "post_application_panel",
  "application_decide",
  "undo_cases",
  "ticket_bulk",
  "post_suggestion_panel",
  "post_lfg_panel",
  "post_shop_panel",
  "post_stream_panel",
  "stream_request_decide",
  "raid_answer",
  "post_lineup",
  "ticket_reply",
  // Garrison staff (platform_staff) from /staff: the bot checks the requester is staff.
  "staff_health",
  "staff_leave",
  "ranks_import",
  "ranks_import_undo",
  "tournament_create",
  "tournament_start",
  "tournament_confirm",
  "tournament_cancel",
  "scrim_cancel",
]);

/** What the item editor in the Your server panel can set. What's left out stays as it is. */
export interface QmHandFields {
  name?: string;
  /** Channels: a category's id or ref, or null for none. */
  parent?: string | null;
  topic?: string;
  slowmodeSeconds?: number;
  userLimit?: number;
  nsfw?: boolean;
  access?: { privateTo: string[]; readOnly: boolean; posters: string[] };
  color?: number;
  hoist?: boolean;
  mentionable?: boolean;
  /** Roles: the member permissions it should have (QM_ROLE_PERMISSIONS), in full. */
  permissions?: string[];
}

/**
 * One hand change in the AI assistant's Your server panel, into the person's waiting draft
 * (`id`), or a new draft when they have none. `target` is an existing item's id or the ref of
 * one the draft makes. `delete` takes a new item out of the draft; `keep` forgets every change
 * the draft makes to an existing one, its deletion included.
 */
export type QmEditPayload = { id?: string } & (
  | { change: "rename"; target: string; name: string }
  | { change: "move"; target: string; parent: string | null }
  | {
      change: "order";
      scope: "categories" | "channels" | "roles";
      parent: string | null;
      items: string[];
    }
  | { change: "create"; kind: QmOperation["kind"]; name: string; parent: string | null }
  | { change: "set"; target: string; fields: QmHandFields }
  | { change: "delete"; target: string }
  | { change: "keep"; target: string }
  | { change: "settings"; module: SettingsModule; values: Record<string, unknown> }
);

/**
 * Take one item out of a waiting AI assistant draft: a channel, category or role it makes
 * (by ref), a setting it changes ("module.field") or a post (by its place in the list).
 */

export interface QmRemovePayload {
  id: string;
  ref?: string;
  setting?: string;
  post?: number;
  order?: number;
  /** A change to something that exists, by the item's id. */
  edit?: string;
  /** Text it writes, by its place in the list. */
  write?: number;
}
export const dashboardActionStatus = pgEnum("dashboard_action_status", [
  "pending",
  "running",
  "done",
  "failed",
]);

export interface CreateRaidPayload {
  channelId: string;
  title: string;
  /** Local date and time in the server's raid time zone: "2026-11-12 20:00". */
  when: string;
  /** "Tank 4, Healer 8, DPS 28" */
  roles: string;
  note: string | null;
  repeatWeekly: boolean;
  /** Organized raids ask members to answer; officers pick the lineup. Default simple. */
  style?: "simple" | "organized";
  /** The roster team it's for (makes it organized). */
  teamId?: string | null;
}
export interface MoveSignupPayload {
  eventId: string;
  userId: string;
  role: string;
}
export interface CallSignupsPayload {
  eventId: string;
}
export interface LockdownStartPayload {
  /** Minutes until it lifts on its own; null waits for someone to lift it. */
  durationMinutes: number | null;
  pauseInvites: boolean;
  reason: string | null;
}
export interface IdPayload {
  id: string;
}
export interface CaseNumberPayload {
  caseNumber: number;
}
export interface BuildVersionPayload {
  version: number;
}
export interface VerifyPanelPayload {
  channelId: string;
}
/**
 * Change how Garrison looks in one server. A missing field is left as it is; null
 * puts back Garrison's own (no nickname, the global avatar, no banner or bio).
 * Images are data URIs, already resized in the browser.
 */
export interface BotProfilePayload {
  nick?: string | null;
  bio?: string | null;
  avatar?: string | null;
  banner?: string | null;
}
/** Post a saved message now, or update a message Garrison posted (its Discord ID). */
export interface PostMessagePayload {
  messageId: string;
  channelId: string;
  edit?: string | null;
}
/** Post a ticket panel, or update the message it was last posted as. */
export interface PostTicketPanelPayload {
  panelId: string;
  channelId: string;
}
/** Claim, hold, close or reopen a ticket from the dashboard, as the member who asked. */
export interface TicketActionPayload {
  ticketId: string;
  op: "claim" | "close" | "reopen" | "hold" | "resume";
  /** Why it closed, or what it's on hold for. */
  reason: string | null;
}
/** Reply in a ticket from the dashboard: posted in its channel as the member who wrote it. */
export interface TicketReplyPayload {
  ticketId: string;
  content: string;
}
/** Post a sample of one alert, without its ping, so a moderator sees where and how it posts. */
export interface TestAlertPayload {
  feedId: string;
}
/** Start a giveaway from the dashboard. Checked again by the bot. */
export interface StartGiveawayPayload {
  channelId: string;
  prize: string;
  description: string | null;
  winners: number;
  durationMinutes: number;
  requiredRoleId: string | null;
  minLevel: number | null;
  bonusRoles: BonusRole[];
  accent: string | null;
  repeat: boolean;
}
/** End a giveaway now, draw new winners, or cancel it. */
export interface GiveawayActionPayload {
  giveawayId: string;
  op: "end" | "reroll" | "cancel";
}
/** Post a role menu, or update the message it was last posted as. */
export interface PostRoleMenuPayload {
  menuId: string;
  channelId: string;
}
/** Warn, time out, kick or ban from the dashboard. The bot checks the moderator's own permissions. */
export interface ModActionPayload {
  action: "warn" | "timeout" | "kick" | "ban";
  userId: string;
  reason: string | null;
  /** Timeouts only. */
  durationSeconds: number | null;
  /** Bans only: how far back to delete their messages. */
  deleteMessageSeconds: number;
}
export interface PurgePayload {
  channelId: string;
  /** 1 to 100 of the channel's most recent messages. */
  amount: number;
  /** Only this member's messages, when set. */
  userId: string | null;
  reason: string | null;
}
export interface CreateLfgPayload {
  channelId: string;
  title: string;
  /** A template ID from this server, or null for a plain group. */
  templateId: string | null;
  /** "Tank 1, Healer 1, DPS 3", or null to use size or the template. */
  roles: string | null;
  size: number | null;
  /** The host's own role, when the group has roles. */
  myRole: string | null;
  /** "now", or a time from now like "10m" or "2h". */
  starts: string | null;
  note: string | null;
}
/** Join a group, in `role` when it has roles. */
export interface LfgJoinPayload {
  id: string;
  role: string;
}
/** Sign the requester up for a raid. */
export interface RaidSignupPayload {
  eventId: string;
  role: string;
  spec: string | null;
}
export interface RaidWithdrawPayload {
  eventId: string;
}
/** Talk to the AI assistant: it answers, asks, or drafts a plan in the same thread. */
export interface QmChatPayload {
  message: string;
  /** Fast (Haiku, the default) or Smart (Sonnet, Pro and Agency): see QM_MODELS. */
  model?: "fast" | "smart";
  /** The conversation to continue. Omitted, or `fresh`, starts a new one. */
  threadId?: string;
  fresh?: boolean;
  /** Start the conversation from this build (continue a built plan). */
  continues?: string;
}
/** Ask Quartermaster for a plan. Nothing is built until the plan is applied. */
export interface QmPlanPayload {
  request: string;
  /** Continue this build: revise it while it waits, or add onto it once built. */
  continues?: string;
}
/** Owner only: the bot applies it after confirming the requester owns the server. */
export interface AntiNukePayload {
  enabled: boolean;
  trustedIds: string[];
  deleteThreshold: number;
  banThreshold: number;
}

/**
 * Things the dashboard asks Garrison to do in Discord. The dashboard can only
 * add requests; the bot claims each one, checks it again (including that the
 * requester is still allowed to), does it, and records the outcome. The
 * dashboard never talks to Discord on a user's behalf.
 */
export const dashboardActions = pgTable(
  "dashboard_actions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    kind: dashboardActionKind("kind").notNull(),
    payload: jsonb("payload").notNull(),
    requestedById: text("requested_by_id").notNull(),
    requestedByName: text("requested_by_name").notNull(),
    status: dashboardActionStatus("status").notNull().default("pending"),
    /** A short, Garrison-written outcome shown on the dashboard. Never raw errors. */
    message: text("message"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    processedAt: timestamp("processed_at", { withTimezone: true }),
  },
  (t) => [
    index("dashboard_actions_guild_created").on(t.guildId, t.createdAt),
    index("dashboard_actions_pending").on(t.createdAt).where(sql`${t.status} = 'pending'`),
  ],
).enableRLS();

export type DashboardAction = typeof dashboardActions.$inferSelect;

// ---------------------------------------------------------------------------
// Rally templates and plans
// ---------------------------------------------------------------------------

/** A server's LFG templates, edited on the dashboard as one value (with history and undo). */
export const rallySettings = pgTable(
  "rally_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    templates: jsonb("templates").$type<RallyTemplate[]>().notNull().default(sql`'[]'::jsonb`),
    /** The "Find a group" panel (rally.ts LfgPanelConfig); null text is the standard. */
    lfgPanelTitle: text("lfg_panel_title"),
    lfgPanelBody: text("lfg_panel_body"),
    /** Template ids with a button, in order; empty is every template. */
    lfgPanelTemplates: text("lfg_panel_templates").array().notNull().default(sql`'{}'::text[]`),
    lfgPanelOther: boolean("lfg_panel_other").notNull().default(true),
    lfgPanelSticky: boolean("lfg_panel_sticky").notNull().default(true),
    /** Where Garrison posted the panel (the bot records it). */
    lfgPanelChannelId: text("lfg_panel_channel_id"),
    lfgPanelMessageId: text("lfg_panel_message_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "rally_templates_list",
      sql`jsonb_typeof(${t.templates}) = 'array' AND jsonb_array_length(${t.templates}) <= 25`,
    ),
  ],
).enableRLS();

export const guildPlan = pgEnum("guild_plan", ["free", "pro"]);

/**
 * Where a server's plan came from: a Stripe subscription, given free by staff, or a seat
 * of an Agency plan (one subscription that makes up to 15 servers Pro).
 */
export const planSource = pgEnum("plan_source", ["stripe", "comp", "bundle"]);

/**
 * Agency plans: one subscription, owned by a Discord user, that makes up to `seats`
 * servers Pro. The owner fills and frees seats from the dashboard through
 * plan_bundle_assign() and plan_bundle_release(); billing (the database owner) or staff
 * (plan_bundle_set_comp) create and remove the plan. Nothing else can write here.
 */
export const planBundles = pgTable(
  "plan_bundles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Discord user ID of whoever pays for (or was given) the plan. */
    ownerId: text("owner_id").notNull(),
    seats: integer("seats").notNull().default(15),
    /** `stripe` or `comp`; a bundle is never itself a `bundle`. */
    source: planSource("source").notNull().default("stripe"),
    grantedBy: text("granted_by"),
    note: text("note"),
    /** Stripe, when paid: the customer, the subscription and where it stands. */
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    /** Stripe's subscription status: active, trialing, past_due... */
    stripeStatus: text("stripe_status"),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /** Discord user ID of whoever pays. */
    paidBy: text("paid_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("plan_bundles_owner_idx").on(t.ownerId),
    check("plan_bundles_seats", sql`${t.seats} BETWEEN 1 AND 25`),
  ],
).enableRLS();

/**
 * Which plan a server is on. No row means free. Neither the bot nor the
 * dashboard can write here: billing (the database owner) changes paid plans,
 * and staff give or remove free Pro only through plan_set_comp().
 */
export const guildPlans = pgTable(
  "guild_plans",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    plan: guildPlan("plan").notNull().default("free"),
    source: planSource("source").notNull().default("stripe"),
    /** Staff member (Discord user ID) who gave a complimentary plan. */
    grantedBy: text("granted_by"),
    /** Why a complimentary plan was given, for the staff page. */
    note: text("note"),
    /** The Agency plan whose seat this server takes (source `bundle`). Freed if it ends. */
    bundleId: uuid("bundle_id").references(() => planBundles.id, { onDelete: "cascade" }),
    /** Stripe, when paid: the customer, the subscription and where it stands. */
    stripeCustomerId: text("stripe_customer_id"),
    stripeSubscriptionId: text("stripe_subscription_id"),
    /** Stripe's subscription status: active, trialing, past_due... */
    stripeStatus: text("stripe_status"),
    currentPeriodEnd: timestamp("current_period_end", { withTimezone: true }),
    cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
    /** Discord user ID of whoever pays. */
    paidBy: text("paid_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  // For the bundle_id foreign key: freeing an Agency plan's seats looks rows up by it.
  (t) => [index("guild_plans_bundle").on(t.bundleId)],
).enableRLS();

/**
 * Every Stripe event the webhook has applied, by Stripe's event ID, so a retried event is
 * never applied twice. Written only by billing_record_event() as garrison_billing.
 */
/**
 * Supply packs: AI assistant supplies a server bought once (plans.ts SUPPLY_PACKS), used
 * after its monthly pool runs out, oldest first, for 12 months. Granted only by the Stripe
 * webhook through billing_grant_supplies(), once per Checkout Session; a refund or dispute
 * revokes what's left (billing_revoke_supplies). The bot only counts `used` up.
 *
 * Votes for Garrison add small free grants too (`pack` "vote", 0 cents, `vote:<id>` in place
 * of the session), only through grant_vote_supplies(): 10 a vote, at most 100 a server a
 * month, for 30 days (votes.ts).
 */
export const supplyGrants = pgTable(
  "supply_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    /** `small` or `large`. */
    pack: text("pack").notNull(),
    supplies: integer("supplies").notNull(),
    used: integer("used").notNull().default(0),
    /** What was paid, in cents. */
    amountCents: integer("amount_cents").notNull(),
    /** Discord user ID of whoever bought it. */
    boughtBy: text("bought_by"),
    stripeSessionId: text("stripe_session_id").notNull().unique(),
    stripePaymentIntent: text("stripe_payment_intent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Refunded or disputed: what's left can't be used. */
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    index("supply_grants_guild").on(t.guildId, t.expiresAt),
    index("supply_grants_payment").on(t.stripePaymentIntent),
    check("supply_grants_used", sql`${t.used} BETWEEN 0 AND ${t.supplies}`),
  ],
).enableRLS();

export type SupplyGrant = typeof supplyGrants.$inferSelect;

export const billingEvents = pgTable("billing_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

/**
 * Garrison staff: the owner bypass. Discord user IDs, added only by the database
 * owner (one SQL insert, never in the repo). Staff see the staff page and can give
 * any server Pro for free. The dashboard reads it; nothing can write it.
 */
export const platformStaff = pgTable("platform_staff", {
  userId: text("user_id").primaryKey(),
  addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

// ---------------------------------------------------------------------------
// Role menus
// ---------------------------------------------------------------------------

/** A server's role menus, edited on the dashboard as one value (with history and undo). */
export const roleMenuSettings = pgTable(
  "role_menu_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    menus: jsonb("menus").$type<RoleMenu[]>().notNull().default(sql`'[]'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "role_menus_list",
      sql`jsonb_typeof(${t.menus}) = 'array' AND jsonb_array_length(${t.menus}) <= 25`,
    ),
  ],
).enableRLS();

/**
 * Where each menu was last posted, written by the bot. Separate from the menus
 * so undoing a settings change never loses track of a message in Discord.
 */
export const roleMenuPosts = pgTable(
  "role_menu_posts",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    menuId: text("menu_id").notNull(),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.menuId] })],
).enableRLS();

export type RoleMenuPost = typeof roleMenuPosts.$inferSelect;

// ---------------------------------------------------------------------------
// Message builder (Dispatch)
// ---------------------------------------------------------------------------

/** A server's saved messages, edited on the dashboard as one value (with history and undo). */
/** Applications and recruitment forms (applications.ts); the dashboard edits them. */
export const applicationSettings = pgTable(
  "application_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    forms: jsonb("forms").$type<ApplicationForm[]>().notNull().default(sql`'[]'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "application_forms_list",
      sql`jsonb_typeof(${t.forms}) = 'array' AND jsonb_array_length(${t.forms}) <= 10`,
    ),
  ],
).enableRLS();

/**
 * One member's application, kept 90 days. The bot writes it (and the decision, from the
 * card's buttons or a dashboard request); the dashboard reads it for the review list.
 */
export const applications = pgTable(
  "applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    formId: text("form_id").notNull(),
    formName: text("form_name").notNull(),
    userId: text("user_id").notNull(),
    username: text("username").notNull(),
    answers: jsonb("answers").$type<VerifyAnswer[]>().notNull(),
    /** waiting for staff; accepted or declined by them. */
    status: text("status").notNull().default("waiting"),
    decidedBy: text("decided_by"),
    channelId: text("channel_id"),
    messageId: text("message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    check("applications_status", sql`${t.status} IN ('waiting', 'accepted', 'declined')`),
    index("applications_guild").on(t.guildId, t.createdAt),
  ],
).enableRLS();

export type ApplicationRow = typeof applications.$inferSelect;

/** Role and channel tools (utilities.ts): the dashboard edits them, the bot reads them. */
export const utilitySettings = pgTable(
  "utility_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    /** Give members their roles back when they rejoin. */
    restoreRoles: boolean("restore_roles").notNull().default(false),
    /** Never given back, on top of bot roles, roles above Garrison and moderator roles. */
    restoreSkipRoleIds: text("restore_skip_role_ids").array().notNull().default(sql`'{}'::text[]`),
    stickies: jsonb("stickies").$type<Sticky[]>().notNull().default(sql`'[]'::jsonb`),
    clearing: jsonb("clearing").$type<ClearRule[]>().notNull().default(sql`'[]'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "utility_lists",
      sql`jsonb_typeof(${t.stickies}) = 'array' AND jsonb_array_length(${t.stickies}) <= 10 AND jsonb_typeof(${t.clearing}) = 'array' AND jsonb_array_length(${t.clearing}) <= 10`,
    ),
  ],
).enableRLS();

/** A member's roles when they left, for giving back if they rejoin. Kept 180 days. */
export const memberRoleSnapshots = pgTable(
  "member_role_snapshots",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    roleIds: text("role_ids").array().notNull(),
    leftAt: timestamp("left_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId] }),
    index("member_role_snapshots_left").on(t.leftAt),
  ],
).enableRLS();

/** A role given with /temprole, taken off at expires_at by the bot's sweep. */
export const timedRoles = pgTable(
  "timed_roles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    roleId: text("role_id").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    givenBy: text("given_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("timed_roles_member_role").on(t.guildId, t.userId, t.roleId),
    index("timed_roles_due").on(t.expiresAt),
  ],
).enableRLS();
export type TimedRole = typeof timedRoles.$inferSelect;

/** Fun extras (fun.ts): birthdays and a counting channel. The dashboard edits them. */
export const funSettings = pgTable("fun_settings", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  birthdaysEnabled: boolean("birthdays_enabled").notNull().default(false),
  birthdayChannelId: text("birthday_channel_id"),
  /** Given for the day. Null: no role. */
  birthdayRoleId: text("birthday_role_id"),
  countingEnabled: boolean("counting_enabled").notNull().default(false),
  countingChannelId: text("counting_channel_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();
export type FunSettings = typeof funSettings.$inferSelect;

/** A member's birthday in one server: month and day, never the year. */
export const birthdays = pgTable(
  "birthdays",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    month: smallint("month").notNull(),
    day: smallint("day").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId] }),
    index("birthdays_day").on(t.guildId, t.month, t.day),
    check("birthdays_date", sql`${t.month} BETWEEN 1 AND 12 AND ${t.day} BETWEEN 1 AND 31`),
  ],
).enableRLS();

/** What the bot keeps between messages: the count, and the last birthday day it ran. */
export const funState = pgTable("fun_state", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  count: integer("count").notNull().default(0),
  lastUserId: text("last_user_id"),
  best: integer("best").notNull().default(0),
  /** The server's local date birthdays last ran for, YYYY-MM-DD. */
  birthdayDate: text("birthday_date"),
  /** Who has the birthday role today, so it comes off tomorrow. */
  birthdayHolders: text("birthday_holders").array().notNull().default(sql`'{}'::text[]`),
}).enableRLS();
export type FunState = typeof funState.$inferSelect;

/** Workflows (workflows.ts): when something happens, if, then. The dashboard edits them. */
export const workflowSettings = pgTable(
  "workflow_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    workflows: jsonb("workflows").$type<Workflow[]>().notNull().default(sql`'[]'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "workflows_list",
      sql`jsonb_typeof(${t.workflows}) = 'array' AND jsonb_array_length(${t.workflows}) <= 25`,
    ),
  ],
).enableRLS();

/** One time a workflow ran, kept 30 days so staff can see it works. The bot writes them. */
export const workflowRuns = pgTable(
  "workflow_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    workflowId: text("workflow_id").notNull(),
    /** Its name then, so a run still reads right after it's renamed or deleted. */
    workflowName: text("workflow_name").notNull(),
    userId: text("user_id").notNull(),
    username: text("username").notNull(),
    /** What went wrong, in a sentence. Null: every step worked. */
    problem: text("problem"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("workflow_runs_guild").on(t.guildId, t.createdAt),
    index("workflow_runs_age").on(t.createdAt),
  ],
).enableRLS();
export type WorkflowRun = typeof workflowRuns.$inferSelect;

/** The sticky message Garrison last posted in a channel, so the next post replaces it. */
export const stickyPosts = pgTable(
  "sticky_posts",
  {
    channelId: text("channel_id").primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    messageId: text("message_id").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sticky_posts_guild").on(t.guildId)],
).enableRLS();

export const messageSettings = pgTable(
  "message_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    messages: jsonb("messages").$type<SavedMessage[]>().notNull().default(sql`'[]'::jsonb`),
    /** Auto-responders and /tag commands (responders.ts). */
    responders: jsonb("responders").$type<Responder[]>().notNull().default(sql`'[]'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "messages_list",
      sql`jsonb_typeof(${t.messages}) = 'array' AND jsonb_array_length(${t.messages}) <= 50`,
    ),
    check(
      "responders_list",
      sql`jsonb_typeof(${t.responders}) = 'array' AND jsonb_array_length(${t.responders}) <= 100`,
    ),
  ],
).enableRLS();

/**
 * Every send of a saved message, written by the bot. A scheduled send is claimed
 * (inserted) before it's posted, so the same occurrence can never go out twice.
 */
export const messageSends = pgTable(
  "message_sends",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    messageId: text("message_id").notNull(),
    /** The scheduled time this send is for; the time of the request for "post now". */
    occurrence: timestamp("occurrence", { withTimezone: true }).notNull(),
    channelId: text("channel_id").notNull(),
    discordMessageId: text("discord_message_id"),
    sentAt: timestamp("sent_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.messageId, t.occurrence] })],
).enableRLS();

export type MessageSend = typeof messageSends.$inferSelect;

// ---------------------------------------------------------------------------
// Welcome (Herald)
// ---------------------------------------------------------------------------

/**
 * A server's welcome settings, one row, edited on the dashboard with history and
 * undo; the bot only reads it. Null cards use the defaults in welcome.ts.
 */
export const welcomeSettings = pgTable("welcome_settings", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  joinEnabled: boolean("join_enabled").notNull().default(false),
  joinChannelId: text("join_channel_id"),
  joinCard: jsonb("join_card").$type<CustomCard>(),
  leaveEnabled: boolean("leave_enabled").notNull().default(false),
  leaveChannelId: text("leave_channel_id"),
  leaveCard: jsonb("leave_card").$type<CustomCard>(),
  dmEnabled: boolean("dm_enabled").notNull().default(false),
  dmCard: jsonb("dm_card").$type<CustomCard>(),
  joinRoleIds: text("join_role_ids").array().notNull().default(sql`'{}'::text[]`),
  /** Pro: a drawn welcome image on the welcome card. A rank-card background key or a Discord image link; null is off. */
  joinImage: text("join_image"),
  /** The welcome image posted on its own, instead of in the welcome card. */
  joinImageAlone: boolean("join_image_alone").notNull().default(false),
  /** With the image on its own: mention the new member above it. */
  joinImagePing: boolean("join_image_ping").notNull().default(true),
  /** The image's lines around the member's name; null is the standard text (welcome.ts). */
  joinImageTop: text("join_image_top"),
  joinImageBottom: text("join_image_bottom"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();
export type RallySettings = typeof rallySettings.$inferSelect;
export type { GuildPlan };

// ---------------------------------------------------------------------------
// Tickets (Parley)
// ---------------------------------------------------------------------------

/** A server's ticket setup, one row, edited on the dashboard with history and undo. */
export const ticketSettings = pgTable(
  "ticket_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    panels: jsonb("panels").$type<TicketPanel[]>().notNull().default(sql`'[]'::jsonb`),
    staffRoleIds: text("staff_role_ids").array().notNull().default(sql`'{}'::text[]`),
    parentId: text("parent_id"),
    logChannelId: text("log_channel_id"),
    maxOpen: integer("max_open").notNull().default(1),
    pingStaff: boolean("ping_staff").notNull().default(true),
    autoAssign: boolean("auto_assign").notNull().default(false),
    /** Members can open a ticket by DMing Garrison (modmail). */
    modmail: boolean("modmail").notNull().default(false),
    /** Ask the member to rate the help (1 to 5) in their DMs when a ticket closes. */
    ratings: boolean("ratings").notNull().default(false),
    /** The first-reply goal, in minutes: analytics count tickets answered within it. */
    replyTargetMinutes: integer("reply_target_minutes").notNull().default(60),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("ticket_reply_target", sql`${t.replyTargetMinutes} BETWEEN 5 AND 10080`),
    check(
      "ticket_panels_list",
      sql`jsonb_typeof(${t.panels}) = 'array' AND jsonb_array_length(${t.panels}) <= 10`,
    ),
    check("ticket_max_open", sql`${t.maxOpen} BETWEEN 1 AND 5`),
  ],
).enableRLS();

/** Where each panel was last posted, written by the bot. */
export const ticketPanelPosts = pgTable(
  "ticket_panel_posts",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    panelId: text("panel_id").notNull(),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.panelId] })],
).enableRLS();

export const ticketStatus = pgEnum("ticket_status", ["open", "closed"]);

/** One answer from the form a member filled before the ticket opened. */
export interface TicketAnswer {
  question: string;
  answer: string;
}

/**
 * A ticket, opened by the bot when a member presses a panel button. Numbers are
 * per server and never reused. A closed ticket, transcript and all, is removed
 * once `expires_at` passes; the plan at closing sets it, so a later downgrade
 * never shortens what was promised.
 */
export const tickets = pgTable(
  "tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    panelId: text("panel_id").notNull(),
    topicId: text("topic_id").notNull(),
    topicLabel: text("topic_label").notNull(),
    openerId: text("opener_id").notNull(),
    openerName: text("opener_name").notNull(),
    channelId: text("channel_id").notNull(),
    status: ticketStatus("status").notNull().default("open"),
    claimedBy: text("claimed_by"),
    claimedName: text("claimed_name"),
    answers: jsonb("answers").$type<TicketAnswer[]>().notNull().default(sql`'[]'::jsonb`),
    /** Who wrote last: 'member' (the opener or someone added) or 'staff'. */
    lastFrom: text("last_from"),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }),
    firstResponseAt: timestamp("first_response_at", { withTimezone: true }),
    /** When anyone on staff first took it (claimed or auto-assigned), for time to claim. */
    firstClaimedAt: timestamp("first_claimed_at", { withTimezone: true }),
    messageCount: integer("message_count").notNull().default(0),
    /** Messages by staff and by the member: "solved in one reply", messages per ticket. */
    staffMessages: integer("staff_messages").notNull().default(0),
    memberMessages: integer("member_messages").notNull().default(0),
    /**
     * On hold: open, but parked (waiting on someone outside the ticket). Set by staff, and
     * lifted by staff or when the member writes again.
     */
    heldAt: timestamp("held_at", { withTimezone: true }),
    holdReason: text("hold_reason"),
    heldByName: text("held_by_name"),
    /** Times it was reopened after closing. */
    reopenCount: integer("reopen_count").notNull().default(0),
    /** The member's rating of the help, 1 to 5, asked in their DMs on closing. */
    rating: integer("rating"),
    ratingComment: text("rating_comment"),
    ratedAt: timestamp("rated_at", { withTimezone: true }),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by"),
    closedByName: text("closed_by_name"),
    closeReason: text("close_reason"),
    /** Opened by DMing Garrison: the member isn't in the channel, messages are relayed. */
    viaDm: boolean("via_dm").notNull().default(false),
    /** The Discord channel was deleted after closing. */
    channelGone: boolean("channel_gone").notNull().default(false),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("tickets_guild_number").on(t.guildId, t.number),
    index("tickets_guild_status").on(t.guildId, t.status, t.lastMessageAt),
    index("tickets_channel").on(t.channelId),
    index("tickets_expires").on(t.expiresAt),
    index("tickets_guild_opened").on(t.guildId, t.openedAt),
    check("tickets_last_from", sql`${t.lastFrom} IS NULL OR ${t.lastFrom} IN ('member', 'staff')`),
    check("tickets_rating", sql`${t.rating} IS NULL OR ${t.rating} BETWEEN 1 AND 5`),
  ],
).enableRLS();

export interface TicketAttachment {
  name: string;
  url: string;
}

/**
 * A ticket's transcript: what was written in its channel, plus Garrison's own
 * lines (opened, claimed, closed) with kind 'event'. Removed with the ticket.
 */
export const ticketMessages = pgTable(
  "ticket_messages",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().default("message"),
    discordMessageId: text("discord_message_id"),
    authorId: text("author_id"),
    authorName: text("author_name").notNull(),
    staff: boolean("staff").notNull().default(false),
    content: text("content").notNull().default(""),
    attachments: jsonb("attachments")
      .$type<TicketAttachment[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    editedAt: timestamp("edited_at", { withTimezone: true }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("ticket_messages_ticket").on(t.ticketId, t.id),
    index("ticket_messages_guild").on(t.guildId, t.id),
    uniqueIndex("ticket_messages_discord").on(t.discordMessageId),
    check("ticket_messages_kind", sql`${t.kind} IN ('message', 'event')`),
    check("ticket_messages_length", sql`length(${t.content}) <= 6000`),
  ],
).enableRLS();

/** Staff notes on a ticket, written on the dashboard. The member never sees them. */
export const ticketNotes = pgTable(
  "ticket_notes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => tickets.id, { onDelete: "cascade" }),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    authorId: text("author_id").notNull(),
    authorName: text("author_name").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ticket_notes_ticket").on(t.ticketId, t.id),
    index("ticket_notes_guild").on(t.guildId),
    check("ticket_notes_length", sql`length(${t.body}) BETWEEN 1 AND 2000`),
  ],
).enableRLS();

export type TicketSettingsRow = typeof ticketSettings.$inferSelect;
export type TicketPanelPost = typeof ticketPanelPosts.$inferSelect;
export type Ticket = typeof tickets.$inferSelect;
export type TicketMessage = typeof ticketMessages.$inferSelect;
export type TicketNote = typeof ticketNotes.$inferSelect;

// ---------------------------------------------------------------------------
// Stream and video alerts (Beacon)
// ---------------------------------------------------------------------------

/** A server's alert feeds, edited on the dashboard as one value (with history and undo). */
export const alertSettings = pgTable(
  "alert_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    feeds: jsonb("feeds").$type<AlertFeed[]>().notNull().default(sql`'[]'::jsonb`),
    /** Members asking for their stream (alerts.ts StreamRequestsConfig). */
    requestsEnabled: boolean("requests_enabled").notNull().default(false),
    requestReviewChannelId: text("request_review_channel_id"),
    requestAlertChannelId: text("request_alert_channel_id"),
    requestRoleId: text("request_role_id"),
    requestPanelTitle: text("request_panel_title"),
    requestPanelBody: text("request_panel_body"),
    /** Where Garrison posted the request panel (the bot records it). */
    requestPanelChannelId: text("request_panel_channel_id"),
    requestPanelMessageId: text("request_panel_message_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "alert_feeds_list",
      sql`jsonb_typeof(${t.feeds}) = 'array' AND jsonb_array_length(${t.feeds}) <= 25`,
    ),
  ],
).enableRLS();

/**
 * A member asking for their stream to be announced (alerts.ts). Staff approve it (it becomes a
 * stream alert) or decline it, from the card or the dashboard; one waiting request per member.
 * Decided ones are deleted after STREAM_REQUESTS_DAYS.
 */
export const streamRequests = pgTable(
  "stream_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    username: text("username").notNull(),
    provider: text("provider").notNull(),
    handle: text("handle").notNull(),
    note: text("note"),
    /** waiting, approved or declined. */
    status: text("status").notNull().default("waiting"),
    decidedBy: text("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    /** The staff card. */
    channelId: text("channel_id"),
    messageId: text("message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("stream_requests_recent").on(t.guildId, t.status, t.createdAt),
    uniqueIndex("stream_requests_one_waiting")
      .on(t.guildId, t.userId)
      .where(sql`${t.status} = 'waiting'`),
    check("stream_requests_status", sql`${t.status} IN ('waiting', 'approved', 'declined')`),
  ],
).enableRLS();

export type StreamRequest = typeof streamRequests.$inferSelect;

/**
 * What the bot last saw for each feed, written by the bot. The last item is
 * swapped in with a conditional update before posting, so it's posted once.
 */
export const alertState = pgTable(
  "alert_state",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    feedId: text("feed_id").notNull(),
    /** A YouTube @handle resolved to its channel ID. */
    resolvedId: text("resolved_id"),
    /** The Twitch stream ID or YouTube video ID last posted (or first seen). */
    lastItemId: text("last_item_id"),
    liveSince: timestamp("live_since", { withTimezone: true }),
    /** Why the feed isn't working, in a word: not_found, not_configured. */
    problem: text("problem"),
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    postedAt: timestamp("posted_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.feedId] })],
).enableRLS();

export type AlertStateRow = typeof alertState.$inferSelect;

/**
 * Twitch subscriber roles (best bot item 10): the streamer a server connected, and the role its
 * subscribers get. The streamer's own token is used once, at connecting, and never stored;
 * Twitch then tells Garrison about new and ended subscriptions (EventSub).
 */
export const twitchSubRoles = pgTable(
  "twitch_sub_roles",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    broadcasterId: text("broadcaster_id").notNull(),
    broadcasterLogin: text("broadcaster_login").notNull(),
    /** Given to members whose linked Twitch account subscribes. Null: none yet. */
    roleId: text("role_id"),
    /** active, or revoked when the streamer took Garrison's access away on Twitch. */
    status: text("status").notNull().default("active"),
    connectedBy: text("connected_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("twitch_sub_roles_broadcaster").on(t.broadcasterId),
    check("twitch_sub_roles_status", sql`${t.status} IN ('active', 'revoked')`),
  ],
).enableRLS();
export type TwitchSubRole = typeof twitchSubRoles.$inferSelect;

/** Who subscribes to a connected streamer, by Twitch user ID, as Twitch last said. */
export const twitchSubscribers = pgTable(
  "twitch_subscribers",
  {
    broadcasterId: text("broadcaster_id").notNull(),
    userId: text("user_id").notNull(),
    /** 1000, 2000 or 3000. */
    tier: text("tier").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.broadcasterId, t.userId] })],
).enableRLS();

// ---------------------------------------------------------------------------
// Giveaways (Spoils)
// ---------------------------------------------------------------------------

export const giveawayStatus = pgEnum("giveaway_status", ["running", "ended", "cancelled"]);

/** A giveaway, started from the dashboard and run by the bot. */
export const giveaways = pgTable(
  "giveaways",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    /** The card in Discord. Null until it's posted. */
    messageId: text("message_id"),
    prize: text("prize").notNull(),
    description: text("description"),
    winners: integer("winners").notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    status: giveawayStatus("status").notNull().default("running"),
    hostId: text("host_id").notNull(),
    hostName: text("host_name").notNull(),
    requiredRoleId: text("required_role_id"),
    minLevel: integer("min_level"),
    bonusRoles: jsonb("bonus_roles").$type<BonusRole[]>().notNull().default(sql`'[]'::jsonb`),
    accent: text("accent"),
    winnerIds: text("winner_ids").array().notNull().default(sql`'{}'::text[]`),
    /** Everyone drawn so far, across rerolls, so "Draw again" never picks someone twice. */
    drawnIds: text("drawn_ids").array().notNull().default(sql`'{}'::text[]`),
    /** Start the same giveaway again as soon as this one is drawn (Pro). */
    repeat: boolean("repeat").notNull().default(false),
    /** Pro: one thing to answer to enter; the answers are kept with the entries. */
    question: text("question"),
    /** Entries as last shown on the card, so it's edited only when the count changes. */
    shownEntries: integer("shown_entries").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
  },
  (t) => [
    index("giveaways_guild").on(t.guildId, t.createdAt),
    index("giveaways_due").on(t.status, t.endsAt),
    check("giveaways_winners", sql`${t.winners} BETWEEN 1 AND 20`),
  ],
).enableRLS();

/** Who entered, and with how many entries (bonus roles add more). */
export const giveawayEntries = pgTable(
  "giveaway_entries",
  {
    giveawayId: uuid("giveaway_id")
      .notNull()
      .references(() => giveaways.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    weight: integer("weight").notNull().default(1),
    /** Their answer to the giveaway's question, for staff handing the prize over. */
    answer: text("answer"),
    enteredAt: timestamp("entered_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.giveawayId, t.userId] }),
    check("giveaway_entries_weight", sql`${t.weight} BETWEEN 1 AND 31`),
  ],
).enableRLS();

export type Giveaway = typeof giveaways.$inferSelect;

// ---------------------------------------------------------------------------
// Starboard (Honors)
// ---------------------------------------------------------------------------

/** A server's starboard settings, one row, edited on the dashboard with history and undo. */
export const starboardSettings = pgTable(
  "starboard_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    channelId: text("channel_id"),
    emoji: text("emoji").notNull().default("⭐"),
    threshold: integer("threshold").notNull().default(3),
    selfStar: boolean("self_star").notNull().default(false),
    ignoredChannelIds: text("ignored_channel_ids").array().notNull().default(sql`'{}'::text[]`),
    accent: text("accent"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("starboard_threshold", sql`${t.threshold} BETWEEN 1 AND 50`)],
).enableRLS();

/**
 * A message on the starboard: IDs and the star count only, never its text. The
 * row is claimed before the repost, so a message is posted to the board once.
 */
export const starboardPosts = pgTable(
  "starboard_posts",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    messageId: text("message_id").notNull(),
    channelId: text("channel_id").notNull(),
    authorId: text("author_id").notNull(),
    /** The repost on the board. Null while it's being posted. */
    starMessageId: text("star_message_id"),
    stars: integer("stars").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.messageId] }),
    index("starboard_posts_recent").on(t.guildId, t.createdAt),
  ],
).enableRLS();

export type StarboardPost = typeof starboardPosts.$inferSelect;

// ---------------------------------------------------------------------------
// Watch: notes and appeals
// ---------------------------------------------------------------------------

/** Staff notes on a member. Members never see them. Removed notes are kept, marked removed. */
export const memberNotes = pgTable(
  "member_notes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    authorId: text("author_id").notNull(),
    authorName: text("author_name").notNull(),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    removedAt: timestamp("removed_at", { withTimezone: true }),
    removedBy: text("removed_by"),
  },
  (t) => [
    index("member_notes_guild_user").on(t.guildId, t.userId, t.id),
    check("member_notes_length", sql`length(${t.body}) BETWEEN 1 AND 1000`),
  ],
).enableRLS();

export const appealStatus = pgEnum("appeal_status", ["open", "accepted", "denied"]);

/** An appeal from someone with a case in the server, written on the public appeal page. */
export const appeals = pgTable(
  "appeals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    username: text("username").notNull(),
    caseNumber: integer("case_number"),
    body: text("body").notNull(),
    status: appealStatus("status").notNull().default("open"),
    /** What the staff told them, shown on the appeal page. */
    response: text("response"),
    reviewerId: text("reviewer_id"),
    reviewerName: text("reviewer_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    index("appeals_guild_status").on(t.guildId, t.status, t.createdAt),
    index("appeals_user").on(t.userId, t.guildId),
    check("appeals_body", sql`length(${t.body}) BETWEEN 20 AND 2000`),
    check("appeals_response", sql`${t.response} IS NULL OR length(${t.response}) <= 1000`),
  ],
).enableRLS();

export type MemberNote = typeof memberNotes.$inferSelect;
export type Appeal = typeof appeals.$inferSelect;

// ---------------------------------------------------------------------------
// Automod
// ---------------------------------------------------------------------------

/** A server's automod rules, one row, edited on the dashboard with history and undo. */
export const automodSettings = pgTable(
  "automod_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    /** Scam and phishing links: on by default, free, and independent of `enabled`. */
    scamLinks: boolean("scam_links").notNull().default(true),
    invites: boolean("invites").notNull().default(true),
    mentionLimit: integer("mention_limit").notNull().default(5),
    spamCount: integer("spam_count").notNull().default(6),
    spamSeconds: integer("spam_seconds").notNull().default(8),
    words: text("words").array().notNull().default(sql`'{}'::text[]`),
    action: text("action").notNull().default("delete"),
    timeoutMinutes: integer("timeout_minutes").notNull().default(10),
    exemptRoleIds: text("exempt_role_ids").array().notNull().default(sql`'{}'::text[]`),
    exemptChannelIds: text("exempt_channel_ids").array().notNull().default(sql`'{}'::text[]`),
    aiEnabled: boolean("ai_enabled").notNull().default(false),
    aiCategories: text("ai_categories")
      .array()
      .notNull()
      .default(sql`'{harassment,hate,sexual,selfharm}'::text[]`),
    aiStrictness: text("ai_strictness").notNull().default("medium"),
    /** Patterns Discord's own AutoMod blocks (Garrison keeps the rule in step). */
    regexPatterns: text("regex_patterns").array().notNull().default(sql`'{}'::text[]`),
    regexAllow: text("regex_allow").array().notNull().default(sql`'{}'::text[]`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("automod_patterns", sql`cardinality(${t.regexPatterns}) <= 10`),
    check("automod_regex_allow", sql`cardinality(${t.regexAllow}) <= 100`),
    check("automod_action", sql`${t.action} IN ('delete', 'warn', 'timeout')`),
    check("automod_strictness", sql`${t.aiStrictness} IN ('low', 'medium', 'high')`),
    check("automod_words", sql`cardinality(${t.words}) <= 250`),
  ],
).enableRLS();

// ---------------------------------------------------------------------------
// Server backups (Gatehouse)
// ---------------------------------------------------------------------------

export const backupKind = pgEnum("backup_kind", ["manual", "weekly"]);

/**
 * A server's layout saved by a member to copy into another server they own
 * (server-templates.ts). Owned by the member, not the server. Written by the bot.
 */
export const serverTemplates = pgTable(
  "server_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id").notNull(),
    name: text("name").notNull(),
    sourceGuildId: text("source_guild_id").notNull(),
    sourceGuildName: text("source_guild_name").notNull().default(""),
    data: jsonb("data").$type<ServerBackup>().notNull(),
    roleCount: integer("role_count").notNull().default(0),
    channelCount: integer("channel_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("server_templates_owner").on(t.ownerId, t.createdAt)],
).enableRLS();

export type ServerTemplate = typeof serverTemplates.$inferSelect;

/** A snapshot of a server's roles, channels and permissions (backups.ts). Written by the bot. */
export const serverBackups = pgTable(
  "server_backups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    kind: backupKind("kind").notNull().default("manual"),
    createdById: text("created_by_id"),
    createdByName: text("created_by_name"),
    data: jsonb("data").$type<ServerBackup>().notNull(),
    roleCount: integer("role_count").notNull().default(0),
    channelCount: integer("channel_count").notNull().default(0),
    /** Backup ID → new ID, for everything a restore recreated, so a second restore adds nothing. */
    restoredMap: jsonb("restored_map").$type<Record<string, string>>().notNull().default({}),
    restoredAt: timestamp("restored_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("server_backups_guild").on(t.guildId, t.createdAt)],
).enableRLS();

export type ServerBackupRow = typeof serverBackups.$inferSelect;

// ---------------------------------------------------------------------------
// Voice rooms (join to create)
// ---------------------------------------------------------------------------

/** A server's voice room settings, one row, edited on the dashboard with history and undo. */
export const voiceSettings = pgTable(
  "voice_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    creatorChannelIds: text("creator_channel_ids").array().notNull().default(sql`'{}'::text[]`),
    nameTemplate: text("name_template"),
    userLimit: integer("user_limit").notNull().default(0),
    categoryId: text("category_id"),
    /** Post the owner's controls in each new room's chat (voice-rooms.ts). */
    controls: boolean("controls").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("voice_user_limit", sql`${t.userLimit} BETWEEN 0 AND 99`)],
).enableRLS();

/** A room Garrison made: kept so a restart still knows which channels to tidy up. */
export const voiceRooms = pgTable(
  "voice_rooms",
  {
    channelId: text("channel_id").primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    ownerId: text("owner_id").notNull(),
    creatorChannelId: text("creator_channel_id").notNull(),
    /** The owner's control panel in the room's chat, updated when the room changes hands. */
    panelMessageId: text("panel_message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("voice_rooms_guild").on(t.guildId)],
).enableRLS();

export type VoiceRoom = typeof voiceRooms.$inferSelect;

/**
 * A member's answers to the verification questions, kept 30 days. The bot writes them (and
 * the decision, whether from the card's buttons or a dashboard request); the dashboard reads
 * them for the waiting list on Security.
 */
export const verifyAnswers = pgTable(
  "verify_answers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    username: text("username").notNull(),
    answers: jsonb("answers").$type<VerifyAnswer[]>().notNull(),
    /** waiting: for staff; verified: answering was enough; approved or denied by staff. */
    status: text("status").notNull(),
    decidedBy: text("decided_by"),
    channelId: text("channel_id"),
    messageId: text("message_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [
    check(
      "verify_answers_status",
      sql`${t.status} IN ('waiting', 'verified', 'approved', 'denied')`,
    ),
    index("verify_answers_guild").on(t.guildId, t.createdAt),
  ],
).enableRLS();

export type VerifyAnswersRow = typeof verifyAnswers.$inferSelect;

/**
 * The Discord AutoMod rule Garrison keeps for a server's patterns: its ID, what was last
 * sent (a hash, so an unchanged list isn't sent again), and Discord's answer. The bot's
 * own record; the dashboard reads it to say whether Discord accepted the patterns.
 */
export const automodRules = pgTable("automod_rules", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  ruleId: text("rule_id"),
  sent: text("sent").notNull(),
  /** Discord's refusal, in its words; null when it accepted. */
  error: text("error"),
  syncedAt: timestamp("synced_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export type AutomodRule = typeof automodRules.$inferSelect;

// ---------------------------------------------------------------------------
// Economy (docs/ECONOMY.md)
// ---------------------------------------------------------------------------

/** A server's currency, earning and shop: one row, edited on the dashboard with history. */
export const economySettings = pgTable(
  "economy_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    currency: jsonb("currency").$type<Currency>(),
    earn: jsonb("earn").$type<EarnRules>(),
    shop: jsonb("shop").$type<ShopItem[]>().notNull().default(sql`'[]'::jsonb`),
    staffChannelId: text("staff_channel_id"),
    noEarnChannelIds: text("no_earn_channel_ids").array().notNull().default(sql`'{}'::text[]`),
    /** The shop panel (economy.ts ShopPanelConfig); null text is the standard. */
    shopPanelTitle: text("shop_panel_title"),
    shopPanelBody: text("shop_panel_body"),
    /** Where Garrison posted it (the bot records it). */
    shopPanelChannelId: text("shop_panel_channel_id"),
    shopPanelMessageId: text("shop_panel_message_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "economy_shop_list",
      sql`jsonb_typeof(${t.shop}) = 'array' AND jsonb_array_length(${t.shop}) <= 50`,
    ),
  ],
).enableRLS();

/** A member's balance in one server. Never below zero; the bot alone changes it. */
export const wallets = pgTable(
  "wallets",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    balance: bigint("balance", { mode: "number" }).notNull().default(0),
    /** Days in a row the daily claim was taken, and when it last was (UTC day). */
    streak: integer("streak").notNull().default(0),
    lastDaily: date("last_daily"),
    /** Paid to other members today (UTC), for the daily cap. */
    paidToday: bigint("paid_today", { mode: "number" }).notNull().default(0),
    paidDay: date("paid_day"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.guildId, t.userId] }),
    index("wallets_rich").on(t.guildId, t.balance),
    check("wallets_balance", sql`${t.balance} >= 0`),
  ],
).enableRLS();

/**
 * Every change to a balance. Chatting and voice add up into one row per member per day
 * (`day`); everything else is a row of its own.
 */
export const economyLedger = pgTable(
  "economy_ledger",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    amount: bigint("amount", { mode: "number" }).notNull(),
    balanceAfter: bigint("balance_after", { mode: "number" }).notNull(),
    source: text("source").notNull(),
    reason: text("reason"),
    actorId: text("actor_id"),
    actorName: text("actor_name"),
    itemId: text("item_id"),
    day: date("day"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("economy_ledger_guild_at").on(t.guildId, t.at),
    index("economy_ledger_member").on(t.guildId, t.userId, t.at),
    uniqueIndex("economy_ledger_daily_sum")
      .on(t.guildId, t.userId, t.source, t.day)
      .where(sql`${t.day} IS NOT NULL`),
    check(
      "economy_ledger_source",
      sql`${t.source} IN ('chat', 'voice', 'daily', 'level', 'give', 'take', 'pay_in', 'pay_out', 'buy', 'refund', 'vote')`,
    ),
  ],
).enableRLS();

/** A shop purchase: a role given (and when it's taken back), or an item staff hand over. */
export const economyPurchases = pgTable(
  "economy_purchases",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    username: text("username").notNull(),
    itemId: text("item_id").notNull(),
    itemName: text("item_name").notNull(),
    price: bigint("price", { mode: "number" }).notNull(),
    kind: text("kind").notNull(),
    roleId: text("role_id"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    /** done: given; waiting: for staff; refunded; expired: a timed role taken back. */
    status: text("status").notNull(),
    decidedBy: text("decided_by"),
    channelId: text("channel_id"),
    messageId: text("message_id"),
    /** What the member answered to the item's question, for staff. Null: nothing asked. */
    answers: jsonb("answers").$type<VerifyAnswer[]>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("economy_purchases_item").on(t.guildId, t.itemId),
    index("economy_purchases_member").on(t.guildId, t.userId),
    check(
      "economy_purchases_status",
      sql`${t.status} IN ('done', 'waiting', 'refunded', 'expired')`,
    ),
  ],
).enableRLS();

// ---------------------------------------------------------------------------
// Votes for Garrison on bot lists (Top.gg, discordbotlist.com)
// ---------------------------------------------------------------------------

/**
 * One vote, from a bot list's webhook (the dashboard records it). The bot then pays the
 * server's vote reward, if any, and later reminds the voter when they can vote again (only if
 * they asked). `voteKey` is the site's own vote ID, so a webhook sent twice counts once.
 */
export const botVotes = pgTable(
  "bot_votes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    site: text("site").notNull(),
    voteKey: text("vote_key").notNull(),
    userId: text("user_id").notNull(),
    /** The server the vote link was opened from (Top.gg passes it back), if any. */
    guildId: text("guild_id"),
    /** 2 on Top.gg weekends, else 1. */
    weight: integer("weight").notNull().default(1),
    votedAt: timestamp("voted_at", { withTimezone: true }).notNull().defaultNow(),
    /** When the site lets them vote again. */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    /** Handled by the bot: paid where it counted, or nothing to pay. */
    rewardedAt: timestamp("rewarded_at", { withTimezone: true }),
    rewardGuildId: text("reward_guild_id"),
    rewardAmount: bigint("reward_amount", { mode: "number" }),
    /** AI assistant supplies the vote gave that server (grant_vote_supplies), capped a month. */
    rewardSupplies: integer("reward_supplies"),
    remindedAt: timestamp("reminded_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("bot_votes_key").on(t.site, t.voteKey),
    index("bot_votes_user").on(t.userId, t.votedAt),
    index("bot_votes_pending").on(t.votedAt).where(sql`${t.rewardedAt} IS NULL`),
    index("bot_votes_remind").on(t.expiresAt).where(sql`${t.remindedAt} IS NULL`),
    check("bot_votes_site", sql`${t.site} IN ('topgg', 'dbl')`),
    check("bot_votes_weight", sql`${t.weight} BETWEEN 1 AND 2`),
  ],
).enableRLS();

/**
 * A voter's choices: whether Garrison may DM them when they can vote again (off until they
 * press Remind me in /vote), and the server they last opened /vote in, where a vote from a
 * site that can't say which server it was for (discordbotlist.com) counts.
 */
export const voters = pgTable("voters", {
  userId: text("user_id").primaryKey(),
  remind: boolean("remind").notNull().default(false),
  guildId: text("guild_id"),
  guildAt: timestamp("guild_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export type BotVote = typeof botVotes.$inferSelect;
export type Voter = typeof voters.$inferSelect;

export type Wallet = typeof wallets.$inferSelect;
export type LedgerRow = typeof economyLedger.$inferSelect;
export type Purchase = typeof economyPurchases.$inferSelect;

// ---------------------------------------------------------------------------
// Shared Insights (a read-only link to a server's counts and charts)
// ---------------------------------------------------------------------------

/**
 * A server's Insights share link: one per server, made, replaced or stopped by a manager.
 * The token is kept so managers can copy the link again; it opens counts and charts only.
 */
export const insightsShares = pgTable("insights_shares", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  /** Other sites (Notion, a wiki) may show it in a frame. */
  embed: boolean("embed").notNull().default(false),
  createdBy: text("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

export type InsightsShare = typeof insightsShares.$inferSelect;

// ---------------------------------------------------------------------------
// Invite tracker (labels on a server's invites)
// ---------------------------------------------------------------------------

/** A server's invite labels, one list, edited on the dashboard with history and undo. */
export const inviteSettings = pgTable(
  "invite_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    labels: jsonb("labels").$type<InviteLabel[]>().notNull().default(sql`'[]'::jsonb`),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "invite_labels_list",
      sql`jsonb_typeof(${t.labels}) = 'array' AND jsonb_array_length(${t.labels}) <= 100`,
    ),
  ],
).enableRLS();

// ---------------------------------------------------------------------------
// Server stats (channels whose names show a count)
// ---------------------------------------------------------------------------

/** A server's stat counters, one row, edited on the dashboard with history and undo. */
export const statsSettings = pgTable(
  "stats_settings",
  {
    guildId: text("guild_id")
      .primaryKey()
      .references(() => guilds.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    counters: jsonb("counters").$type<StatCounter[]>().notNull().default(sql`'[]'::jsonb`),
    categoryId: text("category_id"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "stats_counters_list",
      sql`jsonb_typeof(${t.counters}) = 'array' AND jsonb_array_length(${t.counters}) <= 10`,
    ),
  ],
).enableRLS();

/**
 * The channel each counter shows in, and what it last said: the bot's own record, so it
 * renames the same channel, knows which ones it made (and may delete), and the dashboard
 * can show the names as they are in Discord. Key "_category" is the category it made.
 */
export const statChannels = pgTable(
  "stat_channels",
  {
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    counterKey: text("counter_key").notNull(),
    channelId: text("channel_id").notNull(),
    /** Garrison made it, so Garrison removes it when the counter goes. */
    made: boolean("made").notNull().default(true),
    name: text("name").notNull().default(""),
    count: integer("count"),
    renamedAt: timestamp("renamed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.guildId, t.counterKey] })],
).enableRLS();

export type StatChannel = typeof statChannels.$inferSelect;

// ---------------------------------------------------------------------------
// Suggestions
// ---------------------------------------------------------------------------

/** A server's suggestions settings, one row, edited on the dashboard with history and undo. */
export const suggestionSettings = pgTable("suggestion_settings", {
  guildId: text("guild_id")
    .primaryKey()
    .references(() => guilds.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(false),
  channelId: text("channel_id"),
  anonymous: boolean("anonymous").notNull().default(false),
  /** The panel members press to suggest; null is the standard text (suggestions.ts). */
  panelTitle: text("panel_title"),
  panelBody: text("panel_body"),
  buttonLabel: text("button_label"),
  /** The form its button opens; null or empty is the standard two questions. */
  questions: jsonb("questions").$type<VerifyQuestion[]>(),
  /** Post the panel again under each new suggestion, so it stays at the bottom. */
  panelSticky: boolean("panel_sticky").notNull().default(true),
  /** Where Garrison posted the panel (the bot records it). */
  panelChannelId: text("panel_channel_id"),
  panelMessageId: text("panel_message_id"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}).enableRLS();

/**
 * A member's suggestion: the text they posted (meant to be public, shown on the card), the
 * vote counts, its status and the staff note. Numbered per server.
 */
export const suggestions = pgTable(
  "suggestions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    authorId: text("author_id").notNull(),
    authorName: text("author_name").notNull(),
    /** The idea itself: the form's first answer, or what /suggest was given. */
    text: text("text").notNull(),
    /** Every answer from the panel's form, labelled, for the card; null from /suggest. */
    answers: jsonb("answers").$type<VerifyAnswer[]>(),
    anonymous: boolean("anonymous").notNull().default(false),
    status: text("status").notNull().default("open"),
    up: integer("up").notNull().default(0),
    down: integer("down").notNull().default(0),
    channelId: text("channel_id"),
    messageId: text("message_id"),
    staffNote: text("staff_note"),
    decidedBy: text("decided_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("suggestions_number").on(t.guildId, t.number),
    index("suggestions_recent").on(t.guildId, t.status, t.createdAt),
    check("suggestions_status", sql`${t.status} IN ('open', 'planned', 'done', 'declined')`),
    check("suggestions_text", sql`length(${t.text}) BETWEEN 1 AND 1000`),
  ],
).enableRLS();

export type Suggestion = typeof suggestions.$inferSelect;

/** One vote per member per suggestion: +1 for, -1 against. */
export const suggestionVotes = pgTable(
  "suggestion_votes",
  {
    suggestionId: uuid("suggestion_id")
      .notNull()
      .references(() => suggestions.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    value: integer("value").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.suggestionId, t.userId] }),
    check("suggestion_votes_value", sql`${t.value} IN (-1, 1)`),
  ],
).enableRLS();

// ---------------------------------------------------------------------------
// Staff support tools
// ---------------------------------------------------------------------------

/**
 * Warnings and errors from the bot and the dashboard, for the staff error log (30 days,
 * operations_prune). `code` is what the member sees ("Ref K7QX2M" in Discord; Next's digest on
 * the dashboard's error card), so support can find the exact one. No message content: the
 * detail is the redacted log data (ids, names of steps, the error and its stack).
 */
export const errorEvents = pgTable(
  "error_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    code: text("code").notNull(),
    source: text("source").notNull(),
    level: text("level").notNull(),
    message: text("message").notNull(),
    /** Same problem, same fingerprint: the message with ids and numbers taken out. */
    fingerprint: text("fingerprint").notNull(),
    /** The command, button, sweep step or page it happened in. */
    context: text("context"),
    guildId: text("guild_id"),
    userId: text("user_id"),
    detail: text("detail"),
    /** The version running (bot or dashboard), when known. */
    release: text("release"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("error_events_code").on(t.code),
    index("error_events_time").on(t.createdAt),
    index("error_events_guild").on(t.guildId, t.createdAt),
    index("error_events_fingerprint").on(t.fingerprint, t.createdAt),
    check("error_events_source", sql`${t.source} IN ('bot', 'web')`),
    check("error_events_level", sql`${t.level} IN ('error', 'warn')`),
    check(
      "error_events_sizes",
      sql`length(${t.code}) <= 40 AND length(${t.message}) <= 500 AND length(${t.fingerprint}) <= 64 AND coalesce(length(${t.context}), 0) <= 120 AND coalesce(length(${t.detail}), 0) <= 4000 AND coalesce(length(${t.release}), 0) <= 64`,
    ),
  ],
).enableRLS();
export type ErrorEvent = typeof errorEvents.$inferSelect;
export type NewErrorEvent = typeof errorEvents.$inferInsert;

/**
 * What Garrison staff looked at and did on the staff pages (kept a year, operations_prune).
 * Written by the dashboard only; nobody edits or removes a row.
 */
export const staffAudit = pgTable(
  "staff_audit",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    staffId: text("staff_id").notNull(),
    staffName: text("staff_name").notNull(),
    /** "view" for a page, else the action: "undo_setting", "retry_request", ... */
    action: text("action").notNull(),
    /** What it was about: a server, a user, an error, or a staff page. */
    targetKind: text("target_kind").notNull(),
    targetId: text("target_id"),
    detail: text("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("staff_audit_time").on(t.createdAt),
    index("staff_audit_target").on(t.targetKind, t.targetId, t.createdAt),
    check("staff_audit_kind", sql`${t.targetKind} IN ('guild', 'user', 'error', 'page')`),
    check(
      "staff_audit_sizes",
      sql`length(${t.action}) <= 40 AND length(${t.staffName}) <= 100 AND coalesce(length(${t.targetId}), 0) <= 64 AND coalesce(length(${t.detail}), 0) <= 1000`,
    ),
  ],
).enableRLS();
export type StaffAuditRow = typeof staffAudit.$inferSelect;

/**
 * The bot's background jobs (each sweep step, the dashboard request queue, the health
 * snapshot): when each last ran, worked and failed, for /staff/system. One row per job, kept
 * current by the bot; a job is overdue when it hasn't worked in three of its periods.
 */
export const jobRuns = pgTable(
  "job_runs",
  {
    name: text("name").primaryKey(),
    /** How often it should run, in milliseconds. */
    everyMs: integer("every_ms").notNull(),
    lastStartedAt: timestamp("last_started_at", { withTimezone: true }),
    lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
    lastErrorAt: timestamp("last_error_at", { withTimezone: true }),
    lastError: text("last_error"),
    lastMs: integer("last_ms"),
    runs: bigint("runs", { mode: "number" }).notNull().default(0),
    errors: bigint("errors", { mode: "number" }).notNull().default(0),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "job_runs_sizes",
      sql`length(${t.name}) <= 80 AND coalesce(length(${t.lastError}), 0) <= 500`,
    ),
  ],
).enableRLS();
export type JobRun = typeof jobRuns.$inferSelect;

/**
 * The webhooks other services send the dashboard (Stripe, Twitch, Top.gg, discordbotlist.com):
 * the last good and bad delivery, and bad ones in a row, so a silently broken one shows up.
 */
export const webhookHealth = pgTable(
  "webhook_health",
  {
    source: text("source").primaryKey(),
    lastOkAt: timestamp("last_ok_at", { withTimezone: true }),
    lastFailAt: timestamp("last_fail_at", { withTimezone: true }),
    lastFail: text("last_fail"),
    failsInRow: integer("fails_in_row").notNull().default(0),
    oks: bigint("oks", { mode: "number" }).notNull().default(0),
    fails: bigint("fails", { mode: "number" }).notNull().default(0),
  },
  (t) => [
    check("webhook_health_source", sql`${t.source} IN ('stripe', 'twitch', 'topgg', 'dbl')`),
    check("webhook_health_sizes", sql`coalesce(length(${t.lastFail}), 0) <= 300`),
  ],
).enableRLS();
export type WebhookHealth = typeof webhookHealth.$inferSelect;

/** Each version of the bot and the dashboard, when it was first seen running. */
export const releases = pgTable(
  "releases",
  {
    component: text("component").notNull(),
    version: text("version").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.component, t.version] }),
    check("releases_component", sql`${t.component} IN ('bot', 'web')`),
    check("releases_version", sql`length(${t.version}) BETWEEN 1 AND 64`),
  ],
).enableRLS();
export type Release = typeof releases.$inferSelect;

/**
 * Kill switches (S5): an area of Garrison paused by staff, for every server (`guild_id` '') or
 * one. The bot answers paused commands, buttons and requests with a short note and skips the
 * area's sweeps. Written only through staff_set_switch().
 */
export const platformSwitches = pgTable(
  "platform_switches",
  {
    area: text("area").notNull(),
    guildId: text("guild_id").notNull().default(""),
    reason: text("reason").notNull(),
    setBy: text("set_by").notNull(),
    setAt: timestamp("set_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.area, t.guildId] }),
    check("platform_switches_sizes", sql`length(${t.area}) <= 40 AND length(${t.reason}) <= 300`),
  ],
).enableRLS();
export type PlatformSwitch = typeof platformSwitches.$inferSelect;

/** The one maintenance banner on the dashboard and /status. Written by staff_set_notice(). */
export const platformNotice = pgTable(
  "platform_notice",
  {
    id: integer("id").primaryKey().default(1),
    message: text("message").notNull(),
    tone: text("tone").notNull().default("info"),
    /** Shown until then; null: until cleared. */
    until: timestamp("until", { withTimezone: true }),
    setBy: text("set_by").notNull(),
    setAt: timestamp("set_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("platform_notice_one", sql`${t.id} = 1`),
    check("platform_notice_tone", sql`${t.tone} IN ('info', 'warn')`),
    check("platform_notice_sizes", sql`length(${t.message}) BETWEEN 1 AND 300`),
  ],
).enableRLS();
export type PlatformNotice = typeof platformNotice.$inferSelect;

/**
 * Servers and people Garrison refuses (S5): it leaves a blocked server (and leaves again if
 * re-added) and ignores a blocked person. Written only through staff_set_block().
 */
export const platformBlocks = pgTable(
  "platform_blocks",
  {
    kind: text("kind").notNull(),
    targetId: text("target_id").notNull(),
    reason: text("reason").notNull(),
    setBy: text("set_by").notNull(),
    setAt: timestamp("set_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.kind, t.targetId] }),
    check("platform_blocks_kind", sql`${t.kind} IN ('guild', 'user')`),
    check("platform_blocks_id", sql`${t.targetId} ~ '^[0-9]{17,20}$'`),
    check("platform_blocks_sizes", sql`length(${t.reason}) BETWEEN 1 AND 300`),
  ],
).enableRLS();
export type PlatformBlock = typeof platformBlocks.$inferSelect;

/** Notes Garrison staff keep about a server or a person, for the next time they ask (S6). */
export const staffNotes = pgTable(
  "staff_notes",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    targetKind: text("target_kind").notNull(),
    targetId: text("target_id").notNull(),
    body: text("body").notNull(),
    staffId: text("staff_id").notNull(),
    staffName: text("staff_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("staff_notes_target").on(t.targetKind, t.targetId, t.createdAt),
    check("staff_notes_kind", sql`${t.targetKind} IN ('guild', 'user')`),
    check(
      "staff_notes_sizes",
      sql`length(${t.body}) BETWEEN 1 AND 1000 AND length(${t.targetId}) <= 20 AND length(${t.staffName}) <= 100`,
    ),
  ],
).enableRLS();
export type StaffNote = typeof staffNotes.$inferSelect;

/** Saved replies for common fixes, each with the help page that explains it (S6). */
export const staffReplies = pgTable(
  "staff_replies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    helpUrl: text("help_url"),
    updatedBy: text("updated_by").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check(
      "staff_replies_sizes",
      sql`length(${t.title}) BETWEEN 1 AND 100 AND length(${t.body}) BETWEEN 1 AND 2000 AND coalesce(length(${t.helpUrl}), 0) <= 300`,
    ),
  ],
).enableRLS();
export type StaffReply = typeof staffReplies.$inferSelect;

/**
 * Where visitors come from: a garrisonbot.com visit with ?ref= (kind 'visit') and each Add to
 * Discord click through /add (kind 'add', ref 'direct' when there was none). The staff page
 * matches a new server to the add click just before it. Only the dashboard writes and reads it.
 */
export const referralEvents = pgTable(
  "referral_events",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    ref: text("ref").notNull(),
    kind: text("kind").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("referral_events_kind_at").on(t.kind, t.at),
    check("referral_events_kind", sql`${t.kind} IN ('visit', 'add')`),
    check("referral_events_ref", sql`${t.ref} ~ '^[a-z0-9][a-z0-9-]{0,39}$'`),
  ],
).enableRLS();
export type ReferralEvent = typeof referralEvents.$inferSelect;

// ---------------------------------------------------------------------------
// Leveling import (from another bot)
// ---------------------------------------------------------------------------

export interface RankImportSnapshot {
  userId: string;
  existed: boolean;
  xp: number;
  level: number;
  messages: number;
  username: string;
}

export interface RankImportDraftRow {
  userId: string;
  username: string;
  sourceLevel: number | null;
  sourceXp: number | null;
  messages: number | null;
  xp: number;
  level: number;
}

/** A preview waiting to be applied. The dashboard writes it; the bot reads it. */
export const rankImportDrafts = pgTable(
  "rank_import_drafts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    mode: text("mode").notNull(),
    keepHigher: boolean("keep_higher").notNull().default(true),
    rows: jsonb("rows").$type<RankImportDraftRow[]>().notNull(),
    skipped: integer("skipped").notNull().default(0),
    createdById: text("created_by_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    appliedAt: timestamp("applied_at", { withTimezone: true }),
  },
  (t) => [
    index("rank_import_drafts_guild").on(t.guildId, t.createdAt),
    check("rank_import_drafts_source", sql`${t.source} IN ('csv', 'mee6', 'lurkr')`),
    check("rank_import_drafts_mode", sql`${t.mode} IN ('keep_levels', 'keep_xp')`),
  ],
).enableRLS();

/** One applied import, with the XP it replaced so a manager can undo it. */
export const rankImports = pgTable(
  "rank_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    mode: text("mode").notNull(),
    members: integer("members").notNull(),
    snapshot: jsonb("snapshot").$type<RankImportSnapshot[]>().notNull(),
    appliedById: text("applied_by_id").notNull(),
    appliedByName: text("applied_by_name").notNull(),
    appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    undoneById: text("undone_by_id"),
  },
  (t) => [
    index("rank_imports_guild").on(t.guildId, t.appliedAt),
    check("rank_imports_source", sql`${t.source} IN ('csv', 'mee6', 'lurkr')`),
    check("rank_imports_mode", sql`${t.mode} IN ('keep_levels', 'keep_xp')`),
  ],
).enableRLS();

export type RankImportDraft = typeof rankImportDrafts.$inferSelect;
export type RankImport = typeof rankImports.$inferSelect;

// ---------------------------------------------------------------------------
// Tournaments and scrims
// ---------------------------------------------------------------------------

export const tournaments = pgTable(
  "tournaments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id"),
    hostId: text("host_id").notNull(),
    title: text("title").notNull(),
    kind: text("kind").notNull(),
    format: text("format").notNull(),
    status: text("status").notNull().default("signup"),
    maxEntrants: integer("max_entrants").notNull(),
    championId: uuid("champion_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
  },
  (t) => [
    index("tournaments_guild").on(t.guildId, t.createdAt),
    check("tournaments_kind", sql`${t.kind} IN ('players', 'teams')`),
    check("tournaments_format", sql`${t.format} IN ('single_elim', 'round_robin')`),
    check("tournaments_status", sql`${t.status} IN ('signup', 'live', 'done', 'cancelled')`),
    check("tournaments_title", sql`length(${t.title}) BETWEEN 1 AND 80`),
  ],
).enableRLS();

export const tournamentEntrants = pgTable(
  "tournament_entrants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tournamentId: uuid("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    captainId: text("captain_id").notNull(),
    name: text("name").notNull(),
    seed: integer("seed"),
    signedUpAt: timestamp("signed_up_at", { withTimezone: true }).notNull().defaultNow(),
    leftAt: timestamp("left_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("tournament_entrants_captain")
      .on(t.tournamentId, t.captainId)
      .where(sql`${t.leftAt} IS NULL`),
    uniqueIndex("tournament_entrants_name")
      .on(t.tournamentId, t.name)
      .where(sql`${t.leftAt} IS NULL`),
    check("tournament_entrants_name", sql`length(${t.name}) BETWEEN 1 AND 32`),
  ],
).enableRLS();

export const tournamentMatches = pgTable(
  "tournament_matches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tournamentId: uuid("tournament_id")
      .notNull()
      .references(() => tournaments.id, { onDelete: "cascade" }),
    round: integer("round").notNull(),
    slot: integer("slot").notNull(),
    homeId: uuid("home_id").references(() => tournamentEntrants.id, { onDelete: "set null" }),
    awayId: uuid("away_id").references(() => tournamentEntrants.id, { onDelete: "set null" }),
    winnerId: uuid("winner_id").references(() => tournamentEntrants.id, { onDelete: "set null" }),
    status: text("status").notNull().default("pending"),
    reportedById: text("reported_by_id"),
    reportedWinnerId: uuid("reported_winner_id"),
    confirmedById: text("confirmed_by_id"),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("tournament_matches_slot").on(t.tournamentId, t.round, t.slot),
    check(
      "tournament_matches_status",
      sql`${t.status} IN ('pending', 'reported', 'confirmed', 'bye')`,
    ),
  ],
).enableRLS();

export const scrims = pgTable(
  "scrims",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    guildId: text("guild_id")
      .notNull()
      .references(() => guilds.id, { onDelete: "cascade" }),
    channelId: text("channel_id").notNull(),
    messageId: text("message_id"),
    hostId: text("host_id").notNull(),
    homeName: text("home_name").notNull(),
    awayName: text("away_name").notNull(),
    awayCaptainId: text("away_captain_id").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    timezone: text("timezone").notNull(),
    note: text("note"),
    status: text("status").notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("scrims_guild_starts").on(t.guildId, t.startsAt),
    check("scrims_status", sql`${t.status} IN ('pending', 'accepted', 'declined', 'cancelled')`),
    check(
      "scrims_names",
      sql`length(${t.homeName}) BETWEEN 1 AND 32 AND length(${t.awayName}) BETWEEN 1 AND 32`,
    ),
  ],
).enableRLS();

export type Tournament = typeof tournaments.$inferSelect;
export type TournamentEntrant = typeof tournamentEntrants.$inferSelect;
export type TournamentMatch = typeof tournamentMatches.$inferSelect;
export type Scrim = typeof scrims.$inferSelect;
