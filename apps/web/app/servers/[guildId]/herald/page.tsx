import {
  entitlements,
  getGuildPlan,
  getOverview,
  getWelcome,
  isPresetBackground,
  JOIN_ROLES_MAX,
  RANK_BACKGROUNDS,
  WELCOME_IMAGE_BOTTOM,
  WELCOME_IMAGE_TOP,
  type WelcomeConfig,
} from "@garrison/db";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AddRow } from "@/components/AddRow";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { EditSheet } from "@/components/EditSheet";
import { HeadNote, HeadStatus } from "@/components/ModuleHead";
import { SetupLayout } from "@/components/PageLayouts";
import { RoleChip } from "@/components/RoleChip";
import { RowSwitch, SettingEmpty, SettingRow, SettingRows } from "@/components/SettingRow";
import { getDb } from "@/lib/db";
import {
  botTopPosition,
  getServerLayout,
  listGuildRoles,
  listTextChannels,
  memberNow,
} from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { pageStatus } from "@/lib/module-states";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import { undoChange } from "../settings/actions";
import { saveJoinRoles, saveWelcomeCard, saveWelcomeImage } from "./actions";
import { PART_TITLES } from "./parts";
import { WelcomeCardForm, WelcomePreview } from "./WelcomeCardForm";
import { WelcomeImageFields } from "./WelcomeImage";

export const metadata: Metadata = { title: "Welcome" };

export default async function WelcomePage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { guild, session } = await requireGuildAccess(guildId, "herald");
  const status = await pageStatus(guild.id, "/herald");
  const db = await getDb();
  const [w, plan, channels, roles, botTop, overview, me, layout] = await Promise.all([
    getWelcome(db, guild.id),
    getGuildPlan(db, guild.id),
    listTextChannels(guild.id).catch(() => []),
    listGuildRoles(guild.id).catch(() => []),
    botTopPosition(guild.id),
    getOverview(db, guild.id),
    // Already asked of Discord for the access check (cached): the preview's new member.
    memberNow(guild.id, session.userId).catch(() => null),
    // For the roles' own colors.
    getServerLayout(guild.id).catch(() => null),
  ]);
  const verifyId = overview.gatehouse?.verifyRoleId;
  const verifyRole = verifyId ? roles.find((r) => r.id === verifyId) : null;
  const ent = entitlements(plan);
  const roleNames = roles.map((r) => [r.id, r.name] as [string, string]);
  const give = roles.filter((r) => !r.managed && !isDangerousRole(r.permissions));
  const roleLimit = ent["welcome.roles"];
  // A server back on Free keeps the roles it saved; they show, the extra ones pause.
  const roleSlots = Math.max(roleLimit, w.joinRoleIds.length);

  const flash = await readFlash();
  // The welcome image as saved: the panel's fields and the card preview start from it.
  const image = {
    image: w.joinImage,
    alone: w.joinImageAlone,
    ping: w.joinImagePing,
    top: w.joinImageTop ?? WELCOME_IMAGE_TOP,
    bottom: w.joinImageBottom ?? WELCOME_IMAGE_BOTTOM,
  };

  const drawn = image.image != null && ent["welcome.image"] ? image : null;
  const look = {
    channels: channels.map((c) => ({ id: c.id, name: c.name })),
    roleNames,
    sample: { name: me?.name ?? session.username, server: guild.name, avatar: me?.avatar ?? null },
  };
  const channelName = (id: string | null) => channels.find((c) => c.id === id)?.name;
  const roleColor = new Map((layout?.roles ?? []).map((r) => [r.id, r.color]));
  const above = (id: string) => {
    const role = roles.find((r) => r.id === id);
    return role && botTop !== null && role.position >= botTop
      ? `Garrison's role sits below @${role.name}. Drag Garrison above it in Server Settings → Roles.`
      : null;
  };

  const rolesSheet = (trigger: string) => (
    <EditSheet
      id="roles-edit"
      title="Roles on join"
      trigger={trigger}
      triggerLabel={w.joinRoleIds.length ? "Edit the roles on join" : undefined}
      action={saveJoinRoles}
      undo={undoChange}
      guildId={guild.id}
      stamp={contentKey(w.joinRoleIds)}
      saveLabel="Save roles"
      narrow
    >
      <p className="g-help">
        Given as soon as someone joins, before the welcome card. Roles with moderation or admin
        powers never are.
        {plan === "free"
          ? ` Free servers give ${roleLimit} role; Pro gives up to ${JOIN_ROLES_MAX}.`
          : ""}
      </p>
      {/* What's set plus one spare; the rest wait behind "Add a role". */}
      <div className="pick-rows" id="join-role-rows">
        {Array.from({ length: roleSlots }, (_, i) => {
          const current = w.joinRoleIds[i] ?? "";
          const role = roles.find((r) => r.id === current);
          return (
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed slots
            <div className="pick-rows__row" key={i} hidden={i > w.joinRoleIds.length}>
              <select
                className="g-input"
                name="joinRoleIds"
                defaultValue={current}
                aria-label={`${roleSlots === 1 ? "Role" : `Role ${i + 1}`}${i >= roleLimit ? " (paused: Pro)" : ""}`}
              >
                <option value="">{i ? "No role" : "Pick a role"}</option>
                {give.map((r) => (
                  <option key={r.id} value={r.id}>
                    @{r.name}
                    {botTop !== null && r.position >= botTop ? " (above Garrison)" : ""}
                  </option>
                ))}
              </select>
              {i >= roleLimit ? <span className="g-help">Paused: Pro</span> : null}
              {role && botTop !== null && role.position >= botTop ? (
                <span className="g-help g-help--warn pick-rows__note">
                  Garrison's role sits below @{role.name}. Drag Garrison above it in Server Settings
                  → Roles.
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      {roleSlots > 1 ? <AddRow list="join-role-rows" label="Add a role" /> : null}
      {verifyRole ? (
        <p className="g-help g-help--warn">
          Verification is on (it gives @{verifyRole.name}). Roles on join are given before someone
          verifies, so pick roles that don't open the channels verification guards.
        </p>
      ) : null}
    </EditSheet>
  );

  /** One message: its switch, what it looks like now, and Edit. */
  const part = (
    p: "join" | "leave" | "dm",
    saved: { enabled: boolean; channelId: string | null; card: WelcomeConfig["joinCard"] },
    about: string,
    more?: ReactNode,
  ) => {
    const locked = p === "dm" && !ent["welcome.dm"];
    const to = channelName(saved.channelId);
    const image = p === "join" ? drawn : null;
    // Nothing to switch on until it has somewhere to go; the popup asks for the channel.
    const ready = p === "dm" ? !locked || saved.enabled : Boolean(saved.channelId);
    return (
      <AutoSaveCard
        id={p}
        title={PART_TITLES[p]}
        action={saveWelcomeCard}
        undo={undoChange}
        guildId={guild.id}
        stamp={contentKey(saved)}
        saveLabel="Save"
        fields={["enabled"]}
        aside={
          <>
            {p === "dm" ? <ProTag on={!locked} /> : null}
            <WelcomeCardForm
              {...look}
              guildId={guild.id}
              ent={ent}
              image={image}
              planHref={`/servers/${guild.id}/plan`}
              action={saveWelcomeCard}
              undo={undoChange}
              stamp={contentKey([saved, image])}
              part={p}
              saved={saved}
              locked={locked}
            />
          </>
        }
        footer={
          <div className="msg-look">
            <div className={`msg-look__clip${saved.enabled ? "" : " msg-look__clip--off"}`}>
              <WelcomePreview
                {...look}
                part={p}
                card={saved.card}
                channelId={saved.channelId}
                image={image}
              />
            </div>
            <SettingRows>
              {p === "dm" ? null : (
                <SettingRow
                  name="Channel"
                  value={to ? `#${to}` : saved.channelId ? "Deleted channel" : "Not picked"}
                  off={!to}
                  warn={
                    saved.channelId && channels.length && !to
                      ? "That channel was deleted, so nothing is posted. Pick another."
                      : null
                  }
                />
              )}
              {more}
            </SettingRows>
          </div>
        }
      >
        <input type="hidden" name="part" value={p} />
        <SettingRows>
          <SettingRow
            name={about}
            help={
              p === "dm"
                ? "Skipped for members whose DMs are closed."
                : "Skipped during a raid or lockdown, and past 10 a minute."
            }
            value={ready ? undefined : "Off"}
            off
            htmlFor={ready ? `${p}-on` : undefined}
            control={
              ready ? (
                <RowSwitch id={`${p}-on`} name="enabled" defaultChecked={saved.enabled} />
              ) : null
            }
          />
        </SettingRows>
      </AutoSaveCard>
    );
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Welcome</h1>
          <p>Greet people as they join, see them off as they leave, and give first roles.</p>
        </div>
        {status.state === "blocked" ? (
          <HeadNote
            reason={status.reason ?? "Something it needs is missing."}
            href="#join"
            action="Pick a channel"
          />
        ) : (
          <HeadStatus
            on={w.joinEnabled}
            text={
              w.joinEnabled
                ? `Greeting new members${w.leaveEnabled ? ", seeing them off" : ""}${w.dmEnabled ? ", with a DM" : ""}`
                : "No welcome message yet"
            }
            href={w.joinEnabled ? undefined : "#join"}
            action="Turn it on"
          />
        )}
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
        {part(
          "join",
          { enabled: w.joinEnabled, channelId: w.joinChannelId, card: w.joinCard },
          "Post when someone joins",
          <div id="image">
            <SettingRow
              name={
                <>
                  Welcome image <ProTag on={ent["welcome.image"]} />
                </>
              }
              help="Their avatar and name, drawn for each new member."
              value={
                image.image == null
                  ? "Off"
                  : isPresetBackground(image.image)
                    ? RANK_BACKGROUNDS[image.image]?.label
                    : "Your image"
              }
              off={!drawn}
              warn={w.joinImage && !ent["welcome.image"] ? "Saved on Pro, paused on Free." : null}
              control={
                <EditSheet
                  id="image-edit"
                  title="Welcome image"
                  about="Goes in the welcome card, or on its own as the whole message."
                  trigger="Edit"
                  triggerLabel="Edit the welcome image"
                  action={saveWelcomeImage}
                  undo={undoChange}
                  guildId={guild.id}
                  stamp={contentKey(image)}
                  saveLabel="Save image"
                  lazy
                >
                  <WelcomeImageFields
                    saved={image}
                    pro={ent["welcome.image"]}
                    preview={{ ...look, card: w.joinCard, channelId: w.joinChannelId }}
                  />
                </EditSheet>
              }
            />
          </div>,
        )}

        <section className="g-card" id="roles" aria-labelledby="roles-title">
          <div className="card-head">
            <h2 className="card-title" id="roles-title">
              Roles on join
            </h2>
            <span className="count">
              {w.joinRoleIds.length} of {roleLimit}
            </span>
            {w.joinRoleIds.length ? rolesSheet("Edit") : null}
          </div>
          {w.joinRoleIds.length ? (
            <SettingRows>
              {w.joinRoleIds.map((id, i) => {
                const name = roles.find((r) => r.id === id)?.name;
                return (
                  <SettingRow
                    key={id}
                    name={
                      name ? <RoleChip name={name} color={roleColor.get(id)} /> : "Deleted role"
                    }
                    value={i >= roleLimit ? "Paused: Pro" : "Given on join"}
                    off={i >= roleLimit}
                    warn={above(id)}
                  />
                );
              })}
            </SettingRows>
          ) : (
            <SettingEmpty action={rolesSheet("Add a role")}>
              Give every new member a role as soon as they join.
            </SettingEmpty>
          )}
        </section>

        {part(
          "leave",
          { enabled: w.leaveEnabled, channelId: w.leaveChannelId, card: w.leaveCard },
          "Post when someone leaves",
        )}
        {part(
          "dm",
          { enabled: w.dmEnabled, channelId: null, card: w.dmCard },
          "DM each new member",
        )}
      </SetupLayout>
    </>
  );
}
