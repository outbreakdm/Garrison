import { describe, expect, it } from "vitest";
import { datesAsText, sessionPoolerUrl } from "./client";

describe("dates sent to postgres-js", () => {
  it("turns a Date into ISO text and leaves everything else as Drizzle sends it", () => {
    const pass = (v: unknown) => v;
    const serializers: Record<string, unknown> = { "1184": pass, "1114": pass };
    datesAsText(serializers);
    const tz = serializers["1184"] as (v: unknown) => unknown;
    expect(tz(new Date("2026-11-20T01:00:00Z"))).toBe("2026-11-20T01:00:00.000Z");
    expect(tz("2026-11-20 01:00:00+00")).toBe("2026-11-20 01:00:00+00");
    // A type Drizzle hadn't touched still gets the Date handling.
    expect((serializers["1082"] as (v: unknown) => unknown)(new Date(0))).toBe(
      "1970-01-01T00:00:00.000Z",
    );
  });
});

describe("the pooler's session mode", () => {
  it("moves a Supabase pooler address from port 6543 to 5432 and leaves the rest", () => {
    expect(
      sessionPoolerUrl(
        "postgresql://garrison_bot.abc:p%40ss@aws-0-us-west-2.pooler.supabase.com:6543/postgres?sslmode=require",
      ),
    ).toBe(
      "postgresql://garrison_bot.abc:p%40ss@aws-0-us-west-2.pooler.supabase.com:5432/postgres?sslmode=require",
    );
  });

  it("leaves other addresses alone", () => {
    for (const url of [
      "postgresql://u:p@aws-0-us-west-2.pooler.supabase.com:5432/postgres",
      "postgresql://u:p@db.abc.supabase.co:6543/postgres",
      "postgres://u:p@127.0.0.1:55432/postgres",
      "not a url",
    ])
      expect(sessionPoolerUrl(url)).toBe(url);
  });
});
