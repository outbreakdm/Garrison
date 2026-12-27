import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const create = vi.fn();
vi.mock("stripe", () => ({
  default: Object.assign(
    class {
      billingPortal = {
        configurations: {
          list: async () => ({ data: [{ id: "bpc_pro", metadata: { garrison_tier: "pro" } }] }),
        },
        sessions: { create },
      };
    },
    { createFetchHttpClient: () => ({}) },
  ),
}));
process.env.STRIPE_SECRET_KEY = "sk_test_x";
const { portalUrl } = await import("./billing");

const plan = { customer: "cus_1", tier: "pro" as const, returnUrl: "https://dash.test/account" };

describe("Stripe's billing portal, for whoever pays", () => {
  beforeEach(() => {
    create.mockReset();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("opens the plan's own portal", async () => {
    create.mockResolvedValue({ url: "https://stripe.test/p" });
    expect(await portalUrl(plan)).toBe("https://stripe.test/p");
    expect(create).toHaveBeenCalledWith({
      customer: "cus_1",
      return_url: plan.returnUrl,
      configuration: "bpc_pro",
    });
  });

  it("opens straight on canceling, or on the front page when Stripe won't", async () => {
    create.mockRejectedValueOnce(new Error("already canceled"));
    create.mockResolvedValueOnce({ url: "https://stripe.test/front" });
    expect(await portalUrl({ ...plan, cancel: "sub_1" })).toBe("https://stripe.test/front");
    expect(create.mock.calls[0]?.[0].flow_data).toMatchObject({
      type: "subscription_cancel",
      subscription_cancel: { subscription: "sub_1" },
    });
    expect(create.mock.calls[1]?.[0].flow_data).toBeUndefined();
  });

  it("is null, not a crash, when Stripe is down", async () => {
    create.mockRejectedValue(new Error("down"));
    expect(await portalUrl(plan)).toBeNull();
  });
});
