import {
  coinNumber,
  coinsPerDay,
  ECONOMY_LIMITS,
  entitlements,
  getEconomy,
  getGuildPlan,
  getWallet,
  listLedger,
  listPurchases,
  money,
  walletRank,
} from "@garrison/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EmptyState } from "@/components/EmptyState";
import { formatTime } from "@/components/format";
import { Chart } from "@/components/insights/Chart";
import { ListRow, ListRows } from "@/components/ListRow";
import { RecordSheet } from "@/components/RecordSheet";
import { dayPoints } from "@/lib/chart-days";
import { getDb } from "@/lib/db";
import { listGuildRoles } from "@/lib/discord";
import { readFlash } from "@/lib/flash";
import { memberSpace } from "@/lib/member";
import { buyFromShop } from "../actions";

export const metadata: Metadata = { title: "Wallet" };

const SOURCE: Record<string, string> = {
  chat: "Chatting",
  voice: "Voice",
  daily: "Daily claim",
  level: "Level-up",
  give: "From staff",
  take: "Taken by staff",
  pay_in: "Paid by",
  pay_out: "Paid to",
  buy: "Bought",
  refund: "Refunded",
  vote: "Voted for Garrison",
};
const STATUS: Record<string, string> = {
  done: "Yours",
  waiting: "Staff will hand it over",
  refunded: "Refunded",
  expired: "Ran out",
};

/**
 * A member's own coins in this server: balance and place, the shop with Buy, what they bought
 * and their recent history. Only their own; shows while the economy is on.
 */
export default async function WalletPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { session, guild, show } = await memberSpace(guildId);
  if (!show.wallet) notFound();
  const db = await getDb();
  const [config, plan, wallet, history, bought, roles, perDay, flash] = await Promise.all([
    getEconomy(db, guild.id),
    getGuildPlan(db, guild.id),
    getWallet(db, guild.id, session.userId),
    listLedger(db, guild.id, { userId: session.userId, limit: 20 }),
    listPurchases(db, guild.id, { userId: session.userId, limit: 20 }),
    listGuildRoles(guild.id).catch(() => []),
    coinsPerDay(db, guild.id, 30, new Date(), session.userId),
    readFlash(),
  ]);
  const rank = await walletRank(db, guild.id, wallet.balance);
  const items = config.shop.slice(0, entitlements(plan)["economy.items"]);
  const roleName = new Map(roles.map((r) => [r.id, r.name]));
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="member__page">
      <div className="page-head">
        <div>
          <h1>Wallet</h1>
          <p>
            Earn {config.currency.name.toLowerCase()} by taking part in {guild.name}, and spend them
            in its shop.
          </p>
        </div>
      </div>
      {flash?.ok ? (
        <div className="notice notice--ok" role="status">
          {flash.ok}
        </div>
      ) : flash?.error ? (
        <div className="notice" role="alert">
          {flash.error}
        </div>
      ) : null}

      <section className="stat-tiles" aria-label="Your coins">
        <div className="g-card stat-tile">
          <span className="stat-tile__label">Balance</span>
          <span className="stat-tile__value">{money(config.currency, wallet.balance)}</span>
          <span className="stat-tile__foot">
            <span className="g-help">
              {wallet.balance > 0 ? `#${coinNumber(rank)} in the server` : "Start by chatting"}
            </span>
          </span>
        </div>
        {config.earn.daily.on ? (
          <div className="g-card stat-tile">
            <span className="stat-tile__label">Daily claim</span>
            <span className="stat-tile__value">
              {wallet.lastDaily === today ? "Claimed" : "Ready"}
            </span>
            <span className="stat-tile__foot">
              <span className="g-help">
                {wallet.lastDaily === today
                  ? `Streak: ${wallet.streak} ${wallet.streak === 1 ? "day" : "days"}. Back tomorrow (UTC).`
                  : "Use /daily in Discord."}
              </span>
            </span>
          </div>
        ) : null}
      </section>

      <section className="g-card" aria-labelledby="coins-title">
        <div className="card-head">
          <h2 className="card-title" id="coins-title">
            Earned and spent
          </h2>
          <span className="g-help">Last 30 days</span>
        </div>
        <Chart
          label="Your coins earned and spent by day, last 30 days"
          points={dayPoints(perDay, (d) => ({ value: d.earned, down: d.spent }))}
          names={{ value: "Earned", down: "Spent" }}
          empty="Coins you earn show here, a bar a day."
        />
      </section>

      {items.length ? (
        <section className="card-col" aria-labelledby="shop-title">
          <h2 className="card-title" id="shop-title">
            Shop
          </h2>
          <ul className="shop-tiles">
            {items.map((item) => {
              const short = item.price - wallet.balance;
              const what =
                item.kind === "role"
                  ? `The @${roleName.get(item.roleId ?? "") ?? "role"} role${item.hours ? ` for ${item.hours} hours` : ""}`
                  : "Handed over by staff";
              return (
                <li key={item.id} className="g-card shop-tile">
                  <span className="shop-tile__emoji" aria-hidden="true">
                    {item.emoji && !item.emoji.startsWith("<") ? item.emoji : "◆"}
                  </span>
                  <strong className="shop-tile__name">{item.name}</strong>
                  <span className="shop-tile__what">
                    {what}
                    {item.description ? `. ${item.description}` : ""}
                  </span>
                  <span className="shop-tile__foot">
                    <span className="shop-tile__price">{money(config.currency, item.price)}</span>
                    <RecordSheet
                      id={`buy-${item.id}`}
                      title={`Buy ${item.name}?`}
                      about={what}
                      triggerLabel={`Buy ${item.name}`}
                      button={{
                        label: "Buy",
                        small: true,
                        disabled:
                          short > 0 ? `${money(config.currency, short)} more needed` : undefined,
                      }}
                      foot={
                        <button
                          type="submit"
                          form={`buy-${item.id}-form`}
                          className="g-btn g-btn--primary"
                        >
                          Buy for {money(config.currency, item.price)}
                        </button>
                      }
                    >
                      <form action={buyFromShop} id={`buy-${item.id}-form`} className="sheet-form">
                        <input type="hidden" name="guildId" value={guild.id} />
                        <input type="hidden" name="itemId" value={item.id} />
                        {item.question ? (
                          <label className="g-field" htmlFor={`answer-${item.id}`}>
                            <span className="field-label">{item.question}</span>
                            <input
                              className="g-input"
                              id={`answer-${item.id}`}
                              name="answer"
                              required
                              maxLength={ECONOMY_LIMITS.answer}
                            />
                          </label>
                        ) : null}
                        <p>
                          You have {money(config.currency, wallet.balance)}, and{" "}
                          {money(config.currency, Math.max(0, -short))} left after this.
                        </p>
                      </form>
                    </RecordSheet>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {bought.length ? (
        <section className="g-card" aria-labelledby="bought-title">
          <div className="card-head">
            <h2 className="card-title" id="bought-title">
              What you bought
            </h2>
          </div>
          <ListRows>
            {bought.map((p) => (
              <ListRow
                key={p.id}
                name={p.itemName}
                detail={`${STATUS[p.status] ?? p.status}${p.expiresAt && p.status === "done" ? ` · until ${formatTime(p.expiresAt)}` : ""}`}
                meta={money(config.currency, p.price)}
              />
            ))}
          </ListRows>
        </section>
      ) : null}

      {history.length ? (
        <section className="g-card" aria-labelledby="history-title">
          <div className="card-head">
            <h2 className="card-title" id="history-title">
              History
            </h2>
          </div>
          <ListRows>
            {history.map((l) => (
              <ListRow
                key={l.id}
                name={`${SOURCE[l.source] ?? l.source}${l.actorName && (l.source === "pay_in" || l.source === "pay_out") ? ` ${l.actorName}` : ""}`}
                detail={`${l.reason ? `${l.reason} · ` : ""}${formatTime(l.at)}`}
                meta={
                  <span className={l.amount > 0 ? "tone-go" : undefined}>
                    {l.amount > 0 ? "+" : "−"}
                    {money(config.currency, Math.abs(l.amount))}
                  </span>
                }
              />
            ))}
          </ListRows>
        </section>
      ) : (
        <EmptyState mark="log" title="Nothing in your history yet">
          Coins you earn and spend show here.
        </EmptyState>
      )}
    </div>
  );
}
