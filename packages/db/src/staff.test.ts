import { describe, expect, it } from "vitest";
import {
  clipText,
  errorFingerprint,
  newRefCode,
  normalizeErrorMessage,
  readRefCode,
  readWebRef,
} from "./staff";

describe("reference codes", () => {
  it("are six easy-to-read characters, and read back however they're typed", () => {
    const code = newRefCode();
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(readRefCode(code)).toBe(code);
    expect(readRefCode(` ref ${code.toLowerCase()} `)).toBe(code);
    expect(readRefCode("Ref: K7QX-2M")).toBe("K7QX2M");
    expect(readRefCode("K7QX2")).toBeNull();
    expect(readRefCode("K7QX2O")).toBeNull(); // no O
  });

  it("dashboard references are Next's digest", () => {
    expect(readWebRef("Reference 2481203345")).toBe("2481203345");
    expect(readWebRef("1234@E12")).toBe("1234@E12");
    expect(readWebRef("abc")).toBeNull();
  });
});

describe("fingerprints", () => {
  it("group the same problem with different ids and numbers", () => {
    const a = errorFingerprint("bot", "/ban", "Unknown Member 123456789012345678 after 30 ms");
    const b = errorFingerprint("bot", "/ban", "Unknown Member 876543210987654321 after 45 ms");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(errorFingerprint("bot", "/kick", "Unknown Member 1")).not.toBe(a);
    expect(errorFingerprint("web", "/ban", "Unknown Member 1")).not.toBe(
      errorFingerprint("bot", "/ban", "Unknown Member 1"),
    );
  });

  it("normalize quotes and uuids", () => {
    expect(normalizeErrorMessage(`Channel "general" 0b9e8f3a-1c2d-4e5f-8a9b-0c1d2e3f4a5b`)).toBe(
      'Channel "…" <uuid>',
    );
    expect(clipText("abcdef", 4)).toBe("abc…");
    expect(clipText("abc", 4)).toBe("abc");
  });
});
