/**
 * Setup for a new gaming server (docs/ROADMAP.md, best bot item 2): what a new owner is
 * asked to do first, on the Overview and on the hello card Garrison posts in Discord.
 * Protect and Welcome are ordinary settings changes, checked like any other (qm-settings.ts
 * checkQmSettings) and saved through Settings history, so Undo works. LFG and the first raid
 * are dashboard requests the bot carries out. Build hands off to the AI assistant with a
 * request written for the server's kind. Pure and shared: the dashboard runs the steps, the
 * tests check they pass Garrison's own rules.
 */

import type { QmSettingProposal } from "./qm-settings";

/** The kinds of server a new admin picks from; each writes its own request for the builder. */
export const SETUP_PRESETS = {
  gaming: {
    label: "Gaming clan",
    about: "Looking for group, game roles, squad voice rooms",
    prompt:
      "Set up this server for a gaming clan: a Start Here section with rules and a welcome channel, general chat, looking-for-group channels for our games, voice rooms for squads, game roles members pick themselves, and a private staff area. Keep what's already here and tidy the order.",
  },
  creator: {
    label: "Creator community",
    about: "Announcements, clips, fan chat, supporters",
    prompt:
      "Set up this server for a creator community: a Start Here section with rules, an announcements channel only staff post in, a channel for clips and highlights, fan chat, a supporters area for a Supporter role, and a private mod area. Keep what's already here and tidy the order.",
  },
  study: {
    label: "Study group",
    about: "Subjects, homework help, quiet study rooms",
    prompt:
      "Set up this server for a study group: a Start Here section with rules, a resources channel only staff post in, a channel per subject, a homework help channel with slowmode, voice study rooms, and a private moderator area. Keep what's already here and tidy the order.",
  },
} as const;
export type SetupPreset = keyof typeof SETUP_PRESETS;
export const SETUP_PRESET_KEYS = Object.keys(SETUP_PRESETS) as SetupPreset[];
export const isSetupPreset = (v: unknown): v is SetupPreset =>
  typeof v === "string" && Object.hasOwn(SETUP_PRESETS, v);

/** The steps, in the order a gaming server should do them. */
export const SETUP_STEPS = ["protect", "welcome", "lfg", "raid", "build"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];
export const isSetupStep = (v: unknown): v is SetupStep =>
  typeof v === "string" && (SETUP_STEPS as readonly string[]).includes(v);

export type SetupStatus = "todo" | "done" | "skipped";

/** Copy shared by the dashboard card and the Discord hello card. Third person, as Garrison speaks. */
export const SETUP_COPY: Record<
  SetupStep,
  { name: string; about: string; action: string; hello: string; button: string; path: string }
> = {
  protect: {
    name: "Protect",
    about:
      "Garrison turns on automod for scam links and invites, AI moderation for harassment and hate, and anti-raid for a wave of joins.",
    action: "Turn on protection",
    hello:
      "Automod removes scam links and invite spam as they're posted. Anti-raid locks the server if a wave of accounts joins at once.",
    button: "Protect",
    path: "#setup",
  },
  welcome: {
    name: "Welcome",
    about: "Garrison posts a welcome card for everyone who joins, in a channel you pick.",
    action: "Turn on",
    hello: "A welcome card greets each person who joins, in the channel you choose.",
    button: "Set up",
    path: "/herald",
  },
  lfg: {
    name: "LFG panel",
    about: "Garrison posts a Find a group panel so members can start a squad without a command.",
    action: "Post the panel",
    hello:
      "A Find a group panel lets members start a squad from Discord. Rally fills it and opens voice when it's full.",
    button: "Post panel",
    path: "/rally?tab=panel",
  },
  raid: {
    name: "First raid",
    about: "Garrison schedules a raid with signups, a roster and reminders.",
    action: "Schedule the raid",
    hello: "A raid card takes signups, keeps a bench, and pings the roster before it starts.",
    button: "Schedule",
    path: "/rally?tab=raids",
  },
  build: {
    name: "Build",
    about:
      "Pick what kind of server it is. Garrison's AI assistant drafts channels, roles and order, and nothing changes until you apply.",
    action: "Open the AI assistant",
    hello:
      "Describe the server and the AI assistant drafts channels, roles and permissions. Nothing changes until you apply it.",
    button: "Try it",
    path: "/quartermaster",
  },
};

/**
 * Protect: automod on with scam links and invites, AI moderation (on every plan), and
 * anti-raid. Nothing here needs a channel, so it's one click.
 */
export const protectProposals = (): QmSettingProposal[] => [
  { module: "automod", field: "enabled", value: true },
  { module: "automod", field: "scamLinks", value: true },
  { module: "automod", field: "invites", value: true },
  { module: "automod", field: "aiEnabled", value: true },
  { module: "gatehouse", field: "antiRaidEnabled", value: true },
];

/** Welcome: welcome cards on, in the channel the admin picked. */
export const welcomeProposals = (channelId: string): QmSettingProposal[] => [
  { module: "welcome", field: "joinEnabled", value: true },
  { module: "welcome", field: "joinChannelId", value: channelId },
];

/** Parse a skip cookie or stored list into known steps, ignoring anything else. */
export function parseSkippedSteps(raw: string | undefined | null): SetupStep[] {
  if (!raw) return [];
  const seen = new Set<SetupStep>();
  for (const part of raw.split(/[,\s|]+/)) {
    if (isSetupStep(part)) seen.add(part);
  }
  return SETUP_STEPS.filter((s) => seen.has(s));
}

export const serializeSkippedSteps = (steps: readonly SetupStep[]) =>
  SETUP_STEPS.filter((s) => steps.includes(s)).join(",");

/**
 * Which steps are done, from the server's own settings and activity, then skipped if the
 * owner put that step aside. Done wins over skipped: turning a step on later still counts.
 */
export function setupProgress(state: {
  automodOn: boolean;
  antiRaidOn: boolean;
  welcomeOn: boolean;
  lfgPosted: boolean;
  raidScheduled: boolean;
  built: boolean;
  skipped?: readonly SetupStep[];
}): Record<SetupStep, SetupStatus> {
  const skipped = new Set(state.skipped ?? []);
  const done: Record<SetupStep, boolean> = {
    protect: state.automodOn && state.antiRaidOn,
    welcome: state.welcomeOn,
    lfg: state.lfgPosted,
    raid: state.raidScheduled,
    build: state.built,
  };
  return Object.fromEntries(
    SETUP_STEPS.map((step) => [step, done[step] ? "done" : skipped.has(step) ? "skipped" : "todo"]),
  ) as Record<SetupStep, SetupStatus>;
}

export const setupCounts = (progress: Record<SetupStep, SetupStatus>) => {
  const values = SETUP_STEPS.map((s) => progress[s]);
  return {
    done: values.filter((s) => s === "done").length,
    skipped: values.filter((s) => s === "skipped").length,
    todo: values.filter((s) => s === "todo").length,
    total: SETUP_STEPS.length,
  };
};

/** Every step is done or skipped: the card can show its finished state. */
export const setupFinished = (progress: Record<SetupStep, SetupStatus>) =>
  setupCounts(progress).todo === 0;

/** Modules the Overview's "Worth turning on" list should leave out while the setup card offers them. */
export const SETUP_WORTH_HIDE = ["Automod", "Anti-raid"] as const;
