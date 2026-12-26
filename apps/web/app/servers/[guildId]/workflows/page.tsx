import {
  countWorkflowRuns,
  entitlements,
  getGuildPlan,
  getOpsTimezone,
  getWorkflows,
  listWorkflowRuns,
  readManySettings,
  readWorkflows,
  WORKFLOW_LIMITS,
  type Workflow,
  type WorkflowEvent,
  workflowLimit,
  workflowTargets,
  workflowWords,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { EditSheet } from "@/components/EditSheet";
import { formatShort } from "@/components/format";
import { HowItWorks } from "@/components/HowItWorks";
import { PlusIcon } from "@/components/ListHead";
import { ListRow, ListRows } from "@/components/ListRow";
import { HeadStatus } from "@/components/ModuleHead";
import { ActivityLayout } from "@/components/PageLayouts";
import { SettingEmpty, SettingRow, SettingRows } from "@/components/SettingRow";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import { undoChange } from "../settings/actions";
import { removeWorkflow, saveWorkflow } from "./actions";
import { type WorkflowDraft, WorkflowFields } from "./WorkflowFields";

export const metadata: Metadata = { title: "Workflows" };

const BLANK: WorkflowDraft = {
  id: "",
  name: "",
  enabled: true,
  event: "member_joins",
  arg: "",
  conditions: [],
  steps: [{ kind: "post", text: "" }],
};

/** Starts for a new one: everything but this server's own channels and roles. */
const IDEAS: { key: string; about: string; draft: WorkflowDraft }[] = [
  {
    key: "missed-raid",
    about: "The officers get a ping with who and which raid.",
    draft: {
      ...BLANK,
      name: "Tell officers about a missed raid",
      event: "raid_missed",
      steps: [{ kind: "post", text: "{user} missed {what}." }],
    },
  },
  {
    key: "proven-character",
    about: "Linking a WoW character through Battle.net gives a role.",
    draft: {
      ...BLANK,
      name: "Role for a proven character",
      event: "account_linked",
      arg: "wow",
      steps: [{ kind: "give_role", roleId: "", hours: null }],
    },
  },
  {
    key: "new-account",
    about: "Staff hear about a join from an account under a week old.",
    draft: {
      ...BLANK,
      name: "Flag brand-new accounts",
      conditions: [{ kind: "account_younger", value: "7" }],
      steps: [{ kind: "post", text: "{user} joined with an account under a week old." }],
    },
  },
  {
    key: "booster",
    about: "A public thank-you, and a DM.",
    draft: {
      ...BLANK,
      name: "Thank boosters",
      event: "boosts",
      steps: [
        { kind: "post", text: "{user} just boosted {server}. Thank you!" },
        { kind: "dm", text: "Thanks for boosting {server}, {name}." },
      ],
    },
  },
];

const draftOf = (w: Workflow): WorkflowDraft => ({ ...w, arg: w.arg ?? "" });

/** When → if → then, as one readable line. */
function Line({ words }: { words: ReturnType<typeof workflowWords> }) {
  return (
    <span className="flow-line">
      <span>{words.when}</span>
      {words.conditions.length ? <span>if {words.conditions.join(" and ")}</span> : null}
      {words.steps.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps have no id, and this list is static
        <span key={i} className="flow-line__step">
          {s}
        </span>
      ))}
    </span>
  );
}

export default async function WorkflowsPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "workflows");
  const db = await getDb();
  const week = new Date(Date.now() - 7 * 86_400_000);
  const [raw, plan, runs, counts, channels, allRoles, settings, tz, flash] = await Promise.all([
    getWorkflows(db, guild.id),
    getGuildPlan(db, guild.id),
    listWorkflowRuns(db, guild.id, 12),
    countWorkflowRuns(db, guild.id, week),
    listTextChannels(guild.id).catch(() => []),
    listGuildRoles(guild.id).catch(() => []),
    readManySettings(db, guild.id, ["ops", "gatehouse", "ranks"]),
    getOpsTimezone(db, guild.id),
    readFlash(),
  ]);
  const ent = entitlements(plan);
  const list = readWorkflows(raw);
  const limit = workflowLimit(ent);
  const full = list.length >= limit;
  const on = list.slice(0, limit).filter((w) => w.enabled).length;

  const places = {
    channels: channels.map((c) => ({ id: c.id, name: c.name })),
    roles: allRoles.map((r) => ({
      id: r.id,
      name: r.name,
      safe: !r.managed && !isDangerousRole(r.permissions),
    })),
  };
  const nameOf = (id: string) => {
    const channel = channels.find((c) => c.id === id);
    if (channel) return `#${channel.name}`;
    const role = allRoles.find((r) => r.id === id);
    return role ? `@${role.name}` : "something deleted";
  };

  // What some events wait for. Said in the popup and on the row, so none looks on but never runs.
  const needs: Partial<Record<WorkflowEvent, string>> = {};
  if (!ent["ops.attendance"])
    needs.raid_missed = "Garrison only knows who missed a raid with attendance, part of Pro.";
  else if (settings.get("ops")?.trackAttendance !== true)
    needs.raid_missed = "Turn on attendance under Groups and raids, or Garrison can't tell.";
  if (!settings.get("gatehouse")?.verifyRoleId)
    needs.member_verified = "Verification is off. Set it up under Security first.";
  if (settings.get("ranks")?.enabled !== true)
    needs.level_reached = "Leveling is off, so nobody reaches a level.";

  /** Why a saved one can't work as it is. */
  const problem = (w: Workflow) => {
    const t = workflowTargets(w);
    if (channels.length && t.channels.some((id) => !channels.some((c) => c.id === id)))
      return "A channel it uses was deleted. Pick another.";
    if (
      allRoles.length &&
      [...t.gives, ...t.names].some((id) => !allRoles.some((r) => r.id === id))
    )
      return "A role it uses was deleted. Pick another.";
    return needs[w.event] ?? null;
  };

  const saves = { action: saveWorkflow, undo: undoChange, guildId: guild.id };
  const adder = (key: string, draft: WorkflowDraft, title: string, primary: boolean) =>
    full ? (
      <button
        type="button"
        className="g-btn g-btn--secondary g-btn--sm"
        disabled
        title={`${list.length} of ${limit} used${limit < WORKFLOW_LIMITS.max ? `. Pro keeps ${WORKFLOW_LIMITS.max}` : ""}.`}
      >
        {primary ? (
          <>
            <PlusIcon /> New workflow
          </>
        ) : (
          "Use it"
        )}
      </button>
    ) : (
      <EditSheet
        {...saves}
        id={`new-${key}`}
        title={title}
        trigger={
          primary ? (
            <>
              <PlusIcon /> New workflow
            </>
          ) : (
            "Use it"
          )
        }
        triggerLabel={primary ? undefined : `Use the idea: ${draft.name}`}
        stamp={`new-${list.length}`}
        saveLabel="Add workflow"
        adds
        openFor={primary ? "new" : undefined}
        lazy
      >
        <WorkflowFields draft={draft} places={places} needs={needs} />
      </EditSheet>
    );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Workflows</h1>
          <p>When something happens, Garrison acts by itself.</p>
          <HowItWorks>
            Each one has a start, conditions if you want them, and what Garrison does, in order. A
            workflow never warns, kicks or bans, never gives a role with staff powers, and never
            sets off another workflow. It runs at most once a minute for the same member.
          </HowItWorks>
        </div>
        <HeadStatus
          on={on > 0}
          word={null}
          text={on ? `${on} of ${list.length} on` : list.length ? "All off" : "None yet"}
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

      <ActivityLayout
        main={
          <>
            <section className="g-card" id="workflows" aria-labelledby="flows-title">
              <div className="card-head">
                <h2 className="card-title" id="flows-title">
                  Your workflows
                </h2>
                <span className="count">
                  {list.length} of {limit}
                </span>
                {adder("workflow", BLANK, "New workflow", true)}
              </div>
              {list.length ? (
                <SettingRows>
                  {list.map((w, i) => {
                    const n = counts.get(w.id)?.runs ?? 0;
                    const paused = i >= limit;
                    return (
                      <SettingRow
                        key={w.id}
                        name={w.name}
                        help={<Line words={workflowWords(w, nameOf)} />}
                        warn={w.enabled && !paused ? problem(w) : null}
                        value={
                          paused
                            ? "Paused"
                            : !w.enabled
                              ? "Off"
                              : n
                                ? `${n.toLocaleString("en-US")} run${n === 1 ? "" : "s"} · 7 d`
                                : "On"
                        }
                        off={paused || !w.enabled}
                        control={
                          <EditSheet
                            {...saves}
                            id={`flow-${w.id}`}
                            title={w.name}
                            trigger="Edit"
                            triggerLabel={`Edit ${w.name}`}
                            stamp={contentKey(w)}
                            saveLabel="Save"
                            remove={{
                              label: "Delete",
                              ask: `Delete ${w.name}?`,
                              action: removeWorkflow,
                            }}
                            lazy
                          >
                            <WorkflowFields draft={draftOf(w)} places={places} needs={needs} />
                          </EditSheet>
                        }
                      />
                    );
                  })}
                </SettingRows>
              ) : (
                <SettingEmpty>
                  Nothing here yet. Start from an idea below, or{" "}
                  <Link href={`/servers/${guild.id}/quartermaster`}>ask the AI assistant</Link> for
                  one in your own words.
                </SettingEmpty>
              )}
            </section>

            <section className="g-card" id="ideas" aria-labelledby="ideas-title">
              <h2 className="card-title" id="ideas-title">
                Ideas to start from
              </h2>
              <SettingRows>
                {IDEAS.map((idea) => (
                  <SettingRow
                    key={idea.key}
                    name={idea.draft.name}
                    help={idea.about}
                    control={adder(idea.key, idea.draft, idea.draft.name, false)}
                  />
                ))}
              </SettingRows>
            </section>
          </>
        }
        side={
          <section className="g-card" id="runs" aria-labelledby="runs-title">
            <h2 className="card-title" id="runs-title">
              Recent runs
            </h2>
            {runs.length ? (
              <ListRows>
                {runs.map((r) => (
                  <ListRow
                    key={r.id}
                    name={r.username}
                    detail={
                      <>
                        {r.workflowName}
                        {r.problem ? <span className="flow-problem">{r.problem}</span> : null}
                      </>
                    }
                    meta={formatShort(r.createdAt, tz)}
                  />
                ))}
              </ListRows>
            ) : (
              <p className="g-help">
                Each time one runs, it shows here with who it ran for. Kept 30 days.
              </p>
            )}
          </section>
        }
      />
    </>
  );
}
