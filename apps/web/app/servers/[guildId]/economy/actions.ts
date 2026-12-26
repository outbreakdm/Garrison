"use server";

import {
  applySettingsChange,
  checkEconomy,
  checkShopPanel,
  entitlements,
  getEconomy,
  getGuildPlan,
  getShopPanel,
  type ShopItem,
} from "@garrison/db";
import { redirect } from "next/navigation";
import { type AutoResult, ownedFields } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels } from "@/lib/discord";
import { answer, type Outcome } from "@/lib/outcome";
import { isDangerousRole } from "@/lib/permissions";
import { checkGuildAccess } from "@/lib/session";

const json = (form: FormData, key: string): unknown => {
  try {
    return JSON.parse(String(form.get(key) ?? "null"));
  } catch {
    return undefined;
  }
};

/** An item as the popup sends it; checkEconomy checks the rest of it. */
const asItem = (v: unknown): ShopItem | null => {
  const i = v as Partial<ShopItem> | null | undefined;
  return i && typeof i === "object" && typeof i.id === "string" && typeof i.name === "string"
    ? (i as ShopItem)
    : null;
};

function shopWith(shop: ShopItem[], item: ShopItem, removing: boolean): ShopItem[] {
  if (removing) return shop.filter((i) => i.id !== item.id);
  return shop.some((i) => i.id === item.id)
    ? shop.map((i) => (i.id === item.id ? item : i))
    : [...shop, item];
}

/**
 * The economy's settings. Each switch and popup sends only its own fields (`_fields`); the rest
 * keep their stored values. `earn` holds just the ways to earn that changed, and `item` one
 * thing for sale (`_op=remove` takes it out), so two people don't undo each other. Roles and
 * channels must be this server's, and a shop role can't carry admin or moderation powers.
 */
export async function saveEconomy(form: FormData): Promise<AutoResult> {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "economy");
  if (!access) redirect("/servers");
  const { guild, session } = access;
  const back = (outcome: Outcome) =>
    answer(form, `/servers/${guild.id}/economy`, outcome, "?tab=setup");
  const own = ownedFields(form);
  const take = (k: string) => !own || own.has(k);
  const db = await getDb();
  const [before, plan, roles, channels] = await Promise.all([
    getEconomy(db, guild.id),
    getGuildPlan(db, guild.id),
    listGuildRoles(guild.id).catch(() => null),
    listTextChannels(guild.id).catch(() => null),
  ]);
  if (!roles || !channels) return back({ error: "Discord didn't answer. Try again." });
  const earn = json(form, "earn");
  const item = own?.has("item") ? asItem(json(form, "item")) : null;
  const removing = form.get("_op") === "remove";
  if (own?.has("item") && !item) return back({ error: "The item didn't arrive whole. Try again." });
  if (earn === undefined || (earn !== null && typeof earn !== "object"))
    return back({ error: "The form didn't arrive whole. Try again." });
  const raw = {
    enabled: take("enabled") ? form.get("enabled") === "on" : before.enabled,
    currency: take("currency") ? json(form, "currency") : before.currency,
    earn: take("earn") ? { ...before.earn, ...earn } : before.earn,
    shop: item ? shopWith(before.shop, item, removing) : before.shop,
    staffChannelId: take("staffChannelId")
      ? String(form.get("staffChannelId") ?? "") || null
      : before.staffChannelId,
    noEarnChannelIds: take("noEarnChannelIds")
      ? form.getAll("noEarnChannelIds").map(String)
      : before.noEarnChannelIds,
  };
  if (raw.currency === undefined)
    return back({ error: "The form didn't arrive whole. Try again." });
  const checked = checkEconomy(raw, entitlements(plan), before);
  if (!checked.ok) return back({ error: checked.error });
  const value = checked.value;
  const byId = new Map(roles.map((r) => [r.id, r]));
  for (const item of value.shop) {
    for (const id of [item.roleId, item.needsRoleId]) {
      if (id && !byId.has(id))
        return back({ error: `${item.name}: pick roles from this server's list.` });
    }
    const role = item.roleId ? byId.get(item.roleId) : null;
    if (role && (role.managed || isDangerousRole(role.permissions)))
      return back({
        error: `${item.name}: that role has admin or moderation powers, so the shop can't sell it.`,
      });
  }
  const text = new Set(channels.map((c) => c.id));
  if (
    (value.staffChannelId && !text.has(value.staffChannelId)) ||
    !value.noEarnChannelIds.every((id) => text.has(id))
  )
    return back({ error: "Pick channels from this server's list." });
  const result = await applySettingsChange(db, {
    guildId: guild.id,
    module: "economy",
    patch: { ...value },
    userId: session.userId,
    username: session.username,
  });
  if (!result.ok)
    return back(result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." });
  return back({
    ok: item
      ? removing
        ? `Took ${item.name || "the item"} out of the shop.`
        : `Saved ${item.name.trim()}.`
      : own && !own.has("enabled")
        ? "Saved."
        : value.enabled
          ? "Saved. The economy is on."
          : "Saved. The economy is off: nobody earns or spends.",
    changeId: result.change.id,
  });
}

export async function removeShopItem(form: FormData): Promise<AutoResult> {
  form.set("_op", "remove");
  return saveEconomy(form);
}

/**
 * The shop panel's words. Posting it is a request to the bot (post_shop_panel), which lists
 * the shop as it's saved then.
 */
export async function saveShopPanel(form: FormData): Promise<AutoResult> {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "economy");
  if (!access) redirect("/servers");
  const { guild, session } = access;
  const back = (outcome: Outcome) =>
    answer(form, `/servers/${guild.id}/economy`, outcome, "?tab=setup");
  const checked = checkShopPanel({
    shopPanelTitle: String(form.get("shopPanelTitle") ?? ""),
    shopPanelBody: String(form.get("shopPanelBody") ?? ""),
  });
  if (!checked.ok) return back({ error: checked.error });
  const db = await getDb();
  const before = await getShopPanel(db, guild.id);
  const result = await applySettingsChange(db, {
    guildId: guild.id,
    module: "economy",
    patch: { ...checked.value },
    userId: session.userId,
    username: session.username,
  });
  if (!result.ok)
    return back(result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." });
  return back({
    ok: before.shopPanelMessageId
      ? "Saved the panel. Post it again to update the one in Discord."
      : "Saved the panel. Post it when it's ready.",
    changeId: result.change.id,
  });
}
