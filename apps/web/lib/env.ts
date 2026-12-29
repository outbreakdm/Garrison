import "server-only";
import { z } from "zod";

const schema = z.object({
  /** Cloudflare Turnstile keys for the website verify page's captcha. Without them it checks the Discord sign-in only. */
  TURNSTILE_SITE_KEY: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  TURNSTILE_SECRET: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** Public URL of the dashboard, e.g. https://dash.garrison.gg. The OAuth redirect is APP_URL/auth/callback. */
  APP_URL: z.string().url(),
  DISCORD_CLIENT_ID: z.string().regex(/^\d+$/),
  DISCORD_CLIENT_SECRET: z.string().min(1),
  /** Bot token, used server-side only to check a user's live permissions in a server. */
  DISCORD_TOKEN: z.string().min(1),
  /** Connection string for the garrison_web role. On Cloudflare, the Hyperdrive binding is used instead. */
  WEB_DATABASE_URL: z.string().url().optional(),
  /** Discord API base. Only for pointing tests at a local stand-in; defaults to Discord. */
  DISCORD_API_BASE: z.string().url().default("https://discord.com/api/v10"),
  /** Battle.net client for linking World of Warcraft characters. Optional: without it, WoW linking is hidden. */
  BNET_CLIENT_ID: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  BNET_CLIENT_SECRET: z
    .string()
    .min(1)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** The Twitch app (the bot's alerts use the same one), for subscriber roles. Optional. */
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
  /** Signs Twitch's subscriber webhooks (EventSub): 10 to 100 characters of your choosing. */
  TWITCH_EVENTSUB_SECRET: z
    .string()
    .min(10)
    .max(100)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** Top.gg API token, same as the bot. Optional: the landing page vote link uses it or the webhook secret. */
  TOPGG_TOKEN: z
    .string()
    .min(8)
    .max(200)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** Top.gg's webhook secret (the listing's Webhooks page), for votes. Optional. */
  TOPGG_WEBHOOK_SECRET: z
    .string()
    .min(8)
    .max(200)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  /** The secret set on discordbotlist.com's vote webhook. Optional. */
  DBL_WEBHOOK_SECRET: z
    .string()
    .min(8)
    .max(200)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

let cached: z.infer<typeof schema> | undefined;

/** Validated server env. Read lazily so `next build` doesn't need secrets. */
export function env() {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const names = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
    throw new Error(`Dashboard environment is incomplete: ${names}. See .env.example.`);
  }
  cached = parsed.data;
  return cached;
}

export const isProduction = () => process.env.NODE_ENV === "production";
