import {
  entitlements,
  getDashboardAccess,
  getGuildLanguage,
  getGuildPlan,
  getMemberPages,
  getOpsTimezone,
  LANGUAGE_LIST,
  LANGUAGES,
  listSettingsChanges,
  PUBLIC_ABOUT_MAX,
  publicBoardSize,
  type SettingsChange,
  STAT_KINDS,
  STAT_SOURCES,
  type StatKind,
  statValueLabel,
} from "@garrison/db";
import type { Metadata } from "next";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { EditSheet } from "@/components/EditSheet";
import { EmptyState } from "@/components/EmptyState";
import { formatTime } from "@/components/format";
import { ListRows, RowInside } from "@/components/ListRow";
import { PageTabs, TabPanel } from "@/components/PageTabs";
import { RecordFacts, RecordSheet } from "@/components/RecordSheet";
import { RequestsPanel } from "@/components/RequestsPanel";
import { RowSwitch, SettingRow, SettingRows } from "@/components/SettingRow";
import { SettingsNotice } from "@/components/settings";
import { formAction } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import {
  botLook,
  getServerLayout,
  listGuildRoles,
  listTextChannels,
  searchMembers,
} from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { siteUrl } from "@/lib/hosts";
import { requireGuildAccess } from "@/lib/session";
import { FIELD_LABELS, ladderText, templatesChangeText } from "@/lib/settings-schema";
import { ago } from "../parley/when";
import { requestAction } from "../requests";
import { AccessGroupsPanel } from "./AccessGroupsPanel";
import { AccessPanel } from "./AccessPanel";
import { saveMemberPages, saveOps, savePublicPage, undoChange } from "./actions";
import { BotProfileForm, ProfileLook } from "./BotProfileForm";

export const metadata: Metadata = { title: "Settings" };

function describe(
  field: string,
  value: unknown,
  channels: Map<string, string>,
  roleNames: Map<string, string>,
) {
  if (field === "rules") return ladderText(value);
  if (field === "rewards")
    return Array.isArray(value) && value.length
      ? value
          .map(
            (r: { level: number; roleId: string }) =>
              `level ${r.level}: @${roleNames.get(r.roleId) ?? "deleted-role"}`,
          )
          .join("; ")
      : "none";
  if (/Card$/.test(field))
    return value && typeof value === "object" && "title" in value
      ? `“${String((value as { title: unknown }).title)}”`
      : "the standard card";
  if (field === "staffRoleIds" || field === "joinRoleIds")
    return Array.isArray(value) && value.length
      ? value.map((id) => `@${roleNames.get(String(id)) ?? "deleted-role"}`).join(", ")
      : "none";
  if (field === "verifyRoleId" && value)
    return `@${roleNames.get(String(value)) ?? "deleted-role"}`;
  if (field === "parentId") return value ? "a category" : "the top of the channel list";
  if (field === "card") return value ? "a custom card" : "the standard card";
  if (field === "words") return Array.isArray(value) ? `${value.length} words` : "none";
  if (field === "verifyQuestions")
    return Array.isArray(value) && value.length
      ? value.map((q: { label?: string }) => `“${q.label ?? "?"}”`).join(", ")
      : "none";
  if (field === "verifyIntro") return value ? "an intro" : "none";
  if (field === "regexPatterns")
    return Array.isArray(value) && value.length
      ? `${value.length} ${value.length === 1 ? "pattern" : "patterns"}`
      : "none";
  if (field === "regexAllow")
    return Array.isArray(value) && value.length ? `${value.length} allowed` : "none";
  if (field === "aiCategories")
    return Array.isArray(value) && value.length ? value.join(", ") : "none";
  if (field === "exemptRoleIds")
    return Array.isArray(value) && value.length
      ? value.map((id) => `@${roleNames.get(String(id)) ?? "deleted-role"}`).join(", ")
      : "none";
  if (field === "ignoredChannelIds" || field === "exemptChannelIds")
    return Array.isArray(value) && value.length
      ? value.map((id) => `#${channels.get(String(id)) ?? "deleted-channel"}`).join(", ")
      : "none";
  if (field === "statRoles")
    return Array.isArray(value) && value.length
      ? value
          .map(
            (r: { source: string; min: number; roleId: string }) =>
              `${STAT_SOURCES[r.source]?.label ?? r.source} ${statValueLabel(r.source, r.min)}+ → @${roleNames.get(r.roleId) ?? "deleted-role"}`,
          )
          .join(", ")
      : "none";
  if (field === "boosts")
    return Array.isArray(value) && value.length
      ? value
          .map((b: { kind: string; id: string; multiplier: number }) => {
            const where =
              b.kind === "role"
                ? `@${roleNames.get(b.id) ?? "deleted-role"}`
                : `#${channels.get(b.id) ?? "a channel or category"}`;
            return `${where} ${b.multiplier === 0 ? "no XP" : `×${b.multiplier}`}`;
          })
          .join(", ")
      : "none";
  if (field === "grants")
    return Array.isArray(value) && value.length
      ? value
          .map(
            (g: { kind: string; name: string; level: string }) =>
              `${g.kind === "role" ? "@" : ""}${g.name} (${g.level})`,
          )
          .join(", ")
      : "nobody";
  if (field === "userLimit") return Number(value) > 0 ? String(value) : "no limit";
  if (field === "creatorChannelIds")
    return Array.isArray(value) && value.length
      ? value.map((id) => channels.get(String(id)) ?? "a deleted channel").join(", ")
      : "none";
  if (field === "categoryId") return value ? "a category" : "none";
  if (field === "currency")
    return value && typeof value === "object"
      ? `${(value as { icon?: string }).icon ?? ""} ${(value as { name?: string }).name ?? ""}`.trim()
      : "the standard coins";
  if (field === "earn") return value ? "set" : "the standard rates";
  if (field === "shop")
    return Array.isArray(value) && value.length
      ? value.map((i: { name?: string }) => `“${i.name ?? "?"}”`).join(", ")
      : "empty";
  if (field === "noEarnChannelIds")
    return Array.isArray(value) && value.length
      ? value.map((id) => `#${channels.get(String(id)) ?? "deleted-channel"}`).join(", ")
      : "none";
  if (field === "labels")
    return Array.isArray(value) && value.length
      ? value.map((l: { name?: string }) => `“${l.name ?? "?"}”`).join(", ")
      : "none";
  if (field === "counters")
    return Array.isArray(value) && value.length
      ? value
          .map((c: { kind: string; template?: string }) =>
            c.template ? `“${c.template}”` : (STAT_KINDS[c.kind as StatKind]?.label ?? c.kind),
          )
          .join(", ")
      : "none";
  if (field === "templates")
    return Array.isArray(value) && value.length
      ? value.map((t: { name?: string }) => t.name ?? "?").join(", ")
      : "no templates";
  if (value === null || value === undefined || value === "") return "none";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (field === "announce") return ANNOUNCE[String(value)] ?? String(value);
  if (field === "action") return AFTER_REMOVAL[String(value)] ?? String(value);
  if (field === "aiStrictness") return STRICTNESS[String(value)] ?? String(value);
  if (/channelId$/i.test(field)) return `#${channels.get(String(value)) ?? "deleted-channel"}`;
  return String(value);
}

/** "off → on"; when both sides read the same (a card edited inside), just "edited". */
const historyLine = (from: string, to: string) => (from === to ? "edited" : `${from} → ${to}`);

/** Automod: what happens after a message is removed, as the page words it. */
const AFTER_REMOVAL: Record<string, string> = {
  delete: "nothing more",
  warn: "warn",
  timeout: "time out",
};
const STRICTNESS: Record<string, string> = { low: "relaxed", medium: "balanced", high: "strict" };

const ANNOUNCE: Record<string, string> = {
  off: "off",
  same_channel: "where they posted",
  channel: "a set channel",
};

/** Lists of saved things: history names what was added, changed or removed in them. */
const LISTS = new Set([
  "templates",
  "menus",
  "messages",
  "panels",
  "feeds",
  "responders",
  "forms",
  "groups",
]);

const labelOf = (module: string, field: string) =>
  FIELD_LABELS[`${module}.${field}`] ?? FIELD_LABELS[field] ?? field;

/** Settings' tabs. Each module's own settings stay on its page. */
const SETTINGS_TABS = ["general", "access", "profile", "history"] as const;

export default async function SettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild, role } = await requireGuildAccess(guildId, "settings");
  const query = await searchParams;
  const db = await getDb();
  // Managers find people to give access to (a GET search, like Moderation's).
  const accessQuery =
    role === "manager" && typeof query.access_q === "string"
      ? query.access_q.trim().slice(0, 32)
      : "";
  const [{ grants, groups }, found, flash, memberPages] = await Promise.all([
    getDashboardAccess(db, guild.id),
    accessQuery ? searchMembers(guild.id, accessQuery).catch(() => null) : Promise.resolve([]),
    readFlash(),
    getMemberPages(db, guild.id),
  ]);
  const [timezone, language, history, channels, roles, plan, look, layout] = await Promise.all([
    getOpsTimezone(db, guild.id),
    getGuildLanguage(db, guild.id),
    listSettingsChanges(db, guild.id),
    listTextChannels(guild.id).catch(() => []),
    listGuildRoles(guild.id).catch(() => []),
    getGuildPlan(db, guild.id),
    botLook(guild.id),
    getServerLayout(guild.id).catch(() => null),
  ]);
  const colors = new Map((layout?.roles ?? []).map((r) => [r.id, r.color]));
  const names = new Map(channels.map((c) => [c.id, c.name]));
  const roleNames = new Map(roles.map((r) => [r.id, r.name]));
  const undone = new Set(history.map((h) => h.revertsChangeId).filter(Boolean));
  const base = `/servers/${guild.id}`;
  const ent = entitlements(plan);
  const publicPath = `/s/${memberPages.publicSlug ?? guild.id}`;
  const publicHref = `${siteUrl(process.env.APP_URL)}${publicPath}`;

  const serverSaves = {
    action: saveOps,
    undo: undoChange,
    guildId: guild.id,
    stamp: `${timezone}-${language}`,
    narrow: true,
  };
  const pageSaves = {
    action: savePublicPage,
    undo: undoChange,
    guildId: guild.id,
    stamp: contentKey(memberPages),
    need: "manager" as const,
  };
  /** One change's lines: "Log channel", "none → #mod-log". */
  const linesOf = (h: SettingsChange): [string, string][] =>
    Object.entries(h.changes).map(([field, { from, to }]) => [
      labelOf(h.module, field),
      LISTS.has(field)
        ? templatesChangeText(from, to)
        : historyLine(
            describe(field, from, names, roleNames),
            describe(field, to, names, roleNames),
          ),
    ]);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Settings</h1>
          <p>What applies to the whole server, who can open this dashboard, and every change.</p>
        </div>
      </div>
      <SettingsNotice query={query} />

      <PageTabs
        label="Settings"
        tabs={[
          { id: "general", label: "General" },
          { id: "access", label: "Access", count: grants.length },
          { id: "profile", label: "Garrison's profile" },
          { id: "history", label: "History" },
        ]}
      />
      {flash?.ok ? (
        <div className="notice notice--ok" role="status">
          {flash.ok}
        </div>
      ) : null}
      {flash?.error ? (
        <div className="notice" role="alert">
          {flash.error}
        </div>
      ) : null}

      <TabPanel id="general" tabs={SETTINGS_TABS}>
        <section className="g-card" id="server" aria-labelledby="server-title">
          <div className="card-head">
            <h2 className="card-title" id="server-title">
              Server
            </h2>
          </div>
          <SettingRows>
            <SettingRow
              name="Time zone"
              help="For raids and messages scheduled without one of their own."
              value={timezone.replaceAll("_", " ")}
              control={
                <EditSheet
                  {...serverSaves}
                  id="timezone-edit"
                  title="Time zone"
                  trigger="Edit"
                  triggerLabel="Edit the time zone"
                  fields={["timezone"]}
                  saveLabel="Save time zone"
                >
                  <label className="g-field" htmlFor="timezone">
                    <span className="field-label">Time zone</span>
                    <input
                      className="g-input"
                      id="timezone"
                      name="timezone"
                      list="timezones"
                      maxLength={64}
                      defaultValue={timezone}
                      placeholder="America/Chicago"
                    />
                    <datalist id="timezones">
                      {Intl.supportedValuesOf("timeZone").map((z) => (
                        <option key={z} value={z} />
                      ))}
                    </datalist>
                    <span className="g-help">Type a city, like Chicago or Berlin.</span>
                  </label>
                </EditSheet>
              }
            />
            <SettingRow
              name="Language"
              help="What Garrison says to members: level-ups, alerts and your public page. Slash commands follow each member's own Discord language."
              value={LANGUAGES[language].label}
              control={
                <EditSheet
                  {...serverSaves}
                  id="language-edit"
                  title="Language"
                  trigger="Edit"
                  triggerLabel="Edit the language"
                  fields={["language"]}
                  saveLabel="Save language"
                >
                  <label className="g-field" htmlFor="language">
                    <span className="field-label">Language</span>
                    <select
                      className="g-input"
                      id="language"
                      name="language"
                      defaultValue={language}
                    >
                      {LANGUAGE_LIST.map((l) => (
                        <option key={l} value={l}>
                          {LANGUAGES[l].label}
                        </option>
                      ))}
                    </select>
                  </label>
                </EditSheet>
              }
            />
          </SettingRows>
        </section>
        <AutoSaveCard
          id="members"
          title="Member pages"
          action={saveMemberPages}
          undo={undoChange}
          guildId={guild.id}
          stamp={`${memberPages.showYou}-${memberPages.showRecord}`}
          saveLabel="Save member pages"
          need="manager"
          aside={<a href={`/play/${guild.id}/you`}>See it as a member</a>}
        >
          <SettingRows>
            <SettingRow
              name="You"
              help="Their level, rank card details and the leaderboard. Shows while Leveling is on."
              htmlFor="showYou"
              control={
                <RowSwitch id="showYou" name="showYou" defaultChecked={memberPages.showYou} />
              }
            />
            <SettingRow
              name="Your record"
              help="Their own warnings, timeouts, kicks and bans, never who acted. With your appeal page, if it's on."
              htmlFor="showRecord"
              control={
                <RowSwitch
                  id="showRecord"
                  name="showRecord"
                  defaultChecked={memberPages.showRecord}
                />
              }
            />
          </SettingRows>
        </AutoSaveCard>
        <AutoSaveCard
          {...pageSaves}
          id="public-page"
          title="Public page"
          saveLabel="Save public page"
          fields={["publicPage", "publicLeaderboard"]}
          aside={
            memberPages.publicPage ? (
              <a href={publicHref} target="_blank" rel="noreferrer">
                Open it
              </a>
            ) : null
          }
          footer={
            <SettingRows>
              <SettingRow
                name={
                  <>
                    Address <ProTag on={ent["members.publicSlug"]} />
                  </>
                }
                help="A name of its own, or the server's ID."
                value={publicPath}
                control={
                  <EditSheet
                    {...pageSaves}
                    id="slug-edit"
                    title="The page's address"
                    trigger="Edit"
                    triggerLabel="Edit the page's address"
                    fields={["publicSlug"]}
                    saveLabel="Save address"
                    pro={
                      ent["members.publicSlug"] || memberPages.publicSlug
                        ? null
                        : "An address of its own"
                    }
                    narrow
                  >
                    <label className="g-field" htmlFor="publicSlug">
                      <span className="field-label">Name in the address</span>
                      <input
                        className="g-input"
                        id="publicSlug"
                        name="publicSlug"
                        maxLength={32}
                        defaultValue={memberPages.publicSlug ?? ""}
                        placeholder="raid-team"
                      />
                      <span className="g-help">
                        Lower-case letters, numbers and dashes. Empty uses the server's ID.
                      </span>
                    </label>
                  </EditSheet>
                }
              />
              <SettingRow
                name="Join button"
                help="Opens your invite link."
                value={
                  memberPages.publicInvite ? `discord.gg/${memberPages.publicInvite}` : "No button"
                }
                off={!memberPages.publicInvite}
                control={
                  <EditSheet
                    {...pageSaves}
                    id="invite-edit"
                    title="Join button"
                    trigger={memberPages.publicInvite ? "Edit" : "Add a link"}
                    triggerLabel={memberPages.publicInvite ? "Edit the Join button" : undefined}
                    fields={["publicInvite"]}
                    saveLabel="Save link"
                    narrow
                  >
                    <label className="g-field" htmlFor="publicInvite">
                      <span className="field-label">Invite link</span>
                      <input
                        className="g-input"
                        id="publicInvite"
                        name="publicInvite"
                        maxLength={60}
                        defaultValue={
                          memberPages.publicInvite
                            ? `https://discord.gg/${memberPages.publicInvite}`
                            : ""
                        }
                        placeholder="https://discord.gg/…"
                      />
                      <span className="g-help">
                        Use one that doesn't expire. Empty: no Join button.
                      </span>
                    </label>
                  </EditSheet>
                }
              />
              <SettingRow
                name="About"
                help={
                  memberPages.publicAbout ? (
                    <span className="clip-line">{memberPages.publicAbout}</span>
                  ) : (
                    "A few words under the server's name."
                  )
                }
                value={memberPages.publicAbout ? undefined : "Empty"}
                off
                control={
                  <EditSheet
                    {...pageSaves}
                    id="about-edit"
                    title="About"
                    trigger={memberPages.publicAbout ? "Edit" : "Write it"}
                    triggerLabel={memberPages.publicAbout ? "Edit the About text" : undefined}
                    fields={["publicAbout"]}
                    saveLabel="Save text"
                    narrow
                  >
                    <label className="g-field" htmlFor="publicAbout">
                      <span className="field-label">About this server</span>
                      <textarea
                        className="g-input"
                        id="publicAbout"
                        name="publicAbout"
                        rows={5}
                        maxLength={PUBLIC_ABOUT_MAX}
                        defaultValue={memberPages.publicAbout ?? ""}
                        placeholder="A friendly raiding guild. Mythic+ every night, all welcome."
                      />
                    </label>
                  </EditSheet>
                }
              />
            </SettingRows>
          }
        >
          <SettingRows>
            <SettingRow
              name="Anyone can open it"
              help="No sign-in: the server's name, icon, member count, About text and a Join button."
              htmlFor="publicPage"
              control={
                <RowSwitch
                  id="publicPage"
                  name="publicPage"
                  defaultChecked={memberPages.publicPage}
                />
              }
            />
            <SettingRow
              name="Show the leaderboard"
              help={`The top ${publicBoardSize(ent)} by XP: Discord names, levels and XP. Leave it off if your members wouldn't want that public.`}
              htmlFor="publicLeaderboard"
              control={
                <RowSwitch
                  id="publicLeaderboard"
                  name="publicLeaderboard"
                  defaultChecked={memberPages.publicLeaderboard}
                />
              }
            />
          </SettingRows>
        </AutoSaveCard>
      </TabPanel>
      <TabPanel id="access" tabs={SETTINGS_TABS}>
        <AccessPanel
          guildId={guild.id}
          role={role}
          grants={grants}
          roles={roles}
          colors={colors}
          query={accessQuery}
          found={found}
        />
        <AccessGroupsPanel
          guildId={guild.id}
          manager={role === "manager"}
          plan={plan}
          groups={groups}
          roles={roles}
          colors={colors}
          query={accessQuery}
          found={found}
          problem={flash?.error}
        />
      </TabPanel>
      <TabPanel id="profile" tabs={SETTINGS_TABS}>
        <RequestsPanel guildId={guild.id} kinds={["bot_profile"]} query={query} />
        <section className="g-card" id="profile" aria-labelledby="profile-title">
          <div className="card-head">
            <h2 className="card-title" id="profile-title">
              Garrison in this server
            </h2>
            {look ? (
              <BotProfileForm
                key={contentKey(look)}
                guildId={guild.id}
                current={look}
                pro={ent["profile.identity"]}
                planHref={`${base}/plan`}
                requestAction={requestAction}
              />
            ) : null}
          </div>
          {look ? (
            <div className="msg-look msg-look--side">
              <ProfileLook
                name={look.nick ?? "Garrison"}
                avatar={look.avatarUrl}
                banner={look.bannerUrl}
              />
              <SettingRows>
                <SettingRow name="Nickname" value={look.nick ?? "Garrison"} off={!look.nick} />
                <SettingRow
                  name={
                    <>
                      Avatar <ProTag on={ent["profile.identity"]} />
                    </>
                  }
                  value={look.avatarUrl ? "Yours" : "Garrison's own"}
                  off={!look.avatarUrl}
                />
                <SettingRow
                  name={
                    <>
                      Banner <ProTag on={ent["profile.identity"]} />
                    </>
                  }
                  value={look.bannerUrl ? "Yours" : "Garrison's own"}
                  off={!look.bannerUrl}
                />
                <SettingRow
                  name={
                    <>
                      Bio <ProTag on={ent["profile.identity"]} />
                    </>
                  }
                  help="Discord doesn't share the current one."
                />
              </SettingRows>
            </div>
          ) : (
            <p className="notice" role="alert">
              Discord didn't say how Garrison looks here. Refresh to try again.
            </p>
          )}
        </section>
      </TabPanel>
      <TabPanel id="history" tabs={SETTINGS_TABS}>
        {history.length ? (
          <section className="g-card" id="history" aria-labelledby="history-title">
            <div className="card-head">
              <h2 className="card-title" id="history-title">
                Every change
              </h2>
              <span className="g-help">Garrison picks changes up within a minute.</span>
            </div>
            <ListRows>
              {history.map((h) => {
                const lines = linesOf(h);
                const [first] = lines;
                const gone = undone.has(h.id);
                const name = `${h.revertsChangeId ? "Undid " : ""}${first?.[0] ?? "A change"}${lines.length > 1 ? ` and ${lines.length - 1} more` : ""}`;
                return (
                  <li className="rec-row" key={h.id}>
                    <RecordSheet
                      id={`change-${h.id}`}
                      title={name}
                      about={`${h.username}, ${formatTime(h.createdAt)}`}
                      triggerLabel={`Open the change to ${first?.[0] ?? "settings"} by ${h.username}`}
                      row={
                        <RowInside
                          name={name}
                          detail={`${h.username} · ${first?.[1] ?? ""}`}
                          meta={
                            <>
                              {gone ? <span className="g-badge">Undone</span> : null}{" "}
                              {ago(h.createdAt)}
                            </>
                          }
                        />
                      }
                      foot={
                        !h.revertsChangeId && !gone ? (
                          <button
                            type="submit"
                            form={`undo-${h.id}`}
                            className="g-btn g-btn--secondary"
                          >
                            Undo this change
                          </button>
                        ) : undefined
                      }
                    >
                      <RecordFacts facts={lines} />
                      <form action={formAction(undoChange)} id={`undo-${h.id}`}>
                        <input type="hidden" name="guildId" value={guild.id} />
                        <input type="hidden" name="changeId" value={h.id} />
                      </form>
                    </RecordSheet>
                  </li>
                );
              })}
            </ListRows>
          </section>
        ) : (
          <EmptyState mark="log" title="No changes yet">
            Every settings change shows here with who made it, and one click puts it back.
          </EmptyState>
        )}
      </TabPanel>
    </>
  );
}
