import {
  BOOSTS_MAX,
  countByLevel,
  entitlements,
  getGuildLanguage,
  getGuildPlan,
  getLeaderboard,
  getRanksSettings,
  isPresetBackground,
  levelForXp,
  listRankRewards,
  listSeasons,
  MESSAGE_XP,
  RANK_BACKGROUNDS,
  readBoosts,
  readRankCard,
  SEASON_NAME_MAX,
  VOICE_XP,
} from "@garrison/db";
import type { Metadata } from "next";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { EditSheet } from "@/components/EditSheet";
import { EmptyState } from "@/components/EmptyState";
import { formatTime } from "@/components/format";
import { HowItWorks } from "@/components/HowItWorks";
import { MemberAvatar } from "@/components/MemberAvatar";
import { HeadSwitch } from "@/components/ModuleHead";
import { SetupLayout } from "@/components/PageLayouts";
import { PageTabs, TabPanel } from "@/components/PageTabs";
import { RequestsPanel } from "@/components/RequestsPanel";
import { RoleChip } from "@/components/RoleChip";
import { RowSwitch, SettingEmpty, SettingRow, SettingRows } from "@/components/SettingRow";
import { SettingsNotice } from "@/components/settings";
import { getDb } from "@/lib/db";
import { botTopPosition, getServerLayout, listGuildRoles, listTextChannels } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { bandName, levelBands } from "@/lib/level-bands";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import { REWARD_ROWS } from "@/lib/settings-schema";
import { requestAction } from "../requests";
import { saveRanks, saveRewards, undoChange } from "../settings/actions";
import { saveBoosts, saveRankCard } from "./actions";
import { BoostFields, LevelUpFields, RewardFields } from "./LevelingFields";
import { boostLabel, messagesLine } from "./labels";
import { RankCardEditor, RankCardSample } from "./RankCardEditor";

export const metadata: Metadata = { title: "Leveling" };

/** Leveling's tabs: who's on top first, then how XP and rewards work, then the card. */
const LEVELING_TABS = ["board", "settings", "card"] as const;

export default async function RanksPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild, session } = await requireGuildAccess(guildId, "ranks");
  const query = await searchParams;
  const db = await getDb();
  const [
    settings,
    top,
    rewards,
    roles,
    channels,
    plan,
    flash,
    layout,
    seasons,
    lang,
    botTop,
    byLevel,
  ] = await Promise.all([
    getRanksSettings(db, guild.id),
    getLeaderboard(db, guild.id, 25),
    listRankRewards(db, guild.id),
    listGuildRoles(guild.id).catch(() => []),
    listTextChannels(guild.id).catch(() => []),
    getGuildPlan(db, guild.id),
    readFlash(),
    getServerLayout(guild.id).catch(() => null),
    listSeasons(db, guild.id),
    getGuildLanguage(db, guild.id),
    botTopPosition(guild.id),
    countByLevel(db, guild.id),
  ]);
  const ent = entitlements(plan);
  const boosts = readBoosts(settings.boosts);
  const placeName = new Map<string, string>([
    ...(layout?.roles ?? []).map((r) => [`role:${r.id}`, `@${r.name}`] as [string, string]),
    ...(layout?.categories ?? []).map(
      (c) => [`channel:${c.id}`, `${c.name} (category)`] as [string, string],
    ),
    ...[...(layout?.loose ?? []), ...(layout?.categories ?? []).flatMap((c) => c.channels)].map(
      (c) => [`channel:${c.id}`, `${c.kind === "voice" ? "🔊" : "#"}${c.name}`] as [string, string],
    ),
  ]);
  const card = readRankCard(settings.card);
  const roleOf = new Map(roles.map((r) => [r.id, r]));
  const roleNames = Object.fromEntries(roles.map((r) => [r.id, r.name]));
  const roleColor = new Map((layout?.roles ?? []).map((r) => [r.id, r.color]));
  const grantable = roles.filter((r) => !r.managed && !isDangerousRole(r.permissions));
  const announceTo = channels.find((c) => c.id === settings.announceChannelId)?.name ?? null;
  // Every way the bot skips a reward (its own checks, rules.ts), said here before it happens.
  // Roles come back empty when Discord didn't answer: that's no news about any of them.
  const rewardProblem = (roleId: string | null) => {
    if (!roles.length) return null;
    const role = roleId ? roleOf.get(roleId) : undefined;
    if (!role) return "This role was deleted. Pick another.";
    if (role.managed) return "Discord manages this role, so nobody can be given it.";
    if (isDangerousRole(role.permissions))
      return "This role has admin or moderation powers now, so Garrison won't give it.";
    if (botTop !== null && role.position >= botTop)
      return "Garrison's role is below this one. Move it higher in Discord's role list.";
    return null;
  };
  const bands = levelBands(byLevel, rewards);
  const most = Math.max(1, ...bands.map((b) => b.members));
  const ranked = bands.reduce((n, b) => n + b.members, 0);
  const boostPlaces = [
    {
      label: "Roles",
      options: (layout?.roles ?? [])
        .filter((r) => !r.managed)
        .map((r) => ({ value: `role:${r.id}`, label: `@${r.name}` })),
    },
    {
      label: "Categories",
      options: (layout?.categories ?? []).map((c) => ({ value: `channel:${c.id}`, label: c.name })),
    },
    {
      label: "Channels",
      options: [...(layout?.loose ?? []), ...(layout?.categories ?? []).flatMap((c) => c.channels)]
        .filter((c) => c.kind !== "other")
        .map((c) => ({
          value: `channel:${c.id}`,
          label: `${c.kind === "voice" ? "🔊" : "#"}${c.name}`,
        })),
    },
  ].filter((p) => p.options.length);
  const boostsOn = ent["ranks.boosts"];
  const rewardSheet = (trigger: string) => (
    <EditSheet
      id="rewards-edit"
      title="Level rewards"
      about="Members get the role when they reach the level, and keep it."
      trigger={trigger}
      triggerLabel={rewards.length ? "Edit level rewards" : undefined}
      action={saveRewards}
      undo={undoChange}
      guildId={guild.id}
      stamp={contentKey(rewards)}
      saveLabel="Save rewards"
    >
      <RewardFields
        saved={rewards.map((r) => ({ level: r.level, roleId: r.roleId ?? "" }))}
        roles={grantable.map((r) => ({ id: r.id, name: r.name }))}
        roleNames={roleNames}
        max={REWARD_ROWS}
        announce={settings.announce}
        channel={announceTo}
        lang={lang}
      />
    </EditSheet>
  );
  const boostSheet = (trigger: string) => (
    <EditSheet
      id="boosts-edit"
      title="XP boosts"
      about="More XP for a role or in a channel, or none at all. With several, the biggest counts, and No XP always wins."
      trigger={trigger}
      triggerLabel={boosts.length ? "Edit XP boosts" : undefined}
      action={saveBoosts}
      undo={undoChange}
      guildId={guild.id}
      stamp={contentKey(boosts)}
      saveLabel="Save boosts"
    >
      <BoostFields
        saved={boosts}
        places={boostPlaces}
        placeNames={Object.fromEntries(placeName)}
        max={BOOSTS_MAX}
        canEdit={boostsOn}
        note={
          boostsOn ? null : (
            <p className="sheet-note">
              These are paused: boosts need Pro. On Free you can remove them all, not change them.
            </p>
          )
        }
      />
    </EditSheet>
  );
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Leveling</h1>
          <p>
            {settings.enabled
              ? settings.voiceXp
                ? "Members earn XP for chatting and for time in voice, once a minute at most."
                : "Members earn XP for chatting, once a minute at most."
              : "XP is off: members earn none."}
          </p>
          <HowItWorks>Garrison counts who posted and when, never what they wrote.</HowItWorks>
        </div>
        <HeadSwitch
          key={settings.updatedAt.getTime()}
          label="Leveling"
          name="enabled"
          form="settings-form"
          defaultChecked={settings.enabled}
        />
      </div>
      <PageTabs
        label="Leveling"
        tabs={[
          { id: "board", label: "Leaderboard" },
          { id: "settings", label: "Settings" },
          { id: "card", label: "Rank card" },
        ]}
      />
      <SettingsNotice query={query} />
      <RequestsPanel guildId={guild.id} kinds={["season_start"]} query={query} />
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

      <TabPanel id="board" tabs={LEVELING_TABS} className="activity">
        {ranked ? (
          <section className="g-card card-col" aria-labelledby="bands-title">
            <div className="card-head">
              <h2 className="card-title" id="bands-title">
                Members by level <span className="count">{ranked.toLocaleString("en-US")}</span>
              </h2>
              <span className="g-help">Everyone with XP this season.</span>
            </div>
            <ul className="bands">
              {bands.map((b) => (
                <li key={b.from}>
                  <span className="bands__level">{bandName(b)}</span>
                  <span className="bands__role">
                    {b.roleId && roleNames[b.roleId] ? (
                      <RoleChip name={roleNames[b.roleId] ?? ""} color={roleColor.get(b.roleId)} />
                    ) : null}
                  </span>
                  <svg className="bands__bar" aria-hidden="true">
                    <rect className="bands__track" width="100%" height="12" rx="4" />
                    <rect
                      className="bands__fill"
                      width={`${(b.members / most) * 100}%`}
                      height="12"
                      rx="4"
                    />
                  </svg>
                  <span className="bands__n">
                    {b.members.toLocaleString("en-US")}
                    <span className="sr-only"> members</span>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section className="g-card table-card" aria-labelledby="board-title">
          <div className="table-card__head card-head">
            <h2 className="card-title" id="board-title">
              Most XP
            </h2>
            <span className="g-help">Members check theirs with /rank in Discord.</span>
          </div>
          {top.length ? (
            <ol className="board">
              <li className="board__row board__row--head" aria-hidden="true">
                <span className="g-label">Rank</span>
                <span className="g-label">Member</span>
                <span className="g-label">Level</span>
                <span className="g-label">XP</span>
                <span className="g-label">Messages</span>
              </li>
              {top.map((m, i) => {
                const lv = levelForXp(m.xp);
                const name = m.username || `Member ${m.userId.slice(-4)}`;
                return (
                  <li
                    key={m.userId}
                    className={`board__row ${i < 3 ? "board__row--top" : ""} ${i === 0 ? "board__row--first" : ""}`}
                  >
                    <span className="board__rank" title={`Rank ${i + 1}`}>
                      {i + 1}
                    </span>
                    <span className="board__who">
                      <MemberAvatar name={name} src={null} />
                      <span>{name}</span>
                    </span>
                    <span className="board__level">
                      <span className="board__lv">Lv {m.level}</span>
                      <progress
                        className="xpbar"
                        value={lv.intoLevel}
                        max={lv.needed}
                        aria-label={`${Math.floor((lv.intoLevel / lv.needed) * 100)}% of the way to level ${m.level + 1}`}
                      />
                    </span>
                    <span className="board__xp">{m.xp.toLocaleString("en-US")} XP</span>
                    <span className="board__msgs">{m.messages.toLocaleString("en-US")}</span>
                  </li>
                );
              })}
            </ol>
          ) : (
            <EmptyState compact mark="leaderboard" title="Nobody has XP yet">
              {settings.enabled
                ? "Members earn XP by chatting (and in voice, if it's on). The top 25 show here."
                : "XP is off, so nobody earns it. Turn it on with the switch beside Leveling."}
            </EmptyState>
          )}
        </section>

        <section className="g-card card-col" id="seasons" aria-labelledby="seasons-title">
          <div className="card-head">
            <h2 className="card-title" id="seasons-title">
              Seasons
            </h2>
            <ProTag on={ent["ranks.seasons"]} />
          </div>
          <p className="g-help">
            {seasons[0]
              ? `Season ${seasons[0].number + 1}, since ${formatTime(seasons[0].endedAt)}.`
              : "Season 1, since leveling began."}{" "}
            Ending a season keeps its top 100, then puts everyone back to 0 XP. Reward roles stay.
            This can't be undone.
          </p>
          {ent["ranks.seasons"] ? (
            <details className="confirm">
              <summary className="confirm__toggle g-btn g-btn--secondary g-btn--sm">
                End this season…
              </summary>
              <form action={requestAction} className="card-col">
                <input type="hidden" name="guildId" value={guild.id} />
                <input type="hidden" name="page" value="ranks" />
                <input type="hidden" name="kind" value="season_start" />
                <input type="hidden" name="confirm" value="yes" />
                <label className="g-field" htmlFor="season-name">
                  <span>Name for the season that's ending</span>
                  <input
                    className="g-input"
                    id="season-name"
                    name="name"
                    maxLength={SEASON_NAME_MAX}
                    placeholder={`Season ${(seasons[0]?.number ?? 0) + 1}`}
                  />
                </label>
                <button type="submit" className="g-btn g-btn--danger g-btn--sm">
                  Yes, end it and reset everyone's XP
                </button>
              </form>
            </details>
          ) : null}
          {seasons.length ? (
            <ul className="queue__list">
              {seasons.map((s) => (
                <li key={s.id} className="season-row">
                  <details>
                    <summary className="gw-row">
                      <span className="gw-row__main">
                        <span className="ticket-row__topic">{s.name}</span>
                        <span className="ticket-row__who">
                          {s.startedAt ? `${formatTime(s.startedAt)} to ` : "Until "}
                          {formatTime(s.endedAt)} · {s.members} members
                          {s.endedByName ? ` · ended by ${s.endedByName}` : ""}
                        </span>
                      </span>
                      <span className="ticket-row__who">
                        {s.standings[0]
                          ? `Top: ${s.standings[0].username || "a member"}`
                          : "Nobody ranked"}
                      </span>
                    </summary>
                    <ol className="season-board">
                      {s.standings.slice(0, 10).map((p) => (
                        <li key={p.userId}>
                          <span>{p.username || `Member ${p.userId.slice(-4)}`}</span>
                          <span className="mono muted">
                            Lv {p.level} · {p.xp.toLocaleString("en-US")} XP
                          </span>
                        </li>
                      ))}
                    </ol>
                  </details>
                </li>
              ))}
            </ul>
          ) : (
            <p className="feed__empty">No finished seasons yet.</p>
          )}
        </section>
      </TabPanel>
      <TabPanel id="settings" tabs={LEVELING_TABS}>
        <SetupLayout>
          <AutoSaveCard
            id="settings"
            title="Earning XP"
            action={saveRanks}
            undo={undoChange}
            guildId={guild.id}
            stamp={settings.updatedAt.getTime()}
            saveLabel="Save leveling settings"
            fields={["enabled", "voiceXp"]}
            footer={
              <SettingRows>
                <SettingRow
                  name="Level-up message"
                  help="Posted when someone reaches a new level."
                  value={
                    settings.announce === "off"
                      ? "Off"
                      : settings.announce === "channel"
                        ? announceTo
                          ? `#${announceTo}`
                          : "One channel"
                        : "Same channel"
                  }
                  off={settings.announce === "off"}
                  warn={
                    settings.announce === "channel" && channels.length && !announceTo
                      ? "That channel was deleted, so nothing is posted. Pick another."
                      : null
                  }
                  control={
                    <EditSheet
                      id="levelup-edit"
                      title="Level-up message"
                      about="Garrison posts it when someone reaches a new level."
                      trigger="Edit"
                      triggerLabel="Edit the level-up message"
                      action={saveRanks}
                      undo={undoChange}
                      guildId={guild.id}
                      stamp={contentKey([settings.announce, settings.announceChannelId])}
                      fields={["announce", "announceChannelId"]}
                      saveLabel="Save message"
                    >
                      <LevelUpFields
                        announce={settings.announce}
                        channelId={settings.announceChannelId}
                        channels={channels.map((c) => ({ id: c.id, name: c.name }))}
                        lang={lang}
                      />
                    </EditSheet>
                  }
                />
              </SettingRows>
            }
          >
            <SettingRows>
              <SettingRow
                name="Messages"
                help="Once a minute at most, however many they send."
                value={`${MESSAGE_XP.min} to ${MESSAGE_XP.max} XP`}
              />
              <SettingRow
                name="Time in voice"
                help="With someone else there. Not while deafened or in the AFK channel."
                value={`${VOICE_XP} XP a minute`}
                off={!settings.voiceXp}
                htmlFor="voice-xp"
                control={
                  <RowSwitch id="voice-xp" name="voiceXp" defaultChecked={settings.voiceXp} />
                }
              />
            </SettingRows>
          </AutoSaveCard>

          <section className="g-card" id="rewards" aria-labelledby="rewards-title">
            <div className="card-head">
              <h2 className="card-title" id="rewards-title">
                Level rewards
              </h2>
              {rewards.length ? rewardSheet("Edit") : null}
            </div>
            {rewards.length ? (
              <SettingRows>
                {rewards.map((r) => (
                  <SettingRow
                    key={r.level}
                    name={`Level ${r.level}`}
                    help={messagesLine(r.level)}
                    value={
                      roleNames[r.roleId ?? ""] ? (
                        <RoleChip
                          name={roleNames[r.roleId ?? ""] ?? ""}
                          color={roleColor.get(r.roleId ?? "")}
                        />
                      ) : (
                        "Deleted role"
                      )
                    }
                    warn={rewardProblem(r.roleId)}
                  />
                ))}
              </SettingRows>
            ) : (
              <SettingEmpty action={rewardSheet("Add a reward")}>
                Give a role when someone reaches a level. They keep it, even after a season ends.
              </SettingEmpty>
            )}
          </section>

          <section className="g-card" id="boosts" aria-labelledby="boosts-title">
            <div className="card-head">
              <h2 className="card-title" id="boosts-title">
                XP boosts
              </h2>
              {boosts.length || !boostsOn ? (
                <span className="autosave__head">
                  <ProTag on={boostsOn} />
                  {boosts.length ? boostSheet("Edit") : null}
                </span>
              ) : null}
            </div>
            {boosts.length ? (
              <SettingRows>
                {boosts.map((b) => {
                  const key = `${b.kind}:${b.id}`;
                  return (
                    <SettingRow
                      key={key}
                      name={
                        b.kind === "role" && placeName.has(key) ? (
                          <RoleChip
                            name={(placeName.get(key) ?? "").slice(1)}
                            color={roleColor.get(b.id)}
                          />
                        ) : (
                          (placeName.get(key) ?? (layout ? "Deleted" : "A role or channel"))
                        )
                      }
                      help={boostsOn ? undefined : "Paused on Free."}
                      value={boostLabel(b.multiplier)}
                      off={!boostsOn || b.multiplier === 0}
                      warn={
                        layout && !placeName.has(key)
                          ? "It isn't in this server anymore. Remove it."
                          : null
                      }
                    />
                  );
                })}
              </SettingRows>
            ) : (
              <SettingEmpty action={boostsOn ? boostSheet("Add a boost") : null}>
                Double XP for boosters, or none in a bot-commands channel.
              </SettingEmpty>
            )}
          </section>
        </SetupLayout>
      </TabPanel>
      <TabPanel id="card" tabs={LEVELING_TABS}>
        <section className="g-card card-col" id="card" aria-labelledby="card-title">
          <div className="card-head">
            <h2 className="card-title" id="card-title">
              Rank card <ProTag on={ent["ranks.cards"]} />
            </h2>
            <RankCardEditor
              guildId={guild.id}
              saved={card}
              ent={ent}
              sampleName={session.username}
              planHref={`/servers/${guild.id}/plan`}
              action={saveRankCard}
              undo={undoChange}
              stamp={contentKey(card)}
            />
          </div>
          <div className="card-look">
            <RankCardSample style={card} name={session.username} />
            <SettingRows>
              <SettingRow
                name="Background"
                value={
                  isPresetBackground(card.background)
                    ? RANK_BACKGROUNDS[card.background]?.label
                    : "Your image"
                }
              />
              <SettingRow name="Accent color" value={card.accent ?? "Volt"} />
              <SettingRow
                name="Details"
                help="Short lines under the name."
                value={card.fields.map((f) => f.label).join(", ") || "None"}
                off={!card.fields.length}
              />
              <SettingRow
                name="Shared game accounts"
                help="Only what a member chose to share here."
                value={card.showLinked ? "Shown" : "Hidden"}
                off={!card.showLinked}
              />
            </SettingRows>
          </div>
        </section>
      </TabPanel>
    </>
  );
}
