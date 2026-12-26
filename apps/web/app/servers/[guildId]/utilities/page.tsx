import {
  type ClearRule,
  entitlements,
  getGuildPlan,
  getUtilitySettings,
  listTimedRoles,
  readClearRules,
  readStickies,
  type Sticky,
  UTILITY_LIMITS,
} from "@garrison/db";
import type { Metadata } from "next";
import { AutoSaveCard } from "@/components/AutoSave";
import { EditSheet } from "@/components/EditSheet";
import { formatTime } from "@/components/format";
import { HowItWorks } from "@/components/HowItWorks";
import { ListRow, ListRows } from "@/components/ListRow";
import { HeadStatus } from "@/components/ModuleHead";
import { SetupLayout } from "@/components/PageLayouts";
import { RowSwitch, SettingEmpty, SettingRow, SettingRows } from "@/components/SettingRow";
import { CheckList } from "@/components/settings";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels, memberNames } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { requireGuildAccess } from "@/lib/session";
import { undoChange } from "../settings/actions";
import { removeClearing, removeSticky, saveClearing, saveRestore, saveSticky } from "./actions";

export const metadata: Metadata = { title: "Utilities" };

type Channel = { id: string; name: string };

function ChannelSelect({ channels, value }: { channels: Channel[]; value?: string }) {
  return (
    <label className="g-field">
      <span className="field-label">Channel</span>
      <select className="g-input" name="channelId" defaultValue={value ?? ""} required>
        <option value="" disabled>
          Pick a channel
        </option>
        {channels.map((c) => (
          <option key={c.id} value={c.id}>
            #{c.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function OnOff({ on }: { on: boolean }) {
  return (
    <label className="g-field">
      <span className="field-label">State</span>
      <select className="g-input" name="enabled" defaultValue={on ? "on" : "off"}>
        <option value="on">On</option>
        <option value="off">Paused</option>
      </select>
    </label>
  );
}

function StickyFields({ s, channels }: { s: Sticky | null; channels: Channel[] }) {
  return (
    <div className="sheet-form">
      <div className="field-row">
        <ChannelSelect channels={channels} value={s?.channelId} />
        <OnOff on={s?.enabled ?? true} />
      </div>
      <label className="g-field">
        <span className="field-label">Message</span>
        <textarea
          className="g-input"
          name="text"
          rows={3}
          defaultValue={s?.text ?? ""}
          maxLength={UTILITY_LIMITS.stickyText}
          placeholder="Post clips only. Questions go in #help."
          required
        />
        <span className="g-help">Discord markdown. It never pings anyone.</span>
      </label>
    </div>
  );
}

function ClearFields({ c, channels }: { c: ClearRule | null; channels: Channel[] }) {
  const days = c && c.hours % 24 === 0;
  return (
    <div className="sheet-form">
      <div className="field-row">
        <ChannelSelect channels={channels} value={c?.channelId} />
        <OnOff on={c?.enabled ?? true} />
      </div>
      <div className="field-row">
        <label className="g-field">
          <span className="field-label">Delete messages older than</span>
          <input
            className="g-input"
            type="number"
            name="amount"
            min={1}
            max={UTILITY_LIMITS.maxHours}
            defaultValue={c ? (days ? c.hours / 24 : c.hours) : 24}
            required
          />
        </label>
        <label className="g-field">
          <span className="field-label">Unit</span>
          <select className="g-input" name="unit" defaultValue={days ? "days" : "hours"}>
            <option value="hours">Hours</option>
            <option value="days">Days</option>
          </select>
        </label>
      </div>
      <label className="switch">
        <input type="checkbox" name="keepPinned" defaultChecked={c?.keepPinned ?? true} />
        <span className="switch__text">
          <span>Keep pinned messages</span>
        </span>
      </label>
    </div>
  );
}

export default async function UtilitiesPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "utilities");
  const db = await getDb();
  const [s, plan, timed, channels, allRoles, flash] = await Promise.all([
    getUtilitySettings(db, guild.id),
    getGuildPlan(db, guild.id),
    listTimedRoles(db, guild.id, undefined, 50),
    listTextChannels(guild.id).catch(() => []),
    listGuildRoles(guild.id).catch(() => []),
    readFlash(),
  ]);
  const ent = entitlements(plan);
  const stickies = readStickies(s.stickies);
  const clearing = readClearRules(s.clearing);
  const stickyLimit = ent["utilities.stickies"];
  const clearLimit = ent["utilities.clearing"];
  const textChannels = channels.map((c) => ({ id: c.id, name: c.name }));
  const channelName = new Map(textChannels.map((c) => [c.id, c.name]));
  const roles = allRoles
    .filter((r) => r.id !== guild.id && !r.managed)
    .sort((a, b) => b.position - a.position);
  const roleName = new Map(allRoles.map((r) => [r.id, r.name]));
  const on = [s.restoreRoles, stickies.length > 0, clearing.length > 0].filter(Boolean).length;
  const hoursText = (h: number) =>
    h % 24 === 0 ? `${h / 24} day${h === 24 ? "" : "s"}` : `${h} hour${h === 1 ? "" : "s"}`;

  const names = await memberNames(guild.id, [...new Set(timed.map((t) => t.userId))]).catch(
    () => new Map<string, string>(),
  );
  const where = (id: string) => `#${channelName.get(id) ?? "deleted-channel"}`;
  const gone = (id: string) =>
    channels.length && !channelName.has(id) ? "That channel was deleted. Pick another." : null;
  const saves = { undo: undoChange, guildId: guild.id };
  const restoreSaves = {
    ...saves,
    action: saveRestore,
    stamp: contentKey([s.restoreRoles, s.restoreSkipRoleIds]),
  };
  const stickySheet = (x: Sticky | null) => (
    <EditSheet
      {...saves}
      id={`sticky-${x?.id ?? "new"}`}
      title={x ? `Sticky in ${where(x.channelId)}` : "New sticky message"}
      trigger={x ? "Edit" : "Add a sticky"}
      triggerLabel={x ? `Edit the sticky in ${where(x.channelId)}` : undefined}
      action={saveSticky}
      stamp={contentKey(x)}
      saveLabel={x ? "Save sticky" : "Add sticky"}
      adds={!x}
      narrow
      lazy
      remove={
        x
          ? {
              label: "Remove sticky",
              ask: "Remove it? Its last post stays in the channel.",
              action: removeSticky,
            }
          : undefined
      }
    >
      {x ? <input type="hidden" name="id" value={x.id} /> : null}
      <StickyFields s={x} channels={textChannels} />
    </EditSheet>
  );
  const clearSheet = (x: ClearRule | null) => (
    <EditSheet
      {...saves}
      id={`clear-${x?.id ?? "new"}`}
      title={x ? `Clearing ${where(x.channelId)}` : "New self-clearing channel"}
      about="Messages up to 14 days old. Garrison needs Manage Messages in the channel."
      trigger={x ? "Edit" : "Add a channel"}
      triggerLabel={x ? `Edit clearing in ${where(x.channelId)}` : undefined}
      action={saveClearing}
      stamp={contentKey(x)}
      saveLabel={x ? "Save channel" : "Add channel"}
      adds={!x}
      narrow
      lazy
      remove={
        x
          ? {
              label: "Stop clearing",
              ask: "Stop clearing this channel? Its messages stay from now on.",
              action: removeClearing,
            }
          : undefined
      }
    >
      {x ? <input type="hidden" name="id" value={x.id} /> : null}
      <ClearFields c={x} channels={textChannels} />
    </EditSheet>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Utilities</h1>
          <p>Small tools for roles and channels that keep a server tidy.</p>
          <HowItWorks>
            Roles come back when a member rejoins, sticky messages stay at the bottom of a channel,
            and self-clearing channels delete old messages. Staff give roles for a while with{" "}
            <code>/temprole</code>.
          </HowItWorks>
        </div>
        <HeadStatus
          on={on > 0}
          word={null}
          text={on ? `${on} of 3 tools on` : "Nothing on yet"}
          href={on ? undefined : "#rejoin"}
          action="Start here"
        />
      </div>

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

      <SetupLayout>
        <AutoSaveCard
          {...restoreSaves}
          id="rejoin"
          title="Roles back on rejoin"
          saveLabel="Save roles back on rejoin"
          fields={["restoreRoles"]}
          footer={
            <SettingRows>
              <SettingRow
                name="Never give back"
                help='Like a role that only means "here right now".'
                value={
                  s.restoreSkipRoleIds.length
                    ? `${s.restoreSkipRoleIds.length} ${s.restoreSkipRoleIds.length === 1 ? "role" : "roles"}`
                    : "None picked"
                }
                off={!s.restoreSkipRoleIds.length}
                control={
                  <EditSheet
                    {...restoreSaves}
                    id="skip-edit"
                    title="Never give back"
                    trigger="Edit"
                    triggerLabel="Edit the roles never given back"
                    fields={["restoreSkipRoleIds"]}
                    saveLabel="Save roles"
                    narrow
                  >
                    <CheckList
                      name="restoreSkipRoleIds"
                      label="Roles left out"
                      value={s.restoreSkipRoleIds}
                      options={roles.map((r) => ({ id: r.id, label: `@${r.name}` }))}
                      help={`Up to ${UTILITY_LIMITS.skipRoles}. Bot roles, roles above Garrison's and roles with moderation powers never come back either way.`}
                    />
                  </EditSheet>
                }
              />
            </SettingRows>
          }
        >
          <SettingRows>
            <SettingRow
              name="Give roles back when members rejoin"
              help="Kept for 180 days. Only for members who leave after you turn it on."
              htmlFor="restore-on"
              control={
                <RowSwitch id="restore-on" name="restoreRoles" defaultChecked={s.restoreRoles} />
              }
            />
          </SettingRows>
        </AutoSaveCard>

        <section className="g-card" id="stickies" aria-labelledby="stickies-title">
          <div className="card-head">
            <h2 className="card-title" id="stickies-title">
              Sticky messages
            </h2>
            <span className="count">
              {stickies.length} of {stickyLimit}
            </span>
            {stickies.length && stickies.length < stickyLimit ? stickySheet(null) : null}
          </div>
          {stickies.length ? (
            <SettingRows>
              {stickies.map((x, i) => (
                <SettingRow
                  key={x.id}
                  name={where(x.channelId)}
                  help={x.text.length > 90 ? `${x.text.slice(0, 89)}…` : x.text}
                  value={!x.enabled ? "Paused" : i >= stickyLimit ? "Paused: Pro" : "On"}
                  off={!x.enabled || i >= stickyLimit}
                  warn={gone(x.channelId)}
                  control={stickySheet(x)}
                />
              ))}
            </SettingRows>
          ) : (
            <SettingEmpty action={stickySheet(null)}>
              A message Garrison keeps at the bottom of a channel, posted again once chat goes
              quiet.
            </SettingEmpty>
          )}
          {plan === "free" && stickies.length >= stickyLimit ? (
            <p className="g-help">Garrison Pro runs up to {UTILITY_LIMITS.stickies}.</p>
          ) : null}
        </section>

        <section className="g-card" id="clearing" aria-labelledby="clearing-title">
          <div className="card-head">
            <h2 className="card-title" id="clearing-title">
              Self-clearing channels
            </h2>
            <span className="count">
              {clearing.length} of {clearLimit}
            </span>
            {clearing.length && clearing.length < clearLimit ? clearSheet(null) : null}
          </div>
          {clearing.length ? (
            <SettingRows>
              {clearing.map((x, i) => (
                <SettingRow
                  key={x.id}
                  name={where(x.channelId)}
                  help={`Deletes messages older than ${hoursText(x.hours)}${x.keepPinned ? ", pins kept" : ", pins too"}.`}
                  value={!x.enabled ? "Paused" : i >= clearLimit ? "Paused: Pro" : "On"}
                  off={!x.enabled || i >= clearLimit}
                  warn={gone(x.channelId)}
                  control={clearSheet(x)}
                />
              ))}
            </SettingRows>
          ) : (
            <SettingEmpty action={clearSheet(null)}>
              Delete old messages in a channel by themselves, checked every 10 minutes.
            </SettingEmpty>
          )}
          {plan === "free" && clearing.length >= clearLimit ? (
            <p className="g-help">Garrison Pro runs up to {UTILITY_LIMITS.clearing}.</p>
          ) : null}
        </section>

        <section className="g-card" id="timed" aria-labelledby="timed-title">
          <div className="card-head">
            <h2 className="card-title" id="timed-title">
              Timed roles
            </h2>
            <span className="count">
              {timed.length} of {ent["utilities.timedRoles"].toLocaleString("en-US")}
            </span>
          </div>
          {timed.length ? (
            <ListRows>
              {timed.map((t) => (
                <ListRow
                  key={t.id}
                  name={`@${roleName.get(t.roleId) ?? "a deleted role"}`}
                  detail={names.get(t.userId) ?? `Member ${t.userId}`}
                  meta={`Until ${formatTime(t.expiresAt, "UTC")}`}
                />
              ))}
            </ListRows>
          ) : null}
          <p className="g-help">
            Staff with Manage Roles run <code>/temprole give</code> with a member, a role and a time
            like 2h or 3d. Garrison takes the role off when it's up.
          </p>
        </section>
      </SetupLayout>
    </>
  );
}
