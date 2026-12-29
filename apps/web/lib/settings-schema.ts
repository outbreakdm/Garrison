import { isValidTimeZone } from "@garrison/db";
import { z } from "zod";

/**
 * Form validation for dashboard settings. Ranges match the slash commands.
 * Channel IDs are checked for shape here and against the server's real
 * channels in the action. Pure, so it's unit tested.
 */

const snowflakeOrNone = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .refine((v) => v === null || /^\d{17,20}$/.test(v), "Pick a channel from the list.");

const checkbox = z.union([z.literal("on"), z.null(), z.undefined()]).transform((v) => v === "on");

const int = (min: number, max: number, label: string) =>
  z.coerce
    .number({ message: `${label} must be a number.` })
    .int(`${label} must be a whole number.`)
    .min(min, `${label} must be ${min} to ${max}.`)
    .max(max, `${label} must be ${min} to ${max}.`);

export const watchForm = z.object({
  logChannelId: snowflakeOrNone,
  dmMembers: checkbox,
  appealText: z
    .string()
    .trim()
    .max(300, "Appeal text can be 300 characters at most.")
    .transform((v) => v || null),
  appealsEnabled: checkbox,
});

export const gatehouseForm = z.object({
  alertChannelId: snowflakeOrNone,
  antiRaidEnabled: checkbox,
  raidJoinCount: int(3, 200, "Raid joins"),
  raidWindowSeconds: int(5, 600, "Raid window"),
  raidResponse: z.enum(["lockdown", "alert"], { message: "Pick what happens on a raid." }),
  autoUnlockMinutes: int(0, 1440, "Auto-unlock"),
  flagAccountAgeDays: int(0, 365, "Account age"),
  verifyRoleId: snowflakeOrNone,
  verifyMinAccountAgeDays: int(0, 365, "Verification account age"),
});

/** The Gatehouse page edits anti-raid and verification as two separate forms. */
export const antiRaidForm = gatehouseForm.pick({
  alertChannelId: true,
  antiRaidEnabled: true,
  raidJoinCount: true,
  raidWindowSeconds: true,
  raidResponse: true,
  autoUnlockMinutes: true,
  flagAccountAgeDays: true,
});
export const verificationForm = gatehouseForm
  .pick({
    verifyRoleId: true,
    verifyMinAccountAgeDays: true,
  })
  .extend({ verifyWeb: checkbox });

/** Staff roles come from a multi-select: up to 10 distinct role IDs. */
export function parseStaffRoles(form: FormData) {
  const ids = form
    .getAll("staffRoleIds")
    .map((v) => String(v))
    .filter(Boolean);
  if (ids.length > 10 || !ids.every((id) => /^\d{17,20}$/.test(id))) return null;
  return [...new Set(ids)];
}

export const REWARD_ROWS = 10;

/** Level rewards: rows reward{i}_level / reward{i}_role. Blank rows are dropped. */
export function parseRewards(form: FormData) {
  const out: { level: number; roleId: string }[] = [];
  for (let i = 0; i < REWARD_ROWS; i++) {
    const level = String(form.get(`reward${i}_level`) ?? "").trim();
    const roleId = String(form.get(`reward${i}_role`) ?? "").trim();
    if (!level && !roleId) continue;
    const n = Number(level);
    if (!Number.isInteger(n) || n < 1 || n > 500) return { ok: false as const, error: "level" };
    if (!/^\d{17,20}$/.test(roleId)) return { ok: false as const, error: "role" };
    if (out.some((r) => r.level === n)) return { ok: false as const, error: "duplicate" };
    out.push({ level: n, roleId });
  }
  return { ok: true as const, value: out };
}

export const opsForm = z.object({
  timezone: z
    .string()
    .trim()
    .max(64)
    .refine(isValidTimeZone, "That isn't a time zone. Use a name like America/Chicago."),
  language: z.enum(["en", "es", "pt", "de", "fr"]).default("en"),
});

export const ranksForm = z
  .object({
    enabled: checkbox,
    voiceXp: checkbox,
    announce: z.enum(["off", "same_channel", "channel"], { message: "Pick where level-ups go." }),
    announceChannelId: snowflakeOrNone,
  })
  .refine((v) => v.announce !== "channel" || v.announceChannelId !== null, {
    message: "Pick the channel for level-up messages.",
    path: ["announceChannelId"],
  })
  // Only keep a channel when it's used, so history doesn't show a stale one.
  .transform((v) => ({
    ...v,
    announceChannelId: v.announce === "channel" ? v.announceChannelId : null,
  }));

/**
 * What a leveling save changes. The settings are split over a switch in the page head, a row
 * and a popup, so only the fields the form owns (`own`, lib/autosave ownedFields) are read;
 * null means the form holds them all. The channel goes with where level-ups are posted.
 */
export function parseRanks(form: FormData, own: Set<string> | null) {
  const has = (k: string) => !own || own.has(k === "announceChannelId" ? "announce" : k);
  const raw = pick(form, ["enabled", "voiceXp", "announce", "announceChannelId"]);
  if (!has("announce")) Object.assign(raw, { announce: "off", announceChannelId: "" });
  if (raw.announce === "channel" && !raw.announceChannelId)
    return { ok: false as const, error: "announce_channel" };
  const parsed = ranksForm.safeParse({ ...raw, announceChannelId: raw.announceChannelId ?? "" });
  if (!parsed.success) return { ok: false as const, error: "range" };
  const patch: Partial<z.infer<typeof ranksForm>> = Object.fromEntries(
    Object.entries(parsed.data).filter(([k]) => has(k)),
  );
  return { ok: true as const, value: patch };
}

export const ledgerForm = z.object({
  channelId: snowflakeOrNone,
  // Matches /logs settings and the database check; ledger_prune() clamps to the same range.
  retentionDays: int(7, 365, "Keep events for"),
  keepMessageText: checkbox,
});

/** Choices offered on the ladder form. Anything else is refused, whatever the browser sends. */
export const LADDER_WINDOWS = [60, 360, 1440, 10080, 43200] as const;
export const LADDER_DURATIONS = [600, 3600, 21600, 86400, 604800, 2419200] as const;
export const LADDER_MAX_STEPS = 5;

const ladderStep = z
  .object({
    warnCount: int(1, 50, "Warnings"),
    windowMinutes: z.coerce
      .number()
      .refine((v) => (LADDER_WINDOWS as readonly number[]).includes(v), "Pick a time window."),
    action: z.enum(["timeout", "kick", "ban"], { message: "Pick an action." }),
    durationSeconds: z.coerce.number().nullable(),
  })
  .transform((s) => ({
    ...s,
    durationSeconds: s.action === "timeout" ? s.durationSeconds : null,
  }))
  .refine(
    (s) =>
      s.action !== "timeout" ||
      (LADDER_DURATIONS as readonly number[]).includes(s.durationSeconds ?? -1),
    "Pick how long the timeout lasts.",
  );

/**
 * The ladder form posts LADDER_MAX_STEPS rows as step0_warns, step0_window,
 * step0_action, step0_duration… A row with no warnings or no action is empty
 * and dropped; the rest must be valid, with different warning counts.
 */
export function parseLadder(form: FormData) {
  const rows: unknown[] = [];
  for (let i = 0; i < LADDER_MAX_STEPS; i++) {
    const warns = String(form.get(`step${i}_warns`) ?? "").trim();
    const action = String(form.get(`step${i}_action`) ?? "");
    if (!warns || !action) continue;
    const duration = String(form.get(`step${i}_duration`) ?? "");
    rows.push({
      warnCount: warns,
      windowMinutes: String(form.get(`step${i}_window`) ?? ""),
      action,
      durationSeconds: duration === "" ? null : duration,
    });
  }
  return z
    .array(ladderStep)
    .max(LADDER_MAX_STEPS)
    .refine(
      (steps) => new Set(steps.map((s) => s.warnCount)).size === steps.length,
      "Each step needs a different number of warnings.",
    )
    .safeParse(rows);
}

const span = (seconds: number) =>
  seconds % 86400 === 0
    ? `${seconds / 86400} d`
    : seconds % 3600 === 0
      ? `${seconds / 3600} h`
      : `${seconds / 60} min`;

export const windowText = (minutes: number) =>
  minutes <= 2880 && minutes % 60 === 0 ? `${minutes / 60} h` : span(minutes * 60);
export const durationText = span;

/** "3 in 24 h: timeout 1 h; 5 in 7 d: ban", for history entries. */
export function ladderText(value: unknown) {
  if (!Array.isArray(value) || value.length === 0) return "no steps";
  return value
    .map(
      (r: {
        warnCount: number;
        windowMinutes: number;
        action: string;
        durationSeconds: number | null;
      }) =>
        `${r.warnCount} in ${windowText(r.windowMinutes)}: ${r.action}${r.action === "timeout" && r.durationSeconds ? ` ${durationText(r.durationSeconds)}` : ""}`,
    )
    .join("; ");
}

/** Read only the expected keys from FormData, so extra fields are ignored rather than trusted. */
export function pick(form: FormData, keys: readonly string[]) {
  return Object.fromEntries(keys.map((k) => [k, form.get(k) ?? undefined]));
}

/**
 * Read only the fields a form owns (`_fields`), so a popup or a switch saves its own part and
 * everything else keeps its stored value. A plain full form owns every field.
 */
export function readOwn<S extends z.ZodRawShape>(
  schema: z.ZodObject<S>,
  form: FormData,
  own: ReadonlySet<string> | null,
) {
  const keys = Object.keys(schema.shape).filter((k) => !own || own.has(k));
  return schema
    .pick(Object.fromEntries(keys.map((k) => [k, true])) as never)
    .safeParse(pick(form, keys)) as z.ZodSafeParseResult<Partial<z.output<z.ZodObject<S>>>>;
}

/** Human labels for history entries. */
export const FIELD_LABELS: Record<string, string> = {
  "access.grants": "Dashboard access",
  "access.groups": "Access groups",
  "members.showYou": "Member pages: You",
  "members.showRecord": "Member pages: Your record",
  "members.publicPage": "Public page",
  "members.publicLeaderboard": "Public page: leaderboard",
  "members.publicSlug": "Public page: address",
  "members.publicAbout": "Public page: About",
  "members.publicInvite": "Public page: Join button",
  "rally.lfgPanelTitle": "Group panel: title",
  "rally.lfgPanelBody": "Group panel: text",
  "rally.lfgPanelTemplates": "Group panel: games",
  "rally.lfgPanelOther": "Group panel: other games",
  "rally.lfgPanelSticky": "Group panel: stays at the bottom",
  "welcome.joinImageAlone": "Welcome image: sent without a card",
  "welcome.joinImagePing": "Welcome image: mentions the member",
  "welcome.joinImageTop": "Welcome image: top line",
  "welcome.joinImageBottom": "Welcome image: bottom line",
  "alerts.requestsEnabled": "Stream requests",
  "alerts.requestReviewChannelId": "Stream requests: review channel",
  "alerts.requestAlertChannelId": "Stream requests: alert channel",
  "alerts.requestRoleId": "Stream requests: role",
  "alerts.requestPanelTitle": "Stream request panel: title",
  "alerts.requestPanelBody": "Stream request panel: text",
  "automod.scamLinks": "Automod: scam links",
  "suggestions.panelTitle": "Suggestions panel: title",
  "suggestions.panelBody": "Suggestions panel: text",
  "suggestions.buttonLabel": "Suggestions panel: button",
  "suggestions.questions": "Suggestions: questions",
  "suggestions.panelSticky": "Suggestions panel: stays at the bottom",
  "economy.shopPanelTitle": "Shop panel: title",
  "economy.shopPanelBody": "Shop panel: text",
  "tickets.ratings": "Ticket ratings",
  "tickets.replyTargetMinutes": "Tickets: reply target",
  logChannelId: "Log channel",
  dmMembers: "DM members",
  appealText: "Appeal text",
  alertChannelId: "Alert channel",
  antiRaidEnabled: "Anti-raid",
  raidJoinCount: "Raid joins",
  raidWindowSeconds: "Raid window (s)",
  raidResponse: "On a raid",
  autoUnlockMinutes: "Auto-unlock (min)",
  flagAccountAgeDays: "Flag accounts under (days)",
  timezone: "Time zone",
  language: "Language",
  trackAttendance: "Track attendance",
  voiceXp: "XP for voice",
  boosts: "XP boosts",
  statRoles: "Roles from game stats",
  staffRoleIds: "Staff roles",
  verifyRoleId: "Verified role",
  verifyMinAccountAgeDays: "Verify: min account age (days)",
  rewards: "Level rewards",
  appealsEnabled: "Appeals page",
  verifyWeb: "Verify on the website",
  verifyQuestions: "Verify: questions",
  verifyIntro: "Verify: intro",
  verifyReview: "Verify: staff approve",
  verifyAnswersChannelId: "Verify: answers channel",
  backupWeekly: "Weekly backups",
  enabled: "On",
  "ranks.enabled": "Leveling",
  "ranks.card": "Rank card",
  announce: "Level-ups",
  announceChannelId: "Level-up channel",
  channelId: "Channel",
  "ledger.channelId": "Log channel",
  "watch.logChannelId": "Moderation log channel",
  "suggestions.enabled": "Suggestions",
  "suggestions.channelId": "Suggestions channel",
  "suggestions.anonymous": "Anonymous suggestions",
  "voice.enabled": "Voice rooms",
  "voice.creatorChannelIds": "Voice rooms: “New room” channels",
  "voice.nameTemplate": "Voice rooms: room name",
  "voice.userLimit": "Voice rooms: member limit",
  "voice.controls": "Voice rooms: owner controls",
  "voice.categoryId": "Voice rooms: category",
  "invites.labels": "Invite labels",
  "applications.forms": "Application forms",
  "utilities.restoreRoles": "Roles back on rejoin",
  "utilities.restoreSkipRoleIds": "Roles never given back",
  "utilities.stickies": "Sticky messages",
  "utilities.clearing": "Self-clearing channels",
  "workflows.workflows": "Workflows",
  "reports.enabled": "Reports",
  "reports.channelId": "Reports channel",
  "reports.staffRoleId": "Reports: staff role",
  "fun.birthdaysEnabled": "Birthdays",
  "fun.birthdayChannelId": "Birthday channel",
  "fun.birthdayRoleId": "Birthday role",
  "fun.countingEnabled": "Counting",
  "fun.countingChannelId": "Counting channel",
  "economy.enabled": "Economy",
  "economy.currency": "Economy: currency",
  "economy.earn": "Economy: earning",
  "economy.shop": "Economy: shop",
  "economy.staffChannelId": "Economy: staff channel",
  "economy.noEarnChannelIds": "Economy: no-earning channels",
  "stats.enabled": "Server stats",
  "stats.counters": "Server stats: counters",
  "stats.categoryId": "Server stats: category",
  joinImage: "Welcome image",
  verifyChannelId: "Verify channel",
  nukeDeleteThreshold: "Anti-nuke: deletions",
  nukeBanThreshold: "Anti-nuke: bans",
  retentionDays: "Keep events (days)",
  keepMessageText: "Keep message text",
  rules: "Escalation ladder",
  templates: "LFG templates",
  menus: "Role menus",
  messages: "Messages",
  joinEnabled: "Welcome card",
  joinChannelId: "Welcome channel",
  joinCard: "Welcome card text",
  leaveEnabled: "Leave card",
  leaveChannelId: "Leave channel",
  leaveCard: "Leave card text",
  dmEnabled: "Welcome DM",
  dmCard: "Welcome DM text",
  joinRoleIds: "Roles on join",
  panels: "Ticket panels",
  card: "Rank card",
  feeds: "Stream alerts",
  "automod.enabled": "Automod",
  "automod.invites": "Automod: invites",
  "automod.mentionLimit": "Automod: most mentions",
  "automod.spamCount": "Automod: spam messages",
  "automod.spamSeconds": "Automod: spam window (s)",
  "automod.words": "Automod: blocked words",
  "automod.regexPatterns": "Automod: patterns",
  "automod.regexAllow": "Automod: always allowed",
  "automod.action": "Automod: after removing a message",
  "automod.timeoutMinutes": "Automod: timeout (min)",
  "automod.exemptRoleIds": "Automod: exempt roles",
  "automod.exemptChannelIds": "Automod: exempt channels",
  "automod.aiEnabled": "AI moderation",
  "automod.aiCategories": "AI moderation: looks for",
  "automod.aiStrictness": "AI moderation: strictness",
  "starboard.enabled": "Starboard",
  "starboard.channelId": "Starboard channel",
  "starboard.emoji": "Starboard emoji",
  "starboard.threshold": "Reactions needed",
  "starboard.selfStar": "Count the author's reaction",
  "starboard.ignoredChannelIds": "Starboard skips",
  "starboard.accent": "Starboard color",
  "messages.messages": "Saved messages",
  "messages.responders": "Auto-responders and tags",
  "tickets.staffRoleIds": "Ticket staff roles",
  "tickets.logChannelId": "Ticket log channel",
  parentId: "Tickets open in",
  maxOpen: "Open tickets per member",
  modmail: "Tickets by DM",
  pingStaff: "Ping staff on new tickets",
  autoAssign: "Auto-assign tickets",
};

type NamedTemplate = { id?: string; name?: string };

/** "Added Ranked; edited Mythic+; removed Raid", for history entries. */
export function templatesChangeText(from: unknown, to: unknown) {
  const a = (Array.isArray(from) ? from : []) as NamedTemplate[];
  const b = (Array.isArray(to) ? to : []) as NamedTemplate[];
  const byId = (list: NamedTemplate[]) => new Map(list.map((t) => [t.id, t]));
  const before = byId(a);
  const after = byId(b);
  const parts: string[] = [];
  const added = b.filter((t) => !before.has(t.id)).map((t) => t.name);
  const removed = a.filter((t) => !after.has(t.id)).map((t) => t.name);
  const edited = b
    .filter((t) => before.has(t.id) && JSON.stringify(before.get(t.id)) !== JSON.stringify(t))
    .map((t) => {
      const old = before.get(t.id)?.name;
      return old && old !== t.name ? `${old} (now ${t.name})` : t.name;
    });
  if (added.length) parts.push(`added ${added.join(", ")}`);
  if (edited.length) parts.push(`edited ${edited.join(", ")}`);
  if (removed.length) parts.push(`removed ${removed.join(", ")}`);
  const text = parts.join("; ") || "reordered";
  return text.charAt(0).toUpperCase() + text.slice(1);
}
