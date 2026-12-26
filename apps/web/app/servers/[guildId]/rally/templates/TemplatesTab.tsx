import {
  checkTemplates,
  getGuildPlan,
  getRallyTemplates,
  PLAN_LIMITS,
  parseSlots,
  type RallyTemplate,
  TEMPLATE_PRESETS,
} from "@garrison/db";
import { EmptyState } from "@/components/EmptyState";
import { ListHead, PlusIcon } from "@/components/ListHead";
import { RecordSheet } from "@/components/RecordSheet";
import { getDb } from "@/lib/db";
import { listNotifiableRoles, listTextChannels } from "@/lib/discord";
import { contentKey } from "@/lib/flash";
import { undoChange } from "../../settings/actions";
import { addTemplate, removeTemplate, saveTemplate } from "./actions";
import { TemplatePost, TemplateSheet } from "./TemplateSheet";

/** What sets a template apart, in a line. */
function about(t: RallyTemplate, channelName: (id: string) => string | undefined) {
  const where = t.channelIds.map((id) => `#${channelName(id) ?? "deleted-channel"}`);
  return [
    where.length ? `Only in ${where.join(", ")}` : "Any channel",
    `open ${t.lifetimeHours} h`,
    t.voice ? "voice channel when full" : "",
    t.notifyRoleId ? "pings a role" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * The Templates tab of Groups and raids: each template as the group it posts, edited in the
 * popup. The page around it has already checked access.
 */
export async function TemplatesTab({ guildId }: { guildId: string }) {
  const db = await getDb();
  const [raw, plan, channels, roles] = await Promise.all([
    getRallyTemplates(db, guildId),
    getGuildPlan(db, guildId),
    listTextChannels(guildId).catch(() => []),
    listNotifiableRoles(guildId).catch(() => []),
  ]);
  const checked = checkTemplates(raw, "pro");
  const templates = checked.ok ? checked.value : [];
  const limit = PLAN_LIMITS[plan];
  const full = templates.length >= limit.templates;
  const channelName = (id: string) => channels.find((c) => c.id === id)?.name;

  return (
    <>
      <ListHead
        title="Templates"
        count={`${templates.length} of ${limit.templates}`}
        action={
          <RecordSheet
            id="new-template"
            openFor="new-template"
            title="New template"
            about="A starting point: every word can be changed next, so any game works."
            button={{
              label: (
                <>
                  <PlusIcon /> New template
                </>
              ),
              primary: true,
              disabled: full ? `This plan has ${limit.templates} templates.` : undefined,
            }}
            foot={
              <button type="submit" form="new-template-form" className="g-btn g-btn--primary">
                Add and edit
              </button>
            }
          >
            <form action={addTemplate} id="new-template-form" className="sheet-form">
              <input type="hidden" name="guildId" value={guildId} />
              <label className="g-field">
                <span>Start from</span>
                <select className="g-input" name="preset" defaultValue="dungeon">
                  {Object.entries(TEMPLATE_PRESETS).map(([key, p]) => (
                    <option key={key} value={key}>
                      {p.name}
                      {p.game ? ` (${p.game})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="g-field">
                <span>Name</span>
                <input
                  className="g-input"
                  name="name"
                  maxLength={32}
                  placeholder="Keeps the starting point's name"
                />
              </label>
              {plan === "free" ? (
                <p className="g-help">
                  Free has {PLAN_LIMITS.free.templates} templates. Pro has{" "}
                  {PLAN_LIMITS.pro.templates}, and can ping a role when a group goes up.
                </p>
              ) : null}
            </form>
          </RecordSheet>
        }
      />
      <p className="g-help">
        Roles, button words and channels for each game. Members pick one with{" "}
        <code>/lfg create</code>.
      </p>
      {templates.length > limit.templates ? (
        <div className="notice" role="alert">
          This server has {templates.length} templates, but its plan includes {limit.templates}.
          Only the first {limit.templates} can be used until you delete some or upgrade.
        </div>
      ) : null}
      {templates.length ? (
        <div className="menu-tiles">
          {templates.map((t) => {
            const slots = parseSlots(t.roles, t.size);
            return (
              <article className="g-card menu-tile" key={t.id} aria-label={t.name}>
                <div className="menu-tile__look" aria-hidden="true">
                  <TemplatePost
                    name={t.name}
                    game={t.game}
                    slots={slots.ok ? slots.value : []}
                    wording={t.wording}
                    channel={channelName(t.channelIds[0] ?? "")}
                  />
                </div>
                <div className="menu-tile__text">
                  <h3 className="menu-tile__name">{t.name}</h3>
                  {t.isDefault ? <span className="g-badge g-badge--accent">Default</span> : null}
                  <p className="menu-tile__facts">{about(t, channelName)}</p>
                </div>
                <div className="menu-tile__foot">
                  <TemplateSheet
                    guildId={guildId}
                    template={t}
                    channels={channels.map((c) => ({ id: c.id, name: c.name }))}
                    roles={roles.map((r) => ({
                      id: r.id,
                      name: r.name,
                      mentionable: Boolean(r.mentionable),
                    }))}
                    canNotify={limit.notifyRole}
                    action={saveTemplate}
                    undo={undoChange}
                    remove={removeTemplate}
                    stamp={contentKey(t)}
                  />
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <EmptyState
          mark="groups"
          title="No templates yet"
          headingLevel={3}
          action={{ label: "New template", href: "?tab=templates&edit=new-template" }}
        >
          Without one, groups use Garrison's standard words and no roles.
        </EmptyState>
      )}
    </>
  );
}
