import { getFunSettings, getFunState, listBirthdays } from "@garrison/db";
import type { Metadata } from "next";
import { AutoSaveCard } from "@/components/AutoSave";
import { EditSheet } from "@/components/EditSheet";
import { HowItWorks } from "@/components/HowItWorks";
import { ListRow, ListRows } from "@/components/ListRow";
import { HeadStatus } from "@/components/ModuleHead";
import { SetupLayout } from "@/components/PageLayouts";
import { RowSwitch, SettingRow, SettingRows } from "@/components/SettingRow";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels, memberNames } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import { undoChange } from "../settings/actions";
import { saveFun } from "./actions";

export const metadata: Metadata = { title: "Fun" };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export default async function FunPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "fun");
  const db = await getDb();
  const [settings, state, birthdays, channels, allRoles, flash] = await Promise.all([
    getFunSettings(db, guild.id),
    getFunState(db, guild.id),
    listBirthdays(db, guild.id, 200),
    listTextChannels(guild.id).catch(() => []),
    listGuildRoles(guild.id).catch(() => []),
    readFlash(),
  ]);
  const now = new Date();
  const today = (now.getUTCMonth() + 1) * 100 + now.getUTCDate();
  const next = [...birthdays]
    .sort(
      (a, b) =>
        ((a.month * 100 + a.day - today + 1300) % 1300) -
        ((b.month * 100 + b.day - today + 1300) % 1300),
    )
    .slice(0, 8);
  const names = await memberNames(
    guild.id,
    next.map((b) => b.userId),
  ).catch(() => new Map<string, string>());
  const roles = allRoles.filter((r) => !r.managed && !isDangerousRole(r.permissions));
  const on = [settings.birthdaysEnabled, settings.countingEnabled].filter(Boolean).length;

  const saves = {
    action: saveFun,
    undo: undoChange,
    guildId: guild.id,
    stamp: contentKey(settings),
  };
  /** A channel row: where it is now, a word when it's gone, and its popup. */
  const channelRow = (name: "birthdayChannelId" | "countingChannelId", title: string) => {
    const id = settings[name];
    const to = channels.find((x) => x.id === id)?.name;
    return (
      <SettingRow
        name="Channel"
        value={to ? `#${to}` : id ? "Deleted channel" : "Not picked"}
        off={!to}
        warn={id && channels.length && !to ? "That channel was deleted. Pick another." : null}
        control={
          <EditSheet
            {...saves}
            id={`${name}-edit`}
            title={title}
            trigger={to ? "Edit" : "Pick a channel"}
            triggerLabel={to ? `Edit the ${title.toLowerCase()}` : undefined}
            fields={[name]}
            saveLabel="Save channel"
            narrow
          >
            <label className="g-field">
              <span className="field-label">Channel</span>
              <select className="g-input" name={name} defaultValue={id ?? ""}>
                <option value="">Pick a channel</option>
                {channels.map((x) => (
                  <option key={x.id} value={x.id}>
                    #{x.name}
                  </option>
                ))}
              </select>
              {name === "countingChannelId" ? (
                <span className="g-help">A channel of its own works best.</span>
              ) : null}
            </label>
          </EditSheet>
        }
      />
    );
  };
  const role = allRoles.find((r) => r.id === settings.birthdayRoleId)?.name;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Fun</h1>
          <p>Birthdays, a counting channel and trivia: small things that keep a server talking.</p>
          <HowItWorks>
            Members save their birthday with <code>/birthday set</code> and Garrison greets them on
            the day. In the counting channel, members count up one at a time. Anyone can start a
            round of <code>/trivia</code>.
          </HowItWorks>
        </div>
        <HeadStatus
          on={on > 0}
          word={null}
          text={on ? `${on} of 2 on` : "Nothing on yet"}
          href={on ? undefined : "#birthdays"}
          action="Turn one on"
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

      <SetupLayout>
        <AutoSaveCard
          {...saves}
          id="birthdays"
          title="Birthdays"
          saveLabel="Save birthdays"
          fields={["birthdaysEnabled"]}
          footer={
            <SettingRows>
              {channelRow("birthdayChannelId", "Birthday channel")}
              <SettingRow
                name="Birthday role"
                help="Given for the day, then taken off."
                value={role ? `@${role}` : settings.birthdayRoleId ? "Deleted role" : "None"}
                off={!role}
                control={
                  <EditSheet
                    {...saves}
                    id="birthday-role-edit"
                    title="Birthday role"
                    trigger="Edit"
                    triggerLabel="Edit the birthday role"
                    fields={["birthdayRoleId"]}
                    saveLabel="Save role"
                    narrow
                  >
                    <label className="g-field">
                      <span className="field-label">Role for the day</span>
                      <select
                        className="g-input"
                        name="birthdayRoleId"
                        defaultValue={settings.birthdayRoleId ?? ""}
                      >
                        <option value="">None</option>
                        {roles.map((r) => (
                          <option key={r.id} value={r.id}>
                            @{r.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </EditSheet>
                }
              />
            </SettingRows>
          }
        >
          <SettingRows>
            <SettingRow
              name="Greet members on their birthday"
              help="At midnight in the server's time zone (Settings, Server). It pings them."
              htmlFor="birthdays-on"
              control={
                <RowSwitch
                  id="birthdays-on"
                  name="birthdaysEnabled"
                  defaultChecked={settings.birthdaysEnabled}
                />
              }
            />
          </SettingRows>
        </AutoSaveCard>

        <section className="g-card" id="next" aria-labelledby="next-title">
          <div className="card-head">
            <h2 className="card-title" id="next-title">
              Next birthdays
            </h2>
            <span className="count">{birthdays.length} saved</span>
          </div>
          {next.length ? (
            <ListRows>
              {next.map((b) => (
                <ListRow
                  key={b.userId}
                  name={names.get(b.userId) ?? "A member"}
                  meta={`${MONTHS[b.month - 1]} ${b.day}`}
                />
              ))}
            </ListRows>
          ) : (
            <p className="g-help">
              Members save theirs with <code>/birthday set</code>.
            </p>
          )}
        </section>

        <AutoSaveCard
          {...saves}
          id="counting"
          title="Counting"
          saveLabel="Save counting"
          fields={["countingEnabled"]}
          footer={
            <SettingRows>
              {channelRow("countingChannelId", "Counting channel")}
              <SettingRow
                name="Count now"
                value={state.count.toLocaleString("en-US")}
                off={!state.count}
              />
              <SettingRow
                name="Best so far"
                value={state.best.toLocaleString("en-US")}
                off={!state.best}
              />
            </SettingRows>
          }
        >
          <SettingRows>
            <SettingRow
              name="Count up together"
              help="One number at a time, never twice in a row. A wrong number starts it again from 1; other messages are left alone."
              htmlFor="counting-on"
              control={
                <RowSwitch
                  id="counting-on"
                  name="countingEnabled"
                  defaultChecked={settings.countingEnabled}
                />
              }
            />
          </SettingRows>
        </AutoSaveCard>

        <section className="g-card" id="trivia" aria-labelledby="trivia-title">
          <h2 className="card-title" id="trivia-title">
            Trivia
          </h2>
          <SettingRows>
            <SettingRow
              name={<code>/trivia</code>}
              help="Four answers, 30 seconds, one guess each; the first right answer wins. Questions are in English for now."
            />
          </SettingRows>
        </section>
      </SetupLayout>
    </>
  );
}
