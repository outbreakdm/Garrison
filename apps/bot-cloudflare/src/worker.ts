import { WorkerEntrypoint } from "cloudflare:workers";
import { Container, getContainer } from "@cloudflare/containers";

/**
 * Runs Garrison's bot (the `bot` image from the repo's Dockerfile) on
 * Cloudflare Containers, as exactly one always-on instance.
 *
 * - One instance: the Durable Object named "garrison" owns the container, and
 *   Durable Objects are unique, so two bots never answer the same command.
 * - Always on: a container normally sleeps when idle. Garrison's work comes in
 *   over its own connection to Discord, not through this Worker, so it never
 *   looks busy; onActivityExpired keeps it running instead of stopping it.
 * - Restarted: Cloudflare can move or restart containers. A cron trigger checks
 *   every minute and starts it again if it isn't running.
 * - Private: the Worker has no public routes. Nothing reaches the bot from the
 *   internet; the health check is only called from the cron below.
 */

interface Env {
  BOT: DurableObjectNamespace<GarrisonBot>;
  // Secrets, set with `wrangler secret put` (never in wrangler.jsonc):
  DISCORD_TOKEN: string;
  DATABASE_URL: string;
  ANTHROPIC_API_KEY?: string;
  TWITCH_CLIENT_ID?: string;
  TWITCH_CLIENT_SECRET?: string;
  KICK_CLIENT_ID?: string;
  KICK_CLIENT_SECRET?: string;
  REDDIT_CLIENT_ID?: string;
  REDDIT_CLIENT_SECRET?: string;
  STEAM_API_KEY?: string;
  RIOT_API_KEY?: string;
  OPENAI_API_KEY?: string;
  TOPGG_TOKEN?: string;
  DBL_TOKEN?: string;
  // Plain settings, from wrangler.jsonc vars:
  DISCORD_CLIENT_ID: string;
  APP_URL?: string;
  DISCORD_INSTALL_REDIRECT?: string;
  QM_MODEL?: string;
  QM_SMART_MODEL?: string;
  QM_DAILY_BUDGET_USD?: string;
  DBL_SLUG?: string;
  LOG_LEVEL?: string;
  /** The commit being deployed (scripts/cf-config.mjs), for the staff pages. */
  GARRISON_RELEASE?: string;
  /** Optional Discord webhook for alerts to Garrison staff: the bot's, and "not answering". */
  STAFF_ALERT_WEBHOOK_URL?: string;
}

/** Health checks failed in a row before staff hear the bot isn't answering (one a minute). */
const DOWN_AFTER = 3;

const HEALTH_PORT = 8080;

export class GarrisonBot extends Container<Env> {
  override defaultPort = HEALTH_PORT;
  override sleepAfter = "1h";

  constructor(ctx: ConstructorParameters<typeof Container<Env>>[0], env: Env) {
    super(ctx, env);
    // Only what the bot needs. Optional values are left out when unset.
    const vars: Record<string, string> = {
      DISCORD_TOKEN: env.DISCORD_TOKEN,
      DISCORD_CLIENT_ID: env.DISCORD_CLIENT_ID,
      DATABASE_URL: env.DATABASE_URL,
      HEALTH_PORT: String(HEALTH_PORT),
      LOG_LEVEL: env.LOG_LEVEL ?? "info",
    };
    if (env.ANTHROPIC_API_KEY) vars.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;
    if (env.TWITCH_CLIENT_ID) vars.TWITCH_CLIENT_ID = env.TWITCH_CLIENT_ID;
    if (env.TWITCH_CLIENT_SECRET) vars.TWITCH_CLIENT_SECRET = env.TWITCH_CLIENT_SECRET;
    if (env.KICK_CLIENT_ID) vars.KICK_CLIENT_ID = env.KICK_CLIENT_ID;
    if (env.KICK_CLIENT_SECRET) vars.KICK_CLIENT_SECRET = env.KICK_CLIENT_SECRET;
    if (env.REDDIT_CLIENT_ID) vars.REDDIT_CLIENT_ID = env.REDDIT_CLIENT_ID;
    if (env.REDDIT_CLIENT_SECRET) vars.REDDIT_CLIENT_SECRET = env.REDDIT_CLIENT_SECRET;
    if (env.STEAM_API_KEY) vars.STEAM_API_KEY = env.STEAM_API_KEY;
    if (env.RIOT_API_KEY) vars.RIOT_API_KEY = env.RIOT_API_KEY;
    if (env.OPENAI_API_KEY) vars.OPENAI_API_KEY = env.OPENAI_API_KEY;
    if (env.TOPGG_TOKEN) vars.TOPGG_TOKEN = env.TOPGG_TOKEN;
    if (env.DBL_TOKEN) vars.DBL_TOKEN = env.DBL_TOKEN;
    if (env.DBL_SLUG) vars.DBL_SLUG = env.DBL_SLUG;
    if (env.QM_MODEL) vars.QM_MODEL = env.QM_MODEL;
    if (env.QM_SMART_MODEL) vars.QM_SMART_MODEL = env.QM_SMART_MODEL;
    if (env.QM_DAILY_BUDGET_USD) vars.QM_DAILY_BUDGET_USD = env.QM_DAILY_BUDGET_USD;
    if (env.APP_URL) vars.APP_URL = env.APP_URL;
    if (env.DISCORD_INSTALL_REDIRECT) vars.DISCORD_INSTALL_REDIRECT = env.DISCORD_INSTALL_REDIRECT;
    if (env.GARRISON_RELEASE) vars.GARRISON_RELEASE = env.GARRISON_RELEASE;
    if (env.STAFF_ALERT_WEBHOOK_URL) vars.STAFF_ALERT_WEBHOOK_URL = env.STAFF_ALERT_WEBHOOK_URL;
    this.envVars = vars;
  }

  /**
   * Count health checks failed in a row (kept in this Durable Object's storage, since the
   * cron is stateless). Returns the count before and after this check.
   */
  async noteHealth(ok: boolean): Promise<{ before: number; after: number }> {
    const before = (await this.ctx.storage.get<number>("failsInRow")) ?? 0;
    const after = ok ? 0 : before + 1;
    if (after !== before) await this.ctx.storage.put("failsInRow", after);
    return { before, after };
  }

  /** Never sleep: the bot is busy on its own Discord connection even when this Worker is quiet. */
  override async onActivityExpired() {
    this.renewActivityTimeout();
  }

  override onStop(params: { exitCode?: number; reason?: string }) {
    console.log("Garrison bot stopped", params);
  }

  override onError(error: unknown) {
    console.error("Garrison bot container error", error);
    throw error;
  }
}

/**
 * Private: reachable only through a service binding (the dashboard's), never from
 * the internet. The dashboard calls poke() right after queuing a request, so the
 * bot runs it now instead of on its next check.
 */
export class BotControl extends WorkerEntrypoint<Env> {
  async poke(): Promise<void> {
    const bot = getContainer(this.env.BOT, "garrison");
    const res = await bot.fetch(new Request("http://garrison/poke", { method: "POST" }));
    if (!res.ok && res.status !== 202) console.warn("Garrison bot poke failed", res.status);
  }
}

export default {
  /** No public routes. */
  async fetch(): Promise<Response> {
    return new Response("Not found", { status: 404 });
  },

  /**
   * Every minute: start the bot if it isn't running, and confirm it's healthy. Staff hear
   * (STAFF_ALERT_WEBHOOK_URL) after three failed checks in a row, and again when it's back.
   */
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    const bot = getContainer(env.BOT, "garrison");
    ctx.waitUntil(
      (async () => {
        let ok = false;
        try {
          const res = await bot.fetch(new Request("http://garrison/healthz"));
          ok = res.ok;
          if (!res.ok) console.warn("Garrison bot not healthy yet", res.status, await res.text());
        } catch (error) {
          console.error("Garrison bot health check failed", error);
        }
        if (!env.STAFF_ALERT_WEBHOOK_URL) return;
        try {
          const { before, after } = await bot.noteHealth(ok);
          const content =
            after === DOWN_AFTER
              ? `🔴 Garrison isn't answering: ${DOWN_AFTER} health checks failed in a row. Cloudflare keeps trying to start it.`
              : ok && before >= DOWN_AFTER
                ? `🟢 Garrison is answering again after ${before} failed checks.`
                : null;
          if (content)
            await fetch(env.STAFF_ALERT_WEBHOOK_URL, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
            });
        } catch (error) {
          console.error("Couldn't send the staff alert", error);
        }
      })(),
    );
  },
} satisfies ExportedHandler<Env>;
