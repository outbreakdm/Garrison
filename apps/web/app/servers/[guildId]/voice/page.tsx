import {
  entitlements,
  FEATURES,
  getGuildPlan,
  getVoiceRooms,
  listVoiceRooms,
  STANDARD_ROOM_NAME,
  VOICE_LIMITS,
} from "@garrison/db";
import type { Metadata } from "next";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { EditSheet } from "@/components/EditSheet";
import { EmptyState } from "@/components/EmptyState";
import { HowItWorks } from "@/components/HowItWorks";
import { ListRow, ListRows } from "@/components/ListRow";
import { HeadNote, HeadSwitch } from "@/components/ModuleHead";
import { RowSwitch, SettingRow, SettingRows } from "@/components/SettingRow";
import { CheckList, SettingsNotice } from "@/components/settings";
import { TemplateField } from "@/components/TemplateField";
import { getDb } from "@/lib/db";
import { botPermissions, getServerLayout, memberNames } from "@/lib/discord";
import { fixPermissionsUrl } from "@/lib/fix-permissions";
import { contentKey, readFlash } from "@/lib/flash";
import { pageStatus } from "@/lib/module-states";
import { requireGuildAccess } from "@/lib/session";
import { ago } from "../parley/when";
import { undoChange } from "../settings/actions";
import { saveVoiceRooms } from "./actions";

export const metadata: Metadata = { title: "Voice rooms" };

/** Discord's Move Members permission: needed to move someone into the room they made. */
const MOVE_MEMBERS = 1n << 24n;
const ADMINISTRATOR = 1n << 3n;

export default async function VoiceRoomsPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "voice");
  // On but can't work (a missing channel, a missing permission): said in the head.
  const status = await pageStatus(guild.id, "/voice");
  const query = await searchParams;
  const db = await getDb();
  const [config, plan, rooms, layout, perms, flash] = await Promise.all([
    getVoiceRooms(db, guild.id),
    getGuildPlan(db, guild.id),
    listVoiceRooms(db, guild.id),
    getServerLayout(guild.id).catch(() => null),
    botPermissions(guild.id),
    readFlash(),
  ]);
  const ent = entitlements(plan);
  const voice = layout
    ? [...layout.loose, ...layout.categories.flatMap((c) => c.channels)].filter(
        (c) => c.kind === "voice",
      )
    : [];
  const names = new Map(voice.map((c) => [c.id, c.name]));
  const owners = await memberNames(
    guild.id,
    rooms.map((r) => r.ownerId),
  );
  const canMove = perms === null || (perms & (MOVE_MEMBERS | ADMINISTRATOR)) !== 0n;

  const creators = config.creatorChannelIds;
  const most = ent["voice.creators"];
  const category = config.categoryId
    ? (layout?.categories.find((c) => c.id === config.categoryId)?.name ?? "Deleted category")
    : null;
  const saves = {
    action: saveVoiceRooms,
    undo: undoChange,
    guildId: guild.id,
    stamp: contentKey(config),
  };
  const openNow = (
    <section className="g-card" aria-labelledby="open-rooms">
      <h2 className="card-title" id="open-rooms">
        Open now <span className="count">{rooms.length}</span>
      </h2>
      {rooms.length ? (
        <ListRows>
          {rooms.map((r) => (
            <ListRow
              key={r.channelId}
              name={names.get(r.channelId) ?? "Room"}
              detail={owners.get(r.ownerId) ?? "Someone"}
              meta={`opened ${ago(r.createdAt)}`}
            />
          ))}
        </ListRows>
      ) : (
        <EmptyState compact mark="groups" title="No rooms open">
          Rooms appear here while someone's in them. They're deleted once everyone leaves.
        </EmptyState>
      )}
    </section>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Voice rooms</h1>
          <p>
            Members join a "New room" voice channel and get a room of their own, moved straight in.
          </p>
          <HowItWorks>
            The owner can rename it, set a limit and choose who joins from Discord's channel
            settings. It passes on when the owner leaves and is deleted once empty. Turning this off
            leaves rooms already open until they empty.
          </HowItWorks>
        </div>
        <HeadSwitch
          key={contentKey(config)}
          label="Voice rooms"
          name="enabled"
          form="settings-form"
          defaultChecked={config.enabled}
        />
        {/* A problem is said once, here, with its fix: a permission, or a setting. */}
        {!canMove ? (
          <HeadNote
            reason="Garrison can't move members: it needs Move Members."
            href={fixPermissionsUrl(guild.id) ?? "/servers"}
            action="Give Move Members"
          />
        ) : status.state === "blocked" ? (
          <HeadNote
            reason={status.reason ?? "Something it needs is missing."}
            href="#settings"
            action="Pick one"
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

      {/* Rooms in use come first; with none, setting it up does. */}
      {rooms.length ? openNow : null}
      <AutoSaveCard
        {...saves}
        id="settings"
        title="Settings"
        saveLabel="Save voice rooms"
        fields={["enabled", "controls"]}
        footer={
          <SettingRows>
            <SettingRow
              name="Join to create"
              help="Joining one of these makes a room and moves the member into it."
              value={
                creators.length
                  ? creators.map((id) => names.get(id) ?? "Deleted channel").join(", ")
                  : "Not picked"
              }
              off={!creators.some((id) => names.has(id))}
              warn={
                layout && creators.some((id) => !names.has(id))
                  ? "One of these channels was deleted. Pick again."
                  : null
              }
              control={
                <EditSheet
                  {...saves}
                  id="creators-edit"
                  openFor="creators"
                  title="Join to create"
                  about='Make a voice channel in Discord named "New room" (or anything), then tick it here.'
                  trigger={creators.length ? "Edit" : "Pick channels"}
                  triggerLabel={creators.length ? "Edit the channels that make rooms" : undefined}
                  fields={["creatorChannelIds"]}
                  saveLabel="Save channels"
                  narrow
                >
                  <CheckList
                    name="creatorChannelIds"
                    label={`Channels, up to ${most}`}
                    value={config.creatorChannelIds}
                    options={voice.map((c) => ({ id: c.id, label: c.name }))}
                    help={
                      most > 1 ? undefined : (
                        <>
                          Free has one. Pro has up to {FEATURES["voice.creators"].pro}.{" "}
                          <ProTag on={false} />
                        </>
                      )
                    }
                  />
                </EditSheet>
              }
            />
            <SettingRow
              name={
                <>
                  Room name <ProTag on={ent["voice.names"]} />
                </>
              }
              help="What a new room is called until its owner renames it."
              value={(config.nameTemplate || STANDARD_ROOM_NAME).replace("{user}", "Ana")}
              control={
                <EditSheet
                  {...saves}
                  id="name-edit"
                  title="Room name"
                  trigger="Edit"
                  triggerLabel="Edit the room name"
                  fields={["nameTemplate"]}
                  saveLabel="Save name"
                  pro={ent["voice.names"] || config.nameTemplate ? null : "Room names"}
                  narrow
                >
                  <div className="g-field">
                    <span aria-hidden="true">Name</span>
                    <TemplateField
                      vars={[{ key: "user", label: "Owner", about: "the room owner's name" }]}
                      aria-label="Room name"
                      id="nameTemplate"
                      name="nameTemplate"
                      maxLength={VOICE_LIMITS.name}
                      defaultValue={config.nameTemplate ?? ""}
                      placeholder={STANDARD_ROOM_NAME}
                    />
                    <span className="g-help">Empty: "{STANDARD_ROOM_NAME}".</span>
                  </div>
                </EditSheet>
              }
            />
            <SettingRow
              name="Member limit"
              help="Owners can change it on their own room."
              value={config.userLimit ? `${config.userLimit} members` : "No limit"}
              control={
                <EditSheet
                  {...saves}
                  id="limit-edit"
                  title="Member limit"
                  trigger="Edit"
                  triggerLabel="Edit the member limit"
                  fields={["userLimit"]}
                  saveLabel="Save limit"
                  narrow
                >
                  <label className="g-field" htmlFor="userLimit">
                    <span>Members in a room</span>
                    <input
                      className="g-input"
                      id="userLimit"
                      name="userLimit"
                      type="number"
                      min={0}
                      max={VOICE_LIMITS.userLimit}
                      defaultValue={config.userLimit}
                    />
                    <span className="g-help">0 means no limit.</span>
                  </label>
                </EditSheet>
              }
            />
            <SettingRow
              name="Rooms go in"
              value={category ?? "The same category"}
              help="The category new rooms are made under."
              control={
                <EditSheet
                  {...saves}
                  id="category-edit"
                  title="Rooms go in"
                  trigger="Edit"
                  triggerLabel="Edit where rooms go"
                  fields={["categoryId"]}
                  saveLabel="Save category"
                  narrow
                >
                  <label className="g-field" htmlFor="categoryId">
                    <span>Category</span>
                    <select
                      className="g-input"
                      id="categoryId"
                      name="categoryId"
                      defaultValue={config.categoryId ?? ""}
                    >
                      <option value="">The same as the channel they joined</option>
                      {(layout?.categories ?? []).map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </EditSheet>
              }
            />
          </SettingRows>
        }
      >
        <SettingRows>
          <SettingRow
            name="Buttons in each room"
            help="Rename, Limit, Lock, Hide, Remove someone and Hand over, posted in the room's chat for its owner."
            htmlFor="voice-controls"
            control={
              <RowSwitch id="voice-controls" name="controls" defaultChecked={config.controls} />
            }
          />
        </SettingRows>
      </AutoSaveCard>
      {rooms.length ? null : openNow}
    </>
  );
}
