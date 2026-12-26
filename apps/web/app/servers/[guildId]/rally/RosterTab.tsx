import {
  attendanceTracked,
  describeCharacter,
  entitlements,
  FEATURES,
  getGuildPlan,
  isRosterGame,
  listRosterCharacters,
  listRosterMembers,
  listRosterTeams,
  memberNames,
  ROSTER_GAMES,
  ROSTER_NOTE_MAX,
  ROSTER_STATUS_LABELS,
  ROSTER_STATUSES,
  type RosterCharacter,
  type RosterStatus,
  rosterAttendance,
  rosterCandidates,
  STANDARD_ROLES,
  WOW_CLASSES,
} from "@garrison/db";
import { ProTag } from "@/components/cards/CardEditor";
import { EmptyState } from "@/components/EmptyState";
import { ListHead, PlusIcon } from "@/components/ListHead";
import { ListRows, RowInside } from "@/components/ListRow";
import { RecordSheet } from "@/components/RecordSheet";
import { getDb } from "@/lib/db";
import { searchMembers } from "@/lib/discord";
import { contentKey } from "@/lib/flash";
import {
  addCharacter,
  addMember,
  createTeam,
  removeCharacter,
  removeMember,
  removeTeam,
  saveCharacter,
  saveMember,
  saveTeam,
} from "./roster-actions";

const WOW_SPECS = [...new Set(Object.values(WOW_CLASSES).flatMap((s) => Object.keys(s)))].sort();

/** A character's fields, as inputs (class and spec suggest the game's names when it has a preset). */
function CharacterFields({ c }: { c?: RosterCharacter }) {
  return (
    <>
      <label className="g-field">
        <span>Name</span>
        <input className="g-input" name="name" maxLength={32} required defaultValue={c?.name} />
      </label>
      <label className="g-field">
        <span>Class</span>
        <input
          className="g-input"
          name="className"
          maxLength={24}
          list="roster-classes"
          defaultValue={c?.className ?? ""}
        />
      </label>
      <label className="g-field">
        <span>Spec</span>
        <input
          className="g-input"
          name="spec"
          maxLength={24}
          list="roster-specs"
          defaultValue={c?.spec ?? ""}
        />
      </label>
      <label className="g-field">
        <span>Role</span>
        <input
          className="g-input"
          name="role"
          maxLength={20}
          list="roster-roles"
          placeholder="From the spec"
          defaultValue={c?.role ?? ""}
        />
      </label>
    </>
  );
}

type Flash = { ok?: string; error?: string } | null;

/** How a change went, inside the popup it was made in: the page's own notice is behind it. */
function SheetNotice({ flash }: { flash: Flash }) {
  if (!flash?.ok && !flash?.error) return null;
  return (
    <div
      className={`notice${flash.error ? "" : " notice--ok"}`}
      role={flash.error ? "alert" : "status"}
    >
      {flash.error ?? flash.ok}
    </div>
  );
}

function GameSelect({ value }: { value?: string | null }) {
  return (
    <label className="g-field">
      <span>Game</span>
      <select className="g-input" name="game" defaultValue={value ?? ""}>
        <option value="">Any game</option>
        {Object.entries(ROSTER_GAMES).map(([key, g]) => (
          <option key={key} value={key}>
            {g.label}
          </option>
        ))}
      </select>
      <span className="g-help">A game adds its classes and specs, and each spec's role.</span>
    </label>
  );
}

function StatusSelect({ value, label }: { value: string; label?: string }) {
  return (
    <select
      className={`g-input${label ? " g-input--sm" : ""}`}
      name="status"
      defaultValue={value}
      aria-label={label}
    >
      {ROSTER_STATUSES.map((s) => (
        <option key={s} value={s}>
          {ROSTER_STATUS_LABELS[s]}
        </option>
      ))}
    </select>
  );
}

/**
 * The Roster tab of Groups and raids: teams, who is on each and where they stand, and their
 * characters. The page around it has already checked access; every change re-checks it.
 */
export async function RosterTab({
  guildId,
  find,
  opened,
  flash,
}: {
  guildId: string;
  find: string;
  /** The popup the address opens, which then says how the last change went. */
  opened: string;
  flash: Flash;
}) {
  const db = await getDb();
  const [teams, plan, candidates, tracking, found] = await Promise.all([
    listRosterTeams(db, guildId),
    getGuildPlan(db, guildId),
    rosterCandidates(db, guildId),
    attendanceTracked(db, guildId),
    find ? searchMembers(guildId, find).catch(() => null) : Promise.resolve([]),
  ]);
  const ent = entitlements(plan);
  const limit = ent["roster.teams"];
  const members = await listRosterMembers(
    db,
    guildId,
    teams.map((t) => t.id),
  );
  const userIds = [...new Set([...members.map((m) => m.userId), ...candidates.keys()])];
  const [characters, names, attendance] = await Promise.all([
    listRosterCharacters(db, guildId, userIds),
    memberNames(db, guildId, userIds),
    ent["roster.attendance"] && tracking
      ? rosterAttendance(db, guildId, userIds, new Date(Date.now() - 90 * 86_400_000))
      : new Map<string, { shown: number; total: number }>(),
  ]);
  const wow = teams.some((t) => isRosterGame(t.game));
  const nameOf = (userId: string) =>
    members.find((m) => m.userId === userId && m.username)?.username ||
    candidates.get(userId) ||
    names.get(userId) ||
    `Member ${userId.slice(-4)}`;
  const charactersOf = (userId: string) => characters.filter((c) => c.userId === userId);
  const mainOf = (userId: string) => charactersOf(userId).find((c) => c.main);
  const full = teams.length >= limit;
  const said = (id: string) => (opened === id ? <SheetNotice flash={flash} /> : null);
  const hiddenIds = (ids: Record<string, string>) =>
    Object.entries({ guildId, ...ids }).map(([k, v]) => (
      <input key={k} type="hidden" name={k} value={v} />
    ));

  const people = found?.filter((m) => !m.bot).slice(0, 5) ?? null;
  const addable = [...candidates.keys()].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const addMemberSheet = teams.length ? (
    <RecordSheet
      id="add-member"
      openFor="add-member"
      title="Add a member"
      about="Anyone in the server, even before they've raided or added a character."
      button={{ label: "Add a member" }}
    >
      {said("add-member")}
      <div className="sheet-form">
        <search>
          <form className="side-search" method="get">
            <input type="hidden" name="tab" value="roster" />
            <input type="hidden" name="edit" value="add-member" />
            <label className="sr-only" htmlFor="roster-find-input">
              Member name or user ID
            </label>
            <input
              id="roster-find-input"
              className="g-input"
              name="find"
              type="search"
              maxLength={32}
              required
              placeholder="Name or user ID"
              defaultValue={find}
            />
            <button type="submit" className="g-btn g-btn--secondary">
              Find
            </button>
          </form>
        </search>
        {find && people === null ? (
          <span className="notice" role="alert">
            Discord didn't answer. Try again in a moment.
          </span>
        ) : null}
        {find && people?.length === 0 ? (
          <p className="muted">Nobody's name starts with “{find}”.</p>
        ) : null}
        {people?.length ? (
          <ul className="add-list">
            {people.map((m) => (
              <li key={m.id}>
                <span className="add-list__who">{m.name}</span>
                <form action={addMember} className="act-row">
                  {hiddenIds({ userId: m.id })}
                  <TeamSelect teams={teams} label={`Team for ${m.name}`} />
                  <StatusSelect value="core" label={`Status for ${m.name}`} />
                  <button type="submit" className="g-btn g-btn--primary g-btn--sm">
                    Add
                  </button>
                </form>
              </li>
            ))}
          </ul>
        ) : null}
        {addable.length ? (
          <form action={addMember} className="sheet-form roster-pick">
            {hiddenIds({})}
            <label className="g-field">
              <span>Or pick from recent raiders</span>
              <select className="g-input" name="userId" required defaultValue="">
                <option value="" disabled>
                  Pick a member
                </option>
                {addable.map((id) => {
                  const main = mainOf(id);
                  return (
                    <option key={id} value={id}>
                      {nameOf(id)}
                      {main ? ` · ${describeCharacter(main)}` : ""}
                    </option>
                  );
                })}
              </select>
              <span className="g-help">
                Everyone who signed up for a raid in the last 90 days or added a character here.
              </span>
            </label>
            <div className="act-row">
              <TeamSelect teams={teams} label="Team" />
              <StatusSelect value="core" label="Status" />
              <button type="submit" className="g-btn g-btn--secondary">
                Add
              </button>
            </div>
          </form>
        ) : null}
      </div>
    </RecordSheet>
  ) : null;

  const newTeamSheet = (
    <RecordSheet
      id="new-team"
      openFor="new-team"
      title="New team"
      button={{
        label: (
          <>
            <PlusIcon /> New team
          </>
        ),
        primary: true,
        disabled: full ? `This plan has ${limit} ${limit === 1 ? "team" : "teams"}.` : undefined,
      }}
      foot={
        <button type="submit" form="new-team-form" className="g-btn g-btn--primary">
          Add team
        </button>
      }
    >
      <form action={createTeam} id="new-team-form" className="sheet-form">
        {hiddenIds({})}
        <label className="g-field">
          <span>Name</span>
          <input className="g-input" name="name" maxLength={32} required placeholder="Main raid" />
        </label>
        <GameSelect />
      </form>
    </RecordSheet>
  );

  return (
    <>
      <datalist id="roster-classes">
        {wow ? Object.keys(WOW_CLASSES).map((c) => <option key={c} value={c} />) : null}
      </datalist>
      <datalist id="roster-specs">
        {wow ? WOW_SPECS.map((s) => <option key={s} value={s} />) : null}
      </datalist>
      <datalist id="roster-roles">
        {STANDARD_ROLES.map((r) => (
          <option key={r} value={r} />
        ))}
      </datalist>

      <ListHead
        title="Teams"
        count={`${teams.length} of ${limit}`}
        action={
          <>
            {addMemberSheet}
            {newTeamSheet}
          </>
        }
      />
      {plan === "free" ? (
        <p className="g-help">
          Free has {FEATURES["roster.teams"].free} team. Pro has {FEATURES["roster.teams"].pro}, and
          each member's attendance beside their name. <ProTag on={false} />
        </p>
      ) : null}
      {teams.length > limit ? (
        <div className="notice" role="alert">
          This server has {teams.length} teams, but its plan includes {limit}. They all still work;
          new ones can't be added until you delete some or upgrade.
        </div>
      ) : null}

      {teams.length === 0 ? (
        <EmptyState
          mark="raids"
          title="No teams yet"
          headingLevel={3}
          action={{ label: "New team", href: "?tab=roster&edit=new-team" }}
        >
          Who raids together, where each one stands, and the characters they bring. Members add
          their own with <code>/roster add</code> or on the player page.
        </EmptyState>
      ) : null}

      {teams.map((team) => {
        const onTeam = members.filter((m) => m.teamId === team.id);
        const rows = ROSTER_STATUSES.flatMap((st) => onTeam.filter((m) => m.status === st));
        // What the team fields: the mains of everyone expected to raid, by role.
        const fielded = new Map<string, number>();
        for (const m of onTeam) {
          const role = m.status === "social" ? null : mainOf(m.userId)?.role;
          if (role) fielded.set(role, (fielded.get(role) ?? 0) + 1);
        }
        const teamForm = `team-form-${team.id}`;
        return (
          <section
            className="g-card roster-team"
            id={`team-${team.id}`}
            key={team.id}
            aria-labelledby={`team-title-${team.id}`}
          >
            <div className="card-head">
              <h2 className="card-title" id={`team-title-${team.id}`}>
                {team.name} <span className="count">{onTeam.length}</span>
              </h2>
              <span className="roster-team__mix">
                {[...fielded].map(([role, n]) => (
                  <span key={role}>
                    <strong>{n}</strong> {role}
                  </span>
                ))}
                {isRosterGame(team.game) ? (
                  <span className="g-badge">{ROSTER_GAMES[team.game].label}</span>
                ) : null}
              </span>
              <RecordSheet
                id={`edit-team-${team.id}`}
                title={team.name}
                button={{ label: "Edit", small: true }}
                triggerLabel={`Edit ${team.name}`}
                foot={
                  <>
                    <details className="confirm raid__cancel">
                      <summary className="confirm__toggle g-btn g-btn--ghost">Delete…</summary>
                      <form action={removeTeam}>
                        {hiddenIds({ teamId: team.id })}
                        <button type="submit" className="g-btn g-btn--danger">
                          Yes, delete {team.name}
                        </button>
                      </form>
                    </details>
                    <button type="submit" form={teamForm} className="g-btn g-btn--primary">
                      Save team
                    </button>
                  </>
                }
              >
                <form action={saveTeam} id={teamForm} className="sheet-form" key={contentKey(team)}>
                  {hiddenIds({ teamId: team.id })}
                  <label className="g-field">
                    <span>Name</span>
                    <input
                      className="g-input"
                      name="name"
                      maxLength={32}
                      required
                      defaultValue={team.name}
                    />
                  </label>
                  <GameSelect value={team.game} />
                  <p className="g-help">Deleting the team keeps its members' characters.</p>
                </form>
              </RecordSheet>
            </div>
            {rows.length ? (
              <ListRows tags="short">
                {rows.map((m) => {
                  const chars = charactersOf(m.userId);
                  const main = chars.find((c) => c.main);
                  const seen = attendance.get(m.userId);
                  const id = `member-${team.id}-${m.userId}`;
                  const alts = chars.length - (main ? 1 : 0);
                  return (
                    <li className="rec-row" key={m.userId}>
                      <RecordSheet
                        id={id}
                        openFor={id}
                        title={nameOf(m.userId)}
                        about={`On ${team.name}`}
                        triggerLabel={`Open ${nameOf(m.userId)} on ${team.name}`}
                        wide
                        row={
                          <RowInside
                            lead={
                              <span className="g-badge g-badge--tag">
                                {ROSTER_STATUS_LABELS[m.status as RosterStatus]}
                              </span>
                            }
                            name={nameOf(m.userId)}
                            detail={[
                              main ? describeCharacter(main) : "No main yet",
                              alts > 0 ? `${alts} ${alts === 1 ? "alt" : "alts"}` : "",
                              m.note ? "has a note" : "",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                            meta={seen ? `${seen.shown} of ${seen.total} raids` : undefined}
                          />
                        }
                        foot={
                          <form action={removeMember} className="raid__cancel">
                            {hiddenIds({ teamId: team.id, userId: m.userId })}
                            <button type="submit" className="g-btn g-btn--ghost">
                              Remove from {team.name}
                            </button>
                          </form>
                        }
                      >
                        {said(id)}
                        <form
                          action={saveMember}
                          className="roster-member__form"
                          key={contentKey(m)}
                        >
                          {hiddenIds({ teamId: team.id, userId: m.userId })}
                          <div className="g-field">
                            <span aria-hidden="true">Status</span>
                            <StatusSelect value={m.status} label="Status" />
                          </div>
                          <label className="g-field roster-member__note">
                            <span>Officer note, never shown to members</span>
                            <input
                              className="g-input"
                              name="note"
                              maxLength={ROSTER_NOTE_MAX}
                              defaultValue={m.note ?? ""}
                            />
                          </label>
                          <button type="submit" className="g-btn g-btn--secondary">
                            Save
                          </button>
                        </form>
                        <h3 className="field-label chars__title">Characters · {chars.length}</h3>
                        {chars.map((ch) => (
                          <div className="char-row" key={`${ch.id}-${contentKey(ch)}`}>
                            <form action={saveCharacter} className="char-row__form">
                              {hiddenIds({ characterId: ch.id, anchor: id })}
                              <div className="char-row__fields">
                                <CharacterFields c={ch} />
                              </div>
                              <div className="char-row__actions">
                                <label className="check">
                                  <input type="checkbox" name="main" defaultChecked={ch.main} />
                                  <span>Main</span>
                                </label>
                                {/* Remove submits the form below: forms can't nest. */}
                                <button
                                  type="submit"
                                  form={`remove-${team.id}-${ch.id}`}
                                  className="g-btn g-btn--ghost g-btn--sm"
                                  aria-label={`Remove ${ch.name}`}
                                >
                                  Remove
                                </button>
                                <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                                  Save
                                </button>
                              </div>
                            </form>
                            <form action={removeCharacter} id={`remove-${team.id}-${ch.id}`} hidden>
                              {hiddenIds({ characterId: ch.id, anchor: id })}
                            </form>
                          </div>
                        ))}
                        <form
                          action={addCharacter}
                          className="char-row char-row__form"
                          key={`add-${chars.length}`}
                        >
                          {hiddenIds({ userId: m.userId, anchor: id })}
                          <div className="char-row__fields">
                            <CharacterFields />
                          </div>
                          <div className="char-row__actions">
                            <label className="check">
                              <input type="checkbox" name="main" defaultChecked={!chars.length} />
                              <span>Main</span>
                            </label>
                            <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                              Add character
                            </button>
                          </div>
                        </form>
                      </RecordSheet>
                    </li>
                  );
                })}
              </ListRows>
            ) : (
              <p className="queue__empty muted">
                Nobody on this team yet. Add a member puts them on it.
              </p>
            )}
          </section>
        );
      })}
    </>
  );
}

function TeamSelect({ teams, label }: { teams: { id: string; name: string }[]; label: string }) {
  return (
    <select className="g-input g-input--sm" name="teamId" aria-label={label}>
      {teams.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </select>
  );
}
