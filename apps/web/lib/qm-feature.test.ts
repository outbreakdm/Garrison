import { resolveAccess } from "@garrison/db";
import { describe, expect, it } from "vitest";
import { maySaveQmFeature } from "./qm-feature";

const QM = "100000000000000001";
const MODS = "100000000000000041";

const quartermasterOnly = resolveAccess(
  [],
  [
    {
      id: "qmgroup001",
      name: "Builders",
      areas: { quartermaster: "edit" },
      switches: [],
      members: [{ kind: "user", id: QM, name: "qm" }],
    },
  ],
  QM,
  [],
);

const watchEditor = resolveAccess(
  [],
  [
    {
      id: "watchgrp01",
      name: "Watch",
      areas: { quartermaster: "edit", watch: "edit" },
      switches: [],
      members: [{ kind: "role", id: MODS, name: "Mods" }],
    },
  ],
  QM,
  [MODS],
);

describe("Features panel saves stay inside the caller's areas", () => {
  it("lets a manager change any module, including member pages", () => {
    const manager = { role: "manager" as const, access: null };
    expect(maySaveQmFeature(manager, "watch")).toBe(true);
    expect(maySaveQmFeature(manager, "members")).toBe(true);
    expect(maySaveQmFeature(manager, "gatehouse")).toBe(true);
  });

  it("refuses a quartermaster-only group on another module or a manager-only one", () => {
    if (!quartermasterOnly) throw new Error("no access");
    const who = { role: "viewer" as const, access: quartermasterOnly };
    expect(maySaveQmFeature(who, "watch")).toBe(false);
    expect(maySaveQmFeature(who, "automod")).toBe(false);
    expect(maySaveQmFeature(who, "gatehouse")).toBe(false);
    expect(maySaveQmFeature(who, "escalation")).toBe(false);
    expect(maySaveQmFeature(who, "workflows")).toBe(false);
    expect(maySaveQmFeature(who, "members")).toBe(false);
  });

  it("lets a group with Edit on Watch change watch, automod and escalation, not member pages", () => {
    if (!watchEditor) throw new Error("no access");
    const who = { role: "viewer" as const, access: watchEditor };
    expect(maySaveQmFeature(who, "watch")).toBe(true);
    expect(maySaveQmFeature(who, "automod")).toBe(true);
    expect(maySaveQmFeature(who, "escalation")).toBe(true);
    expect(maySaveQmFeature(who, "gatehouse")).toBe(false);
    expect(maySaveQmFeature(who, "members")).toBe(false);
  });

  it("lets a full editor change area modules, and still blocks member pages", () => {
    const editor = resolveAccess(
      [{ kind: "user", id: QM, level: "editor", name: "ed" }],
      [],
      QM,
      [],
    );
    if (!editor) throw new Error("no access");
    const who = { role: "editor" as const, access: editor };
    expect(maySaveQmFeature(who, "watch")).toBe(true);
    expect(maySaveQmFeature(who, "workflows")).toBe(true);
    expect(maySaveQmFeature(who, "members")).toBe(false);
  });

  it("refuses an unknown module", () => {
    expect(maySaveQmFeature({ role: "manager", access: null }, "not-a-module")).toBe(false);
  });
});
