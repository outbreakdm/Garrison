"use client";

import {
  dryRunWorkflow,
  parseWorkflow,
  type WorkflowFacts,
  type WorkflowVars,
} from "@garrison/db/cards";
import { useMemo, useState } from "react";
import { bodyOf, type Draft, type Places } from "./draft";

const SAMPLE_ID = "100000000000000000";

/** Dry-run the open workflow against a sample member. Nothing is written to Discord. */
export function TryIt({ draft, server, places }: { draft: Draft; server: string; places: Places }) {
  const [name, setName] = useState("Thalia");
  const [what, setWhat] = useState("Friday raid");
  const [age, setAge] = useState("40");
  const [level, setLevel] = useState("5");
  const [raids, setRaids] = useState("0");
  const [roles, setRoles] = useState<string[]>([]);
  const parsed = parseWorkflow({ ...JSON.parse(bodyOf(draft)), id: draft.id || "preview1" });
  const result = useMemo(() => {
    if (!parsed.ok) return null;
    const facts: WorkflowFacts = {
      roleIds: new Set(roles),
      accountAgeDays: Number(age) || 0,
      level: Number(level) || 0,
      raidsMissed: Number(raids) || 0,
    };
    const vars: WorkflowVars = {
      userId: SAMPLE_ID,
      name: name.trim() || "Thalia",
      server,
      count: 128,
      what: what.trim(),
    };
    const label = (id: string) => {
      const channel = places.channels.find((c) => c.id === id);
      if (channel) return `#${channel.name}`;
      const role = places.roles.find((r) => r.id === id);
      return role ? `@${role.name}` : "something deleted";
    };
    return dryRunWorkflow(parsed.value, facts, vars, label);
  }, [parsed, roles, age, level, raids, name, server, what, places]);

  if (!parsed.ok)
    return <p className="flow-panel__note">{parsed.error} Finish the cards, then try it.</p>;
  if (!result) return null;
  return (
    <>
      <p className="flow-panel__note">
        A dry run: Garrison shows what each step would do. Nothing is posted, given or sent.
      </p>
      <label className="g-field">
        <span className="field-label">Sample name</span>
        <input className="g-input" value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="g-field">
        <span className="field-label">{"{what}"}</span>
        <input className="g-input" value={what} onChange={(e) => setWhat(e.target.value)} />
      </label>
      <label className="g-field">
        <span className="field-label">Account age (days)</span>
        <input
          className="g-input"
          type="number"
          min={0}
          value={age}
          onChange={(e) => setAge(e.target.value)}
        />
      </label>
      <label className="g-field">
        <span className="field-label">Level</span>
        <input
          className="g-input"
          type="number"
          min={0}
          value={level}
          onChange={(e) => setLevel(e.target.value)}
        />
      </label>
      <label className="g-field">
        <span className="field-label">Raids missed in 30 days</span>
        <input
          className="g-input"
          type="number"
          min={0}
          value={raids}
          onChange={(e) => setRaids(e.target.value)}
        />
      </label>
      {places.roles.length ? (
        <fieldset className="g-field">
          <legend className="field-label">Roles they have</legend>
          {places.roles.slice(0, 12).map((r) => (
            <label key={r.id} className="g-check">
              <input
                type="checkbox"
                checked={roles.includes(r.id)}
                onChange={(e) =>
                  setRoles((cur) =>
                    e.target.checked ? [...cur, r.id] : cur.filter((id) => id !== r.id),
                  )
                }
              />
              @{r.name}
            </label>
          ))}
        </fieldset>
      ) : null}
      <ol className="flow-try">
        {result.conditions.map((c) => (
          <li key={c.says}>
            {c.holds ? "Holds" : "Doesn't hold"}: {c.says}
          </li>
        ))}
        {result.steps.map((s) => (
          <li key={`${s.kind}:${s.says}`}>
            <strong>{s.says}</strong>
            {s.detail ? <div>{s.detail}</div> : null}
          </li>
        ))}
      </ol>
      <p className="flow-panel__note">
        {result.holds
          ? "Every condition holds, so these steps would run."
          : "A condition doesn't hold, so the steps would be skipped."}
      </p>
    </>
  );
}
