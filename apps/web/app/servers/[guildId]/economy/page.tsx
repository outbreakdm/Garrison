import {
  coinsPerDay,
  type EarnRules,
  ECONOMY_LIMITS,
  entitlements,
  getEconomy,
  getGuildPlan,
  getShopPanel,
  listLedger,
  listPurchases,
  money,
  shopPanelWords,
  topWallets,
  type VerifyAnswer,
} from "@garrison/db";
import type { Metadata } from "next";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { EditSheet } from "@/components/EditSheet";
import { EmptyState } from "@/components/EmptyState";
import { formatTime } from "@/components/format";
import { Chart } from "@/components/insights/Chart";
import { ListRows, RowInside } from "@/components/ListRow";
import { MemberAvatar } from "@/components/MemberAvatar";
import { HeadSwitch } from "@/components/ModuleHead";
import { ActivityLayout, SetupLayout } from "@/components/PageLayouts";
import { PageTabs, TabPanel } from "@/components/PageTabs";
import { PanelPostSheet } from "@/components/panels/PanelPostSheet";
import { RecordFacts, RecordSheet } from "@/components/RecordSheet";
import { RequestsPanel } from "@/components/RequestsPanel";
import { SettingEmpty, SettingRow, SettingRows } from "@/components/SettingRow";
import { CheckList, SettingsNotice } from "@/components/settings";
import { dayPoints } from "@/lib/chart-days";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels, memberNames, searchMembers } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import { requestAction } from "../requests";
import { undoChange } from "../settings/actions";
import { removeShopItem, saveEconomy, saveShopPanel } from "./actions";
import { CurrencySheet, EarnSheet, ShopItemSheet } from "./EconomySheets";
import { ShopPanelEditor, ShopPanelPreview } from "./ShopPanelEditor";

export const metadata: Metadata = { title: "Economy" };

const SOURCE: Record<string, string> = {
  chat: "Chatting",
  voice: "Voice",
  daily: "Daily",
  level: "Level-up",
  give: "Given by staff",
  take: "Taken by staff",
  pay_in: "Paid by",
  pay_out: "Paid to",
  buy: "Bought",
  refund: "Refunded",
  vote: "Voted for Garrison",
};

function Hidden({ guildId, kind }: { guildId: string; kind: string }) {
  return (
    <>
      <input type="hidden" name="guildId" value={guildId} />
      <input type="hidden" name="page" value="economy" />
      <input type="hidden" name="kind" value={kind} />
    </>
  );
}

/** Coins are charted over this many days. */
const DAYS = 30;

/** Economy's tabs: what's happening with the coins, then how they're earned and spent. */
const ECONOMY_TABS = ["activity", "setup"] as const;

export default async function EconomyPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { guildId } = await params;
  const { guild, role } = await requireGuildAccess(guildId, "economy");
  const query = await searchParams;
  const find = typeof query.find === "string" ? query.find.trim().slice(0, 32) : "";
  const db = await getDb();
  const [config, plan, top, ledger, perDay, waiting, roles, channels, found, flash, shopPanel] =
    await Promise.all([
      getEconomy(db, guild.id),
      getGuildPlan(db, guild.id),
      topWallets(db, guild.id, 10),
      listLedger(db, guild.id, { limit: 40 }),
      coinsPerDay(db, guild.id, DAYS),
      listPurchases(db, guild.id, { status: "waiting", limit: 20 }),
      listGuildRoles(guild.id).catch(() => []),
      listTextChannels(guild.id).catch(() => []),
      find ? searchMembers(guild.id, find).catch(() => null) : null,
      readFlash(),
      getShopPanel(db, guild.id),
    ]);
  const ent = entitlements(plan);
  const names = await memberNames(guild.id, [
    ...new Set([...top.map((w) => w.userId), ...ledger.map((l) => l.userId)]),
  ]);
  const stamp = contentKey(config);
  const manager = role === "manager";
  const pro = ent["economy.extras"];
  const itemLimit = ent["economy.items"];
  const saves = { guildId: guild.id, action: saveEconomy, undo: undoChange, stamp };
  const roleName = (id: string | null) => roles.find((r) => r.id === id)?.name ?? "deleted role";
  const gives = (i: (typeof config.shop)[number]) =>
    i.kind === "role"
      ? `@${roleName(i.roleId)}${i.hours ? ` for ${i.hours} hours` : ""}`
      : "handed over by staff";
  const n = (v: number) => v.toLocaleString("en-US");
  const { earn } = config;
  const sources: {
    key: keyof EarnRules;
    title: string;
    help: string;
    now: string;
    pro?: boolean;
  }[] = [
    {
      key: "chat",
      title: "Chatting",
      help: `At most once every ${n(earn.chat.cooldownSeconds)} seconds.`,
      now:
        earn.chat.min === earn.chat.max
          ? `${n(earn.chat.max)} a message`
          : `${n(earn.chat.min)} to ${n(earn.chat.max)} a message`,
    },
    {
      key: "daily",
      title: "Daily claim",
      help: earn.daily.streakBonus
        ? `/daily, with ${n(earn.daily.streakBonus)} more for each day in a row.`
        : "/daily, once a day.",
      now: `${n(earn.daily.amount)} a day`,
    },
    {
      key: "pay",
      title: "Paying each other",
      help: "/pay, with a limit for each member.",
      now: `Up to ${n(earn.pay.dailyCap)} a day`,
    },
    {
      key: "vote",
      title: "Voting for Garrison",
      help: "/vote, on the bot lists.",
      now: `${n(earn.vote.amount)} a vote`,
    },
    {
      key: "voice",
      title: "Time in voice",
      help: "With someone else in the channel.",
      now: `${n(earn.voice.per10)} every 10 min`,
      pro: true,
    },
    {
      key: "level",
      title: "Level-ups",
      help: "Needs Leveling on.",
      now: `${n(earn.level.perLevel)} a level`,
      pro: true,
    },
  ];
  const shopLook = {
    currency: config.currency,
    roles: roles
      .filter((r) => !r.managed && !isDangerousRole(r.permissions))
      .map((r) => ({ id: r.id, name: r.name })),
    channels,
    staffChannelId: config.staffChannelId,
    pro,
    remove: removeShopItem,
  };
  const newItem = <ShopItemSheet {...saves} {...shopLook} item={null} trigger="Add an item" />;
  const posted =
    shopPanel.shopPanelChannelId && shopPanel.shopPanelMessageId
      ? { channelId: shopPanel.shopPanelChannelId, messageId: shopPanel.shopPanelMessageId }
      : null;
  const blocked = !config.enabled
    ? "Turn the economy on first."
    : config.shop.length
      ? null
      : "Add something to the shop first.";
  const panelLook = {
    saved: shopPanelWords(shopPanel),
    lines: config.shop
      .slice(0, itemLimit)
      .map(
        (i) =>
          `${i.emoji && !i.emoji.startsWith("<") ? `${i.emoji} ` : ""}**${i.name}** · ${money(config.currency, i.price)} · ${gives(i)}`,
      ),
    channel: channels.find((c) => c.id === shopPanel.shopPanelChannelId)?.name ?? null,
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Economy</h1>
          <p>Your server's own currency, earned by taking part and spent in your shop.</p>
        </div>
        <HeadSwitch
          key={stamp}
          label="Economy"
          name="enabled"
          form="settings-form"
          defaultChecked={config.enabled}
        />
      </div>

      <PageTabs
        label="Economy"
        tabs={[
          { id: "activity", label: "Activity", count: waiting.length },
          { id: "setup", label: "Setup" },
        ]}
      />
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
      <RequestsPanel
        guildId={guild.id}
        kinds={["economy_adjust", "economy_purchase", "post_shop_panel"]}
        query={query}
      />

      <TabPanel id="activity" tabs={ECONOMY_TABS}>
        {/* Activity: purchases waiting, who holds the most and every coin that moved; giving
            or taking coins is the tool beside them. */}
        <ActivityLayout
          main={
            <>
              {waiting.length ? (
                <section className="g-card" id="waiting" aria-labelledby="waiting-title">
                  <h2 className="card-title" id="waiting-title">
                    Waiting for staff <span className="count">{waiting.length}</span>
                  </h2>
                  <ListRows>
                    {waiting.map((p) => (
                      <li className="rec-row" key={p.id}>
                        <RecordSheet
                          id={`purchase-${p.id}`}
                          title={p.itemName}
                          about={`Bought by ${p.username}`}
                          triggerLabel={`Open ${p.itemName}, bought by ${p.username}`}
                          row={
                            <RowInside
                              name={p.itemName}
                              detail={`${p.username} · ${money(config.currency, p.price)}`}
                              meta={formatTime(p.createdAt)}
                            />
                          }
                          foot={
                            manager
                              ? (["refund", "done"] as const).map((op) => (
                                  <form action={requestAction} key={op}>
                                    <Hidden guildId={guild.id} kind="economy_purchase" />
                                    <input type="hidden" name="id" value={p.id} />
                                    <input type="hidden" name="op" value={op} />
                                    <button
                                      type="submit"
                                      className={`g-btn ${op === "done" ? "g-btn--primary" : "g-btn--secondary"}`}
                                    >
                                      {op === "done" ? "Handed over" : "Refund"}
                                    </button>
                                  </form>
                                ))
                              : undefined
                          }
                        >
                          <RecordFacts
                            facts={[
                              ["Member", p.username],
                              ["Paid", money(config.currency, p.price)],
                              ["When", formatTime(p.createdAt)],
                              ...(
                                (Array.isArray(p.answers) ? p.answers : []) as VerifyAnswer[]
                              ).map((x) => [x.label, x.value] as [string, string]),
                            ]}
                          />
                        </RecordSheet>
                      </li>
                    ))}
                  </ListRows>
                </section>
              ) : null}
              <section className="g-card card-col" aria-labelledby="coins-title">
                <div className="card-head">
                  <h2 className="card-title" id="coins-title">
                    {config.currency.name} earned and spent
                  </h2>
                  <span className="g-help">
                    Last {DAYS} days. Gifts and payments between members aren't counted.
                  </span>
                </div>
                <Chart
                  label={`${config.currency.name} earned and spent a day, last ${DAYS} days`}
                  points={dayPoints(perDay, (d) => ({ value: d.earned, down: d.spent }))}
                  names={{ value: "earned", down: "spent" }}
                  empty="Earning and spending show here once the economy is on."
                />
              </section>
              <section className="g-card table-card" aria-labelledby="richest-title">
                <div className="table-card__head">
                  <h2 className="card-title" id="richest-title">
                    Richest
                  </h2>
                </div>
                {top.length ? (
                  <ol className="rich-list">
                    {top.map((w, i) => (
                      <li key={w.userId}>
                        <span className="rich-list__place">{i + 1}</span>
                        <span className="rich-list__name">{names.get(w.userId) ?? "A member"}</span>
                        <span className="rich-list__amount">
                          {money(config.currency, w.balance)}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <EmptyState compact mark="leaderboard" title="Nobody has any yet">
                    Members start earning once the economy is on.
                  </EmptyState>
                )}
              </section>
              <section className="g-card table-card" aria-labelledby="ledger-title">
                <div className="table-card__head">
                  <h2 className="card-title" id="ledger-title">
                    Ledger
                  </h2>
                  <span className="g-help">Chatting and voice add up into one line a day.</span>
                </div>
                {ledger.length ? (
                  <div className="table-wrap">
                    <table className="g-table">
                      <thead>
                        <tr>
                          {["When", "Member", "What", "Amount", "After"].map((h) => (
                            <th key={h} scope="col">
                              <span className="g-label">{h}</span>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {ledger.map((l) => (
                          <tr key={l.id}>
                            <td className="mono">{formatTime(l.at)}</td>
                            <td>{names.get(l.userId) ?? "A member"}</td>
                            <td>
                              {SOURCE[l.source] ?? l.source}
                              {l.actorName && (l.source === "pay_in" || l.source === "pay_out")
                                ? ` ${l.actorName}`
                                : ""}
                              {l.reason ? <span className="muted"> · {l.reason}</span> : null}
                              {l.actorName && (l.source === "give" || l.source === "take") ? (
                                <span className="muted"> · by {l.actorName}</span>
                              ) : null}
                            </td>
                            <td className={`mono ${l.amount > 0 ? "tone-go" : "tone-caution"}`}>
                              {l.amount > 0 ? "+" : "−"}
                              {n(Math.abs(l.amount))}
                            </td>
                            <td className="mono">{n(l.balanceAfter)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <EmptyState compact mark="log" title="Nothing has moved yet">
                    Every coin earned, paid, spent, given or taken shows here.
                  </EmptyState>
                )}
              </section>
            </>
          }
          side={
            <section className="g-card card-col" id="adjust" aria-labelledby="adjust-title">
              <h2 className="card-title" id="adjust-title">
                Give or take
              </h2>
              {manager ? (
                <>
                  <search>
                    <form className="side-search" method="get" action="#adjust">
                      <label className="sr-only" htmlFor="economy-find">
                        Member name or user ID
                      </label>
                      <input
                        id="economy-find"
                        className="g-input"
                        name="find"
                        type="search"
                        maxLength={32}
                        required
                        placeholder="Name or user ID"
                        defaultValue={find}
                      />
                      <button type="submit" className="g-btn g-btn--secondary">
                        Find
                      </button>
                    </form>
                  </search>
                  {find ? (
                    found === null ? (
                      <span className="notice" role="alert">
                        Discord didn't answer. Try again in a moment.
                      </span>
                    ) : found.filter((m) => !m.bot).length ? (
                      <ul className="adjust-list">
                        {found
                          .filter((m) => !m.bot)
                          .slice(0, 5)
                          .map((m) => (
                            <li key={m.id}>
                              <span className="adjust-list__who">
                                <MemberAvatar name={m.name} src={m.avatar} />
                                {m.name}
                              </span>
                              <form action={requestAction} className="adjust-list__form">
                                <Hidden guildId={guild.id} kind="economy_adjust" />
                                <input type="hidden" name="userId" value={m.id} />
                                <select
                                  className="g-input g-input--sm"
                                  name="op"
                                  aria-label="Give or take"
                                >
                                  <option value="give">Give</option>
                                  <option value="take">Take</option>
                                </select>
                                <input
                                  className="g-input g-input--sm"
                                  name="amount"
                                  inputMode="numeric"
                                  required
                                  placeholder="Amount"
                                  aria-label="Amount"
                                />
                                <input
                                  className="g-input g-input--sm"
                                  name="reason"
                                  required
                                  maxLength={200}
                                  placeholder="Why"
                                  aria-label="Reason"
                                />
                                <button type="submit" className="g-btn g-btn--primary g-btn--sm">
                                  Do it
                                </button>
                              </form>
                            </li>
                          ))}
                      </ul>
                    ) : (
                      <p className="muted">Nobody's name starts with “{find}”.</p>
                    )
                  ) : (
                    <p className="g-help">
                      Find a member, then give or take with a reason. It's on the ledger, like
                      /money.
                    </p>
                  )}
                </>
              ) : (
                <p className="g-help">Only someone with Manage Server can give or take.</p>
              )}
            </section>
          }
        />
      </TabPanel>
      <TabPanel id="setup" tabs={ECONOMY_TABS}>
        <SetupLayout>
          <AutoSaveCard
            id="settings"
            title="Currency and earning"
            action={saveEconomy}
            undo={undoChange}
            guildId={guild.id}
            stamp={stamp}
            saveLabel="Save"
            fields={["enabled"]}
            footer={
              <SettingRows>
                <SettingRow
                  name="Currency"
                  value={`${config.currency.icon.startsWith("<") ? "" : `${config.currency.icon} `}${config.currency.name}`}
                  control={<CurrencySheet {...saves} currency={config.currency} />}
                />
                {sources.map((x) => (
                  <SettingRow
                    key={x.key}
                    name={
                      <>
                        {x.title} {x.pro ? <ProTag on={pro} /> : null}
                      </>
                    }
                    help={x.help}
                    value={config.earn[x.key].on ? x.now : "Off"}
                    off={!config.earn[x.key].on}
                    control={
                      <EarnSheet
                        {...saves}
                        source={x.key}
                        title={x.title}
                        earn={config.earn}
                        locked={Boolean(x.pro) && !pro}
                      />
                    }
                  />
                ))}
                <SettingRow
                  name="Channels that earn nothing"
                  help="For chatting in spam and bot channels."
                  value={
                    config.noEarnChannelIds.length
                      ? `${config.noEarnChannelIds.length} ${config.noEarnChannelIds.length === 1 ? "channel" : "channels"}`
                      : "None"
                  }
                  off={!config.noEarnChannelIds.length}
                  control={
                    <EditSheet
                      {...saves}
                      id="no-earn-edit"
                      title="Channels that earn nothing"
                      trigger="Edit"
                      triggerLabel="Edit the channels that earn nothing"
                      fields={["noEarnChannelIds"]}
                      saveLabel="Save channels"
                      narrow
                    >
                      <CheckList
                        name="noEarnChannelIds"
                        label="Chatting earns nothing in"
                        value={config.noEarnChannelIds}
                        options={channels.map((c) => ({ id: c.id, label: `#${c.name}` }))}
                      />
                    </EditSheet>
                  }
                />
              </SettingRows>
            }
          >
            <p className="g-help">Members earn by taking part, and spend it in your shop.</p>
          </AutoSaveCard>

          <section className="g-card" id="shop" aria-labelledby="shop-title">
            <div className="card-head">
              <h2 className="card-title" id="shop-title">
                Shop
              </h2>
              <span className="count">
                {config.shop.length} of {itemLimit}
              </span>
              {config.shop.length && config.shop.length < itemLimit ? newItem : null}
            </div>
            {config.shop.length ? (
              <SettingRows>
                {config.shop.map((i, n) => (
                  <SettingRow
                    key={i.id}
                    name={`${i.emoji && !i.emoji.startsWith("<") ? `${i.emoji} ` : ""}${i.name}`}
                    help={[
                      i.kind === "role" ? `Gives ${gives(i)}` : "Handed over by staff",
                      i.stock ? `${i.stock} in stock` : null,
                      i.perMember ? `${i.perMember} per member` : null,
                      i.needsRoleId ? `only for @${roleName(i.needsRoleId)}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                    value={money(config.currency, i.price)}
                    off={n >= itemLimit}
                    warn={
                      n >= itemLimit
                        ? "Paused on Free: Garrison Pro sells it."
                        : i.kind === "role" && !roles.some((r) => r.id === i.roleId)
                          ? "Its role was deleted. Pick another."
                          : null
                    }
                    control={<ShopItemSheet {...saves} {...shopLook} item={i} trigger="Edit" />}
                  />
                ))}
              </SettingRows>
            ) : (
              <SettingEmpty action={newItem}>
                Sell a role for a week, a custom color or a shout-out.
              </SettingEmpty>
            )}
            {itemLimit < ECONOMY_LIMITS.items && config.shop.length >= itemLimit ? (
              <p className="g-help">
                Free shops hold {itemLimit} items; Pro holds up to {ECONOMY_LIMITS.items}.
              </p>
            ) : null}
          </section>

          <section className="g-card" id="shop-panel" aria-labelledby="shop-panel-title">
            <div className="card-head">
              <h2 className="card-title" id="shop-panel-title">
                Shop panel
              </h2>
              <ShopPanelEditor
                {...panelLook}
                guildId={guild.id}
                action={saveShopPanel}
                undo={undoChange}
                stamp={contentKey({ t: shopPanel.shopPanelTitle, b: shopPanel.shopPanelBody })}
              />
              <PanelPostSheet
                id="post-shop-panel"
                guildId={guild.id}
                page="economy"
                kind="post_shop_panel"
                channels={channels}
                posted={posted}
                suggested={channels.find((c) => /shop|store|market/i.test(c.name))?.id ?? null}
                blocked={blocked}
              />
            </div>
            <div className="msg-look">
              <div className={`msg-look__clip${posted ? "" : " msg-look__clip--off"}`}>
                <ShopPanelPreview {...panelLook} />
              </div>
              <SettingRows>
                <SettingRow
                  name="Posted in"
                  help={
                    posted ? (
                      <a
                        href={`https://discord.com/channels/${guild.id}/${posted.channelId}/${posted.messageId}`}
                      >
                        Open in Discord
                      </a>
                    ) : null
                  }
                  value={
                    posted
                      ? panelLook.channel
                        ? `#${panelLook.channel}`
                        : "Deleted channel"
                      : "Not posted"
                  }
                  off={!posted}
                  warn={blocked}
                />
              </SettingRows>
            </div>
          </section>
        </SetupLayout>
      </TabPanel>
    </>
  );
}
