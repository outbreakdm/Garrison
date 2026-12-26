import {
  AVAILABILITY,
  AVAILABILITY_LABELS,
  describeCharacter,
  type OpsEvent,
  type OpsSignup,
  type RosterCharacter,
} from "@garrison/db";

/**
 * The answer to an organized raid: Coming, Tentative, Late or Can't, with a character or a
 * role. Shared by the raid's card here and the player page.
 */
export function AnswerForm({
  action,
  hidden,
  raid,
  mine,
  characters,
}: {
  action: (form: FormData) => Promise<void>;
  hidden: React.ReactNode;
  raid: OpsEvent;
  mine: OpsSignup | undefined;
  characters: RosterCharacter[];
}) {
  const main = characters.find((c) => c.main);
  return (
    <form action={action} className="act-row">
      {hidden}
      <select
        className="g-input g-input--sm"
        name="availability"
        aria-label={`Your answer for ${raid.title}`}
        defaultValue={mine?.availability ?? "coming"}
      >
        {AVAILABILITY.map((a) => (
          <option key={a} value={a}>
            {AVAILABILITY_LABELS[a]}
          </option>
        ))}
      </select>
      {characters.length ? (
        <select
          className="g-input g-input--sm"
          name="characterId"
          aria-label="Character"
          defaultValue={mine?.characterId ?? main?.id}
        >
          {characters.map((c) => (
            <option key={c.id} value={c.id}>
              {describeCharacter(c)}
            </option>
          ))}
        </select>
      ) : null}
      <select
        className="g-input g-input--sm"
        name="role"
        aria-label="Role"
        defaultValue={mine?.role || ""}
      >
        <option value="">{characters.length ? "Character's role" : "Pick a role"}</option>
        {raid.slots.map((g) => (
          <option key={g.name} value={g.name}>
            {g.name}
          </option>
        ))}
      </select>
      <button type="submit" className="g-btn g-btn--secondary">
        {mine ? "Change answer" : "Answer"}
      </button>
    </form>
  );
}
