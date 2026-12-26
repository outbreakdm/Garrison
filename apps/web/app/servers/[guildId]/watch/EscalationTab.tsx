import type { getOverview, listEscalationRules } from "@garrison/db";
import { AddRow } from "@/components/AddRow";
import { AutoSaveCard } from "@/components/AutoSave";
import { CopyButton } from "@/components/CopyButton";
import { EditSheet } from "@/components/EditSheet";
import { SetupLayout } from "@/components/PageLayouts";
import { RowSwitch, SettingEmpty, SettingRow, SettingRows } from "@/components/SettingRow";
import { ChannelSelect } from "@/components/settings";
import {
  durationText,
  LADDER_DURATIONS,
  LADDER_MAX_STEPS,
  LADDER_WINDOWS,
  windowText,
} from "@/lib/settings-schema";
import { saveLadder, saveWatch, undoChange } from "../settings/actions";

type Rule = Awaited<ReturnType<typeof listEscalationRules>>[number];
type Watch = Awaited<ReturnType<typeof getOverview>>["watch"];

const ACTION_LABEL = { timeout: "Timeout", kick: "Kick", ban: "Ban" } as const;

/** What happens around a case: where it's posted, how members hear of it, and the ladder. */
export function EscalationTab({
  guildId,
  watch: w,
  rules,
  channels,
  appealsOn,
  appealUrl,
}: {
  guildId: string;
  watch: Watch;
  rules: Rule[];
  channels: { id: string; name: string }[];
  appealsOn: boolean;
  appealUrl: string;
}) {
  const log = channels.find((c) => c.id === w?.logChannelId);
  const saves = {
    action: saveWatch,
    undo: undoChange,
    guildId,
    stamp: w?.updatedAt.getTime() ?? 0,
  };
  const first = rules[0]?.warnCount ?? 0;
  const ladder = (
    <EditSheet
      id="ladder-edit"
      openFor="edit-ladder"
      title="Escalation ladder"
      about={`Up to ${LADDER_MAX_STEPS} steps. Leave a step's warnings blank to remove it.`}
      trigger={rules.length ? "Edit" : "Add a step"}
      triggerLabel={rules.length ? "Edit the escalation ladder" : undefined}
      action={saveLadder}
      undo={undoChange}
      guildId={guildId}
      stamp={rules
        .map((r) => `${r.warnCount}:${r.windowMinutes}:${r.action}:${r.durationSeconds}`)
        .join("|")}
      saveLabel="Save ladder"
    >
      <LadderFields rules={rules} />
    </EditSheet>
  );
  return (
    <SetupLayout>
      <AutoSaveCard
        {...saves}
        id="settings"
        title="Cases and appeals"
        saveLabel="Save case settings"
        fields={["dmMembers", "appealsEnabled"]}
        footer={
          <SettingRows>
            <SettingRow
              name="Post every case in"
              help="A staff channel, with who did it and an Undo button."
              value={log ? `#${log.name}` : w?.logChannelId ? "Deleted channel" : "Not posted"}
              off={!log}
              warn={
                w?.logChannelId && channels.length && !log
                  ? "That channel was deleted, so cases aren't posted. Pick another."
                  : null
              }
              control={
                <EditSheet
                  {...saves}
                  id="log-channel-edit"
                  openFor="settings"
                  title="Post every case in"
                  trigger={log ? "Edit" : "Pick a channel"}
                  triggerLabel={log ? "Edit where cases are posted" : undefined}
                  fields={["logChannelId"]}
                  saveLabel="Save channel"
                  narrow
                >
                  <label className="g-field" htmlFor="logChannelId">
                    <span className="field-label">Channel</span>
                    <ChannelSelect
                      name="logChannelId"
                      value={w?.logChannelId ?? null}
                      channels={channels}
                      none="Don't post cases"
                    />
                    <span className="g-help">Only staff should see it.</span>
                  </label>
                </EditSheet>
              }
            />
            <SettingRow
              name="How to appeal"
              help={w?.appealText ? `“${w.appealText}”` : "The last line of every moderation DM."}
              value={w?.appealText ? "Your text" : "Standard text"}
              off={!w?.appealText}
              control={
                <EditSheet
                  {...saves}
                  id="appeal-text-edit"
                  title="How to appeal"
                  about="The last line of every moderation DM."
                  trigger="Edit"
                  triggerLabel="Edit how to appeal"
                  fields={["appealText"]}
                  saveLabel="Save text"
                  narrow
                >
                  <label className="g-field" htmlFor="appealText">
                    <span className="field-label">Text</span>
                    <textarea
                      className="g-input"
                      id="appealText"
                      name="appealText"
                      maxLength={300}
                      rows={3}
                      defaultValue={w?.appealText ?? ""}
                    />
                    <span className="g-help">
                      300 characters.{" "}
                      {appealsOn
                        ? "Blank: a link to the appeal page."
                        : "Blank: Garrison's standard text."}
                    </span>
                  </label>
                </EditSheet>
              }
            />
          </SettingRows>
        }
      >
        <SettingRows>
          <SettingRow
            name="DM members when they're moderated"
            help="They get the action, the reason and how to appeal."
            htmlFor="dm-members"
            control={
              <RowSwitch id="dm-members" name="dmMembers" defaultChecked={w?.dmMembers ?? true} />
            }
          />
          <SettingRow
            name="Take appeals on their own page"
            help={
              appealsOn ? (
                <span className="appeal-link">
                  <a href={appealUrl} target="_blank" rel="noreferrer">
                    Open the page
                  </a>
                  <CopyButton text={appealUrl} />
                </span>
              ) : (
                "Members sign in with Discord and write to you. You answer here."
              )
            }
            htmlFor="appeals-on"
            control={<RowSwitch id="appeals-on" name="appealsEnabled" defaultChecked={appealsOn} />}
          />
        </SettingRows>
      </AutoSaveCard>

      <section className="g-card card-col" id="edit-ladder" aria-labelledby="ladder-title">
        <div className="card-head">
          <h2 className="card-title" id="ladder-title">
            Escalation ladder
          </h2>
          {rules.length ? ladder : null}
        </div>
        {rules.length ? (
          <>
            <p className="g-help">
              Happens by itself when a member's active warnings reach a step. Undone warnings don't
              count.
            </p>
            <SettingRows>
              {first > 1 ? (
                <SettingRow
                  name={first === 2 ? "1 warning" : `1 to ${first - 1} warnings`}
                  value="Recorded"
                  off
                />
              ) : null}
              {rules.map((r) => (
                <SettingRow
                  key={r.id}
                  name={`${r.warnCount} ${r.warnCount === 1 ? "warning" : "warnings"}`}
                  help={`Within ${windowText(r.windowMinutes)}.`}
                  value={`${ACTION_LABEL[r.action]}${
                    r.action === "timeout" && r.durationSeconds
                      ? ` ${durationText(r.durationSeconds)}`
                      : ""
                  }`}
                />
              ))}
            </SettingRows>
          </>
        ) : (
          <SettingEmpty action={ladder}>
            Time out, kick or ban by itself once a member collects enough warnings. Without steps,
            warnings are only recorded.
          </SettingEmpty>
        )}
      </section>
    </SetupLayout>
  );
}

/** The steps set, plus spares "Add a step" shows one at a time. */
function LadderFields({ rules }: { rules: Rule[] }) {
  return (
    <div className="sheet-form">
      <div className="sheet-rows" id="ladder-rows">
        {Array.from({ length: LADDER_MAX_STEPS }, (_, i) => {
          const r = rules[i];
          return (
            <fieldset key={r?.id ?? `new-${i}`} className="ladder-row" hidden={i > rules.length}>
              <legend className="sr-only">Step {i + 1}</legend>
              <label className="g-field">
                <span>Warnings</span>
                <input
                  className="g-input"
                  name={`step${i}_warns`}
                  type="number"
                  min={1}
                  max={50}
                  defaultValue={r?.warnCount ?? ""}
                />
              </label>
              <label className="g-field">
                <span>Within</span>
                <select
                  className="g-input"
                  name={`step${i}_window`}
                  defaultValue={String(r?.windowMinutes ?? 1440)}
                >
                  {LADDER_WINDOWS.map((m) => (
                    <option key={m} value={m}>
                      {windowText(m)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="g-field">
                <span>Then</span>
                <select className="g-input" name={`step${i}_action`} defaultValue={r?.action ?? ""}>
                  <option value="">No step</option>
                  <option value="timeout">Timeout</option>
                  <option value="kick">Kick</option>
                  <option value="ban">Ban</option>
                </select>
              </label>
              <label className="g-field">
                <span>Timeout for</span>
                <select
                  className="g-input"
                  name={`step${i}_duration`}
                  defaultValue={String(r?.durationSeconds ?? 3600)}
                >
                  {LADDER_DURATIONS.map((d) => (
                    <option key={d} value={d}>
                      {durationText(d)}
                    </option>
                  ))}
                </select>
              </label>
            </fieldset>
          );
        })}
      </div>
      <AddRow list="ladder-rows" label="Add a step" />
    </div>
  );
}
