import { HELP, HELP_TOPICS } from "@garrison/db";

/**
 * What the dashboard search finds besides members and cases: every page and
 * every setting, with words people might type for them. Static and pure, so
 * it's unit tested and never touches the database.
 */
export interface SearchEntry {
  title: string;
  /** Where it lives, e.g. "Settings · Ranks". */
  where: string;
  /** Path under /servers/:id. */
  path: string;
  keywords: string;
}

const page = (
  path: string,
  title: string,
  plain: string | null,
  keywords: string,
): SearchEntry => ({
  title,
  where: plain ? `Page · ${plain}` : "Page",
  path,
  keywords,
});
/** Where each module's settings are edited: on that module's own page, already open. */
const PANELS: Record<string, string> = {
  watch: "/watch?edit=settings#settings",
  "anti-raid": "/gatehouse?edit=anti-raid#anti-raid",
  server: "/settings#server",
  ranks: "/ranks?edit=settings#settings",
  ledger: "/ledger?edit=settings#settings",
};
const setting = (panel: string, module: string, title: string, keywords: string): SearchEntry => ({
  title,
  where: `Settings · ${module}`,
  path: PANELS[panel] ?? "/settings",
  keywords,
});

/** Every Help entry, by its words, so a search for "how do I verify" finds it. */
const HELP_ENTRIES: SearchEntry[] = HELP_TOPICS.map((t) => ({
  title: HELP[t].title,
  where: "Help",
  path: `/help?edit=${t}`,
  keywords: `help how ${HELP[t].keywords}`,
}));

export const SEARCH_INDEX: SearchEntry[] = [
  page("", "Overview", null, "home dashboard stats health activity"),
  page(
    "/watch",
    "Moderation",
    null,
    "cases warn timeout kick ban mod escalation watch automod regex pattern regular expression filter",
  ),
  page("/gatehouse", "Security", null, "lockdown raid nuke verify quarantine gatehouse"),
  page("/ledger", "Logs", null, "audit log events history joins leaves ledger"),
  page("/rally", "Groups and raids", null, "lfg group raid ops roster signups rally"),
  page(
    "/rally/tournaments",
    "Tournaments",
    "Groups and raids",
    "tournament bracket scrim match captain signup elimination round robin",
  ),
  page(
    "/insights",
    "Insights",
    null,
    "insights analytics stats statistics growth activity active members messages joins leaves stay invites busiest hours channels csv",
  ),
  page(
    "/suggestions",
    "Suggestions",
    null,
    "suggestions ideas feedback vote upvote downvote poll board suggest forum",
  ),
  page(
    "/voice",
    "Voice rooms",
    null,
    "voice room join to create temp temporary channel vc private room lobby",
  ),
  page(
    "/economy",
    "Economy",
    null,
    "economy currency coins money points shop store buy balance daily pay wallet bank unbelievaboat leaderboard",
  ),
  page(
    "/invites",
    "Invites",
    null,
    "invites invite tracker links disboard socials partners partnerships categories join role who invited",
  ),
  page(
    "/stats",
    "Server stats",
    null,
    "server stats counter count member count members bots boosts roles channels staff statistics locked channel",
  ),
  page(
    "/barracks",
    "Game accounts",
    null,
    "roster linked accounts games steam osrs rs3 runescape wow barracks",
  ),
  page(
    "/parley",
    "Tickets",
    null,
    "tickets support panel help desk transcript claim close queue modmail",
  ),
  page(
    "/applications",
    "Applications",
    null,
    "applications apply form staff recruit questions review",
  ),
  page(
    "/spoils",
    "Giveaways",
    null,
    "giveaways giveaway prize raffle winners reroll entries spoils",
  ),
  page(
    "/beacon",
    "Stream alerts",
    null,
    "stream alerts twitch youtube kick live notifications social beacon",
  ),
  page("/honors", "Starboard", null, "starboard stars best posts hall of fame highlights honors"),
  page(
    "/workflows",
    "Workflows",
    null,
    "workflows automation automate automatic when if then trigger action",
  ),
  page("/fun", "Fun", null, "fun games birthdays birthday counting trivia"),
  page(
    "/utilities",
    "Utilities",
    null,
    "utilities tools roles back on rejoin sticky messages self clearing channels timed temporary roles",
  ),
  page("/plan", "Plan", null, "plan pro billing upgrade price subscription invoice cancel payment"),
  page("/ranks", "Leveling", null, "xp level leaderboard rewards ranks import mee6 csv lurkr"),
  page(
    "/insignia",
    "Role menus",
    null,
    "role menu reaction roles self assign buttons dropdown colors pings card insignia",
  ),
  page(
    "/herald",
    "Welcome",
    null,
    "welcome join leave goodbye greet dm autorole roles on join new members card herald",
  ),
  page(
    "/dispatch",
    "Messages",
    null,
    "message builder announcement embed card schedule post rules reminder repeat dispatch",
  ),
  page(
    "/quartermaster",
    "AI assistant",
    null,
    "ai assistant builder chat channels roles settings post undo quartermaster",
  ),
  page(
    "/quartermaster?tab=templates",
    "Server templates",
    "AI assistant",
    "server templates layout copy save clone another server",
  ),
  page(
    "/settings",
    "Settings",
    null,
    "configure history undo access dashboard managers bot profile",
  ),
  page(
    "/rally?tab=templates",
    "LFG templates",
    "Groups and raids",
    "lfg wording game presets roles buttons customize",
  ),
  {
    title: "Lockdown",
    where: "Security",
    path: "/gatehouse#lockdown",
    keywords: "lock lockdown lift unlock raid emergency freeze mute everyone",
  },
  {
    title: "Moderate a member",
    where: "Moderation",
    path: "/watch#moderate",
    keywords: "ban kick timeout mute warn member user punish",
  },
  setting("watch", "Moderation", "Log channel", "mod log cases channel"),
  setting("watch", "Moderation", "DM members when moderated", "direct message notify"),
  setting("watch", "Moderation", "How to appeal", "appeal text ban"),
  setting("anti-raid", "Security", "Anti-raid", "join rate raid lockdown"),
  setting("anti-raid", "Security", "Auto-unlock", "lockdown minutes"),
  setting("anti-raid", "Security", "Flag new accounts", "account age days alt"),
  setting("anti-raid", "Security", "Alert channel", "security alerts"),
  setting("server", "Server", "Time zone", "timezone raid events schedule ops"),
  setting("ranks", "Ranks", "Give XP for messages", "leveling on off enable"),
  setting("ranks", "Ranks", "Level-up messages", "announce channel"),
  setting("ledger", "Logs", "Log channel", "logs channel events"),
  setting("ledger", "Logs", "Keep events for", "retention days prune"),
  page("/help", "Help", null, "help how guide docs documentation commands what does pro include"),
  ...HELP_ENTRIES,
];

const action = (path: string, title: string, where: string, keywords: string): SearchEntry => ({
  title,
  where,
  path,
  keywords,
});

/** Things to do, each opening the editor or form that does it. The first few show unasked. */
export const SEARCH_ACTIONS: SearchEntry[] = [
  action("/spoils?edit=new", "Start a giveaway", "Giveaways", "new create prize raffle"),
  action("/dispatch?edit=new", "Write a message", "Messages", "new create post announcement embed"),
  action(
    "/insignia?edit=new",
    "Make a role menu",
    "Role menus",
    "new create reaction roles buttons",
  ),
  action("/watch#moderate", "Moderate a member", "Moderation", "warn timeout kick ban mute"),
  action("/gatehouse#lockdown", "Lock down the server", "Security", "lockdown raid emergency lock"),
  action(
    "/ranks?tab=settings#rewards",
    "Change level rewards",
    "Leveling",
    "add reward role level xp",
  ),
  action(
    "/parley?tab=panels&edit=new",
    "Make a ticket panel",
    "Tickets",
    "new create support button",
  ),
  action(
    "/beacon?edit=new",
    "Follow a stream",
    "Stream alerts",
    "new add twitch youtube kick channel",
  ),
  action(
    "/applications?edit=new",
    "Make an application form",
    "Applications",
    "new create staff apply",
  ),
  action(
    "/workflows?edit=new",
    "Make a workflow",
    "Workflows",
    "new create automation automatic when then",
  ),
  action("/quartermaster", "Ask the AI assistant", "AI assistant", "build set up plan"),
];

/** Every word of the query must appear in the title, place or keywords. */
export function searchIndex(q: string, entries = SEARCH_INDEX) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return entries.filter((e) => {
    const hay = `${e.title} ${e.where} ${e.keywords}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}
