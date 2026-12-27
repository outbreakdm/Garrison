import {
  ACCESS_AREAS,
  ACCESS_SWITCHES,
  type AccessGroup,
  type AccessSwitch,
  FEATURES,
  type GuildPlan,
} from "@garrison/db";
import { EditSheet } from "@/components/EditSheet";
import { PlusIcon } from "@/components/ListHead";
import { MemberAvatar } from "@/components/MemberAvatar";
import { RecordSheet } from "@/components/RecordSheet";
import { RoleChip } from "@/components/RoleChip";
import { SettingEmpty, SettingRow, SettingRows } from "@/components/SettingRow";
import { formAction } from "@/lib/autosave";
import type { GuildRole, MemberCard } from "@/lib/discord";
import { contentKey } from "@/lib/flash";
import {
  addGroupMember,
  createGroup,
  deleteGroup,
  removeGroupMember,
  saveGroup,
} from "./access-groups-actions";
import { undoChange } from "./actions";
import { FindPeople } from "./FindPeople";

/** "Giveaways (edit), Members (view)". */
const opens = (g: AccessGroup) =>
  Object.entries(g.areas)
    .map(([a, l]) => `${ACCESS_AREAS[a as keyof typeof ACCESS_AREAS]} (${l})`)
    .join(", ");

/**
 * Access groups on Settings → Access: each group gives its people and roles None, View or Edit
 * on each dashboard area, and the sensitive switches a manager trusts it with. A row each, with
 * one popup for what it opens and one for who's in it. Managers only; everyone else sees which
 * groups exist and what they open.
 */
export function AccessGroupsPanel({
  guildId,
  manager,
  plan,
  groups,
  roles,
  colors,
  query,
  found,
  problem,
}: {
  guildId: string;
  manager: boolean;
  plan: GuildPlan;
  groups: AccessGroup[];
  roles: GuildRole[];
  /** Each role's color, by ID. */
  colors: ReadonlyMap<string, number>;
  query: string;
  /** People a manager found, to add to a group. */
  found: MemberCard[] | null;
  /** Why the last change didn't save: said in the popup it was made in. */
  problem?: string;
}) {
  const limit = FEATURES["access.groups"][plan];
  const full = groups.length >= limit;
  const hidden = (groupId: string) => (
    <>
      <input type="hidden" name="guildId" value={guildId} />
      <input type="hidden" name="groupId" value={groupId} />
    </>
  );
  const newLabel = (
    <>
      <PlusIcon /> New group
    </>
  );

  return (
    <section className="g-card" id="groups" aria-labelledby="groups-title">
      <div className="card-head">
        <h2 className="card-title" id="groups-title">
          Access groups
        </h2>
        <span className="count">
          {groups.length} of {limit}
        </span>
        {!manager ? null : full ? (
          <button
            type="button"
            className="g-btn g-btn--secondary g-btn--sm"
            disabled
            title={`${limit} of ${limit} groups used${plan === "free" ? `. Pro runs ${FEATURES["access.groups"].pro}` : ""}.`}
          >
            {newLabel}
          </button>
        ) : (
          <EditSheet
            id="new-group"
            title="New access group"
            about="Next: what it can open, then who's in it."
            trigger={newLabel}
            action={createGroup}
            undo={undoChange}
            guildId={guildId}
            stamp={groups.length}
            saveLabel="Add group"
            need="manager"
            openFor="new-group"
            adds
            narrow
          >
            <label className="g-field" htmlFor="group-name">
              <span className="field-label">Name</span>
              <input
                className="g-input"
                id="group-name"
                name="name"
                maxLength={32}
                required
                placeholder="Giveaway hosts"
              />
            </label>
          </EditSheet>
        )}
      </div>

      {groups.length ? (
        <SettingRows>
          {groups.map((g) => (
            <SettingRow
              id={`group-${g.id}`}
              key={g.id}
              name={g.name}
              help={opens(g) || "Opens nothing yet."}
              value={`${g.members.length} ${g.members.length === 1 ? "member" : "members"}`}
              off={!g.members.length}
              control={
                manager ? (
                  <span className="rec-acts">
                    <RecordSheet
                      id={`people-${g.id}`}
                      title={g.name}
                      about="People and roles in this group."
                      button={{ label: "People", small: true }}
                      triggerLabel={`People in ${g.name}`}
                      openFor={`people-${g.id}`}
                    >
                      <div className="card-col">
                        {problem ? (
                          <p className="notice" role="alert">
                            {problem}
                          </p>
                        ) : null}
                        {g.members.length ? (
                          <ul className="people">
                            {g.members.map((m) => (
                              <li className="people__row" key={`${m.kind}:${m.id}`}>
                                {m.kind === "role" ? (
                                  <RoleChip name={m.name} color={colors.get(m.id)} />
                                ) : (
                                  <span className="who">
                                    <MemberAvatar name={m.name || "Member"} src={null} />
                                    {m.name || "A member"}
                                  </span>
                                )}
                                <form action={formAction(removeGroupMember)} data-need="manager">
                                  {hidden(g.id)}
                                  <input type="hidden" name="kind" value={m.kind} />
                                  <input type="hidden" name="id" value={m.id} />
                                  <button
                                    type="submit"
                                    className="g-btn g-btn--ghost g-btn--sm"
                                    aria-label={`Remove ${m.name} from ${g.name}`}
                                  >
                                    Remove
                                  </button>
                                </form>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="g-help">Nobody yet. Add a role or a person below.</p>
                        )}
                        <hr className="sheet-rule" />
                        <form
                          action={formAction(addGroupMember)}
                          className="find-row"
                          data-need="manager"
                        >
                          {hidden(g.id)}
                          <input type="hidden" name="kind" value="role" />
                          <label className="g-field" htmlFor={`group-role-${g.id}`}>
                            <span className="field-label">Everyone with a role</span>
                            <select
                              className="g-input"
                              id={`group-role-${g.id}`}
                              name="id"
                              required
                              defaultValue=""
                            >
                              <option value="" disabled>
                                Pick a role
                              </option>
                              {roles
                                .filter(
                                  (r) =>
                                    !r.managed &&
                                    r.id !== guildId &&
                                    !g.members.some((m) => m.id === r.id),
                                )
                                .map((r) => (
                                  <option key={r.id} value={r.id}>
                                    @{r.name}
                                  </option>
                                ))}
                            </select>
                          </label>
                          <button type="submit" className="g-btn g-btn--secondary">
                            Add
                          </button>
                        </form>
                        <FindPeople
                          id={`group-q-${g.id}`}
                          label="Or one person"
                          edit={`people-${g.id}`}
                          query={query}
                          found={found}
                          skip={(p) => g.members.some((m) => m.kind === "user" && m.id === p.id)}
                        >
                          {(p) => (
                            <form action={formAction(addGroupMember)} data-need="manager">
                              {hidden(g.id)}
                              <input type="hidden" name="kind" value="user" />
                              <input type="hidden" name="id" value={p.id} />
                              <button
                                type="submit"
                                className="g-btn g-btn--secondary g-btn--sm"
                                aria-label={`Add ${p.name} to ${g.name}`}
                              >
                                Add
                              </button>
                            </form>
                          )}
                        </FindPeople>
                      </div>
                    </RecordSheet>
                    <EditSheet
                      id={`edit-${g.id}`}
                      title={g.name}
                      about="What this group can open and change."
                      trigger="Edit"
                      triggerLabel={`Edit what ${g.name} can open`}
                      action={saveGroup}
                      undo={undoChange}
                      guildId={guildId}
                      stamp={contentKey([g.name, g.areas, g.switches])}
                      saveLabel="Save group"
                      need="manager"
                      openFor={g.id}
                      remove={{
                        label: "Delete group",
                        ask: `Delete ${g.name}? Its people keep any other access they have.`,
                        action: deleteGroup,
                      }}
                      lazy
                    >
                      <div className="sheet-form">
                        <input type="hidden" name="groupId" value={g.id} />
                        <label className="g-field" htmlFor={`name-${g.id}`}>
                          <span className="field-label">Name</span>
                          <input
                            className="g-input"
                            id={`name-${g.id}`}
                            name="name"
                            maxLength={32}
                            required
                            defaultValue={g.name}
                          />
                        </label>
                        <fieldset className="access-areas">
                          <legend className="field-label">What it can open</legend>
                          {Object.entries(ACCESS_AREAS).map(([area, label]) => (
                            <label className="access-area" key={area}>
                              <span>{label}</span>
                              <select
                                className="g-input g-input--sm"
                                name={`area_${area}`}
                                defaultValue={g.areas[area as keyof typeof ACCESS_AREAS] ?? ""}
                              >
                                <option value="">None</option>
                                <option value="view">View</option>
                                <option value="edit">Edit</option>
                              </select>
                            </label>
                          ))}
                        </fieldset>
                        <fieldset className="card-col">
                          <legend className="field-label">
                            Trusted with (administrators only, unless you tick them)
                          </legend>
                          {Object.entries(ACCESS_SWITCHES).map(([key, s]) => (
                            <label className="check" key={key}>
                              <input
                                type="checkbox"
                                name={`switch_${key}`}
                                defaultChecked={g.switches.includes(key as AccessSwitch)}
                              />
                              <span>
                                {s.label} <span className="muted">· {s.about}</span>
                              </span>
                            </label>
                          ))}
                        </fieldset>
                      </div>
                    </EditSheet>
                  </span>
                ) : null
              }
            />
          ))}
        </SettingRows>
      ) : (
        <SettingEmpty>
          Give mods and helpers just what they need, like “Giveaway hosts” with Edit on Giveaways
          and nothing else. Access, member pages and the plan always stay with administrators.
        </SettingEmpty>
      )}
    </section>
  );
}
