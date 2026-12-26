import {
  emojiLabel,
  entitlements,
  getGuildPlan,
  getStarboard,
  listStarPosts,
  STANDARD_ACCENT,
  STARBOARD_LIMITS,
  starredPerDay,
} from "@garrison/db";
import type { Metadata } from "next";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { EditSheet } from "@/components/EditSheet";
import { EmptyState } from "@/components/EmptyState";
import { formatTime } from "@/components/format";
import { HowItWorks } from "@/components/HowItWorks";
import { Chart } from "@/components/insights/Chart";
import { ListRows, RowInside } from "@/components/ListRow";
import { HeadNote, HeadSwitch } from "@/components/ModuleHead";
import { RecordFacts, RecordSheet } from "@/components/RecordSheet";
import { RecValue } from "@/components/RecValue";
import { RowSwitch, SettingRow, SettingRows } from "@/components/SettingRow";
import { CheckList } from "@/components/settings";
import { dayPoints } from "@/lib/chart-days";
import { getDb } from "@/lib/db";
import { fetchMemberCard, listTextChannels } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { pageStatus } from "@/lib/module-states";
import { requireGuildAccess } from "@/lib/session";
import { ago } from "../parley/when";
import { undoChange } from "../settings/actions";
import { saveStarboard } from "./actions";

export const metadata: Metadata = { title: "Starboard" };

/** Starred messages are charted over this many days. */
const DAYS = 30;

export default async function StarboardPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "honors");
  // On but can't work (a missing channel, a missing permission): said in the head.
  const status = await pageStatus(guild.id, "/honors");
  const db = await getDb();
  const [config, plan, posts, perDay, channels, flash] = await Promise.all([
    getStarboard(db, guild.id),
    getGuildPlan(db, guild.id),
    listStarPosts(db, guild.id, 10),
    starredPerDay(db, guild.id, DAYS),
    listTextChannels(guild.id).catch(() => []),
    readFlash(),
  ]);
  const ent = entitlements(plan);
  const channelName = new Map(channels.map((c) => [c.id, c.name]));
  const authors = [...new Set(posts.map((p) => p.authorId))].slice(0, 15);
  const names = new Map(
    (
      await Promise.all(authors.map((id) => fetchMemberCard(guild.id, id).catch(() => null)))
    ).flatMap((m) => (m ? [[m.id, m.name] as const] : [])),
  );
  const pro = ent["starboard.look"];

  const to = channelName.get(config.channelId ?? "");
  // A server emoji is stored as Discord writes it (<:name:id>): said as :name: here.
  const emoji = emojiLabel(config.emoji);
  const saves = {
    action: saveStarboard,
    undo: undoChange,
    guildId: guild.id,
    stamp: contentKey(config),
  };

  const settings = (
    <AutoSaveCard
      {...saves}
      id="settings"
      title="Settings"
      saveLabel="Save starboard"
      fields={["enabled", "selfStar"]}
      footer={
        <SettingRows>
          <SettingRow
            name="Channel"
            help="Messages from age-restricted channels only go to an age-restricted board."
            value={to ? `#${to}` : config.channelId ? "Deleted channel" : "Not picked"}
            off={!to}
            warn={
              config.channelId && channels.length && !to
                ? "That channel was deleted, so nothing is posted. Pick another."
                : null
            }
            control={
              <EditSheet
                {...saves}
                id="channel-edit"
                title="Starboard channel"
                trigger={to ? "Edit" : "Pick a channel"}
                triggerLabel={to ? "Edit the starboard channel" : undefined}
                fields={["channelId"]}
                saveLabel="Save channel"
                narrow
              >
                <label className="g-field" htmlFor="channelId">
                  <span className="field-label">Post starred messages in</span>
                  <select
                    className="g-input"
                    id="channelId"
                    name="channelId"
                    defaultValue={config.channelId ?? ""}
                  >
                    <option value="">Pick a channel</option>
                    {channels.map((c) => (
                      <option key={c.id} value={c.id}>
                        #{c.name}
                      </option>
                    ))}
                  </select>
                </label>
              </EditSheet>
            }
          />
          <SettingRow
            name="What it takes"
            help="Reactions with this emoji on one message."
            value={`${config.threshold} × ${emoji}`}
            control={
              <EditSheet
                {...saves}
                id="stars-edit"
                title="What it takes"
                trigger="Edit"
                triggerLabel="Edit the emoji and reactions needed"
                fields={["emoji", "threshold"]}
                saveLabel="Save"
                narrow
              >
                <div className="field-row">
                  <label className="g-field" htmlFor="emoji">
                    <span>Emoji</span>
                    <input
                      className="g-input option__emoji"
                      id="emoji"
                      name="emoji"
                      defaultValue={emojiLabel(config.emoji)}
                      maxLength={40}
                      required
                    />
                    <span className="g-help">
                      One emoji, or type one of this server's as :name:
                      {ent["emoji.custom"] ? "" : " (Pro)"}.
                    </span>
                  </label>
                  <label className="g-field" htmlFor="threshold">
                    <span>Reactions needed</span>
                    <input
                      className="g-input"
                      id="threshold"
                      name="threshold"
                      type="number"
                      min={1}
                      max={STARBOARD_LIMITS.threshold}
                      defaultValue={config.threshold}
                      required
                    />
                    <RecValue field="threshold" value={3} initial={config.threshold} />
                  </label>
                </div>
              </EditSheet>
            }
          />
          <SettingRow
            name="Channels left out"
            help="The board itself is always skipped."
            value={
              config.ignoredChannelIds.length
                ? `${config.ignoredChannelIds.length} ${config.ignoredChannelIds.length === 1 ? "channel" : "channels"}`
                : "None"
            }
            off={!config.ignoredChannelIds.length}
            control={
              <EditSheet
                {...saves}
                id="ignored-edit"
                title="Channels left out"
                trigger="Edit"
                triggerLabel="Edit the channels left out"
                fields={["ignoredChannelIds"]}
                saveLabel="Save channels"
                narrow
              >
                <CheckList
                  name="ignoredChannelIds"
                  label="Never from these channels"
                  value={config.ignoredChannelIds}
                  options={channels.map((c) => ({ id: c.id, label: `#${c.name}` }))}
                  help={<>The board itself is always skipped.</>}
                />
              </EditSheet>
            }
          />
          <SettingRow
            name={
              <>
                Color <ProTag on={pro} />
              </>
            }
            help="The stripe down the side of each repost."
            value={config.accent && pro ? config.accent : "Volt"}
            off={!(config.accent && pro)}
            warn={!pro && config.accent ? "Saved on Pro, paused on Free." : null}
            control={
              pro ? (
                <EditSheet
                  {...saves}
                  id="accent-edit"
                  title="Starboard color"
                  trigger="Edit"
                  triggerLabel="Edit the starboard color"
                  fields={["accent"]}
                  saveLabel="Save color"
                  narrow
                >
                  <input
                    className="color-field__swatch"
                    id="accent"
                    name="accent"
                    type="color"
                    aria-label="Color"
                    defaultValue={config.accent ?? STANDARD_ACCENT}
                    disabled={!pro && !config.accent}
                  />
                </EditSheet>
              ) : null
            }
          />
        </SettingRows>
      }
    >
      <SettingRows>
        <SettingRow
          name="Count the author's own reaction"
          htmlFor="self-star"
          control={<RowSwitch id="self-star" name="selfStar" defaultChecked={config.selfStar} />}
        />
      </SettingRows>
    </AutoSaveCard>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Starboard</h1>
          <p>Messages that collect enough of one emoji are reposted to a channel of their own.</p>
          <HowItWorks>
            Each repost links back to the original. Only the message's IDs and its count are kept.
          </HowItWorks>
        </div>
        <HeadSwitch
          key={contentKey(config)}
          label="Starboard"
          name="enabled"
          form="settings-form"
          defaultChecked={config.enabled}
        />
        {status.state === "blocked" ? (
          <HeadNote
            reason={status.reason ?? "Something it needs is missing."}
            href="#settings"
            action="Pick a channel"
          />
        ) : null}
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

      {posts.length ? (
        <>
          <section className="g-card card-col" aria-labelledby="stars-title">
            <div className="card-head">
              <h2 className="card-title" id="stars-title">
                Messages starred
              </h2>
              <span className="g-help">Last {DAYS} days.</span>
            </div>
            <Chart
              label={`Messages that reached the starboard a day, last ${DAYS} days`}
              points={dayPoints(perDay, (d) => ({
                value: d.posts,
                note: d.stars ? `${d.stars.toLocaleString("en-US")} reactions` : undefined,
              }))}
              names={{ value: "messages" }}
              empty={`Nothing starred in the last ${DAYS} days.`}
            />
          </section>
          <section className="g-card" aria-labelledby="star-recent">
            <h2 className="card-title" id="star-recent">
              Latest on the board
            </h2>
            <ListRows>
              {posts.map((p) => {
                const name = names.get(p.authorId) ?? "A member";
                const where = `#${channelName.get(p.channelId) ?? "deleted-channel"}`;
                const link = (channel: string, message: string) =>
                  `https://discord.com/channels/${guild.id}/${channel}/${message}`;
                return (
                  <li className="rec-row" key={p.messageId}>
                    <RecordSheet
                      id={`star-${p.messageId}`}
                      title={`Message by ${name}`}
                      about="Garrison keeps its IDs and count, not its text."
                      triggerLabel={`Open the starred message by ${name}`}
                      row={
                        <RowInside
                          name={name}
                          detail={`in ${where} · ${ago(p.createdAt)}`}
                          meta={
                            <span className="g-badge">
                              {emoji} {p.stars}
                            </span>
                          }
                        />
                      }
                      foot={
                        <>
                          {p.starMessageId && config.channelId ? (
                            <a
                              className="g-btn g-btn--ghost"
                              href={link(config.channelId, p.starMessageId)}
                              target="_blank"
                              rel="noreferrer noopener"
                            >
                              See it on the board
                            </a>
                          ) : null}
                          <a
                            className="g-btn g-btn--primary"
                            href={link(p.channelId, p.messageId)}
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            Read it in Discord
                          </a>
                        </>
                      }
                    >
                      <RecordFacts
                        facts={[
                          ["Reactions", `${p.stars} ${emoji}`],
                          ["Channel", where],
                          ["Reached the board", formatTime(p.createdAt)],
                        ]}
                      />
                    </RecordSheet>
                  </li>
                );
              })}
            </ListRows>
          </section>
          {settings}
        </>
      ) : (
        <>
          {settings}
          <EmptyState mark="leaderboard" title="Nothing on the board yet">
            {config.enabled
              ? `A message needs ${config.threshold} ${emoji} to get here.`
              : "Turn the starboard on and pick a channel, and starred messages show up here."}
          </EmptyState>
        </>
      )}
    </>
  );
}
