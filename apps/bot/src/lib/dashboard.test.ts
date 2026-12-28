import { describe, expect, it } from "vitest";
import { dashboardButton, dashboardUrl } from "./dashboard.js";

describe("dashboard links", () => {
  it("builds a server page URL and strips a trailing slash", () => {
    expect(dashboardUrl("https://dash.example.com/", "123", "/watch")).toBe(
      "https://dash.example.com/servers/123/watch",
    );
  });

  it("returns nothing without a usable APP_URL", () => {
    expect(dashboardUrl(undefined, "123")).toBeNull();
    expect(dashboardUrl("dash.example.com", "123")).toBeNull();
    expect(dashboardButton(undefined, "123", "/watch")).toBeNull();
  });

  it("makes a link button when the dashboard is configured", () => {
    const button = dashboardButton("https://dash.example.com", "123", "/gatehouse");
    expect(button?.toJSON()).toMatchObject({
      label: "Open dashboard",
      url: "https://dash.example.com/servers/123/gatehouse",
    });
  });
});
