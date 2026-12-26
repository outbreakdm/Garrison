import {
  entitlements,
  getGuildPlan,
  getRoleMenus,
  isPaused,
  listRoleMenuPosts,
  MENU_HARD_MAX,
  menuLimit,
  ROLE_MENU_PRESETS,
  readRoleMenus,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/EmptyState";
import { HowItWorks } from "@/components/HowItWorks";
import { ListHead, PlusIcon } from "@/components/ListHead";
import { HeadStatus } from "@/components/ModuleHead";
import { PlansLink } from "@/components/ProUpsell";
import { RecordSheet } from "@/components/RecordSheet";
import { RequestsPanel } from "@/components/RequestsPanel";
import { formAction } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { botTopPosition, listGuildEmojis, listGuildRoles, listTextChannels } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import { requestAction } from "../requests";
import { undoChange } from "../settings/actions";
import { addMenu, removeMenu, saveMenu } from "./actions";
import { type RoleChoice, RoleMenuEditor, RoleMenuPreview } from "./RoleMenuEditor";

export const metadata: Metadata = { title: "Role menus" };

/** The list filters (?show=), in pill order. */
const SHOWS = ["all", "posted", "unposted"] as const;
const SHOW_LABELS: Record<(typeof SHOWS)[number], string> = {
  all: "All",
  posted: "Posted",
  unposted: "Not posted",
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default async function RoleMenusPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "insignia");
  const query = await searchParams;
  const db = await getDb();
  const [raw, plan, posts, channels, roles, botTop, serverEmoji] = await Promise.all([
    getRoleMenus(db, guild.id),
    getGuildPlan(db, guild.id),
    listRoleMenuPosts(db, guild.id),
    listTextChannels(guild.id).catch(() => []),
    listGuildRoles(guild.id).catch(() => []),
    botTopPosition(guild.id),
    listGuildEmojis(guild.id).catch(() => []),
  ]);
  const ent = entitlements(plan);
  const menus = readRoleMenus(raw);
  const limit = menuLimit(ent);
  const full = menus.length >= limit;
  const pausedCount = Math.max(0, menus.length - limit);
  const channelList = channels.map((c) => ({ id: c.id, name: c.name }));
  const channelName = new Map(channels.map((c) => [c.id, c.name]));
  const postedIds = new Set(posts.map((p) => p.menuId));
  const show = SHOWS.find((k) => k === query.show) ?? "all";
  const shown = menus
    .map((menu, index) => ({ menu, index }))
    .filter(({ menu }) => show === "all" || postedIds.has(menu.id) === (show === "posted"));
  const base = `/servers/${guild.id}/insignia`;

  // Roles a menu can hand out: never managed by an integration, never with
  // moderation or admin powers. The bot checks again on every click.
  const give: RoleChoice[] = roles
    .filter((r) => !r.managed && !isDangerousRole(r.permissions))
    .map((r) => ({
      id: r.id,
      name: r.name,
      aboveBot: botTop !== null && r.position >= botTop,
    }));
  const need = roles.filter((r) => !r.managed).map(({ id, name }) => ({ id, name }));

  const flash = await readFlash();

  /** The button that starts a menu; links with ?edit=new open it too. */
  const newMenu = (
    <RecordSheet
      id="new"
      title="New role menu"
      about="Pick a starting point. You can change every word after."
      button={{
        label: (
          <>
            <PlusIcon /> New menu
          </>
        ),
        primary: true,
        disabled: full
          ? `${limit} of ${limit} menus used${plan === "pro" ? "" : `. Pro runs ${MENU_HARD_MAX}`}.`
          : undefined,
      }}
      wide
      openFor={full ? undefined : "new"}
      foot={
        <button type="submit" form="new-menu-form" className="g-btn g-btn--primary">
          Add menu
        </button>
      }
    >
      <form id="new-menu-form" action={formAction(addMenu)} className="card-col">
        <input type="hidden" name="guildId" value={guild.id} />
        <div className="preset-grid" role="radiogroup" aria-label="Start from">
          {Object.entries(ROLE_MENU_PRESETS).map(([key, p], i) => (
            <label className="preset" key={key}>
              <input type="radio" name="preset" value={key} defaultChecked={i === 0} />
              <span className="preset__body">
                <span className="preset__name">{p.name}</span>
                <span className="preset__title">{p.card.title}</span>
                <span className="g-help">
                  {p.style === "dropdown" ? "Dropdown" : "Buttons"} ·{" "}
                  {p.maxPicks === 1 ? "one at a time" : "any number"}
                </span>
              </span>
            </label>
          ))}
        </div>
        <div className="field-row">
          <label className="g-field">
            <span>Name</span>
            <input
              className="g-input"
              name="name"
              maxLength={40}
              placeholder="Keeps the starting point's name"
            />
          </label>
        </div>
      </form>
    </RecordSheet>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Role menus</h1>
          <p>Cards in Discord with buttons or a dropdown, so members pick their own roles.</p>
          <HowItWorks>
            Games, pings, name colors. Design one here and post it; every click is checked against
            what you saved.
          </HowItWorks>
        </div>
        <HeadStatus
          on={postedIds.size > 0}
          text={
            postedIds.size
              ? `${postedIds.size} of ${plural(menus.length, "menu")} posted`
              : menus.length
                ? "None posted yet"
                : "No menus yet"
          }
          href={postedIds.size ? undefined : menus.length ? "?show=unposted" : "?edit=new"}
          action={menus.length ? "Post one" : "Make one"}
        />
      </div>

      {flash?.ok ? (
        <div className="notice notice--ok" role="status">
          {flash.ok}
        </div>
      ) : null}
      {flash?.error ? (
        <div className="notice" role="alert">
          {flash.error}
        </div>
      ) : null}
      {pausedCount ? (
        <div className="notice notice--pro" role="status">
          <span>
            This server has {menus.length} menus and its plan runs {limit}, so the last{" "}
            {plural(pausedCount, "menu is", "menus are")} paused: still saved, buttons resting.
            Remove a menu, or a paid plan brings {pausedCount === 1 ? "it" : "them"} back.{" "}
            <PlansLink guildId={guild.id} className="" />
          </span>
        </div>
      ) : null}

      <RequestsPanel guildId={guild.id} kinds={["post_role_menu"]} query={query} />

      <ListHead
        filters={SHOWS.map((k) => ({
          key: k,
          label: SHOW_LABELS[k],
          n:
            k === "all"
              ? menus.length
              : menus.filter((m) => postedIds.has(m.id) === (k === "posted")).length,
          href: k === "all" ? base : `${base}?show=${k}`,
        }))}
        current={show}
        count={`${menus.length} of ${limit} menus`}
        action={newMenu}
      />

      {menus.length ? (
        <div className="menu-tiles">
          {shown.map(({ menu, index }) => {
            const post = posts.find((p) => p.menuId === menu.id) ?? null;
            const paused = isPaused(index, ent);
            const postedIn = post ? (channelName.get(post.channelId) ?? null) : null;
            const facts = [
              menu.style === "dropdown" ? "Dropdown" : "Buttons",
              plural(menu.options.length, "role"),
              ...(post ? [`in #${postedIn ?? "deleted-channel"}`] : []),
            ];
            return (
              <article className="g-card menu-tile" id={menu.id} key={menu.id}>
                <div className="menu-tile__look">
                  <RoleMenuPreview
                    menu={menu}
                    channel={postedIn}
                    roles={need}
                    channels={channelList}
                  />
                </div>
                <div className="menu-tile__text">
                  <h2 className="menu-tile__name">{menu.name}</h2>
                  <span
                    className={`g-badge${paused ? " g-badge--caution" : post ? " g-badge--go" : ""}`}
                  >
                    {paused ? "Paused" : post ? "Posted" : "Not posted"}
                  </span>
                  <p className="menu-tile__facts">{facts.join(" · ")}</p>
                </div>
                <div className="menu-tile__foot">
                  <RoleMenuEditor
                    guildId={guild.id}
                    saved={menu}
                    ent={ent}
                    give={give}
                    need={need}
                    channels={channelList}
                    postedIn={postedIn}
                    planHref={`/servers/${guild.id}/plan`}
                    saveAction={saveMenu}
                    removeAction={removeMenu}
                    undo={undoChange}
                    stamp={contentKey(menu)}
                    serverEmoji={serverEmoji}
                  />
                  <RecordSheet
                    id={`${menu.id}-post`}
                    title={post ? `Update ${menu.name}` : `Post ${menu.name}`}
                    about={
                      post
                        ? "Discord shows the menu as you saved it. Another channel moves it: the old message is deleted."
                        : "Garrison posts it as itself. Every click is checked against the saved menu."
                    }
                    button={{
                      label: post ? "Update in Discord" : "Post in Discord",
                      small: true,
                      disabled: paused
                        ? "Paused: the server has more menus than its plan runs."
                        : menu.options.length
                          ? undefined
                          : "Add a role to it first.",
                    }}
                    foot={
                      <button
                        type="submit"
                        form={`${menu.id}-post-form`}
                        className="g-btn g-btn--primary"
                      >
                        {post ? "Update menu" : "Post menu"}
                      </button>
                    }
                  >
                    <form id={`${menu.id}-post-form`} action={requestAction}>
                      <input type="hidden" name="guildId" value={guild.id} />
                      <input type="hidden" name="page" value="insignia" />
                      <input type="hidden" name="kind" value="post_role_menu" />
                      <input type="hidden" name="menuId" value={menu.id} />
                      <label className="g-field" htmlFor={`${menu.id}-channel`}>
                        <span>Channel</span>
                        <select
                          className="g-input"
                          id={`${menu.id}-channel`}
                          name="channelId"
                          required
                          defaultValue={
                            post && postedIn ? post.channelId : (channelList[0]?.id ?? "")
                          }
                        >
                          {channelList.map((c) => (
                            <option key={c.id} value={c.id}>
                              #{c.name}
                              {c.id === post?.channelId ? " (posted here)" : ""}
                            </option>
                          ))}
                        </select>
                      </label>
                    </form>
                  </RecordSheet>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          mark="groups"
          title="No role menus yet"
          action={{ label: "New menu", href: "?edit=new" }}
        >
          Start from a ready-made card, add the roles, then post it in a channel.
        </EmptyState>
      )}

      {menus.length ? (
        <p className="g-help">
          Every change is in{" "}
          <Link href={`/servers/${guild.id}/settings#history`}>Settings history</Link> and can be
          undone. A posted menu changes in Discord when you update it.
        </p>
      ) : null}
    </>
  );
}
