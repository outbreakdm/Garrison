"use server";

import {
  aiTier,
  BAN_LENGTHS,
  BULK_MAX,
  checkGiveaway,
  checkProfileRequest,
  countRunningGiveaways,
  ECONOMY_LIMITS,
  entitlements,
  findSendByDiscordId,
  formOpen,
  getAlertFeeds,
  getApplication,
  getApplicationForms,
  getBackup,
  getCase,
  getEconomy,
  getGiveaway,
  getGuildPlan,
  getLfgPost,
  getMessages,
  getOpsEvent,
  getPurchase,
  getQmBuild,
  getQmBuildByVersion,
  getQuarantine,
  getRoleMenus,
  getScrim,
  getStreamRequest,
  getStreamRequests,
  getSuggestion,
  getSuggestionSettings,
  getTemplate,
  getTicket,
  getTicketConfig,
  getTournament,
  getVerifyAnswers,
  isPanelPaused,
  isPaused,
  listMatches,
  listTournaments,
  MANAGER_REQUEST_KINDS,
  mayRequest,
  parseAmount,
  parseDiscordLink,
  type QueueInput,
  queueDashboardAction,
  readAlertFeeds,
  readApplicationForms,
  readMessages,
  readRoleMenus,
  SEASON_NAME_MAX,
  SUGGESTION_LIMITS,
  SUGGESTION_STATUSES,
  TEMPLATE_NAME_MAX,
  TICKET_LIMITS,
} from "@garrison/db";
import { redirect } from "next/navigation";
import { z } from "zod";
import { wakeBot } from "@/lib/bot";
import { getDb } from "@/lib/db";
import { guildOwnerId, listTextChannels } from "@/lib/discord";
import { checkPostTarget } from "@/lib/post-target";
import { raidAnswer } from "@/lib/raid-answer";
import { checkGuildAccess } from "@/lib/session";
import { slotsText } from "@/lib/slots";

/**
 * Dashboard buttons that ask Garrison to do something in Discord. Each request
 * re-checks access for the server in the form, checks that what it points at
 * (a case, raid, group, build or quarantine) belongs to that server, and only
 * then queues it. The bot checks everything again before acting, including
 * the requester's own Discord permissions.
 */

const PAGES = new Set([
  "",
  "applications",
  "gatehouse",
  "watch",
  "rally",
  "quartermaster",
  "insignia",
  "settings",
  "dispatch",
  "parley",
  "spoils",
  "beacon",
  "ranks",
  "suggestions",
  "economy",
]);
/** A member's page under Watch is the one page with an ID in its path. */
const MEMBER_PAGE = /^watch\/member\/\d{17,20}$/;
const TOURNAMENT_PAGE = /^rally\/tournaments$/;
/** A ticket's own page. */
const TICKET_PAGE = /^parley\/\d{1,9}$/;
const SNOWFLAKE = /^\d{17,20}$/;
/** Timeout lengths the dashboard offers, in seconds: 1 min to 28 days. */
const TIMEOUTS = new Set([60, 600, 3600, 21_600, 86_400, 604_800, 2_419_200]);
/** How far back a ban may delete messages, as /ban offers. */
const BAN_DELETE = new Set([0, 3600, 86_400, 604_800]);
const LFG_STARTS = new Set(["now", "10m", "30m", "1h", "2h", "4h", "8h", "1d"]);
const isModAction = (v: string): v is "warn" | "timeout" | "kick" | "ban" =>
  v === "warn" || v === "timeout" || v === "kick" || v === "ban";
/** The @everyone role shares the server's ID; it is never a member. */
const userId0 = (guildId: string) => guildId;
const LOCK_MINUTES = new Set([0, 15, 30, 60, 120, 360, 1440]);
const uuid = z.string().uuid();

type Built = { ok: true; input: QueueInput } | { ok: false; error: string };

const field = (form: FormData, k: string) => String(form.get(k) ?? "").trim();

async function build(form: FormData, guildId: string, requesterId: string): Promise<Built> {
  const db = await getDb();
  const kind = field(form, "kind");
  switch (kind) {
    case "lockdown_start": {
      const minutes = Number(field(form, "durationMinutes") || "0");
      if (!LOCK_MINUTES.has(minutes)) return { ok: false, error: "invalid" };
      const reason = field(form, "reason").slice(0, 200) || null;
      return {
        ok: true,
        input: {
          kind,
          payload: {
            durationMinutes: minutes || null,
            pauseInvites: form.get("pauseInvites") === "on",
            reason,
          },
        },
      };
    }
    case "lockdown_end":
    case "run_health":
      return { ok: true, input: { kind, payload: {} } };
    case "release_quarantine": {
      const id = uuid.safeParse(field(form, "id"));
      const q = id.success ? await getQuarantine(db, guildId, id.data) : null;
      if (!q || q.restoredAt) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { id: q.id } } };
    }
    case "undo_case": {
      const n = Number(field(form, "caseNumber"));
      const c = Number.isInteger(n) && n > 0 ? await getCase(db, guildId, n) : null;
      if (!c || c.revokedAt) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { caseNumber: n } } };
    }
    case "undo_cases": {
      // The ticked cases that can still be undone, at most BULK_MAX; the bot checks each again.
      const asked = [...new Set(form.getAll("caseNumber").map(Number))].filter(
        (n) => Number.isInteger(n) && n > 0,
      );
      if (asked.length > BULK_MAX) return { ok: false, error: "bulk_max" };
      const open = [];
      for (const n of asked) {
        const c = await getCase(db, guildId, n);
        if (c && !c.revokedAt) open.push(n);
      }
      if (!open.length) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { caseNumbers: open } } };
    }
    case "cancel_raid": {
      const id = uuid.safeParse(field(form, "id"));
      const e = id.success ? await getOpsEvent(db, guildId, id.data) : null;
      if (e?.status !== "scheduled") return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { id: e.id } } };
    }
    case "close_lfg": {
      const id = uuid.safeParse(field(form, "id"));
      const p = id.success ? await getLfgPost(db, guildId, id.data) : null;
      if (!p || (p.status !== "open" && p.status !== "full"))
        return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { id: p.id } } };
    }
    case "undo_build": {
      const v = Number(field(form, "version"));
      const b = Number.isInteger(v) && v > 0 ? await getQmBuildByVersion(db, guildId, v) : null;
      if (!b || (b.status !== "applied" && b.status !== "failed"))
        return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { version: v } } };
    }
    case "post_verify_panel": {
      const channelId = field(form, "channelId");
      const channels = await listTextChannels(guildId).catch(() => []);
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      return { ok: true, input: { kind, payload: { channelId } } };
    }
    case "post_role_menu": {
      const menuId = field(form, "menuId");
      const channelId = field(form, "channelId");
      const [raw, plan, channels] = await Promise.all([
        getRoleMenus(db, guildId),
        getGuildPlan(db, guildId),
        listTextChannels(guildId).catch(() => []),
      ]);
      const menus = readRoleMenus(raw);
      const index = menus.findIndex((m) => m.id === menuId);
      const menu = menus[index];
      if (!menu) return { ok: false, error: "not_found" };
      if (isPaused(index, entitlements(plan))) return { ok: false, error: "menu_paused" };
      if (!menu.options.length) return { ok: false, error: "menu_empty" };
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      return { ok: true, input: { kind, payload: { menuId: menu.id, channelId } } };
    }
    case "post_ticket_panel": {
      const panelId = field(form, "panelId");
      const channelId = field(form, "channelId");
      const [config, plan, channels] = await Promise.all([
        getTicketConfig(db, guildId),
        getGuildPlan(db, guildId),
        listTextChannels(guildId).catch(() => []),
      ]);
      const index = config.panels.findIndex((p) => p.id === panelId);
      const panel = config.panels[index];
      if (!panel) return { ok: false, error: "not_found" };
      if (isPanelPaused(index, entitlements(plan))) return { ok: false, error: "panel_paused" };
      if (!panel.topics.length) return { ok: false, error: "panel_empty" };
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      return { ok: true, input: { kind, payload: { panelId: panel.id, channelId } } };
    }
    case "start_giveaway": {
      const ent = entitlements(await getGuildPlan(db, guildId));
      const checked = checkGiveaway(
        {
          channelId: field(form, "channelId"),
          prize: field(form, "prize"),
          description: String(form.get("description") ?? ""),
          winners: field(form, "winners"),
          durationMinutes: field(form, "durationMinutes"),
          requiredRoleId: field(form, "requiredRoleId") || null,
          minLevel: field(form, "minLevel") || null,
          bonusRoles: [0, 1, 2].map((i) => ({
            roleId: field(form, `bonusRole${i}`),
            extra: field(form, `bonusExtra${i}`),
          })),
          accent: field(form, "accent") || null,
          repeat: field(form, "repeat") === "on",
          question: field(form, "question") || null,
        },
        ent,
      );
      if (!checked.ok)
        return { ok: false, error: /Pro/.test(checked.error) ? "giveaway_pro" : "giveaway" };
      const channels = await listTextChannels(guildId).catch(() => []);
      if (!channels.some((c) => c.id === checked.value.channelId))
        return { ok: false, error: "channel" };
      if ((await countRunningGiveaways(db, guildId)) >= ent["giveaways.running"])
        return { ok: false, error: "giveaway_full" };
      return { ok: true, input: { kind, payload: checked.value } };
    }
    case "backup_create":
      return { ok: true, input: { kind, payload: {} } };
    case "template_save": {
      if (!entitlements(await getGuildPlan(db, guildId))["qm.templates"])
        return { ok: false, error: "template_pro" };
      return {
        ok: true,
        input: { kind, payload: { name: field(form, "name").slice(0, TEMPLATE_NAME_MAX) } },
      };
    }
    case "template_apply": {
      if (!entitlements(await getGuildPlan(db, guildId))["qm.templates"])
        return { ok: false, error: "template_pro" };
      // Owner only, asked of Discord now; the bot asks again before creating anything.
      const owner = await guildOwnerId(guildId).catch(() => null);
      if (!owner || owner !== requesterId) return { ok: false, error: "owner_only_template" };
      const id = field(form, "templateId");
      const t = uuid.safeParse(id).success ? await getTemplate(db, requesterId, id) : null;
      if (!t) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { templateId: t.id } } };
    }
    case "season_start": {
      if (!entitlements(await getGuildPlan(db, guildId))["ranks.seasons"])
        return { ok: false, error: "season_pro" };
      if (field(form, "confirm") !== "yes") return { ok: false, error: "invalid" };
      return {
        ok: true,
        input: { kind, payload: { name: field(form, "name").trim().slice(0, SEASON_NAME_MAX) } },
      };
    }
    case "backup_restore": {
      // Owner only, asked of Discord now; the bot asks again before restoring.
      const owner = await guildOwnerId(guildId).catch(() => null);
      if (!owner || owner !== requesterId) return { ok: false, error: "owner_only_restore" };
      const id = field(form, "backupId");
      const b = uuid.safeParse(id).success ? await getBackup(db, guildId, id) : null;
      if (!b) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { backupId: b.id } } };
    }
    case "test_alert": {
      const feedId = field(form, "feedId");
      const feed = readAlertFeeds(await getAlertFeeds(db, guildId)).find((f) => f.id === feedId);
      if (!feed) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { feedId: feed.id } } };
    }
    case "giveaway_action": {
      const op = field(form, "op");
      if (op !== "end" && op !== "reroll" && op !== "cancel")
        return { ok: false, error: "invalid" };
      const id = field(form, "giveawayId");
      const g = uuid.safeParse(id).success ? await getGiveaway(db, guildId, id) : null;
      if (!g) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { giveawayId: g.id, op } } };
    }
    case "economy_adjust": {
      const userId = field(form, "userId");
      const amount = parseAmount(field(form, "amount"));
      const reason = field(form, "reason").slice(0, ECONOMY_LIMITS.reason);
      if (!SNOWFLAKE.test(userId) || !amount || !reason) return { ok: false, error: "invalid" };
      const sign = field(form, "op") === "take" ? -1 : 1;
      return { ok: true, input: { kind, payload: { userId, amount: sign * amount, reason } } };
    }
    case "economy_purchase": {
      const id = field(form, "id");
      const p = uuid.safeParse(id).success ? await getPurchase(db, guildId, id) : null;
      if (p?.status !== "waiting") return { ok: false, error: "not_found" };
      return {
        ok: true,
        input: { kind, payload: { id: p.id, done: field(form, "op") === "done" } },
      };
    }
    case "post_application_panel": {
      const formId = field(form, "formId");
      const channelId = field(form, "channelId");
      const [raw, plan, channels] = await Promise.all([
        getApplicationForms(db, guildId),
        getGuildPlan(db, guildId),
        listTextChannels(guildId).catch(() => []),
      ]);
      const forms = readApplicationForms(raw);
      if (!forms.some((f) => f.id === formId)) return { ok: false, error: "not_found" };
      if (!formOpen(forms, formId, entitlements(plan))) return { ok: false, error: "form_paused" };
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      return { ok: true, input: { kind, payload: { formId, channelId } } };
    }
    case "application_decide": {
      const id = field(form, "id");
      const a = uuid.safeParse(id).success ? await getApplication(db, guildId, id) : null;
      if (a?.status !== "waiting") return { ok: false, error: "not_found" };
      return {
        ok: true,
        input: { kind, payload: { id: a.id, accept: field(form, "op") === "accept" } },
      };
    }
    case "verify_decide": {
      const id = field(form, "id");
      const a = uuid.safeParse(id).success ? await getVerifyAnswers(db, guildId, id) : null;
      if (a?.status !== "waiting") return { ok: false, error: "not_found" };
      return {
        ok: true,
        input: { kind, payload: { id: a.id, approve: field(form, "op") === "approve" } },
      };
    }
    case "post_stream_panel": {
      const channelId = field(form, "channelId");
      const [config, channels] = await Promise.all([
        getStreamRequests(db, guildId),
        listTextChannels(guildId).catch(() => []),
      ]);
      if (!config.requestsEnabled) return { ok: false, error: "requests_off" };
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      return { ok: true, input: { kind, payload: { channelId } } };
    }
    case "stream_request_decide": {
      const id = field(form, "id");
      const r = uuid.safeParse(id).success ? await getStreamRequest(db, guildId, id) : null;
      if (r?.status !== "waiting") return { ok: false, error: "not_found" };
      return {
        ok: true,
        input: { kind, payload: { id: r.id, approve: field(form, "op") === "approve" } },
      };
    }
    case "post_shop_panel": {
      const channelId = field(form, "channelId");
      const [config, channels] = await Promise.all([
        getEconomy(db, guildId),
        listTextChannels(guildId).catch(() => []),
      ]);
      if (!config.enabled || !config.shop.length) return { ok: false, error: "shop_empty" };
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      return { ok: true, input: { kind, payload: { channelId } } };
    }
    case "post_lfg_panel": {
      const channelId = field(form, "channelId");
      const channels = await listTextChannels(guildId).catch(() => []);
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      return { ok: true, input: { kind, payload: { channelId } } };
    }
    case "post_suggestion_panel": {
      const channelId = field(form, "channelId");
      const [config, channels] = await Promise.all([
        getSuggestionSettings(db, guildId),
        listTextChannels(guildId).catch(() => []),
      ]);
      if (!config.enabled || !config.channelId) return { ok: false, error: "suggestions_off" };
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      return { ok: true, input: { kind, payload: { channelId } } };
    }
    case "suggestion_status": {
      const status = SUGGESTION_STATUSES.find((s) => s === field(form, "status"));
      if (!status) return { ok: false, error: "invalid" };
      const id = field(form, "id");
      const s = uuid.safeParse(id).success ? await getSuggestion(db, guildId, id) : null;
      if (!s) return { ok: false, error: "not_found" };
      const note = field(form, "note").slice(0, SUGGESTION_LIMITS.note) || null;
      return { ok: true, input: { kind, payload: { id: s.id, status, note } } };
    }
    case "ticket_bulk": {
      const op = field(form, "op");
      if (op !== "claim" && op !== "close") return { ok: false, error: "invalid" };
      const asked = [...new Set(form.getAll("ticketId").map(String))].filter(
        (id) => uuid.safeParse(id).success,
      );
      if (asked.length > BULK_MAX) return { ok: false, error: "bulk_max" };
      const open = [];
      for (const id of asked) {
        const t = await getTicket(db, guildId, id);
        if (t?.status === "open") open.push(t.id);
      }
      if (!open.length) return { ok: false, error: "ticket_closed" };
      const reason = field(form, "reason").trim().slice(0, TICKET_LIMITS.reason) || null;
      return { ok: true, input: { kind, payload: { op, ticketIds: open, reason } } };
    }
    case "ticket_action": {
      const op = field(form, "op");
      if (op !== "claim" && op !== "close" && op !== "reopen" && op !== "hold" && op !== "resume")
        return { ok: false, error: "invalid" };
      const ticketId = field(form, "ticketId");
      const t = uuid.safeParse(ticketId).success ? await getTicket(db, guildId, ticketId) : null;
      if (!t) return { ok: false, error: "not_found" };
      if (op === "reopen" ? t.status !== "closed" : t.status !== "open")
        return { ok: false, error: op === "reopen" ? "ticket_open" : "ticket_closed" };
      if (op === "resume" && !t.heldAt) return { ok: false, error: "ticket_not_held" };
      const max = op === "hold" ? TICKET_LIMITS.holdReason : TICKET_LIMITS.reason;
      const reason = field(form, "reason").trim().slice(0, max) || null;
      return { ok: true, input: { kind, payload: { ticketId: t.id, op, reason } } };
    }
    case "ticket_reply": {
      const ticketId = field(form, "ticketId");
      const t = uuid.safeParse(ticketId).success ? await getTicket(db, guildId, ticketId) : null;
      if (!t) return { ok: false, error: "not_found" };
      if (t.status !== "open") return { ok: false, error: "ticket_closed" };
      const content = field(form, "content").trim();
      if (!content) return { ok: false, error: "reply_empty" };
      if (content.length > TICKET_LIMITS.reply) return { ok: false, error: "reply_long" };
      return { ok: true, input: { kind, payload: { ticketId: t.id, content } } };
    }
    case "post_message": {
      const messageId = field(form, "messageId");
      const channelId = field(form, "channelId");
      const m = readMessages(await getMessages(db, guildId)).find((x) => x.id === messageId);
      if (!m) return { ok: false, error: "not_found" };
      // Update a message Garrison posted from here, by its link, instead of posting anew.
      const editLink = field(form, "editLink");
      if (editLink) {
        const link = parseDiscordLink(editLink);
        if (!link?.messageId || link.guildId !== guildId) return { ok: false, error: "edit_link" };
        if (!(await findSendByDiscordId(db, guildId, link.messageId)))
          return { ok: false, error: "edit_not_ours" };
        if (!(await checkPostTarget(guildId, link.channelId)))
          return { ok: false, error: "channel" };
        return {
          ok: true,
          input: {
            kind,
            payload: { messageId: m.id, channelId: link.channelId, edit: link.messageId },
          },
        };
      }
      const target = await checkPostTarget(guildId, channelId);
      if (!target) return { ok: false, error: "channel" };
      if (target.kind === "forum" && !m.forumPost) return { ok: false, error: "forum_title" };
      return { ok: true, input: { kind, payload: { messageId: m.id, channelId } } };
    }
    case "bot_profile": {
      let raw: unknown;
      try {
        raw = JSON.parse(field(form, "profile"));
      } catch {
        return { ok: false, error: "invalid" };
      }
      const checked = checkProfileRequest(raw, entitlements(await getGuildPlan(db, guildId)));
      if (!checked.ok)
        return { ok: false, error: /Pro/.test(checked.error) ? "profile_pro" : "profile" };
      return { ok: true, input: { kind, payload: checked.value } };
    }
    case "anti_nuke": {
      // Owner only, asked of Discord now; the bot asks again before applying.
      const owner = await guildOwnerId(guildId).catch(() => null);
      if (!owner || owner !== requesterId) return { ok: false, error: "owner_only" };
      const trustedIds = [
        ...new Set(
          form
            .getAll("trustedIds")
            .map(String)
            .join(",")
            .split(/[\s,]+/)
            .filter(Boolean),
        ),
      ];
      const del = Number(field(form, "deleteThreshold"));
      const ban = Number(field(form, "banThreshold"));
      if (
        trustedIds.length > 10 ||
        !trustedIds.every((id) => /^\d{17,20}$/.test(id)) ||
        !Number.isInteger(del) ||
        del < 2 ||
        del > 50 ||
        !Number.isInteger(ban) ||
        ban < 2 ||
        ban > 100
      )
        return { ok: false, error: "invalid" };
      return {
        ok: true,
        input: {
          kind,
          payload: {
            enabled: form.get("enabled") === "on",
            trustedIds,
            deleteThreshold: del,
            banThreshold: ban,
          },
        },
      };
    }
    case "mod_action": {
      const action = field(form, "action");
      const userId = field(form, "userId");
      const duration = Number(field(form, "duration") || "0");
      const del = Number(field(form, "deleteMessages") || "0");
      const banFor = Number(field(form, "banLength") || "0");
      if (
        !isModAction(action) ||
        !SNOWFLAKE.test(userId) ||
        userId === userId0(guildId) ||
        (action === "timeout" && !TIMEOUTS.has(duration)) ||
        !BAN_DELETE.has(del) ||
        (action === "ban" && banFor !== 0 && !(BAN_LENGTHS as readonly number[]).includes(banFor))
      )
        return { ok: false, error: "invalid" };
      if (userId === requesterId) return { ok: false, error: "self" };
      return {
        ok: true,
        input: {
          kind,
          payload: {
            action,
            userId,
            reason: field(form, "reason").slice(0, 512) || null,
            durationSeconds:
              action === "timeout" ? duration : action === "ban" && banFor ? banFor : null,
            deleteMessageSeconds: action === "ban" ? del : 0,
          },
        },
      };
    }
    case "purge": {
      const channelId = field(form, "channelId");
      const amount = Number(field(form, "amount"));
      const userId = field(form, "userId");
      const channels = await listTextChannels(guildId).catch(() => []);
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      if (!Number.isInteger(amount) || amount < 1 || amount > 100)
        return { ok: false, error: "invalid" };
      if (userId && !SNOWFLAKE.test(userId)) return { ok: false, error: "invalid" };
      return {
        ok: true,
        input: {
          kind,
          payload: {
            channelId,
            amount,
            userId: userId || null,
            reason: field(form, "reason").slice(0, 512) || null,
          },
        },
      };
    }
    case "create_lfg": {
      const channelId = field(form, "channelId");
      const title = field(form, "title");
      const roles = slotsText(form) ?? field(form, "roles");
      const size = Number(field(form, "size") || "0");
      const starts = field(form, "starts") || "now";
      const channels = await listTextChannels(guildId).catch(() => []);
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      if (
        !title ||
        title.length > 80 ||
        roles.length > 120 ||
        !Number.isInteger(size) ||
        (size !== 0 && (size < 2 || size > 40)) ||
        !LFG_STARTS.has(starts) ||
        field(form, "templateId").length > 64
      )
        return { ok: false, error: "invalid" };
      return {
        ok: true,
        input: {
          kind,
          payload: {
            channelId,
            title,
            templateId: field(form, "templateId") || null,
            roles: roles || null,
            size: size || null,
            myRole: field(form, "myRole").slice(0, 40) || null,
            starts,
            note: field(form, "note").slice(0, 120) || null,
          },
        },
      };
    }
    case "lfg_join":
    case "lfg_leave": {
      const id = uuid.safeParse(field(form, "id"));
      const p = id.success ? await getLfgPost(db, guildId, id.data) : null;
      if (!p || (p.status !== "open" && p.status !== "full"))
        return { ok: false, error: "not_found" };
      if (kind === "lfg_leave") return { ok: true, input: { kind, payload: { id: p.id } } };
      const role = field(form, "role");
      if (!p.slots.some((g) => g.name === role)) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { id: p.id, role } } };
    }
    case "raid_answer": {
      const answer = await raidAnswer(db, guildId, requesterId, form);
      return answer ? { ok: true, input: answer } : { ok: false, error: "not_found" };
    }
    case "raid_signup":
    case "raid_withdraw": {
      const id = uuid.safeParse(field(form, "eventId"));
      const e = id.success ? await getOpsEvent(db, guildId, id.data) : null;
      if (e?.status !== "scheduled") return { ok: false, error: "not_found" };
      if (kind === "raid_withdraw")
        return { ok: true, input: { kind, payload: { eventId: e.id } } };
      const role = field(form, "role");
      if (!e.slots.some((g) => g.name === role)) return { ok: false, error: "not_found" };
      return {
        ok: true,
        input: {
          kind,
          payload: { eventId: e.id, role, spec: field(form, "spec").slice(0, 20) || null },
        },
      };
    }
    case "qm_plan": {
      const request = field(form, "request");
      if (!request || request.length > 500) return { ok: false, error: "qm_request" };
      // Continuing a build: a plan still waiting (revised), or one that was built (added onto).
      const raw = field(form, "continues");
      if (!raw) return { ok: true, input: { kind, payload: { request } } };
      const id = uuid.safeParse(raw);
      const from = id.success ? await getQmBuild(db, guildId, id.data) : null;
      if (!from || !["pending", "applied", "failed"].includes(from.status))
        return { ok: false, error: "qm_cant_continue" };
      return { ok: true, input: { kind, payload: { request, continues: from.id } } };
    }
    case "qm_chat": {
      const message = field(form, "message");
      if (!message || message.length > 500) return { ok: false, error: "qm_request" };
      // Smart is Pro and Agency; the bot checks again when it runs.
      const smart = field(form, "model") === "smart";
      if (smart && (await aiTier(db, guildId)) === "free") return { ok: false, error: "smart_pro" };
      const thread = uuid.safeParse(field(form, "threadId"));
      const fresh = field(form, "fresh") === "1";
      const raw = field(form, "continues");
      let continues: string | undefined;
      if (raw) {
        const id = uuid.safeParse(raw);
        const from = id.success ? await getQmBuild(db, guildId, id.data) : null;
        if (!from || !["pending", "applied", "failed"].includes(from.status))
          return { ok: false, error: "qm_cant_continue" };
        continues = from.id;
      }
      return {
        ok: true,
        input: {
          kind,
          payload: {
            message,
            ...(smart ? { model: "smart" as const } : {}),
            ...(thread.success && !fresh ? { threadId: thread.data } : {}),
            ...(fresh ? { fresh: true } : {}),
            ...(continues ? { continues } : {}),
          },
        },
      };
    }
    case "qm_apply":
    case "qm_cancel": {
      const id = uuid.safeParse(field(form, "id"));
      const b = id.success ? await getQmBuild(db, guildId, id.data) : null;
      if (b?.status !== "pending") return { ok: false, error: "not_found" };
      // Same rule as in Discord: whoever asked for a plan is the one who applies it.
      if (kind === "qm_apply" && b.requestedById !== requesterId)
        return { ok: false, error: "qm_not_yours" };
      return { ok: true, input: { kind, payload: { id: b.id } } };
    }
    case "qm_remove": {
      const id = uuid.safeParse(field(form, "id"));
      const b = id.success ? await getQmBuild(db, guildId, id.data) : null;
      if (b?.status !== "pending") return { ok: false, error: "not_found" };
      if (b.requestedById !== requesterId) return { ok: false, error: "qm_not_yours" };
      const ref = field(form, "ref");
      const setting = field(form, "setting");
      const post = field(form, "post");
      const order = field(form, "order");
      // Exactly one thing, and it must be in this draft.
      if (ref && b.plan.some((o) => o.ref === ref))
        return { ok: true, input: { kind, payload: { id: b.id, ref } } };
      if (setting && (b.settings ?? []).some((c) => `${c.module}.${c.field}` === setting))
        return { ok: true, input: { kind, payload: { id: b.id, setting } } };
      const n = Number(post);
      if (post && Number.isInteger(n) && n >= 0 && n < (b.posts ?? []).length)
        return { ok: true, input: { kind, payload: { id: b.id, post: n } } };
      const o = Number(order);
      if (order && Number.isInteger(o) && o >= 0 && o < (b.orders ?? []).length)
        return { ok: true, input: { kind, payload: { id: b.id, order: o } } };
      const edit = field(form, "edit");
      if (edit && (b.edits ?? []).some((e) => e.id === edit))
        return { ok: true, input: { kind, payload: { id: b.id, edit } } };
      const write = field(form, "write");
      const w = Number(write);
      if (write && Number.isInteger(w) && w >= 0 && w < (b.writes ?? []).length)
        return { ok: true, input: { kind, payload: { id: b.id, write: w } } };
      return { ok: false, error: "invalid" };
    }
    case "tournament_create": {
      const channelId = field(form, "channelId");
      const title = field(form, "title").slice(0, 80);
      const cupKind = field(form, "cupKind");
      const format = field(form, "format") || "single_elim";
      if (!SNOWFLAKE.test(channelId) || !title) return { ok: false, error: "invalid" };
      if (cupKind !== "players" && cupKind !== "teams") return { ok: false, error: "invalid" };
      if (format !== "single_elim" && format !== "round_robin")
        return { ok: false, error: "invalid" };
      const channels = await listTextChannels(guildId).catch(() => []);
      if (!channels.some((c) => c.id === channelId)) return { ok: false, error: "channel" };
      return {
        ok: true,
        input: { kind, payload: { channelId, title, kind: cupKind, format } },
      };
    }
    case "tournament_start":
    case "tournament_cancel": {
      const id = field(form, "id");
      const cup = uuid.safeParse(id).success ? await getTournament(db, guildId, id) : null;
      if (!cup) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { id: cup.id } } };
    }
    case "tournament_confirm": {
      const matchId = field(form, "matchId");
      const winnerId = field(form, "winnerId");
      if (!uuid.safeParse(matchId).success || !uuid.safeParse(winnerId).success)
        return { ok: false, error: "invalid" };
      const cups = await listTournaments(db, guildId, 50);
      let found = false;
      for (const cup of cups) {
        const matches = await listMatches(db, cup.id);
        if (matches.some((m) => m.id === matchId)) {
          found = true;
          break;
        }
      }
      if (!found) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { matchId, winnerId } } };
    }
    case "scrim_cancel": {
      const id = field(form, "id");
      const row = uuid.safeParse(id).success ? await getScrim(db, guildId, id) : null;
      if (!row) return { ok: false, error: "not_found" };
      return { ok: true, input: { kind, payload: { id: row.id } } };
    }
    default:
      return { ok: false, error: "invalid" };
  }
}

export async function requestAction(form: FormData) {
  // Anyone with access to this server gets this far; what they may ask for is checked below.
  const access = await checkGuildAccess(field(form, "guildId"), "viewer", "any");
  if (!access) redirect("/servers");
  const { session, guild } = access;
  const asked = field(form, "page");
  const page =
    PAGES.has(asked) ||
    MEMBER_PAGE.test(asked) ||
    TICKET_PAGE.test(asked) ||
    TOURNAMENT_PAGE.test(asked)
      ? asked
      : "";
  const base = `/servers/${guild.id}${page ? `/${page}` : ""}`;
  // Pages with tabs: back to the one it was asked from.
  const asks = field(form, "kind");
  const from =
    page === "rally"
      ? /raid/.test(asks)
        ? "raids"
        : asks === "post_lfg_panel"
          ? "panel"
          : null
      : page === "parley" && asks === "post_ticket_panel"
        ? "panels"
        : null;
  const tab: Record<string, string> = from ? { tab: from } : {};
  // Edit on the request's area (View for one that only changes the requester's own place). Acting
  // on members or the server's structure through the bot also needs a manager, or a group
  // trusted with that switch: the bot holds powers an editor may not have in Discord.
  if (access.access && !mayRequest(access.access, field(form, "kind")))
    redirect(
      `${base}?${new URLSearchParams({
        error: MANAGER_REQUEST_KINDS.has(field(form, "kind")) ? "manager_only" : "no_access",
      })}#requests`,
    );
  // On the AI assistant, a draft's requests report in the Your server panel.
  const kind = field(form, "kind");
  const where =
    page === "quartermaster" && kind === "qm_chat"
      ? "#describe"
      : page === "quartermaster" && ["qm_apply", "qm_cancel", "qm_remove"].includes(kind)
        ? "#qm-plan"
        : kind === "run_health"
          ? "#health"
          : "#requests";
  const built = await build(form, guild.id, session.userId);
  if (!built.ok) redirect(`${base}?${new URLSearchParams({ ...tab, error: built.error })}${where}`);
  const result = await queueDashboardAction(
    await getDb(),
    guild.id,
    { id: session.userId, name: session.username },
    built.input,
  );
  wakeBot();
  if (!result.ok)
    redirect(`${base}?${new URLSearchParams({ ...tab, error: result.reason })}${where}`);
  // A chat message stays in the chat; other requests show their progress where they report.
  redirect(`${base}?${new URLSearchParams({ ...tab, queued: built.input.kind })}${where}`);
}
