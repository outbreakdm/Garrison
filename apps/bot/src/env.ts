import { isPricedModel } from "@garrison/db";
import { z } from "zod";

const schema = z.object({
  DISCORD_TOKEN: z.string().min(1, "DISCORD_TOKEN is required"),
  DISCORD_CLIENT_ID: z.string().regex(/^\d+$/, "DISCORD_CLIENT_ID must be the application ID"),
  /** Register commands to one guild for instant updates while developing. */
  DISCORD_DEV_GUILD_ID: z
    .string()
    .regex(/^\d+$/)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  DATABASE_URL: z.string().url("DATABASE_URL must be a Postgres connection string"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  /**
   * A Discord webhook URL for alerts to Garrison staff (error spikes, a stuck queue, an overdue
   * job, a failing webhook). Without it, no alerts. A secret: anyone with it can post there.
   */
  STAFF_ALERT_WEBHOOK_URL: z
    .string()
    .url()
    .regex(/^https:\/\/(discord\.com|discordapp\.com)\/api\/webhooks\//)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** The version running (the deploy sets the commit), shown with errors on the staff pages. */
  GARRISON_RELEASE: z
    .string()
    .max(64)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** Claude API key for Quartermaster. Without it, /qm explains that it isn't set up. */
  ANTHROPIC_API_KEY: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** Serve GET /healthz on this port, for hosts that check health. Off when unset. */
  HEALTH_PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** A Twitch app's client ID and secret, for live alerts. Without both, Twitch alerts stay off. */
  TWITCH_CLIENT_ID: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  TWITCH_CLIENT_SECRET: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** A Kick app's client ID and secret (kick.com developer settings). Without both, Kick alerts stay off. */
  KICK_CLIENT_ID: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  KICK_CLIENT_SECRET: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** A Reddit app's client ID and secret (reddit.com/prefs/apps, a "script" or "web" app). Without both, Reddit alerts stay off. */
  REDDIT_CLIENT_ID: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  REDDIT_CLIENT_SECRET: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** A Steam Web API key (steamcommunity.com/dev), for roles from Steam level and games owned. */
  STEAM_API_KEY: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** A Riot API key, for roles from League ranks. Development keys expire daily; a live bot needs Riot's production approval. */
  RIOT_API_KEY: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** OpenAI key for AI moderation (Pro). Its moderation endpoint is free; without a key AI moderation stays off. */
  OPENAI_API_KEY: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** Top.gg's API token (the listing's Webhooks page): the server count, and /vote shows Top.gg. */
  TOPGG_TOKEN: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** discordbotlist.com's API token: the server count, and /vote shows the site. */
  DBL_TOKEN: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** discordbotlist.com's address for Garrison (discordbotlist.com/bots/<slug>), when not the application ID. */
  DBL_SLUG: z
    .string()
    .regex(/^[a-z0-9-]{1,64}$/i)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** The dashboard's address, for links Garrison posts (website verification). */
  APP_URL: z
    .string()
    .url()
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** Model Quartermaster plans with (docs/ai-costs.md). */
  QM_MODEL: z
    .string()
    .min(1)
    .default("claude-haiku-5-5")
    .refine(
      isPricedModel,
      "QM_MODEL must be a model in MODEL_PRICES (packages/db/src/ai-usage.ts)",
    ),
  /** The AI assistant's Smart model, for Pro and Agency (QM_MODELS.smart). */
  QM_SMART_MODEL: z
    .string()
    .min(1)
    .default("claude-sonnet-5-5")
    .refine(
      isPricedModel,
      "QM_SMART_MODEL must be a model in MODEL_PRICES (packages/db/src/ai-usage.ts)",
    ),
  /** The AI assistant's base spend cap for all servers per UTC day, in dollars; each paying server adds its share. */
  QM_DAILY_BUDGET_USD: z.coerce.number().positive().max(1000).default(2),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(
      `Invalid environment. Copy .env.example to .env and fill it in.\n${problems.join("\n")}`,
    );
  }
  return parsed.data;
}
