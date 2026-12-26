import { EDITABLE_FIELDS } from "@garrison/db";
import { describe, expect, it } from "vitest";
import {
  FIELD_LABELS,
  gatehouseForm,
  ladderText,
  ledgerForm,
  opsForm,
  parseLadder,
  parseRanks,
  pick,
  ranksForm,
  readOwn,
  templatesChangeText,
  watchForm,
} from "./settings-schema";

const form = (entries: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
};

describe("readOwn", () => {
  it("reads only the fields a popup or switch owns", () => {
    const f = form({ dmMembers: "on" });
    expect(readOwn(watchForm, f, new Set(["dmMembers", "appealsEnabled"])).data).toEqual({
      dmMembers: true,
      appealsEnabled: false,
    });
    // A plain full form owns everything, so what it leaves out is off or empty.
    expect(readOwn(ledgerForm, form({ channelId: "", retentionDays: "30" }), null).data).toEqual({
      channelId: null,
      retentionDays: 30,
      keepMessageText: false,
    });
  });
  it("still refuses a value out of range", () => {
    const f = form({ retentionDays: "2" });
    expect(readOwn(ledgerForm, f, new Set(["retentionDays"])).success).toBe(false);
  });
});

describe("watchForm", () => {
  it("reads checkboxes, empty channels and blank text", () => {
    const f = form({ logChannelId: "", appealText: "  " });
    const keys = ["logChannelId", "dmMembers", "appealText", "appealsEnabled"];
    expect(watchForm.parse(pick(f, keys))).toEqual({
      logChannelId: null,
      dmMembers: false,
      appealText: null,
      appealsEnabled: false,
    });
    const g = form({
      logChannelId: "123456789012345678",
      dmMembers: "on",
      appealText: "Open a ticket",
      appealsEnabled: "on",
    });
    expect(watchForm.parse(pick(g, keys))).toEqual({
      logChannelId: "123456789012345678",
      dmMembers: true,
      appealText: "Open a ticket",
      appealsEnabled: true,
    });
  });

  it("rejects anything that isn't a channel ID", () => {
    for (const bad of ["general", "1' or '1'='1", "<#123>", "12"]) {
      expect(watchForm.safeParse({ logChannelId: bad, appealText: "" }).success).toBe(false);
    }
  });
});

describe("gatehouseForm", () => {
  const ok = {
    alertChannelId: "",
    antiRaidEnabled: "on",
    raidJoinCount: "10",
    raidWindowSeconds: "30",
    raidResponse: "lockdown",
    autoUnlockMinutes: "15",
    flagAccountAgeDays: "7",
    verifyRoleId: "",
    verifyMinAccountAgeDays: "0",
  };
  it("coerces numbers within the slash-command ranges", () => {
    expect(gatehouseForm.parse(ok)).toMatchObject({
      raidJoinCount: 10,
      antiRaidEnabled: true,
      raidResponse: "lockdown",
    });
  });
  it.each([
    ["raidJoinCount", "2"],
    ["raidJoinCount", "1e9"],
    ["raidWindowSeconds", "3.5"],
    ["autoUnlockMinutes", "-1"],
    ["raidResponse", "ban everyone"],
    ["flagAccountAgeDays", "abc"],
    ["verifyMinAccountAgeDays", "400"],
    ["verifyRoleId", "everyone"],
  ])("rejects %s = %j", (field, value) => {
    expect(gatehouseForm.safeParse({ ...ok, [field]: value }).success).toBe(false);
  });
});

describe("pick", () => {
  it("drops fields the form doesn't own, like anti-nuke", () => {
    const f = form({ antiNukeEnabled: "", antiNukeTrustedIds: "attacker", raidJoinCount: "5" });
    expect(Object.keys(pick(f, ["raidJoinCount"]))).toEqual(["raidJoinCount"]);
  });
});

describe("opsForm", () => {
  it("accepts real time zones only", () => {
    expect(opsForm.safeParse({ timezone: "America/Chicago" }).success).toBe(true);
    expect(opsForm.safeParse({ timezone: "Mars/Olympus" }).success).toBe(false);
  });
});

describe("ranksForm", () => {
  it("needs a channel only when level-ups go to one, and drops it otherwise", () => {
    const ch = "123456789012345678";
    expect(
      ranksForm.safeParse({ enabled: "on", announce: "channel", announceChannelId: "" }).success,
    ).toBe(false);
    expect(
      ranksForm.parse({ enabled: "on", voiceXp: "on", announce: "channel", announceChannelId: ch }),
    ).toEqual({
      enabled: true,
      voiceXp: true,
      announce: "channel",
      announceChannelId: ch,
    });
    expect(
      ranksForm.parse({
        enabled: undefined,
        voiceXp: undefined,
        announce: "off",
        announceChannelId: ch,
      }),
    ).toEqual({
      enabled: false,
      voiceXp: false,
      announce: "off",
      announceChannelId: null,
    });
    expect(ranksForm.safeParse({ announce: "everyone", announceChannelId: "" }).success).toBe(
      false,
    );
  });
});

describe("parseRanks", () => {
  const ch = "123456789012345678";
  const form = (o: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries(o)) f.set(k, v);
    return f;
  };
  it("changes only the fields the form owns", () => {
    expect(parseRanks(form({ enabled: "on" }), new Set(["enabled", "voiceXp"]))).toEqual({
      ok: true,
      value: { enabled: true, voiceXp: false },
    });
    expect(
      parseRanks(
        form({ announce: "channel", announceChannelId: ch }),
        new Set(["announce", "announceChannelId"]),
      ),
    ).toEqual({ ok: true, value: { announce: "channel", announceChannelId: ch } });
  });
  it("clears the channel when level-ups stop going to one", () => {
    expect(parseRanks(form({ announce: "off" }), new Set(["announce"]))).toEqual({
      ok: true,
      value: { announce: "off", announceChannelId: null },
    });
  });
  it("never touches the channel from a form that doesn't own where level-ups go", () => {
    expect(parseRanks(form({}), new Set(["announceChannelId"]))).toEqual({ ok: true, value: {} });
  });
  it("asks for the channel, and reads everything from a full form", () => {
    expect(parseRanks(form({ announce: "channel" }), null)).toEqual({
      ok: false,
      error: "announce_channel",
    });
    expect(parseRanks(form({ enabled: "on", announce: "same_channel" }), null)).toEqual({
      ok: true,
      value: { enabled: true, voiceXp: false, announce: "same_channel", announceChannelId: null },
    });
  });
});

describe("ledgerForm", () => {
  it.each([["6"], ["366"], ["30.5"], ["x"]])("rejects retention %j", (v) => {
    expect(ledgerForm.safeParse({ channelId: "", retentionDays: v }).success).toBe(false);
  });
  it("accepts 7..365 and no channel, with message text off unless ticked", () => {
    // An unticked box arrives as undefined (see pick).
    expect(
      ledgerForm.parse({ channelId: "", retentionDays: "90", keepMessageText: undefined }),
    ).toEqual({
      channelId: null,
      retentionDays: 90,
      keepMessageText: false,
    });
    expect(
      ledgerForm.parse({ channelId: "", retentionDays: "90", keepMessageText: "on" })
        .keepMessageText,
    ).toBe(true);
  });
});

describe("parseLadder", () => {
  const ladder = (rows: Record<string, string>[]) => {
    const f = new FormData();
    rows.forEach((r, i) => {
      for (const [k, v] of Object.entries(r)) f.set(`step${i}_${k}`, v);
    });
    return parseLadder(f);
  };
  it("keeps filled rows, drops empty ones, and clears duration off timeouts", () => {
    const r = ladder([
      { warns: "3", window: "1440", action: "timeout", duration: "3600" },
      { warns: "", window: "1440", action: "ban", duration: "" },
      { warns: "5", window: "10080", action: "ban", duration: "3600" },
    ]);
    expect(r.success && r.data).toEqual([
      { warnCount: 3, windowMinutes: 1440, action: "timeout", durationSeconds: 3600 },
      { warnCount: 5, windowMinutes: 10080, action: "ban", durationSeconds: null },
    ]);
  });
  it.each([
    [{ warns: "3", window: "999", action: "kick", duration: "" }],
    [{ warns: "3", window: "1440", action: "timeout", duration: "5" }],
    [{ warns: "0", window: "1440", action: "kick", duration: "" }],
    [{ warns: "3", window: "1440", action: "nuke", duration: "" }],
  ])("refuses %j", (row) => {
    expect(ladder([row]).success).toBe(false);
  });
  it("refuses two steps at the same count", () => {
    const row = { warns: "3", window: "1440", action: "kick", duration: "" };
    expect(ladder([row, row]).success).toBe(false);
  });
  it("describes a ladder for history", () => {
    expect(
      ladderText([
        { warnCount: 3, windowMinutes: 1440, action: "timeout", durationSeconds: 3600 },
        { warnCount: 5, windowMinutes: 10080, action: "ban", durationSeconds: null },
      ]),
    ).toBe("3 in 24 h: timeout 1 h; 5 in 7 d: ban");
    expect(ladderText([])).toBe("no steps");
  });
});

describe("templatesChangeText", () => {
  it("says which templates were added, edited, renamed and removed", () => {
    const a = [
      { id: "1", name: "Raid" },
      { id: "2", name: "Ranked", size: 5 },
      { id: "3", name: "Old" },
    ];
    const b = [
      { id: "1", name: "Raid" },
      { id: "2", name: "Comp", size: 5 },
      { id: "4", name: "Fireteam" },
    ];
    expect(templatesChangeText(a, b)).toBe("Added Fireteam; edited Ranked (now Comp); removed Old");
  });
});

describe("Settings history", () => {
  it("has a plain name for every setting that can change", () => {
    const missing = Object.entries(EDITABLE_FIELDS).flatMap(([module, fields]) =>
      fields
        .filter((f) => !FIELD_LABELS[`${module}.${f}`] && !FIELD_LABELS[f])
        .map((f) => `${module}.${f}`),
    );
    expect(missing).toEqual([]);
  });
});
