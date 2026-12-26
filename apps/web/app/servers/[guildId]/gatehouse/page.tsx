import {
  backupsKept,
  entitlements,
  getGuildPlan,
  getOverview,
  listBackups,
  listOpenQuarantines,
  listVerifyAnswers,
  readVerifyQuestions,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { PresetCards } from "@/components/choices";
import { DurationBar, untilText } from "@/components/DurationBar";
import { EditSheet } from "@/components/EditSheet";
import { formatTime } from "@/components/format";
import { HowItWorks } from "@/components/HowItWorks";
import { ListField } from "@/components/ListField";
import { ListRows, RowInside } from "@/components/ListRow";
import { HeadSwitch } from "@/components/ModuleHead";
import { ActivityLayout, SetupLayout } from "@/components/PageLayouts";
import { PageTabs, TabPanel } from "@/components/PageTabs";
import { PresetFill } from "@/components/PresetFill";
import { RecordFacts, RecordSheet } from "@/components/RecordSheet";
import { RecValue } from "@/components/RecValue";
import { RequestsPanel } from "@/components/RequestsPanel";
import { RowSwitch, SettingRow, SettingRows } from "@/components/SettingRow";
import { ChannelSelect, CheckList, SettingsNotice, Switch } from "@/components/settings";
import { getDb } from "@/lib/db";
import { guildOwnerId, listGuildRoles, listTextChannels } from "@/lib/discord";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import { ago } from "../parley/when";
import { requestAction } from "../requests";
import { saveAntiRaid, saveBackupWeekly, undoChange } from "../settings/actions";
import { VerifyFlow } from "./VerifyFlow";

export const metadata: Metadata = { title: "Security" };

const KINDS = [
  "lockdown_start",
  "lockdown_end",
  "release_quarantine",
  "post_verify_panel",
  "anti_nuke",
  "backup_create",
  "backup_restore",
  "verify_decide",
];

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="list-row">
      <span className="muted">{label}</span>
      <span className="mono">{value}</span>
    </div>
  );
}

const ANSWER_STATUS: Record<string, string> = {
  waiting: "Waiting",
  verified: "Verified by answering",
  approved: "Approved",
  denied: "Denied",
};

function Hidden({ guildId, kind }: { guildId: string; kind: string }) {
  return (
    <>
      <input type="hidden" name="guildId" value={guildId} />
      <input type="hidden" name="page" value="gatehouse" />
      <input type="hidden" name="kind" value={kind} />
    </>
  );
}

/** Security's tabs: what you can do right now first, then each guard's setup. */
const SECURITY_TABS = ["now", "antiraid", "verification", "antinuke"] as const;

export default async function GatehousePage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild, session } = await requireGuildAccess(guildId, "gatehouse");
  const query = await searchParams;
  const db = await getDb();
  const [
    { gatehouse: g, activeLockdown: l },
    quarantines,
    channels,
    roles,
    ownerId,
    backups,
    plan,
    answers,
  ] = await Promise.all([
    getOverview(db, guild.id),
    listOpenQuarantines(db, guild.id),
    listTextChannels(guild.id).catch(() => []),
    listGuildRoles(guild.id).catch(() => []),
    guildOwnerId(guild.id).catch(() => null),
    listBackups(db, guild.id),
    getGuildPlan(db, guild.id),
    listVerifyAnswers(db, guild.id, 12),
  ]);
  const waiting = answers.filter((a) => a.status === "waiting");
  const ent = entitlements(plan);
  const isOwner = ownerId === session.userId;
  // Anti-raid, verification and weekly backups share one stored row (and its time).
  const stamp = g?.updatedAt.getTime() ?? 0;
  const now = Date.now();
  const base = `/servers/${guild.id}/gatehouse`;
  const channelName = (id: string | null | undefined) => channels.find((c) => c.id === id)?.name;

  const raidOn = g?.antiRaidEnabled ?? true;
  const joins = g?.raidJoinCount ?? 10;
  const seconds = g?.raidWindowSeconds ?? 30;
  const locks = (g?.raidResponse ?? "lockdown") === "lockdown";
  const unlock = g?.autoUnlockMinutes ?? 15;
  const flagDays = g?.flagAccountAgeDays ?? 7;
  const alerts = channelName(g?.alertChannelId);
  const staffRoles = g?.staffRoleIds.length ?? 0;
  const raid = { action: saveAntiRaid, undo: undoChange, guildId: guild.id, stamp };

  const verifyOn = Boolean(g?.verifyRoleId);

  const nukeOn = g?.antiNukeEnabled ?? true;
  const deletions = g?.nukeDeleteThreshold ?? 3;
  const bans = g?.nukeBanThreshold ?? 5;
  const trusted = g?.antiNukeTrustedIds ?? [];

  // Every guard at a glance, each a step from where it's set.
  const guards = [
    {
      tab: "antiraid",
      name: "Anti-raid",
      help: `${joins} joins in ${seconds} s ${locks ? "locks the server" : "posts an alert"}.`,
      value: raidOn ? "On" : "Off",
      off: !raidOn,
    },
    {
      tab: "antinuke",
      name: "Anti-nuke",
      help: "Stops an admin who mass-deletes or mass-bans.",
      value: nukeOn ? "On" : "Off",
      off: !nukeOn,
    },
    {
      tab: "verification",
      name: "Verification",
      help: verifyOn
        ? "New members press Verify to get in."
        : "Keeps bots and throwaway accounts out.",
      value: waiting.length ? `${waiting.length} waiting` : verifyOn ? "On" : "Off",
      off: !verifyOn,
    },
  ];

  // Members' answers: over the canvas while someone waits for staff, under it after that.
  const answersCard = answers.length ? (
    <section className="g-card card-col" id="answers" aria-labelledby="answers-title">
      <div className="card-head">
        <h2 className="card-title" id="answers-title">
          {waiting.length ? "Waiting for staff" : "Latest answers"}
        </h2>
        {waiting.length ? <span className="count">{waiting.length}</span> : null}
        <span className="g-help">Deleted after 30 days.</span>
      </div>
      <ListRows tags="short">
        {answers.map((a) => (
          <li key={a.id} className="rec-row">
            <RecordSheet
              id={`answers-${a.id}`}
              title={a.username}
              about={`${ANSWER_STATUS[a.status] ?? a.status}${a.decidedBy ? ` by ${a.decidedBy}` : ""}, ${formatTime(a.createdAt)}`}
              triggerLabel={`Open ${a.username}'s answers`}
              row={
                <RowInside
                  lead={
                    <span
                      className={`g-badge ${a.status === "waiting" ? "g-badge--caution" : "g-badge--off"}`}
                    >
                      {a.status === "waiting"
                        ? "Waiting"
                        : a.status === "denied"
                          ? "Denied"
                          : "Let in"}
                    </span>
                  }
                  name={a.username}
                  detail={a.answers.map((x) => x.value).join(" · ")}
                  meta={ago(a.createdAt, now)}
                />
              }
              foot={
                a.status === "waiting" ? (
                  <>
                    <button type="submit" form={`deny-${a.id}`} className="g-btn g-btn--secondary">
                      Deny
                    </button>
                    <button type="submit" form={`approve-${a.id}`} className="g-btn g-btn--primary">
                      Approve
                    </button>
                  </>
                ) : undefined
              }
            >
              <dl className="qa">
                {a.answers.map((x) => (
                  <div key={x.label}>
                    <dt>{x.label}</dt>
                    <dd>{x.value}</dd>
                  </div>
                ))}
              </dl>
              {a.status === "waiting"
                ? (["approve", "deny"] as const).map((op) => (
                    <form action={requestAction} id={`${op}-${a.id}`} key={op}>
                      <Hidden guildId={guild.id} kind="verify_decide" />
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="op" value={op} />
                    </form>
                  ))
                : null}
            </RecordSheet>
          </li>
        ))}
      </ListRows>
    </section>
  ) : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Security</h1>
          <p>Lock the server, verify newcomers, and watch for raids and rogue admins.</p>
        </div>
        <HeadSwitch
          key={stamp}
          label="Anti-raid"
          name="antiRaidEnabled"
          form="anti-raid-form"
          defaultChecked={g?.antiRaidEnabled ?? true}
        />
      </div>
      <PageTabs
        label="Security"
        tabs={[
          { id: "now", label: "Now" },
          { id: "antiraid", label: "Anti-raid" },
          { id: "verification", label: "Verification" },
          { id: "antinuke", label: "Anti-nuke" },
        ]}
      />

      <RequestsPanel guildId={guild.id} kinds={KINDS} query={query} />
      <SettingsNotice query={query} />

      <TabPanel id="now" tabs={SECURITY_TABS}>
        <ActivityLayout
          main={
            <>
              <section
                className={`g-card card-col gate-lockdown ${l ? "gate-lockdown--on" : ""}`}
                id="lockdown"
                aria-labelledby="lockdown-title"
              >
                <div className="card-head">
                  <h2 className="card-title" id="lockdown-title">
                    Lockdown
                  </h2>
                  {l ? (
                    <span className="g-badge g-badge--alert">Active</span>
                  ) : (
                    <span className="g-badge g-badge--off">Not locked</span>
                  )}
                </div>
                {l ? (
                  <>
                    <Row label="Started" value={formatTime(l.startedAt)} />
                    <Row
                      label="Lifts"
                      value={l.endsAt ? formatTime(l.endsAt) : "When someone lifts it"}
                    />
                    {l.endsAt && l.endsAt.getTime() > Date.now() ? (
                      <DurationBar
                        value={Date.now() - l.startedAt.getTime()}
                        max={l.endsAt.getTime() - l.startedAt.getTime()}
                        label="Lockdown time served, out of its length"
                        text={`Lifts ${untilText(l.endsAt.getTime() - Date.now())}`}
                        tone="alert"
                      />
                    ) : null}
                    <Row label="Invites" value={l.invitesPaused ? "Paused" : "Open"} />
                    <Row label="Reason" value={l.reason ?? "No reason given"} />
                    <form action={requestAction}>
                      <Hidden guildId={guild.id} kind="lockdown_end" />
                      <button type="submit" className="g-btn g-btn--primary">
                        Lift lockdown
                      </button>
                    </form>
                  </>
                ) : (
                  <>
                    <p className="g-help">
                      Locking stops @everyone talking in every channel; staff roles keep talking.
                    </p>
                    <details className="confirm">
                      <summary className="confirm__toggle g-btn g-btn--secondary">
                        Lock the server…
                      </summary>
                      <form action={requestAction} className="card-col">
                        <Hidden guildId={guild.id} kind="lockdown_start" />
                        <label className="g-field">
                          <span>Lift automatically after</span>
                          <select className="g-input" name="durationMinutes" defaultValue="60">
                            <option value="0">Don't: lift it by hand</option>
                            <option value="15">15 minutes</option>
                            <option value="30">30 minutes</option>
                            <option value="60">1 hour</option>
                            <option value="120">2 hours</option>
                            <option value="360">6 hours</option>
                            <option value="1440">24 hours</option>
                          </select>
                        </label>
                        <label className="check">
                          <input type="checkbox" name="pauseInvites" defaultChecked />
                          <span>Pause invites too</span>
                        </label>
                        <label className="g-field">
                          <span>Reason (shown in the alert)</span>
                          <input
                            className="g-input"
                            name="reason"
                            maxLength={200}
                            placeholder="Raid in progress"
                          />
                        </label>
                        <button type="submit" className="g-btn g-btn--danger">
                          Lock the server now
                        </button>
                      </form>
                    </details>
                  </>
                )}
              </section>
              <section className="g-card card-col" aria-labelledby="guards-title">
                <h2 className="card-title" id="guards-title">
                  Protections
                </h2>
                <SettingRows>
                  {guards.map((p) => (
                    <SettingRow
                      key={p.tab}
                      name={p.name}
                      help={p.help}
                      value={p.value}
                      off={p.off}
                      control={
                        <Link
                          className="g-btn g-btn--secondary g-btn--sm"
                          href={`${base}?tab=${p.tab}`}
                          aria-label={`Set up ${p.name}`}
                        >
                          Set up
                        </Link>
                      }
                    />
                  ))}
                </SettingRows>
              </section>
              <section
                className="g-card card-col"
                id="quarantine"
                aria-labelledby="quarantine-title"
              >
                <h2 className="card-title" id="quarantine-title">
                  Quarantined <span className="count">{quarantines.length}</span>
                </h2>
                {quarantines.length ? (
                  <ListRows>
                    {quarantines.map((q) => (
                      <li className="rec-row" key={q.id}>
                        <RecordSheet
                          id={`quarantine-${q.id}`}
                          title={q.userTag}
                          triggerLabel={`Open ${q.userTag}'s quarantine`}
                          row={
                            <RowInside
                              name={q.userTag}
                              detail={q.reason}
                              meta={`${q.kicked ? "bot kicked · " : ""}${ago(q.createdAt, now)}`}
                            />
                          }
                          foot={
                            q.kicked ? undefined : (
                              <button
                                type="submit"
                                form={`release-${q.id}`}
                                className="g-btn g-btn--primary"
                              >
                                Restore roles
                              </button>
                            )
                          }
                        >
                          <RecordFacts
                            facts={[
                              ["Why", q.reason],
                              ["Since", formatTime(q.createdAt)],
                              [
                                "Now",
                                q.kicked
                                  ? "The bot was kicked from the server"
                                  : "In the server without their roles",
                              ],
                            ]}
                          />
                          {q.kicked ? null : (
                            <form id={`release-${q.id}`} action={requestAction}>
                              <Hidden guildId={guild.id} kind="release_quarantine" />
                              <input type="hidden" name="id" value={q.id} />
                            </form>
                          )}
                        </RecordSheet>
                      </li>
                    ))}
                  </ListRows>
                ) : (
                  <p className="feed__empty">
                    Nobody. Admins anti-nuke stops land here until the owner or a trusted user
                    restores them.
                  </p>
                )}
              </section>
            </>
          }
          side={
            <>
              <AutoSaveCard
                id="backups"
                title="Backups"
                action={saveBackupWeekly}
                undo={undoChange}
                guildId={guild.id}
                stamp={stamp}
                saveLabel="Save"
                aside={<span className="count">{backups.length}</span>}
                footer={
                  <>
                    <p className="g-help">
                      Roles, channels and their permissions. A restore adds only what's missing.
                    </p>
                    <HowItWorks>
                      Categories are saved too. Restoring recreates only what's missing, so it's
                      safe after a nuke. Garrison keeps {backupsKept(ent)}{" "}
                      {backupsKept(ent) === 1 ? "backup" : "backups"}; only the owner can restore.
                    </HowItWorks>
                    <form action={requestAction} className="backup-now">
                      <Hidden guildId={guild.id} kind="backup_create" />
                      <button type="submit" className="g-btn g-btn--secondary">
                        Back up now
                      </button>
                    </form>
                    {backups.length ? (
                      <ListRows>
                        {backups.map((b) => {
                          const by =
                            b.kind === "weekly" ? "Weekly" : `By ${b.createdByName ?? "staff"}`;
                          const holds = `${b.roleCount} roles, ${b.channelCount} channels`;
                          return (
                            <li key={b.id} className="rec-row">
                              <RecordSheet
                                id={`backup-${b.id}`}
                                title={`Backup of ${formatTime(b.createdAt)}`}
                                triggerLabel={`Open the backup of ${formatTime(b.createdAt)}`}
                                row={
                                  <RowInside
                                    name={ago(b.createdAt, now)}
                                    detail={`${holds} · ${by.toLowerCase()}`}
                                    meta={b.restoredAt ? "restored" : undefined}
                                  />
                                }
                                foot={
                                  isOwner ? (
                                    <button
                                      type="submit"
                                      form={`restore-${b.id}`}
                                      className="g-btn g-btn--danger"
                                    >
                                      Restore what's missing
                                    </button>
                                  ) : undefined
                                }
                              >
                                <RecordFacts
                                  facts={[
                                    ["Holds", holds],
                                    ["Made", by],
                                    ...(b.restoredAt
                                      ? [["Restored", formatTime(b.restoredAt)] as [string, string]]
                                      : []),
                                  ]}
                                />
                                {isOwner ? (
                                  <form
                                    id={`restore-${b.id}`}
                                    action={requestAction}
                                    className="sheet-form"
                                  >
                                    <Hidden guildId={guild.id} kind="backup_restore" />
                                    <input type="hidden" name="backupId" value={b.id} />
                                    <p className="g-help">
                                      Recreates roles and channels from this backup that aren't in
                                      the server now. Nothing that's there is changed.
                                    </p>
                                  </form>
                                ) : (
                                  <p className="g-help">Only the server owner can restore it.</p>
                                )}
                              </RecordSheet>
                            </li>
                          );
                        })}
                      </ListRows>
                    ) : (
                      <p className="feed__empty">
                        No backups yet. Take one now, before you need it.
                      </p>
                    )}
                  </>
                }
              >
                <label className="switch">
                  <input
                    type="checkbox"
                    name="backupWeekly"
                    defaultChecked={g?.backupWeekly ?? false}
                    disabled={!ent["backups.weekly"] && !g?.backupWeekly}
                  />
                  <span className="switch__text">
                    <span className="field-label">
                      Back up every week by itself <ProTag on={ent["backups.weekly"]} />
                    </span>
                  </span>
                </label>
              </AutoSaveCard>
            </>
          }
        />
      </TabPanel>
      <TabPanel id="antiraid" tabs={SECURITY_TABS}>
        <SetupLayout index={false}>
          <AutoSaveCard
            {...raid}
            id="anti-raid"
            title="Anti-raid"
            saveLabel="Save anti-raid"
            fields={["antiRaidEnabled"]}
            footer={
              <SettingRows>
                <SettingRow
                  name="What counts as a raid"
                  help="People joining faster than this."
                  value={`${joins} joins in ${seconds} s`}
                  off={!raidOn}
                  control={
                    <EditSheet
                      {...raid}
                      id="raid-rule-edit"
                      openFor="anti-raid"
                      title="What counts as a raid"
                      trigger="Edit"
                      triggerLabel="Edit what counts as a raid"
                      fields={["raidJoinCount", "raidWindowSeconds"]}
                      saveLabel="Save rule"
                    >
                      <div className="sheet-form">
                        <PresetFill
                          name="_raid"
                          label="A raid is"
                          current={{ raidJoinCount: joins, raidWindowSeconds: seconds }}
                          options={[
                            {
                              value: "relaxed",
                              label: "Relaxed",
                              line: "20 joins in 30 s",
                              fills: { raidJoinCount: 20, raidWindowSeconds: 30 },
                            },
                            {
                              value: "balanced",
                              label: "Balanced",
                              line: "10 joins in 30 s",
                              fills: { raidJoinCount: 10, raidWindowSeconds: 30 },
                              recommended: true,
                            },
                            {
                              value: "strict",
                              label: "Strict",
                              line: "5 in 30 s, for small servers",
                              fills: { raidJoinCount: 5, raidWindowSeconds: 30 },
                            },
                          ]}
                        />
                        {/* The rule reads as a sentence, its numbers in place. */}
                        <p className="rule-line">
                          It's a raid when{" "}
                          <label className="rule-line__num">
                            <span className="sr-only">Joins</span>
                            <input
                              className="g-input"
                              id="raidJoinCount"
                              name="raidJoinCount"
                              type="number"
                              min={3}
                              max={200}
                              defaultValue={joins}
                            />
                          </label>{" "}
                          or more people join within{" "}
                          <label className="rule-line__num">
                            <span className="sr-only">Within seconds</span>
                            <input
                              className="g-input"
                              id="raidWindowSeconds"
                              name="raidWindowSeconds"
                              type="number"
                              min={5}
                              max={600}
                              defaultValue={seconds}
                            />
                          </label>{" "}
                          seconds.
                        </p>
                      </div>
                    </EditSheet>
                  }
                />
                <SettingRow
                  name="On a raid"
                  help={
                    locks
                      ? unlock
                        ? `Pauses invites too. Unlocks by itself after ${unlock} min.`
                        : "Pauses invites too. Stays locked until someone lifts it."
                      : "Staff decide what to do."
                  }
                  value={locks ? "Locks the server" : "Alert only"}
                  off={!raidOn}
                  control={
                    <EditSheet
                      {...raid}
                      id="raid-response-edit"
                      title="On a raid"
                      trigger="Edit"
                      triggerLabel="Edit what happens on a raid"
                      fields={["raidResponse", "autoUnlockMinutes"]}
                      saveLabel="Save"
                    >
                      <div className="sheet-form">
                        <PresetCards
                          name="raidResponse"
                          label="Garrison should"
                          value={g?.raidResponse ?? "lockdown"}
                          options={[
                            {
                              value: "lockdown",
                              label: "Lock down",
                              does: "Lock the server and pause invites",
                              about:
                                "New members can't talk until it unlocks. Right for almost every server.",
                              recommended: true,
                            },
                            {
                              value: "alert",
                              label: "Alert only",
                              does: "Post an alert, change nothing",
                              about:
                                "Staff decide what to do. For servers that would rather never lock.",
                            },
                          ]}
                        />
                        <label className="g-field" htmlFor="autoUnlockMinutes">
                          <span>Unlock after (minutes)</span>
                          <input
                            className="g-input"
                            id="autoUnlockMinutes"
                            name="autoUnlockMinutes"
                            type="number"
                            min={0}
                            max={1440}
                            defaultValue={unlock}
                          />
                          <RecValue field="autoUnlockMinutes" value={15} initial={unlock} />
                          <span className="g-help">0 keeps it locked until someone lifts it.</span>
                        </label>
                      </div>
                    </EditSheet>
                  }
                />
                <SettingRow
                  name="Flag new accounts"
                  help="An alert when a very new Discord account joins."
                  value={
                    flagDays ? `Under ${flagDays} ${flagDays === 1 ? "day" : "days"} old` : "Off"
                  }
                  off={!flagDays || !raidOn}
                  control={
                    <EditSheet
                      {...raid}
                      id="flag-edit"
                      title="Flag new accounts"
                      trigger="Edit"
                      triggerLabel="Edit which new accounts are flagged"
                      fields={["flagAccountAgeDays"]}
                      saveLabel="Save"
                      narrow
                    >
                      <label className="g-field" htmlFor="flagAccountAgeDays">
                        <span>Accounts under (days old)</span>
                        <input
                          className="g-input"
                          id="flagAccountAgeDays"
                          name="flagAccountAgeDays"
                          type="number"
                          min={0}
                          max={365}
                          defaultValue={flagDays}
                        />
                        <RecValue field="flagAccountAgeDays" value={7} initial={flagDays} />
                        <span className="g-help">0 flags nobody.</span>
                      </label>
                    </EditSheet>
                  }
                />
                <SettingRow
                  name="Alert channel"
                  help="Raids, flagged accounts, lockdowns and anti-nuke."
                  value={
                    alerts ? `#${alerts}` : g?.alertChannelId ? "Deleted channel" : "Moderation log"
                  }
                  off={!alerts}
                  warn={
                    g?.alertChannelId && channels.length && !alerts
                      ? "That channel was deleted. Pick another."
                      : null
                  }
                  control={
                    <EditSheet
                      {...raid}
                      id="alert-channel-edit"
                      title="Alert channel"
                      trigger="Edit"
                      triggerLabel="Edit the alert channel"
                      fields={["alertChannelId"]}
                      saveLabel="Save channel"
                      narrow
                    >
                      <label className="g-field" htmlFor="alertChannelId">
                        <span className="field-label">Post alerts in</span>
                        <ChannelSelect
                          name="alertChannelId"
                          value={g?.alertChannelId ?? null}
                          channels={channels}
                          none="Use the moderation log channel"
                        />
                      </label>
                    </EditSheet>
                  }
                />
                <SettingRow
                  name="Staff roles"
                  help="They keep talking during a lockdown."
                  value={
                    staffRoles ? `${staffRoles} ${staffRoles === 1 ? "role" : "roles"}` : "None"
                  }
                  off={!staffRoles}
                  control={
                    <EditSheet
                      {...raid}
                      id="staff-roles-edit"
                      title="Staff roles"
                      about="They keep talking during a lockdown. Up to 10."
                      trigger="Edit"
                      triggerLabel="Edit the staff roles"
                      fields={["staffRoleIds"]}
                      saveLabel="Save roles"
                    >
                      <CheckList
                        name="staffRoleIds"
                        label="Roles"
                        value={g?.staffRoleIds ?? []}
                        options={roles.map((r) => ({ id: r.id, label: `@${r.name}` }))}
                      />
                    </EditSheet>
                  }
                />
              </SettingRows>
            }
          >
            <p className="g-help">
              Watches how fast people join. Too many too fast is a raid, and Garrison answers it the
              way you pick here.
            </p>
          </AutoSaveCard>
        </SetupLayout>
      </TabPanel>
      <TabPanel id="verification" tabs={SECURITY_TABS}>
        {waiting.length ? answersCard : null}
        {/* Its fields are in the canvas's Verify button panel. */}
        <form id="post-verify-form" action={requestAction} hidden>
          <Hidden guildId={guild.id} kind="post_verify_panel" />
        </form>
        <VerifyFlow
          guildId={guild.id}
          saved={{
            roleId: g?.verifyRoleId ?? "",
            web: g?.verifyWeb ?? false,
            minAge: g?.verifyMinAccountAgeDays ?? 0,
            intro: g?.verifyIntro ?? "",
            questions: readVerifyQuestions(g?.verifyQuestions),
            review: g?.verifyReview ?? false,
            channelId: g?.verifyAnswersChannelId ?? "",
          }}
          places={{
            channels: channels.map((c) => ({ id: c.id, name: c.name })),
            roles: roles.map((r) => ({
              id: r.id,
              name: r.name,
              safe: !r.managed && !isDangerousRole(r.permissions),
            })),
          }}
        />
        {waiting.length ? null : answersCard}
      </TabPanel>
      <TabPanel id="antinuke" tabs={SECURITY_TABS}>
        <SetupLayout index={false}>
          <section className="g-card card-col" id="anti-nuke" aria-labelledby="anti-nuke-title">
            <div className="card-head">
              <h2 className="card-title" id="anti-nuke-title">
                Anti-nuke
              </h2>
              {isOwner ? (
                <NukeSheet
                  guildId={guild.id}
                  on={nukeOn}
                  deletions={deletions}
                  bans={bans}
                  trusted={trusted}
                />
              ) : (
                <span className="g-badge">Owner only</span>
              )}
            </div>
            <SettingRows>
              <SettingRow
                name="Stops a rogue admin"
                help="Takes their roles when they mass-delete or mass-ban, until you or a trusted user restores them."
                value={nukeOn ? "On" : "Off"}
                off={!nukeOn}
              />
              <SettingRow
                name="Steps in at"
                value={`${deletions} deletions or ${bans} bans a minute`}
                off={!nukeOn}
              />
              <SettingRow
                name="Trusted users"
                help="Never acted on."
                value={trusted.length ? String(trusted.length) : "Nobody"}
                off={!trusted.length}
              />
            </SettingRows>
            {isOwner ? null : (
              <p className="g-help">
                Only the server owner can change anti-nuke, so a compromised admin can't switch it
                off first.
              </p>
            )}
          </section>
        </SetupLayout>
      </TabPanel>
    </>
  );
}

/**
 * Anti-nuke's settings go to Garrison as a request, not a save: it asks Discord who owns the
 * server before anything changes. So they're one form, sent whole.
 */
function NukeSheet({
  guildId,
  on,
  deletions,
  bans,
  trusted,
}: {
  guildId: string;
  on: boolean;
  deletions: number;
  bans: number;
  trusted: string[];
}) {
  return (
    <RecordSheet
      id="anti-nuke-edit"
      openFor="anti-nuke"
      title="Anti-nuke"
      about="Garrison checks with Discord that you own the server before it changes."
      button={{ label: "Edit", small: true }}
      triggerLabel="Edit anti-nuke"
      wide
      foot={
        <button type="submit" form="anti-nuke-form" className="g-btn g-btn--primary">
          Save anti-nuke
        </button>
      }
    >
      <form
        id="anti-nuke-form"
        action={requestAction}
        className="sheet-form"
        key={JSON.stringify([on, deletions, bans, trusted])}
      >
        <Hidden guildId={guildId} kind="anti_nuke" />
        <Switch
          name="enabled"
          defaultChecked={on}
          label="Take a rogue admin's roles when they mass-delete or mass-ban"
          recommended
        />
        <PresetFill
          name="_nuke"
          label="Steps in at"
          current={{ deleteThreshold: deletions, banThreshold: bans }}
          options={[
            {
              value: "relaxed",
              label: "Relaxed",
              line: "6 deletions or 10 bans a minute",
              fills: { deleteThreshold: 6, banThreshold: 10 },
            },
            {
              value: "balanced",
              label: "Balanced",
              line: "3 deletions or 5 bans a minute",
              fills: { deleteThreshold: 3, banThreshold: 5 },
              recommended: true,
            },
            {
              value: "strict",
              label: "Strict",
              line: "2 or 3",
              fills: { deleteThreshold: 2, banThreshold: 3 },
            },
          ]}
        />
        <div className="field-row">
          <label className="g-field" htmlFor="deleteThreshold">
            <span>Deletions a minute</span>
            <input
              className="g-input"
              id="deleteThreshold"
              name="deleteThreshold"
              type="number"
              min={2}
              max={50}
              defaultValue={deletions}
            />
          </label>
          <label className="g-field" htmlFor="banThreshold">
            <span>Bans a minute</span>
            <input
              className="g-input"
              id="banThreshold"
              name="banThreshold"
              type="number"
              min={2}
              max={100}
              defaultValue={bans}
            />
          </label>
        </div>
        <fieldset className="g-field checklist">
          <legend className="checklist__legend">Trusted user IDs (never acted on)</legend>
          <ListField
            name="trustedIds"
            noun="user ID"
            defaultItems={trusted}
            max={10}
            maxLength={20}
            inputMode="numeric"
            placeholder="123456789012345678"
          />
          <span className="g-help">
            In Discord: Settings → Advanced → Developer Mode, then right-click a member → Copy User
            ID.
          </span>
        </fieldset>
      </form>
    </RecordSheet>
  );
}
