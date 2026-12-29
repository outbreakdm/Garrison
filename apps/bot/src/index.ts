import {
  createDb,
  describeDbRole,
  markGuildLeft,
  pingDb,
  recordRelease,
  roleProblem,
  SWITCH_AREAS,
  savePublicCounts,
  sessionPoolerUrl,
  upsertGuild,
} from "@garrison/db";
import { Client, Events, GatewayIntentBits, Partials } from "discord.js";
import type { BotContext } from "./commands/types.js";
import { loadEnv } from "./env.js";
import { handleInteraction } from "./interactions.js";

import { Controls } from "./lib/controls.js";
import { ErrorLog } from "./lib/error-log.js";
import { ensureGuild, forgetGuild } from "./lib/guild-registry.js";
import { startHealthServer } from "./lib/health.js";
import { sayHello } from "./lib/hello.js";
import { JobTracker } from "./lib/jobs.js";
import { watchDatabase } from "./lib/liveness.js";
import { createLogger } from "./lib/logger.js";
import { Metrics, maybePruneOperations } from "./lib/metrics.js";
import { rememberCommandIds } from "./lib/slash.js";
import { StaffAlerts } from "./lib/staff-alerts.js";
import { maybePruneStreamRequests } from "./modules/alerts/requests.js";
import { sweepAlerts } from "./modules/alerts/service.js";
import { sweepSubRoles } from "./modules/alerts/sub-roles.js";
import { maybePruneApplications } from "./modules/applications/service.js";
import { type GameStatKeys, refreshOsrs } from "./modules/barracks/refresh.js";
import { sweepStatRoles } from "./modules/barracks/stat-roles.js";
import { processDashboardActions } from "./modules/dashboard/actions.js";
import { sweepMessages } from "./modules/dispatch/service.js";
import { onEconomyMessage, sweepEconomy } from "./modules/economy/service.js";
import { onCountingMessage, sweepBirthdays } from "./modules/fun/service.js";
import { handleAuditLogEntry } from "./modules/gatehouse/anti-nuke.js";
import { sweepWeeklyBackups } from "./modules/gatehouse/backup.js";
import { maybePruneAnswers } from "./modules/gatehouse/questions.js";
import { handleMemberJoin, sweepExpiredLockdowns } from "./modules/gatehouse/service.js";
import { sweepGiveaways } from "./modules/giveaways/service.js";
import { snapshotAllHealth } from "./modules/health/command.js";
import { sweepWeeklySummaries } from "./modules/insights/weekly-summary.js";
import { primeInvites } from "./modules/ledger/invites.js";
import {
  maybePruneInsights,
  maybePruneLedger,
  onAuditEntry,
  onMemberJoin,
  onMemberLeave,
  onMessageDelete,
  onMessageEdit,
  onVoiceUpdate,
} from "./modules/ledger/service.js";
import { sweepOps } from "./modules/ops/service.js";
import { ClaudePlanner } from "./modules/quartermaster/planner.js";
import { sweepRally } from "./modules/rally/service.js";
import { handleMessage } from "./modules/ranks/service.js";
import { sweepVoiceXp } from "./modules/ranks/voice.js";
import { onResponderMessage } from "./modules/responders/service.js";
import { onStarReaction } from "./modules/starboard/service.js";
import { sweepServerStats } from "./modules/stats/service.js";
import { onDirectMessage } from "./modules/tickets/modmail.js";
import {
  loadOpenTickets,
  onTicketChannelDeleted,
  onTicketDelete,
  onTicketEdit,
  onTicketMessage,
  sweepTickets,
} from "./modules/tickets/service.js";
import {
  onStickyMessage,
  onUtilityJoin,
  onUtilityLeave,
  sweepUtilities,
} from "./modules/utilities/service.js";
import { onVoiceRoomUpdate, sweepVoiceRooms } from "./modules/voice/service.js";
import { configureVotes, sweepVotes } from "./modules/votes/service.js";
import { onAutomodMessage, wasRemovedByAutomod } from "./modules/watch/automod.js";
import { onPatternBlock, sweepPatterns } from "./modules/watch/patterns.js";
import { liftExpiredBans } from "./modules/watch/service.js";
import { welcomeJoin, welcomeLeave } from "./modules/welcome/service.js";
import {
  onMemberUpdate,
  startWorkflows,
  sweepWorkflows,
  workflowJoin,
} from "./modules/workflows/service.js";

const env = loadEnv();
/** Warnings and errors for the staff error log (/staff/errors), written every few seconds. */
const errorLog = new ErrorLog(env.GARRISON_RELEASE ?? null);
/** Alerts to staff on their Discord webhook (lib/staff-alerts.ts); off without the URL. */
const alerts = new StaffAlerts(env.STAFF_ALERT_WEBHOOK_URL ?? null);
const logger = createLogger(env.LOG_LEVEL, () => (level, msg, data) => {
  errorLog.capture(level, msg, data);
  if (level === "error") alerts.noteError();
});
/** Staff kill switches and blocks (/staff/controls), read every half minute. */
const controls = new Controls();
/**
 * The bot's connections renew every 10 to 15 minutes, each at its own time. Until 2026-11-19
 * they lived 30 to 60 minutes (postgres-js's default), and something on the way to the pooler
 * cut them at about 45 minutes, mid-transaction: "unexpected EOF on client connection with an
 * open transaction" in Postgres's log, then a frozen pool and a watchdog restart, 40 to 50
 * minutes after every start. Renewing well before that means no connection gets that old;
 * postgres-js lets a running transaction finish before it renews one.
 */
/**
 * And a query still waiting after a minute is on a connection the network dropped (the role's
 * statement timeout is 30 s, so no real one runs that long): the pool is replaced and the
 * stuck queries fail, instead of hanging until the request expires (packages/db watchdog.ts).
 */
const DB_STUCK_AFTER_MS = 60_000;
// Session mode on Supabase's pooler: see sessionPoolerUrl (packages/db client.ts).
const { db, close } = createDb(sessionPoolerUrl(env.DATABASE_URL), {
  maxLifetimeSeconds: () => 600 + Math.random() * 300,
  watchdog: {
    stuckAfterMs: DB_STUCK_AFTER_MS,
    checkEveryMs: 5_000,
    onRecycle: (info) =>
      logger.error("A database query hung; replaced the connection pool", { ...info }),
  },
});
// Fail closed: never run with a login that skips the database's own protections.
const problem = roleProblem(await describeDbRole(db), "garrison_bot");
if (problem) {
  logger.error(problem);
  await close();
  process.exit(1);
}
const ctx: BotContext = {
  db,
  logger,
  planner: env.ANTHROPIC_API_KEY
    ? new ClaudePlanner(env.ANTHROPIC_API_KEY, env.QM_MODEL)
    : undefined,
  smartPlanner: env.ANTHROPIC_API_KEY
    ? new ClaudePlanner(env.ANTHROPIC_API_KEY, env.QM_SMART_MODEL)
    : undefined,
  metrics: new Metrics(),
  appUrl: env.APP_URL,
  qmDailyBudgetUsd: env.QM_DAILY_BUDGET_USD,
  controls,
};
if (!ctx.planner) logger.info("AI assistant is off: set ANTHROPIC_API_KEY to enable /qm build");
const alertKeys = {
  twitch:
    env.TWITCH_CLIENT_ID && env.TWITCH_CLIENT_SECRET
      ? { clientId: env.TWITCH_CLIENT_ID, secret: env.TWITCH_CLIENT_SECRET }
      : null,
  kick:
    env.KICK_CLIENT_ID && env.KICK_CLIENT_SECRET
      ? { clientId: env.KICK_CLIENT_ID, secret: env.KICK_CLIENT_SECRET }
      : null,
  reddit:
    env.REDDIT_CLIENT_ID && env.REDDIT_CLIENT_SECRET
      ? { clientId: env.REDDIT_CLIENT_ID, secret: env.REDDIT_CLIENT_SECRET }
      : null,
};
const gameStatKeys: GameStatKeys = {
  steam: env.STEAM_API_KEY ?? null,
  riot: env.RIOT_API_KEY ?? null,
};
if (!gameStatKeys.steam) logger.info("Steam stat roles are off: set STEAM_API_KEY");
if (!gameStatKeys.riot) logger.info("League rank roles are off: set RIOT_API_KEY");
const automodKeys = { openai: env.OPENAI_API_KEY ?? null };
// Workflows listen to what the other modules report (modules/workflows/events.ts).
startWorkflows();
configureVotes({
  topgg: env.TOPGG_TOKEN ?? null,
  dbl: env.DBL_TOKEN ?? null,
  dblSlug: env.DBL_SLUG ?? null,
});
if (!env.TOPGG_TOKEN && !env.DBL_TOKEN)
  logger.info("Voting is off: set TOPGG_TOKEN or DBL_TOKEN once Garrison is listed");
if (!automodKeys.openai) logger.info("AI moderation is off: set OPENAI_API_KEY to enable it");
if (!alertKeys.twitch)
  logger.info("Twitch alerts are off: set TWITCH_CLIENT_ID and TWITCH_CLIENT_SECRET");
if (!alertKeys.kick) logger.info("Kick alerts are off: set KICK_CLIENT_ID and KICK_CLIENT_SECRET");
if (!alertKeys.reddit)
  logger.info("Reddit alerts are off: set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET");

// Guild Members is privileged: turn on "Server Members Intent" in the Developer Portal.
// Gatehouse needs it to see joins, and Guild Moderation (not privileged) for the
// audit-log stream anti-nuke watches. Message Content is privileged too: ticket
// transcripts, Ledger's deleted and edited text, and the starboard read it.
const client = new Client({
  // As many shards as Discord recommends (one per ~1,000 servers), all in this process.
  // Discord refuses a single-shard bot at 2,500 servers; with this it never is one. Today
  // that's one shard, as before (docs/SCALING.md, Stage 3).
  shards: "auto",
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildModeration,
    // Not privileged. Rally needs it to see when a squad voice channel is empty.
    GatewayIntentBits.GuildVoiceStates,
    // Not privileged. Ranks only needs who posted and when.
    GatewayIntentBits.GuildMessages,
    // Privileged: turn on "Message Content Intent" in the Developer Portal.
    GatewayIntentBits.MessageContent,
    // Not privileged. The starboard counts reactions.
    GatewayIntentBits.GuildMessageReactions,
    // Not privileged. Modmail: members message Garrison directly.
    GatewayIntentBits.DirectMessages,
    // Not privileged. Ledger: which invite each member joined with.
    GatewayIntentBits.GuildInvites,
    // Not privileged. Automod patterns: Discord says when its AutoMod blocked a message.
    GatewayIntentBits.AutoModerationExecution,
  ],
  // Never ping from bot messages. Reasons and other user-typed text are echoed
  // back, and must not be able to trigger @everyone, role or user pings.
  allowedMentions: { parse: [], repliedUser: false },
  // Ledger needs leave and delete events for members and messages that aren't cached.
  // The starboard needs reactions on messages from before the last restart.
  // Channel: DMs arrive on channels Garrison hasn't cached (modmail).
  partials: [
    Partials.GuildMember,
    Partials.Message,
    Partials.Reaction,
    Partials.User,
    Partials.Channel,
  ],
});

const SWEEP_INTERVAL_MS = 60_000;
let sweepTimer: NodeJS.Timeout | undefined;
const ACTIONS_INTERVAL_MS = 5_000;
/** Set once Discord is ready; before that a poke has nothing to do. */
let drainActions: () => Promise<void> = async () => {};
let actionsTimer: NodeJS.Timeout | undefined;
const HEALTH_EVERY_MS = 30 * 60_000;
let lastHealthSnapshot = 0;
let flushTimer: NodeJS.Timeout | undefined;
let controlsTimer: NodeJS.Timeout | undefined;
let alertsTimer: NodeJS.Timeout | undefined;
const ERROR_LOG_EVERY_MS = 10_000;
const errorLogTimer = setInterval(() => void errorLog.flush(db), ERROR_LOG_EVERY_MS);
/** Each background job's runs, for /staff/system: written every half minute. */
const jobs = new JobTracker();
const jobsTimer = setInterval(() => void jobs.flush(db), 30_000);

/** The longest one sweep step may hold up the others; it keeps running on its own after. */
const STEP_LIMIT_MS = 45_000;
/**
 * The longest one pass over dashboard requests may hold the queue. A pass that hangs (a
 * database or Discord call that never answers) once held it for good: every later tick saw
 * it still running and did nothing. Now it's left to finish on its own and the next tick starts
 * a fresh pass. Claiming marks a request running, so two passes never take the same one.
 */
const PASS_LIMIT_MS = 3 * 60_000;
/** Steps still running from an earlier sweep: not started again until they finish. */
const inFlight = new Set<string>();

/**
 * One sweep step, never longer than STEP_LIMIT_MS for the sweep: a call that never answers
 * (Discord, a game API) is logged by name and left to finish on its own, so the rest of the
 * sweep, the next sweeps and the heartbeat carry on.
 */
async function step(name: string, run: () => Promise<unknown>, everyMs?: number) {
  // Paused by staff for every server (/staff/controls): skipped until resumed.
  if (controls.paused(null, { step: name })) return;
  if (inFlight.has(name)) {
    logger.warn("Sweep step still running from before; skipped", { step: name });
    return;
  }
  inFlight.add(name);
  const started = Date.now();
  // A repeating step (everyMs) is tracked for /staff/system; one-off startup steps aren't.
  if (everyMs) jobs.started(name, everyMs);
  const work = run()
    .then(() => {
      if (everyMs) jobs.ok(name, everyMs, Date.now() - started);
    })
    .catch((error: unknown) => {
      if (everyMs) jobs.failed(name, everyMs, Date.now() - started, error);
      logger.error(`${name} failed`, { step: name, error });
    })
    .finally(() => {
      inFlight.delete(name);
      const ms = Date.now() - started;
      if (ms > 20_000) logger.warn("Sweep step was slow", { step: name, ms });
    });
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<"late">((resolve) => {
    timer = setTimeout(() => resolve("late"), STEP_LIMIT_MS);
  });
  const result = await Promise.race([work.then(() => "done" as const), late]);
  clearTimeout(timer);
  if (result === "late")
    logger.error("Sweep step is stuck; moving on without it", { step: name, ms: STEP_LIMIT_MS });
}

/**
 * Record the version now running, for /staff/system. A miss used to vanish without a word, so
 * it now tries a few times and, if it still can't, says why in the error log.
 */
async function noteRelease(version: string) {
  const waits = [0, 15_000, 60_000, 300_000];
  let error: unknown = null;
  for (const wait of waits) {
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    error = await recordRelease(db, "bot", version);
    if (!error) {
      logger.info("Recorded the running version", { release: version });
      return;
    }
    logger.warn("Couldn't record the running version; trying again", { release: version, error });
  }
  logger.error("Couldn't record the running version", { release: version, error });
}

client.once(Events.ClientReady, async (ready) => {
  logger.info(`Online as ${ready.user.tag} in ${ready.guilds.cache.size} servers`);
  // Staff controls first, then again every half minute: leave any server staff blocked.
  const applyControls = async () => {
    const blocked = await controls.refresh(db).catch((error: unknown) => {
      logger.warn("Couldn't read staff controls", { error });
      return new Set<string>();
    });
    for (const id of blocked) {
      const guild = ready.guilds.cache.get(id);
      if (!guild) continue;
      logger.info("Leaving a server staff blocked", { guildId: id });
      await guild
        .leave()
        .catch((error: unknown) =>
          logger.error("Couldn't leave a blocked server", { guildId: id, error }),
        );
    }
  };
  await applyControls();
  controlsTimer = setInterval(() => void applyControls(), 30_000);
  // Alerts to staff, every minute (nothing without STAFF_ALERT_WEBHOOK_URL).
  if (alerts.enabled)
    alertsTimer = setInterval(() => {
      const pausedSteps = new Set(
        Object.values(SWITCH_AREAS)
          .flatMap((a) => a.steps as readonly string[])
          .filter((s) => controls.paused(null, { step: s })),
      );
      void alerts.check(db, pausedSteps);
    }, 60_000);
  // The version now running, for /staff/system and "new since this version" on errors.
  if (env.GARRISON_RELEASE) void noteRelease(env.GARRISON_RELEASE);
  // The heartbeat (and the metrics it carries) on its own timer: it says the bot is up even
  // while a slow sweep step is still waiting on someone else.
  const writePublicCounts = () => {
    let members = 0;
    for (const guild of ready.guilds.cache.values()) members += guild.memberCount;
    return savePublicCounts(db, ready.guilds.cache.size, members);
  };
  flushTimer = setInterval(
    () =>
      void ctx.metrics
        ?.flush(ctx)
        .then(() => writePublicCounts())
        .catch((error) => logger.error("Metrics flush failed", { error })),
    SWEEP_INTERVAL_MS,
  );
  void writePublicCounts().catch(() => {});
  // Command ids, so replies can name commands as clickable mentions (lib/slash.ts).
  await step("Command ids", async () => {
    const list = env.DISCORD_DEV_GUILD_ID
      ? await ready.application.commands.fetch({ guildId: env.DISCORD_DEV_GUILD_ID })
      : await ready.application.commands.fetch();
    rememberCommandIds(list.values());
  });
  await step("Load tickets", () => loadOpenTickets(ctx));
  for (const guild of ready.guilds.cache.values()) {
    await step("Register guild", () => ensureGuild(ctx, guild));
    await step("Prime invites", () => primeInvites(guild));
  }
  // Lift lockdowns whose time is up, including any that expired while we were offline.
  let sweeping = false;
  const sweep = async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      await step("Lockdown sweep", () => sweepExpiredLockdowns(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Rally sweep", () => sweepRally(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Ops sweep", () => sweepOps(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Voice XP", () => sweepVoiceXp(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Voice rooms sweep", () => sweepVoiceRooms(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Stat roles", () => sweepStatRoles(ctx, ready), SWEEP_INTERVAL_MS);
      // Run on their own: a rename or a rule Discord makes wait mustn't hold up the rest.
      // step() still tracks them for /staff/system and skips a run that's still going.
      void step("Server stats", () => sweepServerStats(ctx, ready), SWEEP_INTERVAL_MS);
      void step("Automod patterns", () => sweepPatterns(ctx, ready), SWEEP_INTERVAL_MS);
      void step("Economy sweep", () => sweepEconomy(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Scheduled messages", () => sweepMessages(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Alert sweep", () => sweepAlerts(ctx, ready, alertKeys), SWEEP_INTERVAL_MS);
      await step("Subscriber roles", () => sweepSubRoles(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Weekly backups", () => sweepWeeklyBackups(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Weekly summaries", () => sweepWeeklySummaries(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Temporary ban sweep", () => liftExpiredBans(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Giveaway sweep", () => sweepGiveaways(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Ticket sweep", () => sweepTickets(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Utilities sweep", () => sweepUtilities(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Workflow sweep", () => sweepWorkflows(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Birthdays", () => sweepBirthdays(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Votes", () => sweepVotes(ctx, ready), SWEEP_INTERVAL_MS);
      await step("Ledger prune", () => maybePruneLedger(ctx), SWEEP_INTERVAL_MS);
      await step("Verification answers prune", () => maybePruneAnswers(ctx), SWEEP_INTERVAL_MS);
      await step("Applications prune", () => maybePruneApplications(ctx), SWEEP_INTERVAL_MS);
      await step("Stream requests prune", () => maybePruneStreamRequests(ctx), SWEEP_INTERVAL_MS);
      await step("Insights prune", () => maybePruneInsights(ctx), SWEEP_INTERVAL_MS);
      await step("Operations prune", () => maybePruneOperations(ctx), SWEEP_INTERVAL_MS);
      await step("Game stats refresh", () => refreshOsrs(ctx, gameStatKeys), SWEEP_INTERVAL_MS);
      if (Date.now() - lastHealthSnapshot > HEALTH_EVERY_MS) {
        lastHealthSnapshot = Date.now();
        await step(
          "Health snapshot",
          () => snapshotAllHealth(ctx, ready.guilds.cache.values()),
          HEALTH_EVERY_MS,
        );
      }
    } finally {
      sweeping = false;
    }
  };
  // Timers first: the first sweep runs alongside, never in front of, everything else.
  sweepTimer = setInterval(() => void sweep(), SWEEP_INTERVAL_MS);
  void sweep();
  // Dashboard requests: the dashboard pokes Garrison the moment it queues one; the
  // timer is the fallback when a poke is lost.
  let running = false;
  let again = false;
  drainActions = async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      do {
        again = false;
        const passStarted = Date.now();
        jobs.started("Dashboard requests", ACTIONS_INTERVAL_MS);
        const pass = processDashboardActions(ctx, ready)
          .then(() => jobs.ok("Dashboard requests", ACTIONS_INTERVAL_MS, Date.now() - passStarted))
          .catch((error) => {
            jobs.failed("Dashboard requests", ACTIONS_INTERVAL_MS, Date.now() - passStarted, error);
            logger.error("Dashboard actions failed", { error });
          });
        let timer: NodeJS.Timeout | undefined;
        const late = new Promise<"late">((resolve) => {
          timer = setTimeout(() => resolve("late"), PASS_LIMIT_MS);
        });
        const result = await Promise.race([pass.then(() => "done" as const), late]);
        clearTimeout(timer);
        if (result === "late") {
          logger.error("Dashboard requests pass is stuck; the next tick starts a fresh one", {
            ms: PASS_LIMIT_MS,
          });
          break;
        }
      } while (again);
    } finally {
      running = false;
    }
  };
  actionsTimer = setInterval(() => void drainActions(), ACTIONS_INTERVAL_MS);
  void drainActions();
});

client.on(Events.GuildAuditLogEntryCreate, (entry, guild) => {
  handleAuditLogEntry(ctx, entry, guild).catch((error) =>
    logger.error("Anti-nuke handling failed", { guildId: guild.id, error }),
  );
  void onAuditEntry(ctx, entry, guild);
});

client.on(Events.MessageCreate, (message) => {
  if (message.inGuild() && !message.author.bot && !message.webhookId)
    ctx.metrics?.message(
      message.guildId,
      message.author.id,
      Date.now(),
      message.channel.isThread()
        ? (message.channel.parentId ?? message.channelId)
        : message.channelId,
    );
  handleMessage(ctx, message).catch((error) =>
    logger.error("Ranks failed", { guildId: message.guildId, error }),
  );
  if (!message.inGuild() && client.isReady())
    onDirectMessage(ctx, client, message).catch((error) =>
      logger.error("Modmail failed", { error }),
    );
  onEconomyMessage(ctx, message).catch((error) =>
    logger.warn("Economy failed", { guildId: message.guildId, error }),
  );
  // Auto-responders after automod, so a removed message gets no reply.
  onAutomodMessage(ctx, message, automodKeys)
    .catch((error) => logger.warn("Automod failed", { guildId: message.guildId, error }))
    .then(() => onResponderMessage(ctx, message, wasRemovedByAutomod(message.id)))
    .catch((error) => logger.warn("Auto-responder failed", { guildId: message.guildId, error }));
  onTicketMessage(ctx, message).catch((error) =>
    logger.error("Ticket transcript failed", { guildId: message.guildId, error }),
  );
  onCountingMessage(ctx, message).catch((error) =>
    logger.warn("Counting failed", { guildId: message.guildId, error }),
  );
  onStickyMessage(ctx, message).catch((error) =>
    logger.warn("Sticky message failed", { guildId: message.guildId, error }),
  );
});
client.on(Events.MessageUpdate, (before, after) => {
  onMessageEdit(ctx, before, after).catch((error) =>
    logger.error("Ledger edit failed", { guildId: after.guildId, error }),
  );
  onTicketEdit(ctx, after).catch((error) =>
    logger.error("Ticket edit failed", { guildId: after.guildId, error }),
  );
});
client.on(Events.MessageReactionAdd, (reaction) => {
  onStarReaction(ctx, reaction).catch((error) =>
    logger.warn("Starboard failed", { guildId: reaction.message.guildId, error }),
  );
});
client.on(Events.MessageReactionRemove, (reaction) => {
  onStarReaction(ctx, reaction).catch((error) =>
    logger.warn("Starboard failed", { guildId: reaction.message.guildId, error }),
  );
});
client.on(Events.AutoModerationActionExecution, (execution) => {
  onPatternBlock(ctx, execution).catch((error) =>
    logger.warn("Automod pattern case failed", { guildId: execution.guild.id, error }),
  );
});
client.on(Events.InviteCreate, (invite) => {
  if (invite.guild && "invites" in invite.guild) void primeInvites(invite.guild).catch(() => null);
});
client.on(Events.InviteDelete, (invite) => {
  if (invite.guild && "invites" in invite.guild) void primeInvites(invite.guild).catch(() => null);
});
client.on(Events.ChannelDelete, (channel) => {
  if (channel.isDMBased()) return;
  onTicketChannelDeleted(ctx, channel.guild, channel.id).catch((error) =>
    logger.error("Ticket channel cleanup failed", { guildId: channel.guild.id, error }),
  );
});

client.on(Events.GuildMemberAdd, (member) => {
  // Gatehouse decides first whether this join is part of a raid; welcomes wait for it.
  handleMemberJoin(ctx, member)
    .catch((error) => logger.error("Join handling failed", { guildId: member.guild.id, error }))
    .then(() => welcomeJoin(ctx, member))
    .catch((error) => logger.error("Welcome failed", { guildId: member.guild.id, error }))
    .then(() => onUtilityJoin(ctx, member))
    .catch((error) =>
      logger.warn("Roles back on rejoin failed", { guildId: member.guild.id, error }),
    )
    .then(() => workflowJoin(ctx, member))
    .catch((error) => logger.warn("Workflows failed", { guildId: member.guild.id, error }));
  void onMemberJoin(ctx, member);
});
client.on(Events.GuildMemberUpdate, (before, after) => {
  onMemberUpdate(ctx, before, after).catch((error) =>
    logger.warn("Workflows failed", { guildId: after.guild.id, error }),
  );
});
client.on(Events.GuildMemberRemove, (member) => {
  void onMemberLeave(ctx, member);
  onUtilityLeave(ctx, member).catch((error) =>
    logger.warn("Keeping roles on leave failed", { guildId: member.guild.id, error }),
  );
  welcomeLeave(ctx, member).catch((error) =>
    logger.error("Leave message failed", { guildId: member.guild.id, error }),
  );
});
client.on(Events.MessageDelete, (message) => {
  onMessageDelete(ctx, message).catch((error) =>
    logger.error("Ledger delete failed", { guildId: message.guildId, error }),
  );
  onTicketDelete(ctx, message).catch((error) =>
    logger.error("Ticket delete failed", { guildId: message.guildId, error }),
  );
});
client.on(Events.VoiceStateUpdate, (before, after) => void onVoiceUpdate(ctx, before, after));
client.on(Events.VoiceStateUpdate, (before, after) =>
  onVoiceRoomUpdate(ctx, before, after).catch((error) =>
    logger.error("Voice room update failed", { guildId: after.guild.id, error }),
  ),
);

client.on(Events.GuildCreate, async (guild) => {
  // A server staff blocked: leave again at once, without a hello.
  if (controls.guildBlocked(guild.id)) {
    logger.info("Added to a blocked server; leaving", { guildId: guild.id });
    await guild.leave().catch(() => {});
    return;
  }
  logger.info("Joined server", { guildId: guild.id, members: guild.memberCount });
  const joined = await upsertGuild(db, { id: guild.id, name: guild.name }).catch((error) => {
    logger.error("Could not register guild", { guildId: guild.id, error });
    return null;
  });
  // A first join says hello with the setup link; a rejoin or a restart doesn't.
  if (joined?.created)
    await sayHello(guild, env.APP_URL).catch((error) =>
      logger.warn("Couldn't say hello in a new server", { guildId: guild.id, error }),
    );
});

client.on(Events.GuildDelete, async (guild) => {
  if (!guild.available) return; // An outage, not a removal.
  logger.info("Left server", { guildId: guild.id });
  forgetGuild(guild.id);
  await markGuildLeft(db, guild.id).catch((error) =>
    logger.error("Could not mark guild as left", { guildId: guild.id, error }),
  );
});

client.on(Events.InteractionCreate, (interaction) => handleInteraction(interaction, ctx));
client.on(Events.Error, (error) => logger.error("Discord client error", { error }));

// A bot whose database stopped answering can do nothing useful, and nothing else notices:
// Discord stays connected. Say so on /healthz, then exit so the host starts a fresh one.
/** A round trip slower than this is worth a log line (once per 10 min): it slows every sweep. */
const SLOW_PING_MS = 300;
let lastSlowLog = 0;
const database = watchDatabase(
  async () => {
    const started = Date.now();
    await pingDb(db);
    const ms = Date.now() - started;
    if (ms > SLOW_PING_MS && started - lastSlowLog > 10 * 60_000) {
      lastSlowLog = started;
      logger.warn("The database is slow to answer", { ms });
    }
  },
  (silentMs) => {
    logger.error("The database hasn't answered in minutes; restarting the bot", { silentMs });
    void shutdown("database watchdog", 1);
  },
);

const health = env.HEALTH_PORT
  ? startHealthServer(
      env.HEALTH_PORT,
      () => client.isReady() && client.ws.ping >= 0 && database.healthy(),
      () => void drainActions(),
    )
  : undefined;

let stopping = false;
async function shutdown(reason: string, code = 0) {
  if (stopping) return;
  stopping = true;
  logger.info(`Shutting down: ${reason}`);
  // A wedged pool or gateway mustn't hold the exit: go anyway after 10 s.
  setTimeout(() => process.exit(code), 10_000).unref();
  clearInterval(sweepTimer);
  clearInterval(actionsTimer);
  clearInterval(flushTimer);
  clearInterval(errorLogTimer);
  clearInterval(jobsTimer);
  clearInterval(controlsTimer);
  clearInterval(alertsTimer);
  await errorLog.flush(db).catch(() => 0);
  await jobs.flush(db).catch(() => {});
  database.stop();
  health?.close();
  await client.destroy().catch(() => {});
  await close().catch(() => {});
  process.exit(code);
}
process.once("SIGINT", () => void shutdown("SIGINT"));
process.once("SIGTERM", () => void shutdown("SIGTERM"));
process.on("unhandledRejection", (reason) => {
  logger.error("Unhandled promise rejection", { error: reason });
  void shutdown("unhandledRejection", 1);
});
process.on("uncaughtException", (error) => {
  logger.error("Uncaught exception", { error });
  void shutdown("uncaughtException", 1);
});

await client.login(env.DISCORD_TOKEN);
