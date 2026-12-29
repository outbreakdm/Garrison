import {
  attendanceSummary,
  attendanceTracked,
  checkTemplates,
  entitlements,
  getCalendarToken,
  getGuildPlan,
  getLfgPanel,
  getOpsTimezone,
  getRallyTemplates,
  LFG_PANEL,
  lfgPanelTemplates,
  lfgPanelWords,
  listActiveMembers,
  listOpenLfg,
  listOpsForCalendar,
  listRosterCharacters,
  listRosterMembers,
  listRosterTeams,
  listSignups,
  listUpcomingOps,
  memberNames,
  raidFill,
  recentRaidAttendance,
} from "@garrison/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { CopyButton } from "@/components/CopyButton";
import { EmptyState } from "@/components/EmptyState";
import { HowItWorks } from "@/components/HowItWorks";
import { ListHead, PlusIcon } from "@/components/ListHead";
import { HeadStatus } from "@/components/ModuleHead";
import { OpsCalendar } from "@/components/OpsCalendar";
import { PageTabs, TabPanel } from "@/components/PageTabs";
import { PanelPostSheet } from "@/components/panels/PanelPostSheet";
import { RecordSheet } from "@/components/RecordSheet";
import { RequestsPanel } from "@/components/RequestsPanel";
import { SettingRow, SettingRows } from "@/components/SettingRow";
import { getDb } from "@/lib/db";
import { listTextChannels } from "@/lib/discord";
import { env } from "@/lib/env";
import { contentKey, readFlash } from "@/lib/flash";
import { requireGuildAccess } from "@/lib/session";
import { requestAction } from "../requests";
import { undoChange } from "../settings/actions";
import { Attendance, FillChart } from "./Attendance";
import { requestCreateRaid, setCalendarFeed } from "./actions";
import { GroupCard } from "./GroupCard";
import { LfgPanelEditor, LfgPanelPreview } from "./LfgPanelEditor";
import { GroupFields, RaidFields } from "./NewPosts";
import { saveLfgPanel } from "./panel-actions";
import { RaidCard } from "./RaidCard";
import { RosterTab } from "./RosterTab";
import { TemplatesTab } from "./templates/TemplatesTab";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What's asked of Garrison from this page; other pages show their own requests. */
const REQUESTS = [
  "create_raid",
  "move_signup",
  "call_signups",
  "cancel_raid",
  "raid_signup",
  "raid_withdraw",
  "raid_answer",
  "create_lfg",
  "close_lfg",
  "lfg_join",
  "lfg_leave",
  "post_lfg_panel",
];

export const metadata: Metadata = { title: "Groups and raids" };

/** Groups and raids' tabs: open groups first, then raids, the roster, the calendar, templates and the panel. */
const GROUP_TABS = ["groups", "raids", "roster", "calendar", "templates", "panel"] as const;

export default async function RallyPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild, session } = await requireGuildAccess(guildId, "rally");
  const query = await searchParams;
  // Links from before the popups (?create=1, ?post=1).
  if (query.create === "1") redirect(`/servers/${guild.id}/rally?tab=raids&edit=new-raid`);
  if (query.post === "1") redirect(`/servers/${guild.id}/rally?edit=new-group`);
  const db = await getDb();
  const [
    posts,
    raids,
    timezone,
    channels,
    rawTemplates,
    plan,
    calendarRaids,
    feed,
    lfgPanel,
    fill,
    flash,
  ] = await Promise.all([
    listOpenLfg(db, guild.id),
    listUpcomingOps(db, guild.id),
    getOpsTimezone(db, guild.id),
    listTextChannels(guild.id).catch(() => []),
    getRallyTemplates(db, guild.id),
    getGuildPlan(db, guild.id),
    listOpsForCalendar(db, guild.id, new Date(Date.now() - 14 * 86_400_000)),
    getCalendarToken(db, guild.id),
    getLfgPanel(db, guild.id),
    raidFill(db, guild.id, 16),
    readFlash(),
  ]);
  const feedUrl = feed ? `${env().APP_URL}/calendar/${guild.id}/${feed}.ics` : null;
  const ent = entitlements(plan);
  const [tracking, reliability, recentRaids] = await Promise.all([
    attendanceTracked(db, guild.id),
    ent["ops.attendance"]
      ? attendanceSummary(db, guild.id, new Date(Date.now() - 90 * 86_400_000), 25)
      : [],
    ent["ops.attendance"] ? recentRaidAttendance(db, guild.id) : [],
  ]);
  const checked = checkTemplates(rawTemplates, plan);
  const templates = checked.ok ? checked.value : [];
  // The LFG panel: what's picked (every template, up to the limit, when nothing is), its words.
  const channelName = (id: string) => channels.find((c) => c.id === id)?.name ?? null;
  const panelPicked = lfgPanelTemplates(lfgPanel, templates, null).map((t) => t.id);
  const panelWords = lfgPanelWords(lfgPanel);
  const panelAt =
    lfgPanel.lfgPanelChannelId && lfgPanel.lfgPanelMessageId
      ? { channelId: lfgPanel.lfgPanelChannelId, messageId: lfgPanel.lfgPanelMessageId }
      : null;
  const [postMembers, raidSignups, teams, myCharacters] = await Promise.all([
    Promise.all(posts.map((p) => listActiveMembers(db, p.id))),
    Promise.all(raids.map((r) => listSignups(db, r.id))),
    listRosterTeams(db, guild.id),
    listRosterCharacters(db, guild.id, [session.userId]),
  ]);
  // Organized raids for a team list who on it hasn't answered (Social members aren't expected).
  const teamMembers = await listRosterMembers(db, guild.id, [
    ...new Set(raids.flatMap((r) => (r.teamId ? [r.teamId] : []))),
  ]);
  const waitingFor = (i: number) => {
    const r = raids[i];
    if (!r?.teamId || r.style !== "organized") return [];
    const answered = new Set((raidSignups[i] ?? []).map((s) => s.userId));
    return teamMembers
      .filter((m) => m.teamId === r.teamId && m.status !== "social" && !answered.has(m.userId))
      .map((m) => m.userId);
  };
  const names = await memberNames(db, guild.id, [
    ...raidSignups.flat().map((s) => s.userId),
    ...postMembers.flat().map((m) => m.userId),
    ...posts.map((p) => p.hostId),
    ...reliability.map((r) => r.userId),
    ...recentRaids.flatMap((r) => r.signups.map((s) => s.userId)),
    ...raids.flatMap((_, i) => waitingFor(i)),
  ]);
  // Roster names too: a raider who never chatted here has no Leveling name.
  const rosterNames = new Map(
    teamMembers.filter((m) => m.username).map((m) => [m.userId, m.username]),
  );
  const nameOf = (id: string) => names.get(id) ?? rosterNames.get(id) ?? `Member ${id.slice(-4)}`;
  const opened = typeof query.edit === "string" ? query.edit : "";
  const picks = channels.map((ch) => ({ id: ch.id, name: ch.name }));
  const panelLabels = [
    ...templates.filter((t) => panelPicked.includes(t.id)).map((t) => t.name),
    ...(lfgPanel.lfgPanelOther ? [LFG_PANEL.other] : []),
  ];

  const newGroup = (
    <RecordSheet
      id="new-group"
      openFor="new-group"
      title="Post a group"
      about="You host it. One open group at a time each."
      button={{
        label: (
          <>
            <PlusIcon /> Post a group
          </>
        ),
        primary: true,
      }}
      wide
      foot={
        <button type="submit" form="new-group-form" className="g-btn g-btn--primary">
          Post group
        </button>
      }
    >
      <form action={requestAction} id="new-group-form">
        <input type="hidden" name="guildId" value={guild.id} />
        <input type="hidden" name="page" value="rally" />
        <input type="hidden" name="kind" value="create_lfg" />
        <GroupFields channels={picks} templates={templates} />
      </form>
    </RecordSheet>
  );
  const newRaid = (
    <RecordSheet
      id="new-raid"
      openFor="new-raid"
      title="New raid"
      about="Post it where you can post yourself. The time zone is in Settings."
      button={{
        label: (
          <>
            <PlusIcon /> New raid
          </>
        ),
        primary: true,
      }}
      wide
      foot={
        <button type="submit" form="new-raid-form" className="g-btn g-btn--primary">
          Post raid
        </button>
      }
    >
      <form action={requestCreateRaid} id="new-raid-form">
        <input type="hidden" name="guildId" value={guild.id} />
        <RaidFields
          channels={picks}
          teams={teams.map((t) => ({ id: t.id, name: t.name }))}
          timezone={timezone}
        />
      </form>
    </RecordSheet>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Groups and raids</h1>
          <p>Post groups, schedule raids, and watch the rosters fill.</p>
          <HowItWorks>
            Members without dashboard access join on the{" "}
            <a href={`/play/${guild.id}`}>player page</a>.
          </HowItWorks>
        </div>
        <HeadStatus
          on={posts.length + raids.length > 0}
          word={null}
          text={
            posts.length + raids.length
              ? [
                  posts.length ? plural(posts.length, "open group") : "",
                  raids.length ? `${plural(raids.length, "raid")} coming up` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")
              : "Nothing open"
          }
        />
      </div>
      <PageTabs
        label="Groups and raids"
        tabs={[
          { id: "groups", label: "Groups", count: posts.length },
          { id: "raids", label: "Raids", count: raids.length },
          { id: "roster", label: "Roster" },
          { id: "calendar", label: "Calendar" },
          { id: "templates", label: "Templates" },
          { id: "panel", label: "Panel" },
          {
            id: "tournaments",
            label: "Tournaments",
            href: `/servers/${guild.id}/rally/tournaments`,
          },
        ]}
      />
      {flash?.ok || flash?.error ? (
        <div
          className={`notice${flash.error ? "" : " notice--ok"}`}
          role={flash.error ? "alert" : "status"}
        >
          {flash.error ?? flash.ok}
        </div>
      ) : null}
      <RequestsPanel guildId={guild.id} kinds={REQUESTS} query={query} />

      <TabPanel id="groups" tabs={GROUP_TABS} className="activity">
        <ListHead title="Open groups" action={newGroup} />
        {posts.length ? (
          <div className="raid-cards">
            {posts.map((p, i) => (
              <GroupCard
                key={p.id}
                guildId={guild.id}
                post={p}
                members={postMembers[i] ?? []}
                channel={channelName(p.channelId)}
                me={session.userId}
                nameOf={nameOf}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            mark="groups"
            title="No open groups right now"
            headingLevel={3}
            action={{ label: "Post a group", href: "?edit=new-group" }}
          >
            Members post one with <code>/lfg create</code> in Discord, or you can post one here.
          </EmptyState>
        )}
      </TabPanel>

      <TabPanel id="raids" tabs={GROUP_TABS} className="activity">
        <ListHead title="Upcoming raids" action={newRaid} />
        {raids.length ? (
          <div className="raid-cards">
            {raids.map((r, i) => (
              <RaidCard
                key={r.id}
                guildId={guild.id}
                raid={r}
                signups={raidSignups[i] ?? []}
                waiting={waitingFor(i)}
                teamName={teams.find((t) => t.id === r.teamId)?.name ?? null}
                me={session.userId}
                myCharacters={myCharacters}
                nameOf={nameOf}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            mark="raids"
            title="No raids scheduled"
            headingLevel={3}
            action={{ label: "New raid", href: "?tab=raids&edit=new-raid" }}
          >
            A raid gets a roster with a cap for each role, a bench, and reminders before it starts.
          </EmptyState>
        )}
        {fill.length ? <FillChart raids={fill} /> : null}
        <Attendance
          guildId={guild.id}
          pro={ent["ops.attendance"]}
          tracking={tracking}
          reliability={reliability}
          recent={recentRaids}
          nameOf={nameOf}
        />
      </TabPanel>

      <TabPanel id="roster" tabs={GROUP_TABS} className="activity">
        <RosterTab
          guildId={guild.id}
          find={typeof query.find === "string" ? query.find.trim().slice(0, 32) : ""}
          opened={opened}
          flash={flash}
        />
      </TabPanel>

      <TabPanel id="calendar" tabs={GROUP_TABS} className="activity">
        <section className="g-card card-col" id="calendar" aria-labelledby="calendar-title">
          <div className="card-head">
            <h2 className="card-title" id="calendar-title">
              Next five weeks
            </h2>
            <span className="g-help">Times in {timezone}</span>
          </div>
          <OpsCalendar raids={calendarRaids} timeZone={timezone} />
        </section>
        <section className="g-card" aria-labelledby="feed-title">
          <h2 className="card-title" id="feed-title">
            Calendar link
          </h2>
          <SettingRows>
            <SettingRow
              name="Raids in Google Calendar, Outlook or Apple Calendar"
              help="Anyone with the link sees raid names, times and notes, not who signed up. Members find it on the player page."
              value={feedUrl ? "On" : "Off"}
              off={!feedUrl}
              control={
                feedUrl ? (
                  <span className="feed-acts">
                    <CopyButton text={feedUrl} />
                    <RecordSheet
                      id="feed-edit"
                      title="Calendar link"
                      about="In Google Calendar: Other calendars, then From URL."
                      button={{ label: "Edit", small: true }}
                      triggerLabel="Edit the calendar link"
                      foot={
                        <>
                          <form action={setCalendarFeed} className="raid__cancel">
                            <input type="hidden" name="guildId" value={guild.id} />
                            <input type="hidden" name="feed" value="off" />
                            <button type="submit" className="g-btn g-btn--ghost">
                              Turn off
                            </button>
                          </form>
                          <form action={setCalendarFeed}>
                            <input type="hidden" name="guildId" value={guild.id} />
                            <button type="submit" className="g-btn g-btn--secondary">
                              Make a new link
                            </button>
                          </form>
                        </>
                      }
                    >
                      <div className="sheet-form">
                        <input
                          className="g-input"
                          readOnly
                          value={feedUrl}
                          aria-label="Calendar link"
                        />
                        <p className="g-help">
                          A new link stops the old one, so calendars using it stop updating.
                        </p>
                      </div>
                    </RecordSheet>
                  </span>
                ) : (
                  <form action={setCalendarFeed}>
                    <input type="hidden" name="guildId" value={guild.id} />
                    <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                      Make a link
                    </button>
                  </form>
                )
              }
            />
          </SettingRows>
        </section>
      </TabPanel>

      <TabPanel id="templates" tabs={GROUP_TABS} className="activity">
        <TemplatesTab guildId={guild.id} />
      </TabPanel>

      <TabPanel id="panel" tabs={GROUP_TABS} className="activity">
        <section className="g-card" id="lfg-panel" aria-labelledby="lfg-panel-title">
          <div className="card-head">
            <h2 className="card-title" id="lfg-panel-title">
              LFG panel
            </h2>
            <LfgPanelEditor
              guildId={guild.id}
              saved={panelWords}
              templates={templates.map((t) => ({
                id: t.id,
                name: t.name,
                game: t.game,
                roles: t.roles,
                size: t.size,
                channels: t.channelIds.flatMap((ch) => channelName(ch) ?? []),
              }))}
              picked={panelPicked}
              other={lfgPanel.lfgPanelOther}
              sticky={lfgPanel.lfgPanelSticky}
              channel={panelAt ? channelName(panelAt.channelId) : null}
              action={saveLfgPanel}
              undo={undoChange}
              stamp={contentKey({ ...lfgPanel, lfgPanelChannelId: null, lfgPanelMessageId: null })}
            />
            <PanelPostSheet
              id="post-lfg-panel"
              guildId={guild.id}
              page="rally"
              kind="post_lfg_panel"
              channels={channels}
              posted={panelAt}
              suggested={channels.find((ch) => /lfg|looking|group/i.test(ch.name))?.id ?? null}
              blocked={
                templates.length || lfgPanel.lfgPanelOther
                  ? null
                  : "Add a template, or turn on the Something else button first."
              }
            />
          </div>
          <div className="msg-look">
            <LfgPanelPreview
              words={panelWords}
              labels={panelLabels}
              channel={panelAt ? channelName(panelAt.channelId) : null}
            />
            <SettingRows>
              <SettingRow
                name="Posted in"
                help="Members press a button, fill in a short form, and the group goes up in the same channel."
                value={
                  panelAt ? `#${channelName(panelAt.channelId) ?? "deleted-channel"}` : "Not posted"
                }
                off={!panelAt}
              />
              <SettingRow
                name="Buttons"
                help={
                  templates.length
                    ? "One for each template you pick."
                    : "Add a template and it gets a button here."
                }
                value={plural(panelLabels.length, "button")}
                off={!panelLabels.length}
              />
              <SettingRow
                name="Stays at the bottom"
                help="Garrison posts it again under each new group."
                value={lfgPanel.lfgPanelSticky ? "On" : "Off"}
                off={!lfgPanel.lfgPanelSticky}
              />
            </SettingRows>
          </div>
        </section>
      </TabPanel>
    </>
  );
}
