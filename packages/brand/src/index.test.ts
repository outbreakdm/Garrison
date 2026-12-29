import { describe, expect, it } from "vitest";
import { installRedirectEnabled, installRedirectUri, inviteUrl } from "./index";

describe("inviteUrl", () => {
  it("asks for Guild Install with bot and commands, and no redirect by default", () => {
    const url = new URL(inviteUrl("123"));
    expect(url.searchParams.get("scope")).toBe("bot applications.commands");
    expect(url.searchParams.get("integration_type")).toBe("0");
    expect(url.searchParams.get("redirect_uri")).toBeNull();
  });

  it("adds the dashboard redirect and a locked guild when those are given", () => {
    const url = new URL(inviteUrl("123", "999", "https://dash.example.com/auth/installed"));
    expect(url.searchParams.get("guild_id")).toBe("999");
    expect(url.searchParams.get("disable_guild_select")).toBe("true");
    expect(url.searchParams.get("redirect_uri")).toBe("https://dash.example.com/auth/installed");
  });
});

describe("installRedirectUri", () => {
  it("stays off until the flag is on, even when APP_URL is set", () => {
    expect(installRedirectEnabled(undefined)).toBe(false);
    expect(installRedirectEnabled("0")).toBe(false);
    expect(installRedirectUri("https://dash.garrisonbot.com/", undefined)).toBeUndefined();
    expect(installRedirectUri("https://dash.garrisonbot.com/", "1")).toBe(
      "https://dash.garrisonbot.com/auth/installed",
    );
    expect(installRedirectUri(undefined, "true")).toBeUndefined();
    expect(installRedirectUri("not a url", "1")).toBeUndefined();
  });
});
