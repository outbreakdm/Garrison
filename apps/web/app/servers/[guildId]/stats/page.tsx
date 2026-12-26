import {
  entitlements,
  getGuildPlan,
  getServerStats,
  listStatChannels,
  STAT_KINDS,
  STATS_CATEGORY_NAME,
  STATS_LIMITS,
  type StatCounter,
  type StatKind,
  statName,
} from "@garrison/db";
import type { Metadata } from "next";
import { AutoSaveCard } from "@/components/AutoSave";
import { EditSheet } from "@/components/EditSheet";
import { HowItWorks } from "@/components/HowItWorks";
import { PlusIcon } from "@/components/ListHead";
import { HeadNote, HeadSwitch } from "@/components/ModuleHead";
import { SettingEmpty, SettingRow, SettingRows } from "@/components/SettingRow";
import { SettingsNotice } from "@/components/settings";
import { getDb } from "@/lib/db";
import { botPermissions, getServerLayout, guildCounts } from "@/lib/discord";
import { fixPermissionsUrl } from "@/lib/fix-permissions";
import { contentKey, readFlash } from "@/lib/flash";
import { pageStatus } from "@/lib/module-states";
import { requireGuildAccess } from "@/lib/session";
import { undoChange } from "../settings/actions";
import { removeCounter, saveCounter, saveServerStats } from "./actions";
import { ChannelList } from "./ChannelList";
import { CounterEditor } from "./CounterEditor";

export const metadata: Metadata = { title: "Server stats" };

/** Manage Channels (or Administrator): needed to make and rename the counter channels. */
const MANAGE_CHANNELS = 1n << 4n;
const ADMINISTRATOR = 1n << 3n;

export default async function ServerStatsPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "stats");
  const status = await pageStatus(guild.id, "/stats");
  const query = await searchParams;
  const db = await getDb();
  const [config, plan, records, layout, counts, perms, flash] = await Promise.all([
    getServerStats(db, guild.id),
    getGuildPlan(db, guild.id),
    listStatChannels(db, guild.id),
    getServerLayout(guild.id).catch(() => null),
    guildCounts(guild.id).catch(() => null),
    botPermissions(guild.id),
    readFlash(),
  ]);
  const channels = layout ? [...layout.loose, ...layout.categories.flatMap((c) => c.channels)] : [];
  const voice = channels.filter((c) => c.kind === "voice").map((c) => ({ id: c.id, name: c.name }));
  // What the dashboard can count itself; people, bots and a role's members come from the bot.
  const known: Partial<Record<StatKind, number>> = {};
  if (counts?.members != null) known.members = counts.members;
  if (counts?.boosts != null) known.boosts = counts.boosts;
  if (layout) {
    known.channels = channels.length;
    known.roles = layout.roles.length;
  }
  const shown = Object.fromEntries(
    records.filter((r) => r.count !== null).map((r) => [r.counterKey, r.count as number]),
  );
  const roles = (layout?.roles ?? [])
    .filter((x) => !x.managed)
    .map((x) => ({ id: x.id, name: x.name }));
  const roleName = new Map((layout?.roles ?? []).map((x) => [x.id, x.name]));
  const voiceName = new Map(voice.map((v) => [v.id, v.name]));
  const categories = (layout?.categories ?? []).map((x) => ({ id: x.id, name: x.name }));
  const category = categories.find((x) => x.id === config.categoryId)?.name ?? STATS_CATEGORY_NAME;
  const limit = Math.min(entitlements(plan)["stats.counters"], STATS_LIMITS.counters);
  const { counters } = config;
  const full = counters.length >= limit;
  const countOf = (x: StatCounter) =>
    shown[x.key] ?? (x.kind === "role" ? null : (known[x.kind] ?? null));
  const nameOf = (x: StatCounter) =>
    statName(x.template, countOf(x), x.roleId ? roleName.get(x.roleId) : null);
  const saves = {
    undo: undoChange,
    guildId: guild.id,
    stamp: contentKey(config),
  };
  const edits = { ...saves, action: saveCounter, counters, roles, voice, category, known };
  const canManage = perms === null || (perms & (MANAGE_CHANNELS | ADMINISTRATOR)) !== 0n;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Server stats</h1>
          <p>Voice channels named with a live count, like “Members: 372”.</p>
          <HowItWorks>
            They sit at the top of your channel list. Members see them but can't join; Garrison
            keeps the numbers current.
          </HowItWorks>
        </div>
        <HeadSwitch
          key={contentKey(config)}
          label="Server stats"
          name="enabled"
          form="settings-form"
          defaultChecked={config.enabled}
        />
        {/* A problem is said once, here, with its fix: a permission, or a setting. */}
        {!canManage ? (
          <HeadNote
            reason="Garrison can't make channels: it needs Manage Channels."
            href={fixPermissionsUrl(guild.id) ?? "/servers"}
            action="Give Manage Channels"
          />
        ) : status.state === "blocked" ? (
          <HeadNote
            reason={status.reason ?? "Something it needs is missing."}
            href="?edit=new"
            action="Add one"
          />
        ) : null}
      </div>

      {flash?.ok ? (
        <div className="notice notice--ok" role="status">
          {flash.ok}
        </div>
      ) : flash?.error ? (
        <div className="notice" role="alert">
          {flash.error}
        </div>
      ) : null}
      <SettingsNotice query={query} />

      <AutoSaveCard
        {...saves}
        id="settings"
        title="Counters"
        action={saveServerStats}
        saveLabel="Save server stats"
        fields={["enabled"]}
        aside={
          <>
            <span className="count">
              {counters.length} of {limit}
            </span>
            {full ? (
              <button
                type="button"
                className="g-btn g-btn--secondary g-btn--sm"
                disabled
                title={`${limit} of ${limit} counters used${plan === "free" ? `. Pro runs ${STATS_LIMITS.counters}` : ""}.`}
              >
                <PlusIcon /> Add a counter
              </button>
            ) : (
              <CounterEditor
                {...edits}
                saved={null}
                shown={null}
                trigger={
                  <>
                    <PlusIcon /> Add a counter
                  </>
                }
              />
            )}
          </>
        }
        footer={
          counters.length ? (
            <div className="msg-look msg-look--side">
              <div className={config.enabled ? undefined : "msg-look__clip--off"}>
                <ChannelList
                  category={category}
                  counters={counters.map((x, i) => ({
                    key: x.key,
                    name: nameOf(x),
                    own: Boolean(x.channelId),
                    paused: i >= limit,
                  }))}
                />
              </div>
              <SettingRows>
                {counters.map((x, i) => {
                  const own = x.channelId ? voiceName.get(x.channelId) : null;
                  return (
                    <SettingRow
                      key={x.key}
                      name={
                        x.kind === "role"
                          ? `Members with @${(x.roleId && roleName.get(x.roleId)) ?? "deleted role"}`
                          : STAT_KINDS[x.kind].label
                      }
                      help={
                        i >= limit
                          ? "Paused on Free: Garrison Pro runs it."
                          : x.channelId
                            ? "In a channel you picked."
                            : `${STAT_KINDS[x.kind].about}.`
                      }
                      warn={
                        x.channelId && layout && !own
                          ? "Its channel was deleted. Pick another."
                          : null
                      }
                      value={countOf(x)?.toLocaleString("en-US") ?? "Not counted yet"}
                      off={countOf(x) === null}
                      control={
                        <CounterEditor
                          {...edits}
                          saved={x}
                          shown={shown[x.key] ?? null}
                          remove={removeCounter}
                        />
                      }
                    />
                  );
                })}
                <SettingRow
                  name="Category"
                  help="For the channels Garrison makes. Members see them but can't join."
                  value={category}
                  control={
                    <EditSheet
                      {...saves}
                      id="category-edit"
                      title="Where the channels go"
                      about="Channels you picked yourself stay where they are."
                      trigger="Edit"
                      triggerLabel="Edit the category"
                      action={saveServerStats}
                      fields={["categoryId"]}
                      saveLabel="Save category"
                      narrow
                    >
                      <label className="g-field" htmlFor="categoryId">
                        <span className="field-label">Category</span>
                        <select
                          className="g-input"
                          id="categoryId"
                          name="categoryId"
                          defaultValue={config.categoryId ?? ""}
                        >
                          <option value="">A “{STATS_CATEGORY_NAME}” category at the top</option>
                          {categories.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    </EditSheet>
                  }
                />
              </SettingRows>
            </div>
          ) : (
            <SettingEmpty>
              No counters yet. Members, bots, boosts, channels, roles, or everyone with one role:
              add the first and turn it on above.
            </SettingEmpty>
          )
        }
      >
        {null}
      </AutoSaveCard>
      <p className="g-help">
        Numbers refresh every ten minutes, Discord's limit for renaming a channel.
      </p>
    </>
  );
}
