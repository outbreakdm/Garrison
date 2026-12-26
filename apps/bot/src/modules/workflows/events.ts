import type { WorkflowEvent } from "@garrison/db";
import type { Guild } from "discord.js";
import type { BotContext } from "../../commands/types.js";

/**
 * Where the other modules say something happened to a member. The engine (service.ts) listens;
 * a module only imports this, so it never depends on workflows, and a workflow that fails never
 * fails what set it off.
 */
export interface WorkflowSignal {
  event: WorkflowEvent;
  guild: Guild;
  userId: string;
  /** Their name, for someone who may be gone already (kicked, banned). */
  username?: string;
  /** The role, level, kind of case or kind of account. */
  arg?: string | null;
  /** What fills {what}: the raid's title, the reason, the topic. */
  what?: string;
}

type Listener = (ctx: BotContext, signal: WorkflowSignal) => Promise<unknown>;
let listener: Listener | null = null;

export function listenForWorkflows(next: Listener | null) {
  listener = next;
}

export function fireWorkflows(ctx: BotContext, signal: WorkflowSignal) {
  void listener?.(ctx, signal).catch((error: unknown) =>
    ctx.logger.warn("Workflows failed", {
      guildId: signal.guild.id,
      event: signal.event,
      error,
    }),
  );
}
