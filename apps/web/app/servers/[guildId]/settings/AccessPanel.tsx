import type { AccessGrant, DashboardRole } from "@garrison/db";
import { EditSheet } from "@/components/EditSheet";
import { HowItWorks } from "@/components/HowItWorks";
import { PlusIcon } from "@/components/ListHead";
import { MemberAvatar } from "@/components/MemberAvatar";
import { RecordSheet } from "@/components/RecordSheet";
import { RoleChip } from "@/components/RoleChip";
import { SettingEmpty, SettingRow, SettingRows } from "@/components/SettingRow";
import { formAction } from "@/lib/autosave";
import type { GuildRole, MemberCard } from "@/lib/discord";
import { changeAccess, removeAccess } from "./access-actions";
import { undoChange } from "./actions";
import { FindPeople } from "./FindPeople";

const LEVELS = [
  { value: "viewer", label: "Viewer", about: "Sees every page, changes nothing" },
  { value: "editor", label: "Editor", about: "Changes settings and posts" },
] as const;

/** Viewer or Editor, as the segmented control every popup uses. */
function LevelPick({ level, label }: { level: AccessGrant["level"]; label: string }) {
  return (
    <div className="segmented" role="radiogroup" aria-label={label}>
      {LEVELS.map((l) => (
        <label className="segmented__item" key={l.value} title={l.about}>
          <input type="radio" name="level" value={l.value} defaultChecked={l.value === level} />
          <span>{l.label}</span>
        </label>
      ))}
    </div>
  );
}

/**
 * Dashboard access, on Settings: who else may use this dashboard and how, a row each. Managers
 * change it from popups; everyone else sees the list.
 */
export function AccessPanel({
  guildId,
  role,
  grants,
  roles,
  colors,
  query,
  found,
}: {
  guildId: string;
  role: DashboardRole;
  grants: AccessGrant[];
  roles: GuildRole[];
  /** Each role's color, by ID. */
  colors: ReadonlyMap<string, number>;
  /** What a manager searched for, to add a person. */
  query: string;
  /** Members matching it; null when Discord didn't answer. */
  found: MemberCard[] | null;
}) {
  const manager = role === "manager";
  const listed = new Set(grants.map((g) => `${g.kind}:${g.id}`));
  const roleOf = new Map(roles.map((r) => [r.id, r]));
  const addable = roles.filter(
    (r) => !r.managed && r.id !== guildId && !listed.has(`role:${r.id}`),
  );

  return (
    <section className="g-card" id="access" aria-labelledby="access-title">
      <div className="card-head">
        <h2 className="card-title" id="access-title">
          Dashboard access <span className="count">{grants.length}</span>
        </h2>
        {manager ? (
          <RecordSheet
            id="give"
            title="Give access"
            about="Leaving the server, or losing the role, ends it at once."
            button={{
              label: (
                <>
                  <PlusIcon /> Give access
                </>
              ),
              small: true,
            }}
            openFor="give"
          >
            <div className="card-col">
              <form action={formAction(changeAccess)} className="sheet-form" data-need="manager">
                <input type="hidden" name="guildId" value={guildId} />
                <input type="hidden" name="op" value="add" />
                <input type="hidden" name="kind" value="role" />
                <label className="g-field" htmlFor="access-role">
                  <span className="field-label">Everyone with a role</span>
                  <select className="g-input" id="access-role" name="id" required defaultValue="">
                    <option value="" disabled>
                      Pick a role
                    </option>
                    {addable.map((r) => (
                      <option key={r.id} value={r.id}>
                        @{r.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="act-row">
                  <LevelPick level="viewer" label="Access for this role" />
                  <button type="submit" className="g-btn g-btn--primary">
                    Give this role access
                  </button>
                </div>
              </form>
              <hr className="sheet-rule" />
              <FindPeople
                id="access-q"
                label="Or one person"
                edit="give"
                query={query}
                found={found}
                skip={(m) => listed.has(`user:${m.id}`)}
              >
                {(m) => (
                  <form action={formAction(changeAccess)} className="act-row" data-need="manager">
                    <input type="hidden" name="guildId" value={guildId} />
                    <input type="hidden" name="op" value="add" />
                    <input type="hidden" name="kind" value="user" />
                    <input type="hidden" name="id" value={m.id} />
                    {LEVELS.map((l) => (
                      <button
                        key={l.value}
                        type="submit"
                        name="level"
                        value={l.value}
                        className="g-btn g-btn--secondary g-btn--sm"
                        aria-label={`Make ${m.name} ${l.value === "editor" ? "an editor" : "a viewer"}`}
                      >
                        {l.label}
                      </button>
                    ))}
                  </form>
                )}
              </FindPeople>
            </div>
          </RecordSheet>
        ) : null}
      </div>

      {grants.length ? (
        <SettingRows>
          {grants.map((g) => {
            const name = g.kind === "role" ? `@${g.name}` : g.name || "A member";
            return (
              <SettingRow
                key={`${g.kind}:${g.id}`}
                name={
                  g.kind === "role" ? (
                    <RoleChip name={roleOf.get(g.id)?.name ?? g.name} color={colors.get(g.id)} />
                  ) : (
                    <span className="who">
                      <MemberAvatar name={g.name || "Member"} src={null} />
                      {name}
                    </span>
                  )
                }
                help={g.kind === "role" ? "Everyone with this role" : undefined}
                value={g.level === "editor" ? "Editor" : "Viewer"}
                control={
                  manager ? (
                    <EditSheet
                      id={`access-${g.kind}-${g.id}`}
                      title={name}
                      trigger="Edit"
                      triggerLabel={`Edit access for ${name}`}
                      action={changeAccess}
                      undo={undoChange}
                      guildId={guildId}
                      stamp={g.level}
                      saveLabel="Save access"
                      need="manager"
                      remove={{
                        label: "Remove access",
                        ask: `Remove access for ${name}?`,
                        action: removeAccess,
                      }}
                      narrow
                      lazy
                    >
                      <div className="sheet-form">
                        <input type="hidden" name="op" value="level" />
                        <input type="hidden" name="kind" value={g.kind} />
                        <input type="hidden" name="id" value={g.id} />
                        <LevelPick level={g.level} label={`Access for ${name}`} />
                        <p className="g-help">
                          A viewer sees every page and changes nothing. An editor changes settings
                          and posts.
                        </p>
                      </div>
                    </EditSheet>
                  ) : null
                }
              />
            );
          })}
        </SettingRows>
      ) : (
        <SettingEmpty>
          Nobody else yet. The owner and administrators already run this dashboard; give others a
          way in as a viewer or an editor.
        </SettingEmpty>
      )}
      <HowItWorks>
        Viewers see every page, logs, cases and tickets included, and change nothing. Editors change
        settings and post, including which roles Garrison hands out. Moderation, backups, the plan
        and this list stay with administrators.
      </HowItWorks>
    </section>
  );
}
