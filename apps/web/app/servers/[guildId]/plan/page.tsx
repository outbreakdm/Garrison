import {
  AI_SUPPLIES_PER_MONTH,
  aiAllowance,
  FEATURES,
  formatPrice,
  getPlanDetails,
  isStaff,
  listAgencyPlans,
  listSupplyPacks,
  type PlanTier,
  PRICING,
  SUPPLY_PACK_REFUND_DAYS,
  SUPPLY_PACKS,
  type SupplyGrant,
  type SupplyPack,
  yearlySaving,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { PlanCards } from "@/components/PlanCards";
import { RecordSheet } from "@/components/RecordSheet";
import { billingReady, packsReady } from "@/lib/billing";
import { getDb } from "@/lib/db";
import { requireGuildAccess } from "@/lib/session";
import {
  buySuppliesAction,
  checkoutAction,
  portalAction,
  seatAction,
  setCompAction,
} from "./actions";

export const metadata: Metadata = { title: "Plan" };

const show = (value: number | boolean) =>
  typeof value === "boolean" ? (value ? "Yes" : "—") : String(value);

const DONE: Record<string, { text: string; ok: boolean }> = {
  comp: { text: "This server now has Pro for free.", ok: true },
  free: { text: "This server is back on Free.", ok: true },
  paid: { text: "This server already has Pro another way, so nothing changed.", ok: false },
  seat_assigned: { text: "This server now takes one of your Agency seats. Pro is on.", ok: true },
  seat_free: {
    text: "Freed the seat. This server is on Free; anything over the limits pauses.",
    ok: true,
  },
  seat_full: {
    text: "Every seat is in use. Free one from another server first (your account lists them).",
    ok: false,
  },
  seat_paid: { text: "This server already has Pro another way, so it needs no seat.", ok: false },
  seat_taken: { text: "Another Agency plan already covers this server.", ok: false },
  seat_not_owner: { text: "That Agency plan isn't yours, so nothing changed.", ok: false },
  checkout: {
    text: "Thanks. Your plan turns on as soon as Stripe confirms the payment, usually within a minute. Refresh to see it.",
    ok: true,
  },
  supplies: {
    text: "Thanks. The supplies are added as soon as Stripe confirms the payment, usually within a minute. Refresh to see them.",
    ok: true,
  },
  checkout_failed: {
    text: "Stripe didn't open a checkout. Nothing was charged; try again.",
    ok: false,
  },
  price_changing: {
    text: "That price is being updated, so checkout is paused for a moment. Nothing was charged; try monthly, or come back shortly.",
    ok: false,
  },
  portal_failed: {
    text: "Stripe didn't open the billing page. Nothing changed; try again.",
    ok: false,
  },
  already_paid: { text: "This server already has Pro, so nothing was charged.", ok: false },
  already_agency: {
    text: "You already have an Agency plan, so nothing was charged. Use one of its seats, or Manage billing.",
    ok: false,
  },
  not_payer: { text: "Only the person who pays can manage this plan's billing.", ok: false },
};

const day = (d: Date) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(d);
const num = (n: number) => n.toLocaleString("en-US");
/** Pools renew at an instant in UTC (the 1st, or the billing day): show that day. */
const utcDay = (d: Date) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(d);

/** Where a bought pack stands, in a word. */
function packState(g: SupplyGrant, now: number) {
  if (g.revokedAt) return "Refunded";
  if (g.expiresAt.getTime() <= now) return "Expired";
  if (g.used >= g.supplies) return "Used up";
  return `${num(g.supplies - g.used)} left`;
}

export default async function PlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { guildId } = await params;
  const { guild, session } = await requireGuildAccess(guildId);
  const { done } = await searchParams;
  const db = await getDb();
  const [details, staff, agency, allowance, packs] = await Promise.all([
    getPlanDetails(db, guild.id),
    isStaff(db, session.userId),
    listAgencyPlans(db, session.userId),
    aiAllowance(db, guild.id, session.userId),
    listSupplyPacks(db, guild.id),
  ]);
  const now = Date.now();
  const selling = packsReady();
  const pro = details.plan === "pro";
  const source = details.source;
  const mySeat = source === "bundle" ? agency.find((a) => a.id === details.bundleId) : undefined;
  const current: PlanTier = !pro ? "free" : source === "bundle" ? "agency" : "pro";
  const plan = agency[0];
  const used = plan?.servers.length ?? 0;
  const outcome = done ? DONE[done] : undefined;
  const live = billingReady();
  const iPay = source === "stripe" && details.paidBy === session.userId;
  const paidAgency = agency.find((a) => a.source === "stripe");

  const where = !pro
    ? "Nothing you set up is lost when you upgrade, or when you come back to Free later."
    : source === "comp"
      ? `Garrison staff gave this server Pro for free${details.note ? `: ${details.note}` : "."}`
      : source === "bundle"
        ? mySeat
          ? `Pro comes from one of your Agency seats (${mySeat.servers.length} of ${mySeat.seats} used).`
          : "Pro comes from someone's Agency plan. Its owner can move the seat."
        : details.currentPeriodEnd
          ? `Paid through Stripe. ${details.cancelAtPeriodEnd ? "Ends" : "Renews"} ${day(details.currentPeriodEnd)}.`
          : "This server pays for Pro itself.";

  // Upgrade buttons, only once checkout is set up: monthly first, yearly beside it.
  const buy = (tier: "pro" | "agency") => (
    <>
      <form action={checkoutAction} data-need="manager" className="tier__buy">
        <input type="hidden" name="guildId" value={guild.id} />
        <input type="hidden" name="tier" value={tier} />
        <button type="submit" name="interval" value="month" className="g-btn g-btn--primary">
          {tier === "pro" ? "Upgrade this server" : "Get Agency"}
        </button>
        <button type="submit" name="interval" value="year" className="g-btn g-btn--secondary">
          Yearly, {yearlySaving(PRICING[tier].monthly, PRICING[tier].yearly)}
        </button>
      </form>
      <p className="legal-note">
        Renews until you cancel. By upgrading, you agree to the <a href="/terms">Terms</a> and{" "}
        <a href="/refunds">Refund Policy</a>.
      </p>
    </>
  );
  const manage = (forAgency: boolean) => (
    <form action={portalAction} data-need="manager">
      <input type="hidden" name="guildId" value={guild.id} />
      {forAgency ? <input type="hidden" name="for" value="agency" /> : null}
      <button type="submit" className="g-btn g-btn--secondary">
        Manage billing
      </button>
    </form>
  );
  const tierActions = live
    ? {
        // A server with Pro isn't sold it twice; a paying one has "Manage billing" above.
        pro: pro ? undefined : buy("pro"),
        agency: paidAgency ? manage(true) : buy("agency"),
      }
    : {};

  // An Agency owner manages seats right here, on the server they're about.
  const seatControl = plan ? (
    mySeat ? (
      <form action={seatAction} data-need="manager">
        <input type="hidden" name="guildId" value={guild.id} />
        <input type="hidden" name="op" value="release" />
        <button type="submit" className="g-btn g-btn--secondary">
          Free this seat
        </button>
      </form>
    ) : pro ? (
      <p className="g-help">This server has Pro another way, so it needs no seat.</p>
    ) : used >= plan.seats ? (
      <p className="g-help">
        All {plan.seats} seats are in use. Free one from another server, or from{" "}
        <Link href="/account#agency">your account</Link>.
      </p>
    ) : (
      <form action={seatAction} data-need="manager">
        <input type="hidden" name="guildId" value={guild.id} />
        <input type="hidden" name="op" value="assign" />
        <input type="hidden" name="bundleId" value={plan.id} />
        <button type="submit" className="g-btn g-btn--primary">
          Use a seat on this server
        </button>
        <span className="g-help tier__note">
          {used === 0
            ? `All ${plan.seats} seats free`
            : `${plan.seats - used} of ${plan.seats} seats free`}
        </span>
      </form>
    )
  ) : null;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Plan</h1>
          <p>What this server has and what each plan adds; staying safe is free on every plan.</p>
        </div>
      </div>
      {outcome ? (
        <div className={`notice${outcome.ok ? " notice--ok" : ""}`} role="status">
          {outcome.text}
        </div>
      ) : null}

      <section className="g-card plan-now" aria-labelledby="now">
        <div className="plan-now__text">
          <h2 className="card-title" id="now">
            {current === "free"
              ? "This server is on Free"
              : current === "agency"
                ? "This server has Pro, from an Agency seat"
                : "This server has Pro"}
            {pro ? (
              <>
                {" "}
                <span className="g-badge g-badge--go">
                  {source === "comp" ? "Complimentary" : "Active"}
                </span>
              </>
            ) : null}
          </h2>
          <p className="card-sub">{where}</p>
        </div>
        {plan || (live && iPay) ? (
          <div className="plan-now__seat">
            {seatControl}
            {live && iPay ? manage(false) : null}
          </div>
        ) : null}
      </section>

      <section className="block" aria-labelledby="plans">
        <div className="block-head">
          <h2 className="block-title" id="plans">
            Plans
          </h2>
          <p>
            {live
              ? "Prices in US dollars, before tax. Checkout and billing are run by Stripe. Cancel any time; nothing is deleted."
              : "Prices in US dollars, before tax. Checkout isn't available right now, so nothing can be bought or charged."}
          </p>
        </div>
        <div className="act-row" id="limits">
          <RecordSheet
            id="all-limits"
            title="Every limit, side by side"
            about="Agency has Pro on each of its servers."
            button={{ label: `Compare all ${Object.keys(FEATURES).length} features`, small: true }}
            openFor="limits"
            wide
          >
            <div className="table-wrap">
              <table className="g-table g-table--fit limits-table">
                <thead>
                  <tr>
                    <th scope="col">Feature</th>
                    <th scope="col">Free</th>
                    <th scope="col">Pro and Agency</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.values(FEATURES).map((f) => (
                    <tr key={f.about}>
                      <td>{f.about}</td>
                      <td>{show(f.free)}</td>
                      <td className={f.pro !== f.free ? "limits-table__up" : undefined}>
                        {show(f.pro)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </RecordSheet>
        </div>
        <PlanCards current={current} live={live} actions={tierActions} />
      </section>

      <section className="g-card supplies" id="supplies" aria-labelledby="supplies-title">
        <div className="supplies__head">
          <div className="card-head">
            <h2 className="card-title" id="supplies-title">
              AI assistant supplies
            </h2>
            {packs.length ? (
              <RecordSheet
                id="bought"
                title="Packs bought for this server"
                about="Used after the monthly supplies run out, oldest first."
                button={{ label: "Packs bought", small: true }}
                wide
              >
                <div className="table-wrap">
                  <table className="g-table g-table--fit">
                    <thead>
                      <tr>
                        <th scope="col">Bought</th>
                        <th scope="col">Pack</th>
                        <th scope="col">Lasts until</th>
                        <th scope="col">Now</th>
                      </tr>
                    </thead>
                    <tbody>
                      {packs.map((g) => (
                        <tr key={g.id}>
                          <td>{day(g.createdAt)}</td>
                          <td>{num(g.supplies)} supplies</td>
                          <td>{day(g.expiresAt)}</td>
                          <td>{packState(g, now)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </RecordSheet>
            ) : null}
          </div>
          <p className="card-sub">
            What the AI assistant runs on. A message uses what its AI really costs, so Smart uses
            more than Fast; each change a plan makes uses 1.
          </p>
        </div>
        <div className="qm-usage supplies__usage">
          <progress
            className="qm-usage__bar"
            max={allowance.pool}
            value={allowance.poolLeft}
            aria-label={`${num(allowance.poolLeft)} of ${num(allowance.pool)} supplies left this month`}
          />
          <p className="qm-usage__text">
            <span>
              <strong>{num(allowance.poolLeft)}</strong> of {num(allowance.pool)} left this month
              {allowance.packLeft ? (
                <>
                  {" "}
                  · <strong>{num(allowance.packLeft)}</strong> extra from packs and votes
                </>
              ) : null}
            </span>
            <span className="muted">
              {allowance.perPerson
                ? "Yours, across your Free servers"
                : allowance.shared
                  ? "Shared by your Agency servers"
                  : "This server's"}{" "}
              · renews {utcDay(allowance.resetsAt)}
            </span>
          </p>
        </div>
        <ul className="packs" aria-label="Supply packs">
          {(Object.keys(SUPPLY_PACKS) as SupplyPack[]).map((key) => {
            const pack = SUPPLY_PACKS[key];
            const popular = "popular" in pack && pack.popular;
            return (
              <li key={key} className={`pack${popular ? " pack--popular" : ""}`}>
                <div className="pack__what">
                  <strong className="pack__name">
                    {pack.name}
                    {popular ? <span className="g-badge g-badge--accent">Most Popular</span> : null}
                  </strong>
                  <span className="pack__size">{num(pack.supplies)} supplies</span>
                </div>
                <span className="pack__price">{formatPrice(pack.price)}</span>
                {selling ? (
                  <form action={buySuppliesAction} data-need="manager">
                    <input type="hidden" name="guildId" value={guild.id} />
                    <input type="hidden" name="pack" value={key} />
                    <button type="submit" className="g-btn g-btn--secondary">
                      Buy
                    </button>
                  </form>
                ) : null}
              </li>
            );
          })}
        </ul>
        {/* A Free server that keeps buying packs is paying for Pro's supplies without Pro. */}
        {!pro && packs.length && live ? (
          <p className="supplies__pro">
            <strong>
              Pro gives this server {num(AI_SUPPLIES_PER_MONTH.pro)} supplies every month for{" "}
              {formatPrice(PRICING.pro.monthly)}
            </strong>
            , about what two Starter packs cost, plus Smart mode and everything else in Pro.{" "}
            <a href="#plans">Compare plans</a>
          </p>
        ) : null}
        <p className="legal-note supplies__note">
          {selling
            ? `A one-time payment for this server; nothing renews. Used after the monthly supplies run out, for a year. An unused pack is refunded in full within ${SUPPLY_PACK_REFUND_DAYS} days. `
            : "Supply packs aren't on sale right now, so nothing can be bought or charged. "}
          See the <a href="/refunds">Refund Policy</a>.
        </p>
      </section>

      {staff ? (
        <form
          action={setCompAction}
          data-need="manager"
          className="g-card card-col"
          aria-labelledby="staff"
        >
          <input type="hidden" name="guildId" value={guild.id} />
          <h2 className="card-title" id="staff">
            Staff <span className="g-badge g-badge--intel">Only you see this</span>
          </h2>
          {pro && source !== "comp" ? (
            <p className="g-help">This server has Pro another way, so there's nothing to change.</p>
          ) : source === "comp" ? (
            <div className="form-foot">
              <button type="submit" className="g-btn g-btn--secondary">
                Put back on Free
              </button>
            </div>
          ) : (
            <>
              <input type="hidden" name="comp" value="on" />
              <label className="g-field" htmlFor="note">
                <span>Why (optional)</span>
                <input
                  className="g-input"
                  id="note"
                  name="note"
                  maxLength={200}
                  placeholder="My test server"
                />
              </label>
              <div className="form-foot">
                <button type="submit" className="g-btn g-btn--secondary">
                  Give this server Pro for free
                </button>
              </div>
            </>
          )}
          <p className="g-help">
            Agency plans for a person are given on the <Link href="/staff#agency">staff page</Link>.
          </p>
        </form>
      ) : null}
    </>
  );
}
