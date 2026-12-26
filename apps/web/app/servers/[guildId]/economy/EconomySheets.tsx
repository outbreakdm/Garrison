"use client";

import {
  type Currency,
  coinNumber,
  type EarnRules,
  ECONOMY_LIMITS,
  isIcon,
  money,
  newItemId,
  type ShopItem,
} from "@garrison/db/cards";
import { type ReactNode, useState } from "react";
import { ProTag } from "@/components/cards/CardEditor";
import { EditSheet } from "@/components/EditSheet";
import type { AutoResult } from "@/lib/autosave";

type Action = (form: FormData) => Promise<AutoResult>;
interface Named {
  id: string;
  name: string;
}
interface Saves {
  guildId: string;
  action: Action;
  undo: Action;
  stamp: string;
}

/** A number box that reports whole numbers only; empty reads as 0. */
function Num({
  label,
  value,
  onChange,
  min = 0,
  max,
  help,
}: {
  label: string;
  value: number;
  onChange: (n: number) => void;
  min?: number;
  max: number;
  help?: string;
}) {
  return (
    <label className="g-field">
      <span className="field-label">{label}</span>
      <input
        className="g-input"
        type="number"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Math.trunc(Number(e.target.value) || 0))}
      />
      {help ? <span className="g-help">{help}</span> : null}
    </label>
  );
}

export function CurrencySheet({ currency, ...saves }: Saves & { currency: Currency }) {
  return (
    <EditSheet
      {...saves}
      id="currency-edit"
      title="Currency"
      trigger="Edit"
      triggerLabel="Edit the currency"
      fields={["currency"]}
      saveLabel="Save currency"
      narrow
    >
      <CurrencyFields saved={currency} />
    </EditSheet>
  );
}

function CurrencyFields({ saved }: { saved: Currency }) {
  const [currency, setCurrency] = useState(saved);
  const drawn = { ...currency, icon: currency.icon.trim() };
  const iconOk = isIcon(drawn.icon);
  const hold =
    !currency.name.trim() || !currency.singular.trim()
      ? "Name the currency (one and many)."
      : !iconOk
        ? "Pick an emoji for the currency, or paste a server emoji like <:gold:123…>."
        : undefined;
  return (
    <div className="sheet-form" data-hold={hold}>
      <input type="hidden" name="currency" value={JSON.stringify(currency)} />
      <div className="field-row">
        <label className="g-field">
          <span className="field-label">Name</span>
          <input
            className="g-input"
            value={currency.name}
            maxLength={ECONOMY_LIMITS.currencyName}
            placeholder="Coins"
            onChange={(e) => setCurrency({ ...currency, name: e.target.value })}
          />
        </label>
        <label className="g-field">
          <span className="field-label">One of them</span>
          <input
            className="g-input"
            value={currency.singular}
            maxLength={ECONOMY_LIMITS.currencyName}
            placeholder="Coin"
            onChange={(e) => setCurrency({ ...currency, singular: e.target.value })}
          />
        </label>
      </div>
      <label className="g-field">
        <span className="field-label">Icon</span>
        <input
          className="g-input"
          value={currency.icon}
          maxLength={ECONOMY_LIMITS.icon}
          aria-invalid={!iconOk}
          onChange={(e) => setCurrency({ ...currency, icon: e.target.value })}
        />
        <span className="g-help">
          A server emoji works too: in Discord, type \:name: in a message and paste what it shows.
        </span>
      </label>
      <p className="economy-sample" aria-live="polite">
        {iconOk && currency.name.trim() ? `${money(drawn, 1250)} · ${money(drawn, 1)}` : "…"}
      </p>
    </div>
  );
}

/** One way to earn: on or off, and its numbers. */
export function EarnSheet({
  source,
  title,
  earn,
  locked,
  ...saves
}: Saves & { source: keyof EarnRules; title: string; earn: EarnRules; locked: boolean }) {
  return (
    <EditSheet
      {...saves}
      id={`earn-${source}`}
      title={title}
      trigger="Edit"
      triggerLabel={`Edit ${title.toLowerCase()}`}
      fields={["earn"]}
      saveLabel="Save"
      pro={locked && !earn[source].on ? title : null}
      narrow
      lazy
    >
      <EarnFields source={source} title={title} saved={earn} locked={locked} />
    </EditSheet>
  );
}

function EarnFields({
  source,
  title,
  saved,
  locked,
}: {
  source: keyof EarnRules;
  title: string;
  saved: EarnRules;
  locked: boolean;
}) {
  const [earn, setEarn] = useState(saved);
  const set = <K extends keyof EarnRules>(k: K, patch: Partial<EarnRules[K]>) =>
    setEarn((e) => ({ ...e, [k]: { ...e[k], ...patch } }));
  const on = earn[source].on;
  const fields: Record<keyof EarnRules, ReactNode> = {
    chat: (
      <>
        <div className="field-row">
          <Num
            label="Least per message"
            value={earn.chat.min}
            max={ECONOMY_LIMITS.chat}
            onChange={(min) => set("chat", { min })}
          />
          <Num
            label="Most per message"
            value={earn.chat.max}
            max={ECONOMY_LIMITS.chat}
            onChange={(max) => set("chat", { max })}
          />
        </div>
        <Num
          label="Once every (seconds)"
          value={earn.chat.cooldownSeconds}
          min={10}
          max={ECONOMY_LIMITS.cooldown}
          onChange={(cooldownSeconds) => set("chat", { cooldownSeconds })}
          help="Spam earns nothing extra."
        />
      </>
    ),
    daily: (
      <>
        <Num
          label="Amount"
          value={earn.daily.amount}
          max={ECONOMY_LIMITS.daily}
          onChange={(amount) => set("daily", { amount })}
        />
        <div className="field-row">
          <Num
            label="Streak bonus a day"
            value={earn.daily.streakBonus}
            max={ECONOMY_LIMITS.daily}
            onChange={(streakBonus) => set("daily", { streakBonus })}
          />
          <Num
            label="Streak grows for (days)"
            value={earn.daily.streakDays}
            min={1}
            max={ECONOMY_LIMITS.streakDays}
            onChange={(streakDays) => set("daily", { streakDays })}
            help={`Day ${earn.daily.streakDays} pays ${coinNumber(earn.daily.amount + (earn.daily.streakDays - 1) * earn.daily.streakBonus)}.`}
          />
        </div>
      </>
    ),
    pay: (
      <Num
        label="Most one member pays a day"
        value={earn.pay.dailyCap}
        max={ECONOMY_LIMITS.amount}
        onChange={(dailyCap) => set("pay", { dailyCap })}
        help="Keeps alts from funneling coins to one account."
      />
    ),
    vote: (
      <Num
        label="Coins for a vote"
        value={earn.vote.amount}
        max={ECONOMY_LIMITS.daily}
        onChange={(amount) => set("vote", { amount })}
        help="Paid in this server when a member votes from /vote here: once every 12 hours on each list, twice on Top.gg weekends."
      />
    ),
    voice: (
      <Num
        label="Every 10 minutes"
        value={earn.voice.per10}
        max={ECONOMY_LIMITS.chat}
        onChange={(per10) => set("voice", { per10 })}
        help="With someone else in the channel, not deafened, not in the AFK channel."
      />
    ),
    level: (
      <Num
        label="At each level"
        value={earn.level.perLevel}
        max={ECONOMY_LIMITS.amount}
        onChange={(perLevel) => set("level", { perLevel })}
        help="Needs Leveling on."
      />
    ),
  };
  const hold =
    source === "chat" && earn.chat.max < earn.chat.min
      ? "The most per message can't be less than the least."
      : undefined;
  return (
    <div className="sheet-form" data-hold={hold}>
      {/* Only this one: the action keeps the others as they are. */}
      <input type="hidden" name="earn" value={JSON.stringify({ [source]: earn[source] })} />
      <label className="switch">
        <input
          type="checkbox"
          checked={on}
          onChange={(e) => set(source, { on: e.target.checked })}
        />
        <span className="switch__text">
          <span>
            {title} {locked ? <ProTag on={false} /> : null}
          </span>
        </span>
      </label>
      {on ? fields[source] : null}
    </div>
  );
}

/** One thing for sale, new or changed. */
export function ShopItemSheet({
  item,
  remove,
  trigger,
  triggerClass,
  ...props
}: Saves &
  ShopLook & {
    item: ShopItem | null;
    remove: Action;
    trigger: ReactNode;
    triggerClass?: string;
  }) {
  const { currency, roles, channels, staffChannelId, pro, ...saves } = props;
  return (
    <EditSheet
      {...saves}
      id={item ? `item-${item.id}` : "item-new"}
      title={item?.name ?? "New shop item"}
      trigger={trigger}
      triggerLabel={item ? `Edit ${item.name}` : undefined}
      triggerClass={triggerClass}
      fields={["item", "staffChannelId"]}
      saveLabel="Save item"
      openFor={item ? undefined : "new"}
      lazy
      remove={
        item
          ? {
              label: "Remove item",
              ask: "Remove it from the shop? What members bought stays theirs.",
              action: remove,
            }
          : undefined
      }
    >
      <ItemFields saved={item} look={{ currency, roles, channels, staffChannelId, pro }} />
    </EditSheet>
  );
}

interface ShopLook {
  currency: Currency;
  roles: Named[];
  channels: Named[];
  staffChannelId: string | null;
  pro: boolean;
}

function ItemFields({ saved, look }: { saved: ShopItem | null; look: ShopLook }) {
  const { currency, roles, channels, pro } = look;
  const [item, setItem] = useState<ShopItem>(
    () =>
      saved ?? {
        id: newItemId(),
        name: "",
        description: null,
        emoji: null,
        price: 100,
        kind: "staff",
        roleId: null,
        hours: null,
        stock: null,
        perMember: null,
        needsRoleId: null,
        question: null,
      },
  );
  const [staff, setStaff] = useState(look.staffChannelId ?? "");
  const set = (patch: Partial<ShopItem>) => setItem({ ...item, ...patch });
  const optional = (v: string) => (v.trim() ? Math.trunc(Number(v)) || null : null);
  const hold = !item.name.trim()
    ? "Give the item a name."
    : !(item.price >= 1)
      ? "The price is 1 or more."
      : item.kind === "role" && !item.roleId
        ? "Pick the role it gives."
        : item.kind === "staff" && !staff
          ? "Pick the staff channel purchases go to."
          : undefined;
  return (
    <div className="sheet-form" data-hold={hold}>
      <input type="hidden" name="item" value={JSON.stringify(item)} />
      <input type="hidden" name="staffChannelId" value={staff} />
      <div className="item-head">
        <label className="g-field">
          <span className="field-label">Emoji</span>
          <input
            className="g-input"
            value={item.emoji ?? ""}
            maxLength={ECONOMY_LIMITS.icon}
            placeholder="⭐"
            onChange={(e) => set({ emoji: e.target.value || null })}
          />
        </label>
        <label className="g-field">
          <span className="field-label">Name</span>
          <input
            className="g-input"
            value={item.name}
            maxLength={ECONOMY_LIMITS.name}
            placeholder="VIP for a week"
            onChange={(e) => set({ name: e.target.value })}
          />
        </label>
        <label className="g-field">
          <span className="field-label">Price in {currency.name}</span>
          <input
            className="g-input"
            type="number"
            min={1}
            max={ECONOMY_LIMITS.price}
            value={item.price}
            onChange={(e) => set({ price: Math.trunc(Number(e.target.value) || 0) })}
          />
        </label>
      </div>
      <label className="g-field">
        <span className="field-label">Description</span>
        <input
          className="g-input"
          value={item.description ?? ""}
          maxLength={ECONOMY_LIMITS.description}
          placeholder="What it is and how long it lasts"
          onChange={(e) => set({ description: e.target.value || null })}
        />
      </label>
      <div className="field-row">
        <label className="g-field">
          <span className="field-label">Buying gives</span>
          <select
            className="g-input"
            value={item.kind === "role" ? (item.roleId ?? "") : "staff"}
            onChange={(e) =>
              e.target.value === "staff"
                ? set({ kind: "staff", roleId: null, hours: null })
                : set({ kind: "role", roleId: e.target.value || null, question: null })
            }
          >
            <option value="staff">Something staff hand over</option>
            <option value="">A role…</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
              </option>
            ))}
          </select>
        </label>
        {item.kind === "role" ? (
          <label className="g-field">
            <span className="field-label">
              For (hours) <ProTag on={pro} />
            </span>
            <input
              className="g-input"
              type="number"
              min={1}
              max={ECONOMY_LIMITS.hours}
              value={item.hours ?? ""}
              placeholder="Kept"
              disabled={!pro && !item.hours}
              onChange={(e) => set({ hours: optional(e.target.value) })}
            />
          </label>
        ) : (
          <label className="g-field">
            <span className="field-label">Staff channel</span>
            <select className="g-input" value={staff} onChange={(e) => setStaff(e.target.value)}>
              <option value="">Pick a staff channel</option>
              {channels.map((c) => (
                <option key={c.id} value={c.id}>
                  #{c.name}
                </option>
              ))}
            </select>
            <span className="g-help">
              Each purchase posts a card there with Done and Refund. All hand-delivered items share
              it.
            </span>
          </label>
        )}
      </div>
      {item.kind === "staff" ? (
        <label className="g-field">
          <span className="field-label">Ask before buying</span>
          <input
            className="g-input"
            value={item.question ?? ""}
            maxLength={ECONOMY_LIMITS.question}
            placeholder="Which color? Leave empty to ask nothing"
            onChange={(e) => set({ question: e.target.value || null })}
          />
        </label>
      ) : null}
      <fieldset className="editor-group">
        <legend className="g-label">Limits</legend>
        <div className="field-row">
          <label className="g-field">
            <span className="field-label">Stock</span>
            <input
              className="g-input"
              type="number"
              min={1}
              max={ECONOMY_LIMITS.stock}
              value={item.stock ?? ""}
              placeholder="No limit"
              onChange={(e) => set({ stock: optional(e.target.value) })}
            />
          </label>
          <label className="g-field">
            <span className="field-label">Per member</span>
            <input
              className="g-input"
              type="number"
              min={1}
              max={ECONOMY_LIMITS.stock}
              value={item.perMember ?? ""}
              placeholder="No limit"
              onChange={(e) => set({ perMember: optional(e.target.value) })}
            />
          </label>
        </div>
        <label className="g-field">
          <span className="field-label">Only for</span>
          <select
            className="g-input"
            value={item.needsRoleId ?? ""}
            onChange={(e) => set({ needsRoleId: e.target.value || null })}
          >
            <option value="">Everyone</option>
            {roles.map((r) => (
              <option key={r.id} value={r.id}>
                @{r.name}
              </option>
            ))}
          </select>
        </label>
      </fieldset>
    </div>
  );
}
