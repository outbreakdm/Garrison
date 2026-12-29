import { parseSkippedSteps, type SetupStep, serializeSkippedSteps } from "@garrison/db";

/** The Overview's setup card is hidden for a server while this cookie is set (setup-actions.ts). */
export const setupHiddenCookie = (guildId: string) => `garrison_setup_hidden_${guildId}`;

/** Steps the owner skipped on this server. Cookie, so it lasts without a schema change. */
export const setupSkippedCookie = (guildId: string) => `garrison_setup_skipped_${guildId}`;

export const SETUP_COOKIE = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  maxAge: 365 * 86_400,
};

export const readSkippedSteps = (raw: string | undefined) => parseSkippedSteps(raw);

export const writeSkippedSteps = (steps: readonly SetupStep[]) => serializeSkippedSteps(steps);
