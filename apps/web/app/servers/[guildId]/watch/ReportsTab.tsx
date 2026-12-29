import {
  type MemberReport,
  REPORT_STATUS_LABEL,
  REPORT_STATUSES,
  type ReportSettings,
  type ReportStatus,
} from "@garrison/db";
import { AutoSaveCard } from "@/components/AutoSave";
import { EmptyState } from "@/components/EmptyState";
import { ListHead } from "@/components/ListHead";
import { ListRow, ListRows } from "@/components/ListRow";
import { SettingRow, SettingRows } from "@/components/SettingRow";
import { ChannelSelect } from "@/components/settings";
import { ago } from "../parley/when";
import { undoChange } from "../settings/actions";
import { dismissReport, saveReports } from "./actions";

const BADGE: Record<ReportStatus, string> = {
  open: "g-badge--caution",
  dismissed: "g-badge--off",
  warned: "g-badge--intel",
  timed_out: "g-badge--alert",
  message_deleted: "g-badge--go",
};

/** Reports members sent, and where they go. */
export function ReportsTab({
  guildId,
  settings,
  reports,
  filter,
  channels,
  roles,
  logChannelId,
  now,
}: {
  guildId: string;
  settings: ReportSettings;
  reports: MemberReport[];
  filter: ReportStatus | null;
  channels: { id: string; name: string }[];
  roles: { id: string; name: string }[];
  logChannelId: string | null;
  now: number;
}) {
  const channel = channels.find((c) => c.id === (settings.channelId ?? logChannelId));
  const role = roles.find((r) => r.id === settings.staffRoleId);
  const base = `/servers/${guildId}/watch?tab=reports`;
  const saves = {
    action: saveReports,
    undo: undoChange,
    guildId,
    stamp: settings.updatedAt.getTime(),
  };
  return (
    <>
      <AutoSaveCard
        {...saves}
        id="report-settings"
        title="Where reports go"
        saveLabel="Save report settings"
        fields={["enabled", "channelId", "staffRoleId"]}
      >
        <SettingRows>
          <SettingRow
            name="Reports"
            help="When this is off, Report message and /report tell members reports aren't on."
            htmlFor="reports-enabled"
            control={
              <label className="switch">
                <input
                  id="reports-enabled"
                  type="checkbox"
                  name="enabled"
                  defaultChecked={settings.enabled}
                />
              </label>
            }
          />
          <SettingRow
            name="Staff channel"
            help="Leave this empty to use the moderation log channel."
            value={channel ? `#${channel.name}` : "Not picked"}
            off={!channel}
            control={
              <ChannelSelect
                name="channelId"
                value={settings.channelId}
                channels={channels}
                none="Use the moderation log"
              />
            }
          />
          <SettingRow
            name="Notify"
            help="Garrison pings this role on each new report."
            value={role ? `@${role.name}` : "Nobody pinged"}
            off={!role}
            control={
              <select
                className="g-input"
                name="staffRoleId"
                defaultValue={settings.staffRoleId ?? ""}
                aria-label="Staff role to notify"
              >
                <option value="">Don't ping a role</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    @{r.name}
                  </option>
                ))}
              </select>
            }
          />
        </SettingRows>
      </AutoSaveCard>
      <div className="g-card" style={{ marginTop: "1.25rem" }}>
        <ListHead
          title="Reports"
          count={String(reports.length)}
          current={filter ?? "all"}
          filters={[
            { key: "all", href: base, label: "All" },
            ...REPORT_STATUSES.map((s) => ({
              key: s,
              href: `${base}&status=${s}`,
              label: REPORT_STATUS_LABEL[s],
            })),
          ]}
        />
        {reports.length ? (
          <ListRows tags="wide">
            {reports.map((r) => (
              <ListRow
                key={r.id}
                lead={
                  <span className={`g-badge ${BADGE[r.status]}`}>
                    {REPORT_STATUS_LABEL[r.status]}
                  </span>
                }
                name={`${r.targetTag} · ${r.reason}`}
                detail={`From ${r.reporterTag}${r.snippet ? ` · ${r.snippet}` : ""}`}
                meta={
                  <>
                    {ago(r.createdAt, now)}
                    {r.status === "open" ? (
                      <form action={dismissReport}>
                        <input type="hidden" name="guildId" value={guildId} />
                        <input type="hidden" name="reportId" value={r.id} />
                        <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                          Dismiss
                        </button>
                      </form>
                    ) : null}
                  </>
                }
              />
            ))}
          </ListRows>
        ) : (
          <EmptyState
            mark="inbox"
            title={filter ? "None with that status" : "No reports yet"}
            compact
          >
            Members report a message or a person with Report message, Report user, or /report. Each
            one lands here and in the staff channel.
          </EmptyState>
        )}
      </div>
    </>
  );
}
