"use server";

import {
  cleanRankDetails,
  eraseMyData,
  forgetBirthday,
  listAgencyPlans,
  listPlansIPay,
  releaseSeat,
  removeLink,
  saveRankDetails,
  setRosterShare,
  setVoteReminders,
  signOutElsewhere,
  signOutOne,
} from "@garrison/db";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { billingReady, portalUrl } from "@/lib/billing";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { rankDetailsForms } from "@/lib/rank-details";
import { isSnowflake } from "@/lib/security";
import { getSession, SESSION_COOKIE } from "@/lib/session";

/**
 * The Account page's actions. Server Actions are public POST endpoints, so each one reads the
 * session itself, and every query is scoped to the signed-in user's own ID, never one from the
 * form.
 */

async function me() {
  const session = await getSession();
  if (!session) redirect("/login?next=/account");
  return session;
}

export async function removeAccountLink(form: FormData) {
  const session = await me();
  const id = String(form.get("linkId") ?? "");
  if (!/^[0-9a-f-]{36}$/.test(id)) redirect("/account?tab=accounts&error=invalid");
  const removed = await removeLink(await getDb(), session.userId, id);
  redirect(`/account?tab=accounts&${removed ? "removed=1" : "error=invalid"}`);
}

export async function stopSharing(form: FormData) {
  const session = await me();
  const guildId = String(form.get("guildId") ?? "");
  if (!isSnowflake(guildId)) redirect("/account?tab=servers&error=invalid");
  await setRosterShare(await getDb(), guildId, session.userId, session.username, false);
  redirect("/account?tab=servers&unshared=1");
}

/**
 * A member's own rank card details in one server. Only for a server where they
 * have XP and are a member, and only the fields that server's card asks for.
 */
export async function saveMyRankDetails(form: FormData) {
  const session = await me();
  const guildId = String(form.get("guildId") ?? "");
  if (!isSnowflake(guildId)) redirect("/account?tab=servers&error=invalid");
  const [target] = await rankDetailsForms(session.userId, guildId);
  if (!target) redirect("/account?tab=servers&error=invalid");
  const raw = Object.fromEntries(target.fields.map((f) => [f.id, form.get(`f_${f.id}`) ?? ""]));
  await saveRankDetails(
    await getDb(),
    guildId,
    session.userId,
    cleanRankDetails(target.fields, raw),
  );
  redirect("/account?tab=servers&rank=saved");
}

/** End every other sign-in; this browser stays signed in. */
export async function signOutOthers() {
  const session = await me();
  await signOutElsewhere(await getDb(), session.userId, session.tokenHash);
  redirect("/account?tab=data&signedout=others");
}

/** End one other sign-in, named by its key (repo/account.ts signInKey). */
export async function signOutBrowser(form: FormData) {
  const session = await me();
  const done = await signOutOne(await getDb(), session.userId, String(form.get("key") ?? ""));
  redirect(`/account?tab=data&${done ? "signedout=one" : "error=invalid"}`);
}

/** Vote reminder DMs on or off: the same choice as the button on /vote. */
export async function voteReminders(form: FormData) {
  const session = await me();
  const on = form.get("on") === "1";
  const done = await setVoteReminders(await getDb(), session.userId, on);
  redirect(`/account?${done ? `reminders=${on ? "on" : "off"}` : "error=invalid"}`);
}

/** Forget the birthday they saved in one server, as /birthday remove does. */
export async function removeBirthday(form: FormData) {
  const session = await me();
  const guildId = String(form.get("guildId") ?? "");
  const done =
    isSnowflake(guildId) && (await forgetBirthday(await getDb(), session.userId, guildId));
  redirect(`/account?${done ? "birthday=removed" : "error=invalid"}`);
}

/**
 * Erase what the person controls: links (deleted, not just hidden), shares, rank card details,
 * and every sign-in, this one included. Asked twice on the page ("Erase…", then "Yes, erase
 * it"); the form also has to carry the word, so a stray POST can't do it.
 */
export async function eraseMine(form: FormData) {
  const session = await me();
  if (form.get("confirm") !== "erase") redirect("/account?tab=data&error=invalid#erase");
  await eraseMyData(await getDb(), session.userId);
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login?done=erased");
}

const BILLING = "/account?tab=billing";

/**
 * Stripe's billing portal for a plan this person pays for: a server's Pro (guildId) or their
 * Agency plan. `op=cancel` opens straight on canceling. Whoever pays can always get here, even
 * after losing the server's dashboard or Garrison leaving it: the plan is found by its payer,
 * never by access to the server.
 */
export async function manageBilling(form: FormData) {
  const session = await me();
  if (!billingReady()) redirect(`${BILLING}&error=billing`);
  const db = await getDb();
  const guildId = String(form.get("guildId") ?? "");
  const plan = guildId
    ? (await listPlansIPay(db, session.userId)).find((p) => p.guildId === guildId)
    : (await listAgencyPlans(db, session.userId)).find((a) => a.source === "stripe");
  if (!plan?.stripeCustomerId) redirect(`${BILLING}&error=invalid`);
  const url = await portalUrl({
    customer: plan.stripeCustomerId,
    tier: guildId ? "pro" : "agency",
    returnUrl: `${env().APP_URL}${BILLING}`,
    cancel: form.get("op") === "cancel" ? plan.stripeSubscriptionId : null,
  });
  redirect(url ?? `${BILLING}&error=billing`);
}

/**
 * Free a seat of their own Agency plan, for a server they may no longer run. The database
 * checks the plan is theirs.
 */
export async function freeSeat(form: FormData) {
  const session = await me();
  const guildId = String(form.get("guildId") ?? "");
  if (!isSnowflake(guildId)) redirect(`${BILLING}&error=invalid`);
  const done = await releaseSeat(await getDb(), session.userId, guildId);
  redirect(`${BILLING}&${done === "free" ? "seat=free" : "error=invalid"}`);
}
