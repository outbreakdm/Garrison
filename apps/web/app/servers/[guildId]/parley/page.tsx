import {
  entitlements,
  getGuildPlan,
  getOpsTimezone,
  getTicketConfig,
  historyDays,
  isPanelPaused,
  listTicketPanelPosts,
  PANEL_HARD_MAX,
  panelLimit,
  REPLY_TARGETS,
  TICKET_LIMITS,
  TICKET_PANEL_PRESETS,
  TOPIC_HARD_MAX,
  ticketDays,
  ticketPeriod,
  ticketQueueCounts,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { Segmented } from "@/components/choices";
import { EditSheet } from "@/components/EditSheet";
import { EmptyState } from "@/components/EmptyState";
import { Chart } from "@/components/insights/Chart";
import { ListHead, PlusIcon } from "@/components/ListHead";
import { HeadStatus } from "@/components/ModuleHead";
import { TabPanel } from "@/components/PageTabs";
import { PlansLink } from "@/components/ProUpsell";
import { RecordSheet } from "@/components/RecordSheet";
import { RequestsPanel } from "@/components/RequestsPanel";
import { RowSwitch, SettingRow, SettingRows } from "@/components/SettingRow";
import { CheckList } from "@/components/settings";
import { formAction } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { getServerLayout, listGuildEmojis, listGuildRoles, listTextChannels } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { requireGuildAccess } from "@/lib/session";
import { requestAction } from "../requests";
import { undoChange } from "../settings/actions";
import { addPanel, removePanel, savePanel, saveTicketOptions } from "./actions";
import { TicketInbox } from "./Inbox";
import { TicketPanelEditor, TicketPanelPreview } from "./TicketPanelEditor";
import { TICKET_TABS, TicketsHead } from "./TicketsHead";
import { bucketKeys, dayLabel, goalLabel, span } from "./when";

export const metadata: Metadata = { title: "Tickets" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default async function TicketsPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild, session, access } = await requireGuildAccess(guildId, "parley");
  const query = await searchParams;
  const db = await getDb();
  const [config, plan, posts, counts, channels, roles, layout, serverEmoji, tz] = await Promise.all(
    [
      getTicketConfig(db, guild.id),
      getGuildPlan(db, guild.id),
      listTicketPanelPosts(db, guild.id),
      ticketQueueCounts(db, guild.id),
      listTextChannels(guild.id).catch(() => []),
      listGuildRoles(guild.id).catch(() => []),
      getServerLayout(guild.id).catch(() => null),
      listGuildEmojis(guild.id).catch(() => []),
      getOpsTimezone(db, guild.id),
    ],
  );
  const ent = entitlements(plan);
  const limit = panelLimit(ent);
  const full = config.panels.length >= limit;
  const pausedPanels = Math.max(0, config.panels.length - limit);
  const channelName = new Map(channels.map((c) => [c.id, c.name]));
  const categories = layout?.categories.map(({ id, name }) => ({ id, name })) ?? [];
  const staffRoles = roles.filter((r) => !r.managed);
  const channelList = channels.map((c) => ({ id: c.id, name: c.name }));
  const roleList = roles.map(({ id, name }) => ({ id, name }));
  const roleName = new Map(roles.map((r) => [r.id, r.name]));
  const flash = await readFlash();

  // The month on top of the inbox, or as much of it as this plan keeps.
  const now = new Date();
  const span30 = Math.min(30, historyDays(ent));
  const month = { since: new Date(now.getTime() - (span30 - 1) * 86_400_000), until: now };
  const [totals, days] = await Promise.all([
    ticketPeriod(db, guild.id, month, config.replyTargetMinutes),
    ticketDays(db, guild.id, month, tz),
  ]);
  const saves = {
    action: saveTicketOptions,
    undo: undoChange,
    guildId: guild.id,
    stamp: contentKey({ ...config, panels: null }),
  };
  const canAssign = ent["tickets.autoAssign"] || config.autoAssign;
  const category = categories.find((c) => c.id === config.parentId)?.name ?? null;
  const logChannel = config.logChannelId ? channelName.get(config.logChannelId) : null;
  const staff = config.staffRoleIds.map((r) => `@${roleName.get(r) ?? "deleted role"}`);

  /** The button that starts a panel; links with ?tab=panels&edit=new open it too. */
  const newPanel = (
    <RecordSheet
      id="new"
      title="New ticket panel"
      about="Pick a starting point. You can change every word after."
      button={{
        label: (
          <>
            <PlusIcon /> New panel
          </>
        ),
        primary: true,
        disabled: full
          ? `${limit} of ${limit} panels used${plan === "pro" ? "" : `. Pro runs ${PANEL_HARD_MAX}`}.`
          : undefined,
      }}
      wide
      openFor={full ? undefined : "new"}
      foot={
        <button type="submit" form="new-panel-form" className="g-btn g-btn--primary">
          Add panel
        </button>
      }
    >
      <form id="new-panel-form" action={formAction(addPanel)} className="card-col">
        <input type="hidden" name="guildId" value={guild.id} />
        <div className="preset-grid" role="radiogroup" aria-label="Start from">
          {Object.entries(TICKET_PANEL_PRESETS).map(([key, p], i) => (
            <label className="preset" key={key}>
              <input type="radio" name="preset" value={key} defaultChecked={i === 0} />
              <span className="preset__body">
                <span className="preset__name">{p.name}</span>
                <span className="preset__title">{p.card.title}</span>
                <span className="g-help">{p.topics.join(" · ")}</span>
              </span>
            </label>
          ))}
        </div>
        <label className="g-field">
          <span>Name</span>
          <input
            className="g-input"
            name="name"
            maxLength={TICKET_LIMITS.name}
            placeholder="Keeps the starting point's name"
          />
        </label>
        {plan === "free" ? (
          <p className="g-help">
            Free servers run 1 panel of {ent["tickets.topics"]} topics and keep transcripts{" "}
            {ent["tickets.historyDays"]} days. Pro runs {PANEL_HARD_MAX} panels of {TOPIC_HARD_MAX},
            with forms, auto-assign and 365 days.
          </p>
        ) : null}
      </form>
    </RecordSheet>
  );

  return (
    <>
      <TicketsHead
        guildId={guild.id}
        here="tabs"
        waiting={counts.staff}
        panels={config.panels.length}
        intro="Every ticket members open, who it waits on, and the whole conversation."
        side={
          <HeadStatus
            on={config.panels.length > 0}
            text={
              config.panels.length
                ? `${plural(config.panels.length, "ticket panel")}`
                : "No ticket panel yet"
            }
            href={config.panels.length ? undefined : "?tab=panels&edit=new"}
            action="Make one"
          />
        }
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
      {pausedPanels ? (
        <div className="notice notice--pro" role="status">
          <span>
            This server has {config.panels.length} panels and its plan runs {limit}, so the last{" "}
            {plural(pausedPanels, "panel is", "panels are")} paused: still saved, buttons resting. A
            paid plan brings {pausedPanels === 1 ? "it" : "them"} back.{" "}
            <PlansLink guildId={guild.id} className="" />
          </span>
        </div>
      ) : null}

      <RequestsPanel
        guildId={guild.id}
        kinds={["post_ticket_panel", "ticket_bulk"]}
        query={query}
      />

      <TabPanel id="inbox" tabs={TICKET_TABS}>
        {totals.opened || totals.closed ? (
          <section className="g-card card-col" aria-labelledby="month-title">
            <div className="card-head">
              <h2 className="card-title" id="month-title">
                Last {span30} days
              </h2>
              <Link href={`/servers/${guild.id}/parley/analytics`}>Analytics</Link>
            </div>
            <dl className="profile-nums">
              <div>
                <dt>Opened</dt>
                <dd>{totals.opened}</dd>
              </div>
              <div>
                <dt>Closed</dt>
                <dd>{totals.closed}</dd>
              </div>
              <div>
                <dt>First reply</dt>
                <dd>{span(totals.firstResponse)}</dd>
              </div>
              <div>
                <dt>Within {goalLabel(config.replyTargetMinutes)}</dt>
                <dd>
                  {totals.withinTarget === null ? "—" : `${Math.round(totals.withinTarget * 100)}%`}
                </dd>
              </div>
            </dl>
            <Chart
              label={`Tickets opened and closed a day, last ${span30} days`}
              names={{ value: "opened", down: "closed" }}
              points={bucketKeys(month.since, now, tz, false).map((key) => ({
                label: dayLabel(key),
                value: days.get(key)?.opened ?? 0,
                down: days.get(key)?.closed ?? 0,
              }))}
              height={120}
              empty="Tickets show here once members open them."
            />
          </section>
        ) : null}
        <TicketInbox
          guildId={guild.id}
          query={query}
          selected={null}
          userId={session.userId}
          access={access}
          tz={tz}
          showFlash={false}
        />
      </TabPanel>

      <TabPanel id="setup" tabs={TICKET_TABS}>
        <section className="g-card" id="staff" aria-labelledby="staff-title">
          <div className="card-head">
            <h2 className="card-title" id="staff-title">
              Where tickets go
            </h2>
          </div>
          <SettingRows>
            <SettingRow
              name="Staff roles"
              help="They see and answer every ticket. People with Manage Server count as staff too."
              value={
                staff.length
                  ? staff.length > 2
                    ? `${staff.length} roles`
                    : staff.join(", ")
                  : "None"
              }
              off={!staff.length}
              warn={staff.length ? null : "Only people with Manage Server see new tickets."}
              control={
                <EditSheet
                  {...saves}
                  id="staff-edit"
                  title="Staff roles"
                  trigger={staff.length ? "Edit" : "Pick roles"}
                  triggerLabel={staff.length ? "Edit staff roles" : undefined}
                  fields={["staffRoleIds"]}
                  saveLabel="Save roles"
                  openFor="staff"
                  narrow
                >
                  <CheckList
                    name="staffRoleIds"
                    label="Who answers tickets"
                    value={config.staffRoleIds}
                    options={staffRoles.map((r) => ({ id: r.id, label: `@${r.name}` }))}
                    help={`Up to ${TICKET_LIMITS.staffRoles}.`}
                  />
                </EditSheet>
              }
            />
            <SettingRow
              name="Opens in"
              help="Each ticket is its own channel, named like ticket-0042."
              value={category ?? (config.parentId ? "Deleted category" : "No category")}
              off={!category}
              control={
                <EditSheet
                  {...saves}
                  id="parent-edit"
                  title="Where tickets open"
                  trigger="Edit"
                  triggerLabel="Edit where tickets open"
                  fields={["parentId"]}
                  saveLabel="Save category"
                  narrow
                >
                  <label className="g-field" htmlFor="parentId">
                    <span className="field-label">Category</span>
                    <select
                      className="g-input"
                      id="parentId"
                      name="parentId"
                      defaultValue={config.parentId ?? ""}
                    >
                      <option value="">No category (top of the list)</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </EditSheet>
              }
            />
            <SettingRow
              name="Summary when one closes"
              help="Who opened it, who helped and how long it took."
              value={
                logChannel
                  ? `#${logChannel}`
                  : config.logChannelId
                    ? "Deleted channel"
                    : "Not posted"
              }
              off={!logChannel}
              control={
                <EditSheet
                  {...saves}
                  id="log-edit"
                  title="Summary when a ticket closes"
                  trigger="Edit"
                  triggerLabel="Edit where summaries go"
                  fields={["logChannelId"]}
                  saveLabel="Save channel"
                  narrow
                >
                  <label className="g-field" htmlFor="logChannelId">
                    <span className="field-label">Post it in</span>
                    <select
                      className="g-input"
                      id="logChannelId"
                      name="logChannelId"
                      defaultValue={config.logChannelId ?? ""}
                    >
                      <option value="">Don't post (dashboard only)</option>
                      {channelList.map((c) => (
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
              name="Open tickets per member"
              value={String(config.maxOpen)}
              control={
                <EditSheet
                  {...saves}
                  id="max-edit"
                  title="Open tickets per member"
                  about="At the limit, the panel points them to the ticket they have."
                  trigger="Edit"
                  triggerLabel="Edit open tickets per member"
                  fields={["maxOpen"]}
                  saveLabel="Save limit"
                  narrow
                >
                  <Segmented
                    name="maxOpen"
                    label="At once"
                    value={String(config.maxOpen)}
                    options={Array.from({ length: TICKET_LIMITS.maxOpen }, (_, i) => ({
                      value: String(i + 1),
                      label: String(i + 1),
                      recommended: i === 0,
                    }))}
                  />
                </EditSheet>
              }
            />
            <SettingRow
              name="First-reply goal"
              help="Analytics count how many tickets got a staff reply within it."
              value={goalLabel(config.replyTargetMinutes)}
              control={
                <EditSheet
                  {...saves}
                  id="goal-edit"
                  title="First-reply goal"
                  trigger="Edit"
                  triggerLabel="Edit the first-reply goal"
                  fields={["replyTargetMinutes"]}
                  saveLabel="Save goal"
                  openFor="goal"
                  narrow
                >
                  <label className="g-field" htmlFor="replyTargetMinutes">
                    <span className="field-label">Reply within</span>
                    <select
                      className="g-input"
                      id="replyTargetMinutes"
                      name="replyTargetMinutes"
                      defaultValue={String(config.replyTargetMinutes)}
                    >
                      {[...new Set([...REPLY_TARGETS, config.replyTargetMinutes])]
                        .sort((a, b) => a - b)
                        .map((m) => (
                          <option key={m} value={m}>
                            {goalLabel(m)}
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
          {...saves}
          id="setup"
          title="How tickets run"
          saveLabel="Save how tickets run"
          fields={["pingStaff", "ratings", "modmail", "autoAssign"]}
        >
          <SettingRows>
            <SettingRow
              name="Ping staff when a ticket opens"
              help="The only ping a ticket makes besides the member's own."
              htmlFor="pingStaff"
              control={
                <RowSwitch id="pingStaff" name="pingStaff" defaultChecked={config.pingStaff} />
              }
            />
            <SettingRow
              name="Ask for a rating when one closes"
              help="Garrison DMs the member 1 to 5 stars. Only tickets staff answered; results are in Analytics."
              htmlFor="ratings"
              control={<RowSwitch id="ratings" name="ratings" defaultChecked={config.ratings} />}
            />
            <SettingRow
              name="Open a ticket by DMing Garrison"
              help="Staff replies go to the member's DMs. Start a line with // to keep it in the channel."
              htmlFor="modmail"
              control={<RowSwitch id="modmail" name="modmail" defaultChecked={config.modmail} />}
            />
            <SettingRow
              name={
                <>
                  Assign new tickets <ProTag on={ent["tickets.autoAssign"]} />
                </>
              }
              help={
                config.autoAssign && !ent["tickets.autoAssign"]
                  ? "Saved on Pro and paused on Free: tickets open unclaimed."
                  : "To whoever on staff has the fewest open. Anyone can still claim it."
              }
              value={canAssign ? undefined : "Off"}
              off
              htmlFor={canAssign ? "autoAssign" : undefined}
              control={
                canAssign ? (
                  <RowSwitch id="autoAssign" name="autoAssign" defaultChecked={config.autoAssign} />
                ) : null
              }
            />
          </SettingRows>
        </AutoSaveCard>
      </TabPanel>

      <TabPanel id="panels" tabs={TICKET_TABS}>
        <ListHead
          title="Ticket panels"
          count={`${config.panels.length} of ${limit} ${limit === 1 ? "panel" : "panels"}`}
          action={newPanel}
        />
        {config.panels.length ? (
          <div className="menu-tiles">
            {config.panels.map((panel, index) => {
              const post = posts.find((p) => p.panelId === panel.id) ?? null;
              const paused = isPanelPaused(index, ent);
              const postedIn = post ? (channelName.get(post.channelId) ?? null) : null;
              const facts = [
                plural(panel.topics.length, "topic"),
                ...(post ? [`in #${postedIn ?? "deleted-channel"}`] : []),
              ];
              return (
                <article className="g-card menu-tile" id={panel.id} key={panel.id}>
                  <div className="menu-tile__look">
                    <TicketPanelPreview
                      panel={panel}
                      limit={ent["tickets.topics"]}
                      channel={postedIn}
                      roles={roleList}
                      channels={channelList}
                    />
                  </div>
                  <div className="menu-tile__text">
                    <h2 className="menu-tile__name">{panel.name}</h2>
                    <span
                      className={`g-badge${paused ? " g-badge--caution" : post ? " g-badge--go" : ""}`}
                    >
                      {paused ? "Paused" : post ? "Posted" : "Not posted"}
                    </span>
                    <p className="menu-tile__facts">{facts.join(" · ")}</p>
                  </div>
                  <div className="menu-tile__foot">
                    <TicketPanelEditor
                      guildId={guild.id}
                      saved={panel}
                      ent={ent}
                      channels={channelList}
                      roles={roleList}
                      postedIn={postedIn}
                      posted={Boolean(post)}
                      planHref={`/servers/${guild.id}/plan`}
                      saveAction={savePanel}
                      removeAction={removePanel}
                      undo={undoChange}
                      stamp={contentKey(panel)}
                      serverEmoji={serverEmoji}
                    />
                    <RecordSheet
                      id={`${panel.id}-post`}
                      title={post ? `Update ${panel.name}` : `Post ${panel.name}`}
                      about={
                        post
                          ? "Discord shows the panel as you saved it. Another channel moves it: the old message is deleted."
                          : "Garrison posts it as itself. Every press is checked against the saved panel."
                      }
                      button={{
                        label: post ? "Update in Discord" : "Post in Discord",
                        small: true,
                        disabled: paused
                          ? "Paused: the server has more panels than its plan runs."
                          : panel.topics.length
                            ? undefined
                            : "Add a topic to it first.",
                      }}
                      foot={
                        <button
                          type="submit"
                          form={`${panel.id}-post-form`}
                          className="g-btn g-btn--primary"
                        >
                          {post ? "Update panel" : "Post panel"}
                        </button>
                      }
                    >
                      <form id={`${panel.id}-post-form`} action={requestAction}>
                        <input type="hidden" name="guildId" value={guild.id} />
                        <input type="hidden" name="page" value="parley" />
                        <input type="hidden" name="kind" value="post_ticket_panel" />
                        <input type="hidden" name="panelId" value={panel.id} />
                        <label className="g-field" htmlFor={`${panel.id}-channel`}>
                          <span>Channel</span>
                          <select
                            className="g-input"
                            id={`${panel.id}-channel`}
                            name="channelId"
                            required
                            defaultValue={
                              post && postedIn ? post.channelId : (channelList[0]?.id ?? "")
                            }
                          >
                            {channelList.map((c) => (
                              <option key={c.id} value={c.id}>
                                #{c.name}
                                {c.id === post?.channelId ? " (posted here)" : ""}
                              </option>
                            ))}
                          </select>
                        </label>
                      </form>
                    </RecordSheet>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <EmptyState
            mark="inbox"
            title="No ticket panel yet"
            action={{ label: "New panel", href: "?tab=panels&edit=new" }}
          >
            A panel is a card with a button per topic. Members press one to open a private ticket.
          </EmptyState>
        )}
      </TabPanel>
    </>
  );
}
