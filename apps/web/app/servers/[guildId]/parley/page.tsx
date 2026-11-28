import {
  entitlements,
  getGuildPlan,
  getOpsTimezone,
  getTicketConfig,
  isPanelPaused,
  listTicketPanelPosts,
  PANEL_HARD_MAX,
  panelLimit,
  REPLY_TARGETS,
  TICKET_LIMITS,
  TICKET_PANEL_PRESETS,
  TOPIC_HARD_MAX,
  ticketQueueCounts,
} from "@garrison/db";
import type { Metadata } from "next";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { Segmented } from "@/components/choices";
import { LibraryItem } from "@/components/Library";
import { ListHead } from "@/components/ListHead";
import { HeadStatus } from "@/components/ModuleHead";
import { SetupLayout } from "@/components/PageLayouts";
import { TabPanel } from "@/components/PageTabs";
import { PlansLink } from "@/components/ProUpsell";
import { RequestsPanel } from "@/components/RequestsPanel";
import { CheckList, FormPanel, Switch } from "@/components/settings";
import { getDb } from "@/lib/db";
import { getServerLayout, listGuildEmojis, listGuildRoles, listTextChannels } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { requireGuildAccess } from "@/lib/session";
import { requestAction } from "../requests";
import { undoChange } from "../settings/actions";
import { addPanel, removePanel, savePanel, saveTicketOptions } from "./actions";
import { TicketInbox } from "./Inbox";
import { TicketPanelEditor } from "./TicketPanelEditor";
import { TICKET_TABS, TicketsHead } from "./TicketsHead";
import { goalLabel } from "./when";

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
  const editing = typeof query.edit === "string" ? query.edit : null;
  const current = config.panels.some((x) => x.id === editing) ? editing : null;
  const channelName = new Map(channels.map((c) => [c.id, c.name]));
  const categories = layout?.categories.map(({ id, name }) => ({ id, name })) ?? [];
  const staffRoles = roles.filter((r) => !r.managed);
  const base = `/servers/${guild.id}/parley`;
  const flash = await readFlash();
  const noStaff = config.staffRoleIds.length === 0;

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
            href={config.panels.length ? undefined : "?tab=panels#new"}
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
        <SetupLayout index={false}>
          <AutoSaveCard
            id="setup"
            title="Who handles tickets"
            action={saveTicketOptions}
            undo={undoChange}
            guildId={guild.id}
            stamp={contentKey({ ...config, panels: null })}
            saveLabel="Save who handles tickets"
          >
            {noStaff ? (
              <p className="g-help g-help--warn">
                No staff roles yet, so only people with Manage Server see new tickets.
              </p>
            ) : null}
            <CheckList
              name="staffRoleIds"
              label="Staff roles"
              value={config.staffRoleIds}
              options={staffRoles.map((r) => ({ id: r.id, label: `@${r.name}` }))}
              help={
                <>
                  They see and answer every ticket. Up to {TICKET_LIMITS.staffRoles}. People with
                  Manage Server count as staff too.
                </>
              }
            />
            <div className="field-row field-row--top">
              <label className="g-field" htmlFor="parentId">
                <span>Open tickets in</span>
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
                <span className="g-help">Each ticket is its own channel, named ticket-0042.</span>
              </label>
              <label className="g-field" htmlFor="logChannelId">
                <span>Post a summary when one closes</span>
                <select
                  className="g-input"
                  id="logChannelId"
                  name="logChannelId"
                  defaultValue={config.logChannelId ?? ""}
                >
                  <option value="">Don't post (dashboard only)</option>
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Segmented
              name="maxOpen"
              label="Open tickets per member"
              value={String(config.maxOpen)}
              options={Array.from({ length: TICKET_LIMITS.maxOpen }, (_, i) => ({
                value: String(i + 1),
                label: String(i + 1),
                recommended: i === 0,
              }))}
            />
            <Switch
              name="pingStaff"
              defaultChecked={config.pingStaff}
              label="Ping the staff roles when a ticket opens"
              recommended
              help="The only ping a ticket makes besides the member's own."
            />
            <label className="g-field" htmlFor="replyTargetMinutes">
              <span>First-reply goal</span>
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
              <span className="g-help">
                Analytics count how many tickets got a first staff reply within it.
              </span>
            </label>
            <Switch
              name="ratings"
              defaultChecked={config.ratings}
              label="Ask members to rate the help when a ticket closes"
              help="Garrison DMs them 1 to 5 stars, with room for a comment. Only tickets staff answered are rated; ratings show in Analytics."
            />
            <Switch
              name="modmail"
              defaultChecked={config.modmail}
              label="Members can open a ticket by DMing Garrison"
              help="Staff-only tickets: what staff write goes to the member's DMs; start a line with // to keep it in the channel."
            />
            <label className="switch">
              <input
                type="checkbox"
                name="autoAssign"
                defaultChecked={config.autoAssign}
                disabled={!ent["tickets.autoAssign"] && !config.autoAssign}
              />
              <span className="switch__text">
                <span className="field-label">
                  Hand each new ticket to the staff member with the fewest open{" "}
                  <ProTag on={ent["tickets.autoAssign"]} />
                </span>
                <span className="g-help">
                  {ent["tickets.autoAssign"]
                    ? "They're pinged in the ticket. Anyone on staff can still claim it."
                    : config.autoAssign
                      ? "Saved on Pro and paused on Free: tickets open unclaimed."
                      : "Part of Garrison Pro."}
                </span>
              </span>
            </label>
          </AutoSaveCard>
        </SetupLayout>
      </TabPanel>
      <TabPanel id="panels" tabs={TICKET_TABS}>
        {current ? null : (
          <ListHead
            title="Ticket panels"
            count={`${config.panels.length} of ${limit} panels`}
            create={{
              label: "New panel",
              href: `${base}?edit=new#new`,
              disabled: full
                ? `${limit} of ${limit} panels used${plan === "pro" ? "" : `. Pro runs ${PANEL_HARD_MAX}`}.`
                : undefined,
            }}
          />
        )}

        <div className="item-grid" id="panels">
          {config.panels.map((panel, index) => {
            const post = posts.find((p) => p.panelId === panel.id) ?? null;
            const paused = isPanelPaused(index, ent);
            const facts = [
              plural(panel.topics.length, "topic"),
              ...(post ? [`in #${channelName.get(post.channelId) ?? "deleted-channel"}`] : []),
            ];
            return (
              <LibraryItem
                id={panel.id}
                key={`${panel.id}-${contentKey(panel)}`}
                editing={current}
                href={`${base}?tab=panels&edit=${panel.id}`}
                back={`${base}?tab=panels#${panel.id}`}
                backLabel="All ticket panels"
                summary={
                  <>
                    <span className="item-tile__mark" aria-hidden="true" />
                    <span className="panel__title panel__title--lg">{panel.name}</span>
                    {paused ? <span className="g-badge g-badge--caution">Paused</span> : null}
                    <span className="panel__facts">
                      {facts.map((f) => (
                        <span className="fact" key={f}>
                          {f}
                        </span>
                      ))}
                    </span>
                    <span className={`item-tile__state g-badge${post ? " g-badge--go" : ""}`}>
                      {post ? "Posted" : "Not posted"}
                    </span>
                  </>
                }
              >
                <TicketPanelEditor
                  guildId={guild.id}
                  saved={panel}
                  ent={ent}
                  channels={channels}
                  roleNames={roles.map(({ id, name }) => ({ id, name }))}
                  postedIn={post?.channelId ?? null}
                  paused={paused}
                  planHref={`/servers/${guild.id}/plan`}
                  saveAction={savePanel}
                  removeAction={removePanel}
                  requestAction={requestAction}
                  serverEmoji={serverEmoji}
                />
              </LibraryItem>
            );
          })}
          {current ? null : (
            <FormPanel
              id="new"
              className="item-tile item-tile--new"
              title="New ticket panel"
              hint={
                full
                  ? `${limit} of ${limit} panels used${plan === "pro" ? "" : `. Pro runs ${PANEL_HARD_MAX}.`}`
                  : "Start from a ready-made card, then change every word"
              }
              open={config.panels.length === 0 || editing === "new"}
            >
              <form action={addPanel} className="card-col">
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
                <div className="field-row">
                  <label className="g-field">
                    <span>Name</span>
                    <input
                      className="g-input"
                      name="name"
                      maxLength={TICKET_LIMITS.name}
                      placeholder="Keeps the starting point's name"
                    />
                  </label>
                </div>
                <div className="form-foot">
                  <button type="submit" className="g-btn g-btn--primary" disabled={full}>
                    {full ? `${limit} of ${limit} panels used` : "Add panel"}
                  </button>
                  {plan === "free" ? (
                    <span className="g-help">
                      Free servers run 1 panel of {ent["tickets.topics"]} topics and keep
                      transcripts {ent["tickets.historyDays"]} days. Pro runs {PANEL_HARD_MAX}{" "}
                      panels of {TOPIC_HARD_MAX}, with forms, auto-assign and 365 days.
                    </span>
                  ) : null}
                </div>
              </form>
            </FormPanel>
          )}
        </div>
      </TabPanel>
    </>
  );
}
