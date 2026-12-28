import { describe, expect, it } from "vitest";
import {
  AI_SUPPLIES_PER_MONTH,
  entitlements,
  FEATURES,
  LEGACY_SUPPLY_PACKS,
  PRICING,
  SUPPLY_PACKS,
  supplyPackOffer,
  yearlySaving,
} from "./plans";
import { PLAN_LIMITS, TEMPLATE_HARD_MAX } from "./rally";

describe("plans", () => {
  it("never gives Free more than Pro", () => {
    const list: [string, { about: string; free: number | boolean; pro: number | boolean }][] =
      Object.entries(FEATURES);
    for (const [key, f] of list) {
      if (typeof f.free === "number") expect(f.free, key).toBeLessThanOrEqual(Number(f.pro));
      else expect(!f.free || f.pro === true, key).toBe(true);
      expect(f.about.length, key).toBeGreaterThan(0);
    }
  });

  it("reads limits per plan", () => {
    expect(entitlements("free")["rally.templates"]).toBe(3);
    expect(entitlements("pro")["rally.notifyRole"]).toBe(true);
  });

  it("keeps Rally's limits in step with the list", () => {
    expect(PLAN_LIMITS.free.templates).toBe(FEATURES["rally.templates"].free);
    expect(TEMPLATE_HARD_MAX).toBe(FEATURES["rally.templates"].pro);
  });

  it("sells the approved pools, prices, seats and three pack tiers", () => {
    expect(AI_SUPPLIES_PER_MONTH).toEqual({ free: 100, pro: 2000, agency: 7000 });
    expect(PRICING.pro).toMatchObject({ monthly: 8.99, yearly: 69.99, servers: 1 });
    expect(PRICING.agency).toMatchObject({ monthly: 29.99, yearly: 239.99, servers: 15 });
    expect(yearlySaving(PRICING.pro.monthly, PRICING.pro.yearly)).toBe("save 35%");
    expect(yearlySaving(PRICING.agency.monthly, PRICING.agency.yearly)).toBe("save 33%");
    expect(SUPPLY_PACKS).toMatchObject({
      starter: { supplies: 1500, price: 4.99 },
      builder: { supplies: 5000, price: 14.99, popular: true },
      alliance: { supplies: 11_000, price: 29.99 },
    });
    expect(supplyPackOffer("builder")).toMatchObject({
      supplies: 5000,
      cents: 1499,
      legacy: false,
    });
    expect(supplyPackOffer("small")).toMatchObject({
      supplies: LEGACY_SUPPLY_PACKS.small.supplies,
      cents: 299,
      legacy: true,
    });
    expect(supplyPackOffer("large")).toMatchObject({ cents: 1199, legacy: true });
    expect(supplyPackOffer("gold")).toBeNull();
  });
});
