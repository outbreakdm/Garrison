import {
  activeWorkflows,
  claimDueWorkflowWaits,
  countTimedRoles,
  dropWorkflowWait,
  entitlements,
  fillWorkflowText,
  getGuildPlan,
  getTimedRole,
  getWorkflows,
  listWorkflowGuilds,
  memberLevel,
  parkWorkflowWait,
  provenLinksSince,
  pruneWorkflowRuns,
  raidsMissedSince,
  readWorkflows,
  recordWorkflowRun,
  removeTimedRole,
  setTimedRole,
  type Workflow,
  type WorkflowStep,
  type WorkflowVars,
  workflowHolds,
  workflowRanFor,
  workflowStarts,
  workflowWaitOpen,
} from "@garrison/db";
import {
  type Client,
  type Guild,
  type GuildMember,
  type PartialGuildMember,
  PermissionFlagsBits,
} from "discord.js";
import type { BotContext } from "../../commands/types.js";
import { grantableRoles } from "../applications/service.js";
import { cachedGatehouseSettings } from "../gatehouse/service.js";
import { joinSettled } from "../welcome/service.js";
import { listenForWorkflows, type WorkflowSignal } from "./events.js";

/**
 * Workflows (docs/WORKFLOWS.md; packages/db workflows.ts): when something happens to a member,
 * if these hold, do these. The list is kept 30 s, like the auto-responders'. Steps run in order;
 * one that can't work is noted and the rest still run.
 */

const SETTINGS_TTL_MS = 30_000;
/** One workflow runs at most this often for one member, so a role toggled on and off isn't spam. */
export const MEMBER_WAIT_MS = 60_000;
/** The most runs a server gets in a minute. */
export const RUNS_PER_MINUTE = 60;
/** How far back each sweep looks for newly proven accounts; the run log keeps it to once each. */
const LINK_WINDOW_MS = 60 * 60_000;
const DAY_MS = 86_400_000;

const cache = new Map<string, { at: number; list: Workflow[] }>();
const lastRun = new Map<string, number>();
const minute = new Map<string, { at: number; n: number }>();
/** Role changes workflows made, so the update Discord sends back starts nothing. */
const ours = new Map<string, number>();

export function resetWorkflows() {
  cache.clear();
  lastRun.clear();
  minute.clear();
  ours.clear();
}

export async function serverWorkflows(ctx: BotContext, guildId: string) {
  const hit = cache.get(guildId);
  if (hit && Date.now() - hit.at < SETTINGS_TTL_MS) return hit.list;
  const raw = readWorkflows(await getWorkflows(ctx.db, guildId));
  const list = raw.length
    ? activeWorkflows(raw, entitlements(await getGuildPlan(ctx.db, guildId)))
    : [];
  cache.set(guildId, { at: Date.now(), list });
  return list;
}

/** Takes a slot for this run when there is one. */
function mayRun(guildId: string, key: string, now: number) {
  if (now - (lastRun.get(key) ?? 0) < MEMBER_WAIT_MS) return false;
  const m = minute.get(guildId);
  const current = m && now - m.at < 60_000 ? m : { at: now, n: 0 };
  if (current.n >= RUNS_PER_MINUTE) return false;
  current.n++;
  minute.set(guildId, current);
  if (lastRun.size > 20_000)
    for (const [k, at] of lastRun) if (now - at >= MEMBER_WAIT_MS) lastRun.delete(k);
  lastRun.set(key, now);
  return true;
}

const roleKey = (guildId: string, userId: string, roleId: string, added: boolean) =>
  `${guildId}:${userId}:${roleId}:${added ? "+" : "-"}`;

/** Something happened: run every workflow it starts. Returns how many ran. */
export async function runWorkflows(
  ctx: BotContext,
  signal: WorkflowSignal,
  now = Date.now(),
  /** Only these, when a sweep knows the others already ran. */
  only?: ReadonlySet<string>,
) {
  const { guild, userId, event } = signal;
  const arg = signal.arg ?? null;
  const list = (await serverWorkflows(ctx, guild.id)).filter(
    (w) => workflowStarts(w, event, arg) && (!only || only.has(w.id)),
  );
  if (!list.length) return 0;
  // "workflow" is the Workflows area's prefix in staff controls: per server or for all.
  if (ctx.controls?.paused(guild.id, { customId: "workflow" })) return 0;
  const member = await guild.members.fetch(userId).catch(() => null);
  if (member?.user.bot) return 0;
  const username = member?.user.username ?? signal.username;
  // They left and nothing says who they were: there's nobody to act on.
  if (!username) return 0;

  const asks = new Set(list.flatMap((w) => w.conditions.map((c) => c.kind)));
  const facts = {
    roleIds: new Set(member?.roles.cache.keys() ?? []),
    // A Discord ID holds when the account was made, so this works for someone who left too.
    accountAgeDays: Math.floor((now - Number((BigInt(userId) >> 22n) + 1420070400000n)) / DAY_MS),
    level: asks.has("level_at_least") ? await memberLevel(ctx.db, guild.id, userId) : 0,
    raidsMissed: asks.has("raids_missed")
      ? await raidsMissedSince(ctx.db, guild.id, userId, new Date(now - 30 * DAY_MS))
      : 0,
  };
  const vars: WorkflowVars = {
    userId,
    name: member?.displayName ?? username,
    server: guild.name,
    count: guild.memberCount,
    what: (signal.what ?? "").slice(0, 300),
  };
  let ran = 0;
  for (const w of list) {
    if (!workflowHolds(w, facts) || !mayRun(guild.id, `${guild.id}:${w.id}:${userId}`, now))
      continue;
    if (await workflowWaitOpen(ctx.db, { guildId: guild.id, workflowId: w.id, userId })) continue;
    await continueRun(ctx, guild, member, w, w.steps, 0, vars, username, [], now);
    ran++;
  }
  return ran;
}

/** Run steps from `from`. A wait parks the rest until the minute sweep. */
async function continueRun(
  ctx: BotContext,
  guild: Guild,
  member: GuildMember | null,
  w: Pick<Workflow, "id" | "name">,
  steps: WorkflowStep[],
  from: number,
  vars: WorkflowVars,
  username: string,
  problems: string[],
  now: number,
) {
  for (let i = from; i < steps.length; i++) {
    const step = steps[i];
    if (!step) continue;
    if (step.kind === "wait") {
      await parkWorkflowWait(ctx.db, {
        guildId: guild.id,
        workflowId: w.id,
        workflowName: w.name,
        userId: vars.userId,
        username,
        stepIndex: i + 1,
        resumeAt: new Date(now + step.minutes * 60_000),
        steps,
        vars,
        problems,
      });
      return;
    }
    const problem = await runStep(ctx, guild, member, step, vars, now).catch((error: unknown) => {
      ctx.logger.warn("A workflow step failed", { guildId: guild.id, workflowId: w.id, error });
      return "Discord refused one of the steps.";
    });
    if (problem && !problems.includes(problem)) problems.push(problem);
  }
  await recordWorkflowRun(ctx.db, {
    guildId: guild.id,
    workflowId: w.id,
    workflowName: w.name,
    userId: vars.userId,
    username,
    problem: problems.length ? problems.join(" ").slice(0, 500) : null,
  });
}

/** Resume waits whose time is up. Safe across restarts: due rows live in the database. */
export async function resumeWorkflowWaits(ctx: BotContext, client: Client<true>, now = Date.now()) {
  for (const wait of await claimDueWorkflowWaits(ctx.db, new Date(now))) {
    const guild = client.guilds.cache.get(wait.guildId);
    await dropWorkflowWait(ctx.db, wait.id);
    if (!guild) {
      await recordWorkflowRun(ctx.db, {
        guildId: wait.guildId,
        workflowId: wait.workflowId,
        workflowName: wait.workflowName,
        userId: wait.userId,
        username: wait.username,
        problem: "The server was gone when the wait ended.",
      });
      continue;
    }
    const member = await guild.members.fetch(wait.userId).catch(() => null);
    await continueRun(
      ctx,
      guild,
      member,
      { id: wait.workflowId, name: wait.workflowName },
      wait.steps,
      wait.stepIndex,
      wait.vars,
      wait.username,
      [...wait.problems],
      now,
    );
  }
}

/** Do one step. Returns what went wrong, in a sentence, or null. */
async function runStep(
  ctx: BotContext,
  guild: Guild,
  member: GuildMember | null,
  step: WorkflowStep,
  vars: WorkflowVars,
  now: number,
): Promise<string | null> {
  if (step.kind === "wait") return null;
  if (step.kind === "post") {
    const channel = guild.channels.cache.get(step.channelId);
    if (!channel?.isSendable()) return "The channel to post in is gone.";
    const me = guild.members.me;
    if (
      me &&
      !channel
        .permissionsFor(me)
        ?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])
    )
      return `Garrison can't post in #${channel.name}.`;
    const ping = step.pingRoleId && guild.roles.cache.has(step.pingRoleId) ? step.pingRoleId : null;
    await channel.send({
      content: `${ping ? `<@&${ping}> ` : ""}${fillWorkflowText(step.text, vars)}`.slice(0, 2000),
      allowedMentions: { parse: [], roles: ping ? [ping] : [] },
    });
    return step.pingRoleId && !ping ? "The role to ping is gone." : null;
  }
  if (!member) return "They had left the server.";
  if (step.kind === "dm") {
    const sent = await member
      .send({ content: fillWorkflowText(step.text, vars), allowedMentions: { parse: [] } })
      .catch(() => null);
    return sent ? null : "Their DMs are closed.";
  }
  const existing = guild.roles.cache.get(step.roleId);
  if (!existing) return "A role it uses was deleted.";
  const [role] = grantableRoles(guild, [step.roleId]);
  if (!role || !guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles))
    return `Garrison can't manage @${existing.name}: check that its role is above it and that it has no staff powers.`;
  const adding = step.kind === "give_role";
  const hours = step.kind === "give_role" ? step.hours : null;
  const has = member.roles.cache.has(role.id);
  const timed = await getTimedRole(ctx.db, guild.id, member.id, role.id);
  if (hours !== null && !has && !timed) {
    const limit = entitlements(await getGuildPlan(ctx.db, guild.id))["utilities.timedRoles"];
    if ((await countTimedRoles(ctx.db, guild.id)) >= limit)
      return `This server already has ${limit} timed roles running, so @${role.name} wasn't given.`;
  }
  if (has !== adding) {
    const key = roleKey(guild.id, member.id, role.id, adding);
    ours.set(key, now);
    if (ours.size > 5_000) for (const [k, at] of ours) if (now - at > 60_000) ours.delete(k);
    try {
      if (adding) await member.roles.add(role, "Garrison workflow");
      else await member.roles.remove(role, "Garrison workflow");
    } catch (error) {
      ours.delete(key);
      throw error;
    }
  }
  if (hours === null) {
    // Kept for good, or taken: an older end time no longer applies.
    if (timed) await removeTimedRole(ctx.db, timed.id);
    return null;
  }
  // A role they already hold for good stays for good.
  if (has && !timed) return null;
  await setTimedRole(ctx.db, {
    guildId: guild.id,
    userId: member.id,
    roleId: role.id,
    expiresAt: new Date(now + hours * 3_600_000),
    givenBy: guild.client.user.id,
  });
  return null;
}

/** A join, once welcomes are done. Quiet during a raid or lockdown, as they are. */
export async function workflowJoin(ctx: BotContext, member: GuildMember) {
  if (member.user.bot) return;
  const wanted = (await serverWorkflows(ctx, member.guild.id)).some(
    (w) => w.event === "member_joins",
  );
  if (!wanted || !(await joinSettled(ctx, member))) return;
  await runWorkflows(ctx, { event: "member_joins", guild: member.guild, userId: member.id });
}

/** Roles gained and lost, verification (the verified role arriving), and boosts. */
export async function onMemberUpdate(
  ctx: BotContext,
  before: GuildMember | PartialGuildMember,
  after: GuildMember,
) {
  // Without the member as they were, there's no telling what changed.
  if (before.partial || after.user.bot) return;
  const { guild } = after;
  const list = await serverWorkflows(ctx, guild.id);
  if (!list.length) return;
  const signal = (event: WorkflowSignal["event"], arg?: string, what?: string) =>
    runWorkflows(ctx, { event, guild, userId: after.id, arg, what });
  if (!before.premiumSince && after.premiumSince) await signal("boosts");
  const changed = [
    ...[...after.roles.cache.values()]
      .filter((r) => !before.roles.cache.has(r.id))
      .map((role) => ({ role, added: true })),
    ...[...before.roles.cache.values()]
      .filter((r) => !after.roles.cache.has(r.id))
      .map((role) => ({ role, added: false })),
  ];
  for (const { role, added } of changed) {
    const key = roleKey(guild.id, after.id, role.id, added);
    const at = ours.get(key);
    if (at !== undefined) {
      ours.delete(key);
      if (Date.now() - at < 60_000) continue;
    }
    await signal(added ? "role_given" : "role_taken", role.id, role.name);
    if (
      added &&
      list.some((w) => w.event === "member_verified") &&
      (await cachedGatehouseSettings(ctx, guild.id)).verifyRoleId === role.id
    )
      await signal("member_verified");
  }
}

let lastPrune = 0;

/** Each minute: waits that are due, accounts proven on the website since, and once an hour, old runs go. */
export async function sweepWorkflows(ctx: BotContext, client: Client<true>, now = Date.now()) {
  await resumeWorkflowWaits(ctx, client, now);
  const since = new Date(now - LINK_WINDOW_MS);
  for (const guildId of await listWorkflowGuilds(ctx.db, "account_linked")) {
    const guild = client.guilds.cache.get(guildId);
    if (!guild) continue;
    const list = await serverWorkflows(ctx, guildId);
    if (!list.some((w) => w.event === "account_linked")) continue;
    for (const link of await provenLinksSince(ctx.db, guildId, since)) {
      const waiting = new Set<string>();
      for (const w of list)
        if (
          workflowStarts(w, "account_linked", link.provider) &&
          !(await workflowRanFor(
            ctx.db,
            { guildId, workflowId: w.id, userId: link.userId },
            new Date(now - LINK_WINDOW_MS - 60_000),
          ))
        )
          waiting.add(w.id);
      if (waiting.size)
        await runWorkflows(
          ctx,
          {
            event: "account_linked",
            guild,
            userId: link.userId,
            arg: link.provider,
            what: link.displayName,
          },
          now,
          waiting,
        );
    }
  }
  if (now - lastPrune > 60 * 60_000) {
    lastPrune = now;
    await pruneWorkflowRuns(ctx.db, new Date(now));
  }
}

/** Start listening to the other modules. */
export const startWorkflows = () => listenForWorkflows((ctx, signal) => runWorkflows(ctx, signal));
