import {
  AI_SUPPLIES_PER_MONTH,
  aiAllowance,
  describeEdits,
  engineLabel,
  entitlements,
  formatPrice,
  getGuildPlan,
  latestQmThread,
  listDashboardActions,
  listQmBuilds,
  listQmThread,
  listQmThreads,
  listTemplates,
  PRICING,
  QM_MIN_MESSAGE_SUPPLIES,
  QM_MODELS,
  QM_SETTINGS_MODULES,
  type QmBuild,
  qmChangeCount,
  qmChargedChanges,
  qmHoldSupplies,
  qmTypicalSupplies,
  readSettings,
  SUPPLY_PACKS,
  TEMPLATE_NAME_MAX,
  TEMPLATES_PER_USER,
} from "@garrison/db";
import type { Metadata } from "next";
import { WaitingForBot } from "@/components/BotOffline";
import { BuilderShell, PanelButton, PanelClose } from "@/components/builder/BuilderShell";
import { ComposerInput, CopyReply, Elapsed } from "@/components/builder/Composer";
import { type EditItems, PanelEditing, PanelTools } from "@/components/builder/PanelEdit";
import { Delta, PlanCard, ReplyText } from "@/components/builder/Reply";
import { ProTag } from "@/components/cards/CardEditor";
import { EmptyState } from "@/components/EmptyState";
import { FeaturesPanel } from "@/components/FeaturesPanel";
import { formatTime } from "@/components/format";
import { ListHead, PlusIcon } from "@/components/ListHead";
import { ListRows, RowInside } from "@/components/ListRow";
import { ModelPicker } from "@/components/ModelPicker";
import { NavIcon } from "@/components/NavIcon";
import { PageTabs, TabPanel } from "@/components/PageTabs";
import { PlanDetails } from "@/components/PlanDetails";
import { RecordFacts, RecordSheet } from "@/components/RecordSheet";
import { ReplyFeedback } from "@/components/ReplyFeedback";
import { REQUEST_ERRORS, RequestsPanel } from "@/components/RequestsPanel";
import { ScrollToEnd } from "@/components/ScrollToEnd";
import { type PreviewEdit, ServerPreview } from "@/components/ServerPreview";
import { HandButton } from "@/components/WorkspaceEdit";
import { WritePreview } from "@/components/WritePreview";
import { cleanPrompt } from "@/lib/build-prompt";
import { getDb } from "@/lib/db";
import { getServerLayout, guildOwnerId } from "@/lib/discord";
import { readFlash } from "@/lib/flash";
import { isDangerousRole } from "@/lib/permissions";
import {
  currentVersion,
  draftValues,
  featureOrder,
  itemValues,
  namedItems,
  planGroups,
  starters,
  tookText,
} from "@/lib/qm-builder";
import { afterRows, orderLines, postPreviews, previewServer, settingDiffs } from "@/lib/qm-preview";
import { requireGuildAccess } from "@/lib/session";
import { requestAction } from "../requests";
import { removeTemplate } from "./actions";

export const metadata: Metadata = { title: "AI assistant" };

/** What a full chat message holds while it runs: 3 rounds on Haiku (the bot's default). */
const QM_FULL_MESSAGE_SUPPLIES = qmHoldSupplies("claude-haiku-5-5", 3);

/** A request is at most this long, as the bot enforces. */
const REQUEST_MAX = 500;

/** What became of a draft, shown on the chat message that made it. Drafts no longer expire
 * (2026-11-23): a waiting one is waiting; "expired" is only on drafts from before. */
const OUTCOME: Record<QmBuild["status"], string> = {
  pending: "Waiting",
  applied: "Applied",
  cancelled: "Discarded",
  expired: "Expired",
  failed: "Stopped partway",
  rolled_back: "Undone",
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The assistant's tabs: the conversation and its plan, then saved server layouts. */
const AI_TABS = ["chat", "history", "templates"] as const;
/** Requests the Your server panel reports on: building, discarding and changing the draft. */
const DRAFT_KINDS = new Set(["qm_apply", "qm_cancel", "qm_remove", "qm_edit"]);
/** How long the panel shows how the last of those went. */
const OUTCOME_MS = 2 * 60_000;

export default async function QuartermasterPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const query = await searchParams;
  const { guild, session, role } = await requireGuildAccess(guildId, "quartermaster");
  const db = await getDb();
  const fresh = query.fresh === "1";
  // A past conversation reopened from the list, or the latest one.
  const asked =
    typeof query.thread === "string" && /^[0-9a-f-]{36}$/.test(query.thread) ? query.thread : null;
  const [
    builds,
    actions,
    layout,
    templates,
    guildPlan,
    ownerId,
    flash,
    allowance,
    latest,
    threads,
  ] = await Promise.all([
    listQmBuilds(db, guild.id, 25),
    listDashboardActions(db, guild.id, 30),
    getServerLayout(guild.id).catch(() => null),
    listTemplates(db, session.userId),
    getGuildPlan(db, guild.id),
    guildOwnerId(guild.id).catch(() => null),
    readFlash(),
    aiAllowance(db, guild.id, session.userId),
    fresh || asked ? null : latestQmThread(db, guild.id, session.userId),
    listQmThreads(db, guild.id, session.userId, 30),
  ]);
  const threadId = fresh ? null : (asked ?? latest);
  const [messages, featureValues] = await Promise.all([
    threadId ? listQmThread(db, guild.id, session.userId, threadId) : [],
    Promise.all(
      QM_SETTINGS_MODULES.map(
        async (m) => [m, await readSettings(db, guild.id, m).catch(() => null)] as const,
      ),
    ).then((rows) => Object.fromEntries(rows)),
  ]);
  // The Features tab opens on its own after a save there.
  const tab = query.tab === "modules" ? "modules" : "channels";
  // "Build me a…" from the landing page lands here written in, for you to send.
  const prefill = cleanPrompt(query.prompt).slice(0, REQUEST_MAX);
  const ent = entitlements(guildPlan);
  const isOwner = ownerId === session.userId;
  const now = Date.now();
  // A Discard the bot hasn't done yet: the draft goes from the page at once, and the page
  // keeps refreshing until the bot confirms (or says why not, and the draft comes back).
  const discardingIds = new Set(
    actions
      .filter(
        (a) =>
          a.kind === "qm_cancel" &&
          a.requestedById === session.userId &&
          (a.status === "pending" || a.status === "running"),
      )
      .map((a) => String((a.payload as { id?: string }).id ?? "")),
  );
  const discarding = discardingIds.size > 0;
  // Drafts don't expire: one waits until it's applied, discarded or replaced.
  const waiting = (b: QmBuild) => b.status === "pending" && !discardingIds.has(b.id);

  // The draft: the one this conversation made last, or one of yours still waiting.
  const lastDraftId = [...messages].reverse().find((m) => m.buildId)?.buildId;
  const plan =
    builds.find((b) => b.id === lastDraftId && waiting(b)) ??
    builds.find((b) => waiting(b) && b.requestedById === session.userId) ??
    null;
  const mine = plan?.requestedById === session.userId;
  // Builds that reached the server, newest first. Drafts that were replaced or discarded don't.
  const history = builds.filter(
    (b) => b.status === "applied" || b.status === "failed" || b.status === "rolled_back",
  );
  const applying = plan
    ? actions.some(
        (a) =>
          a.kind === "qm_apply" &&
          (a.status === "pending" || a.status === "running") &&
          (a.payload as { id?: string }).id === plan.id,
      )
    : false;
  const preview = layout
    ? previewServer(layout, plan?.plan ?? [], guild.id, plan?.orders ?? [], plan?.edits ?? [])
    : null;
  // The Your server panel: what you asked of the draft, and how the last request went.
  const draftRequests = actions.filter(
    (a) => DRAFT_KINDS.has(a.kind) && a.requestedById === session.userId,
  );
  const saving = draftRequests.some(
    (a) => a.kind === "qm_edit" && (a.status === "pending" || a.status === "running"),
  );
  const lastDraftRequest = draftRequests[0];
  // A failure says why; a hand change that worked shows in the tree, so it needs no notice.
  const outcome =
    lastDraftRequest &&
    now - lastDraftRequest.createdAt.getTime() < OUTCOME_MS &&
    (lastDraftRequest.status === "failed" ||
      (lastDraftRequest.status === "done" && lastDraftRequest.kind !== "qm_edit"))
      ? lastDraftRequest
      : null;
  const requestError = typeof query.error === "string" ? REQUEST_ERRORS[query.error] : undefined;
  // Changes Discord overtook while the draft waited: the item was renamed or deleted there.
  // Apply waits until each is kept (made against the name it has now) or dropped.
  const liveName = new Map<string, string>(
    layout
      ? [
          ...[...layout.loose, ...layout.categories.flatMap((c) => c.channels)].map(
            (c) => [c.id, c.name] as [string, string],
          ),
          ...layout.categories.map((c) => [c.id, c.name] as [string, string]),
          ...layout.roles.map((r) => [r.id, r.name] as [string, string]),
        ]
      : [],
  );
  const conflicts = layout
    ? (plan?.edits ?? []).flatMap((e): { id: string; text: string; keep: string | null }[] => {
        const now = liveName.get(e.id);
        if (now === undefined)
          return [{ id: e.id, text: `${e.was} isn't in the server anymore.`, keep: null }];
        if (now === e.was) return [];
        return [
          {
            id: e.id,
            text: `${e.was} was renamed to ${now} in Discord since this was drafted.`,
            keep: e.name ? e.name : now,
          },
        ];
      })
    : [];
  // Hand changes: managers, on their own draft (or none yet), while nothing is being built.
  // A draft's new channels can be picked for a feature too, by their ref.
  const making = (kind: "create_text_channel" | "create_category") =>
    (plan?.plan ?? [])
      .filter((o) => o.kind === kind)
      .map((o) => ({ id: o.ref, name: `${o.name} (new)` }));
  const featureChannels = {
    text: [
      ...(layout
        ? [...layout.loose, ...layout.categories.flatMap((c) => c.channels)]
            .filter((c) => c.kind === "text")
            .map((c) => ({ id: c.id, name: c.name }))
        : []),
      ...making("create_text_channel"),
    ],
    categories: [
      ...(layout ? layout.categories.map((c) => ({ id: c.id, name: c.name })) : []),
      ...making("create_category"),
    ],
  };
  const canEdit = role === "manager" && (!plan || mine) && !applying && Boolean(layout);
  const edit: PreviewEdit | undefined =
    canEdit && layout
      ? {
          guildId: guild.id,
          version: `${plan?.id ?? "none"}:${saving}`,
          locked: Object.fromEntries(
            layout.roles.flatMap((r) =>
              r.managed
                ? [[r.id, "Belongs to an app, so only Discord changes it."]]
                : isDangerousRole(r.permissions ?? "0")
                  ? [[r.id, "Has staff powers: change it in Server Settings → Roles."]]
                  : [],
            ),
          ),
        }
      : undefined;
  // What each item is set to, for the panel's editors.
  const goneIds = new Set(
    (plan?.edits ?? []).filter((e) => e.kind.startsWith("delete_")).map((e) => e.id),
  );
  const editItems: EditItems | null =
    edit && layout
      ? {
          guildId: guild.id,
          items: itemValues(layout, guild.id, plan, edit.locked),
          categories: [
            ...layout.categories
              .filter((c) => !goneIds.has(c.id))
              .map((c) => ({ id: c.id, name: c.name })),
            ...making("create_category"),
          ],
          roles: [
            ...layout.roles
              .filter((r) => !r.managed && !goneIds.has(r.id))
              .map((r) => ({ id: r.id, name: r.name })),
            ...(plan?.plan ?? [])
              .filter((o) => o.kind === "create_role")
              .map((o) => ({ id: o.ref, name: `${o.name} (new)` })),
          ],
        }
      : null;
  const groups = plan ? planGroups(plan) : [];
  const total = groups.reduce(
    (n, g) => ({
      added: n.added + g.added,
      changed: n.changed + g.changed,
      deleted: n.deleted + g.deleted,
    }),
    { added: 0, changed: 0, deleted: 0 },
  );
  const inTab = (id: string) => {
    const g = groups.find((x) => x.tab === id);
    return g ? g.added + g.changed + g.deleted : 0;
  };
  // Taking one item out of the draft: the bot stores the rest as the next version.
  const removeForm = (what: Record<string, string>, label = "Remove from plan") =>
    plan && mine ? (
      <form action={requestAction} className="qm-remove">
        <input type="hidden" name="guildId" value={guild.id} />
        <input type="hidden" name="page" value="quartermaster" />
        <input type="hidden" name="kind" value="qm_remove" />
        <input type="hidden" name="id" value={plan.id} />
        {Object.entries(what).map(([k, v]) => (
          <input type="hidden" name={k} value={v} key={k} />
        ))}
        <button
          type="submit"
          className="g-btn g-btn--ghost g-btn--sm qm-remove__btn"
          disabled={applying}
        >
          {label}
        </button>
      </form>
    ) : null;
  const diffs = plan ? settingDiffs(layout, plan.plan, plan.settings ?? []) : [];
  const posts = plan ? postPreviews(layout, plan.plan, plan.posts ?? []) : [];
  const writes = plan?.writes ?? [];
  // Mentions in written text, as names (they never ping).
  const mentionNames = {
    // The plan's new roles by ref too, so a new role menu names them.
    roles: new Map([
      ...(layout?.roles ?? []).map((r) => [r.id, r.name] as [string, string]),
      ...(plan?.plan ?? [])
        .filter((o) => o.kind === "create_role")
        .map((o) => [o.ref, o.name] as [string, string]),
    ]),
    channels: new Map([
      ...[...(layout?.loose ?? []), ...(layout?.categories ?? []).flatMap((c) => c.channels)].map(
        (c) => [c.id, c.name] as [string, string],
      ),
      // And its new channels by ref, so a giveaway names where it goes.
      ...(plan?.plan ?? [])
        .filter((o) => o.kind === "create_text_channel")
        .map((o) => [o.ref, o.name] as [string, string]),
    ]),
  };
  const orders = plan ? orderLines(plan.orders ?? [], plan.plan, layout) : [];
  // Changes to what exists, and deletions, as the bot describes them ("~ #general: renamed …").
  const editNames = new Map<string, string>([
    ...(plan?.plan ?? []).map((o) => [o.ref, o.name] as [string, string]),
    ...(layout?.categories ?? []).map((c) => [c.id, c.name] as [string, string]),
    ...(layout?.roles ?? []).map((r) => [r.id, r.name] as [string, string]),
  ]);
  const edits = plan
    ? describeEdits(plan.edits ?? [], editNames).map((line) => {
        const gone = line.startsWith("−");
        const body = line.slice(2);
        const cut = gone ? body.indexOf(" (") : body.indexOf(": ");
        return {
          gone,
          what: cut > 0 ? body.slice(0, cut) : body,
          how: cut > 0 ? body.slice(cut + (gone ? 2 : 2)).replace(/\)$/, "") : "",
        };
      })
    : [];
  const deleting = edits.filter((e) => e.gone).length;
  const changes = plan ? qmChangeCount(plan) : 0;
  // What the draft costs: hand changes are free.
  const charged = plan ? qmChargedChanges(plan) : 0;
  const built = plan?.created.length ?? 0;
  // The server as it would be: what the plan panel's head counts.
  const counts = preview
    ? {
        channels:
          preview.loose.length +
          afterRows(preview.categories).reduce((n, c) => n + afterRows(c.channels).length, 0),
        roles: afterRows(preview.roles).length,
        categories: afterRows(preview.categories).length,
      }
    : null;
  const extras =
    diffs.length +
    posts.length +
    writes.length +
    orders.length +
    edits.length +
    (plan?.notes ? 1 : 0);

  // A message on its way: queued (shown as sent) or being answered (Garrison is typing).
  const myChat = actions.filter(
    (a) =>
      a.kind === "qm_chat" &&
      a.requestedById === session.userId &&
      (a.status === "pending" || a.status === "running"),
  );
  const queued = myChat
    .filter((a) => a.status === "pending")
    .map((a) => String((a.payload as { message?: string }).message ?? ""))
    .reverse();
  const thinking = myChat.length > 0;
  // A reply that looks at settings first can take a minute or two; say so after one.
  const sentAt = Math.min(...myChat.map((a) => a.createdAt.getTime()));
  const slow = thinking && now - sentAt > 60_000;
  const lastBot = [...messages].reverse().find((m) => m.role === "assistant");
  // What the assistant is doing while it replies, as the bot writes it on the request.
  const step = myChat.find((a) => a.status === "running")?.message ?? null;
  // Fast or Smart: the conversation keeps the model it last used.
  const smartAllowed = allowance.tier !== "free";
  const isSmart = (model: string | null) => Boolean(model?.startsWith("claude-sonnet"));
  const initialModel = smartAllowed && isSmart(lastBot?.model ?? null) ? "smart" : "fast";
  const prices = {
    fast: {
      typical: qmTypicalSupplies(QM_MODELS.fast.id),
      hold: qmHoldSupplies(QM_MODELS.fast.id, 3),
    },
    smart: {
      typical: qmTypicalSupplies(QM_MODELS.smart.id),
      hold: qmHoldSupplies(QM_MODELS.smart.id, 3),
    },
  };
  const choices = thinking
    ? []
    : messages.length === 0
      ? []
      : messages.at(-1)?.role === "assistant"
        ? (lastBot?.choices ?? [])
        : [];
  const chatHidden = (
    <>
      <input type="hidden" name="guildId" value={guild.id} />
      <input type="hidden" name="page" value="quartermaster" />
      <input type="hidden" name="kind" value="qm_chat" />
      {threadId && !fresh ? <input type="hidden" name="threadId" value={threadId} /> : null}
      {fresh ? <input type="hidden" name="fresh" value="1" /> : null}
    </>
  );

  const { suppliesLeft, poolLeft, packLeft, pool, perPerson, shared, resetsAt } = allowance;
  const num = (n: number) => n.toLocaleString("en-US");
  // Less than a full message's hold left: say where more comes from.
  const low = suppliesLeft < QM_FULL_MESSAGE_SUPPLIES;
  // The offer shows from the last tenth of the month's pool (a few Smart messages on Pro).
  const runningLow = low || suppliesLeft <= Math.floor(pool / 10);
  const renews = resetsAt.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const canMessage = suppliesLeft >= QM_MIN_MESSAGE_SUPPLIES;
  const blocked = thinking ? "Garrison is replying" : canMessage ? null : "Out of supplies";
  const empty = messages.length === 0 && !queued.length && !thinking;
  // The panel opens by itself while it has something to say.
  const autoOpen = Boolean(plan || outcome || requestError || tab === "modules");
  const here = threads.find((t) => t.threadId === threadId);

  const composer = (
    <form
      id="qm-composer"
      action={requestAction}
      className="aib-composer"
      key={`${threadId ?? "new"}:${messages.length}`}
    >
      {chatHidden}
      <label className="sr-only" htmlFor="qm-message">
        Message the AI assistant
      </label>
      <ComposerInput
        max={REQUEST_MAX}
        prefill={prefill || undefined}
        placeholder={
          messages.length
            ? "Answer, or ask for changes"
            : "We play Valorant and Apex, about 200 members, mostly ranked"
        }
      />
      <div className="aib-composer__foot">
        <ModelPicker
          form="qm-composer"
          initial={initialModel}
          smartAllowed={smartAllowed}
          fast={prices.fast}
          smart={prices.smart}
          suppliesLeft={suppliesLeft}
          upgradeHref={`/servers/${guild.id}/plan`}
        >
          <div className="qm-usage">
            <progress
              className="qm-usage__bar"
              max={pool}
              value={poolLeft}
              aria-label={`${num(poolLeft)} of ${num(pool)} supplies left this month`}
            />
            <p className="qm-usage__text">
              <span>
                <strong>{num(poolLeft)}</strong> of {num(pool)} supplies left this month
                {packLeft ? `, and ${num(packLeft)} extra from packs and votes` : ""}
              </span>
              <span className="muted">
                Renews {renews}. Applying uses 1 for each change the AI made
                {perPerson ? "; shared across your Free servers" : ""}
                {shared ? "; shared by your Agency servers" : ""}.
              </span>
            </p>
          </div>
        </ModelPicker>
        <button
          type="submit"
          className="aib-send"
          disabled={blocked !== null}
          aria-label={blocked ?? "Send"}
          title={blocked ?? "Send"}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor">
            <title>{blocked ?? "Send"}</title>
            <path
              d="M8 13V3.5M3.8 7.7 8 3.5l4.2 4.2"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </div>
    </form>
  );
  const tools = preview ? <PanelTools version={`${plan?.id ?? "none"}:${saving}`} /> : null;
  const tree = preview ? (
    <ServerPreview name={guild.name} preview={preview} planned={Boolean(plan)} linked edit={edit} />
  ) : (
    <p className="qm-plan__empty">Garrison can't read this server's channels right now.</p>
  );
  const details = preview ? (
    <PlanDetails
      preview={preview}
      remove={(ref) => removeForm({ ref })}
      editing={Boolean(editItems)}
    />
  ) : null;

  // The message whose card is the waiting draft: the one that wrote it, or the last one whose
  // draft became it through changes made by hand.
  const draftAt = plan
    ? messages.findLast(
        (m) =>
          m.buildId !== null &&
          currentVersion(
            builds.find((b) => b.id === m.buildId),
            builds,
          ) === plan.id,
      )?.id
    : undefined;

  return (
    <BuilderShell auto={autoOpen}>
      <header className="aib__bar">
        <h1 className="sr-only">AI assistant</h1>
        <PageTabs
          label="AI assistant"
          tabs={[
            { id: "chat", label: "Chat" },
            { id: "history", label: "History", count: history.length },
            { id: "templates", label: "Templates", count: templates.length },
          ]}
        />
        <TabPanel id="chat" tabs={AI_TABS} className="aib__do">
          {threads.length ? (
            <details className="aib-menu aib-chats" data-menu>
              <summary className="aib-chats__now">
                <span>{here?.first || (threadId ? "This chat" : "New chat")}</span>
                <svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor">
                  <title>Your chats</title>
                  <path d="m4 6 4 4 4-4" strokeWidth="1.6" strokeLinecap="round" />
                </svg>
              </summary>
              <ul className="aib-menu__sheet aib-chats__list">
                {threads.map((t) => (
                  <li key={t.threadId}>
                    <a
                      className="aib-chats__link"
                      href={`?thread=${t.threadId}#describe`}
                      aria-current={t.threadId === threadId ? "true" : undefined}
                    >
                      <span className="aib-chats__first">{t.first || "Conversation"}</span>
                      <span className="muted">
                        {formatTime(t.lastAt)}
                        {t.drafts ? ` · ${plural(t.drafts, "draft")}` : ""}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
          {messages.length ? (
            <a className="aib-icon" href="?fresh=1#describe" title="New chat">
              <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor">
                <title>New chat</title>
                <path
                  d="M8 3H3.5v9.5H13V8M7 9l.4-2 5-5 1.6 1.6-5 5Z"
                  strokeWidth="1.4"
                  strokeLinejoin="round"
                />
              </svg>
            </a>
          ) : null}
          <PanelButton>
            <span className="aib-server__name">Your server</span>
            {plan ? (
              <Delta {...total} />
            ) : counts ? (
              <span className="aib-server__counts">
                {plural(counts.channels, "channel")}, {plural(counts.roles, "role")}
              </span>
            ) : null}
          </PanelButton>
        </TabPanel>
      </header>
      <TabPanel id="chat" tabs={AI_TABS} className="aib__work">
        <section
          className="aib-chat"
          id="describe"
          aria-label="Chat"
          data-empty={empty || undefined}
        >
          <div className="aib-chat__scroll">
            {empty ? (
              <div className="aib-start">
                <span className="aib-start__mark" aria-hidden="true" />
                <h2 className="aib-start__title">What should we build?</h2>
                <p className="aib-start__about">
                  Say it in plain words. You'll see a draft first, and nothing changes in Discord
                  until you apply it.
                </p>
              </div>
            ) : (
              <ol className="aib-log" aria-live="polite" aria-label="Conversation">
                {messages.map((m, i) => {
                  if (m.role === "user")
                    return (
                      <li key={m.id} className="aib-msg aib-msg--me">
                        <p>{m.text}</p>
                      </li>
                    );
                  const drafted = m.buildId ? builds.find((b) => b.id === m.buildId) : undefined;
                  const replaced =
                    drafted?.status === "cancelled" && drafted.error?.startsWith("Replaced by");
                  const live = drafted !== undefined && m.id === draftAt;
                  // Changed by hand since: the card is about the draft as it stands now.
                  const shown = live && plan ? plan : drafted;
                  const before = messages[i - 1];
                  const took =
                    before?.role === "user"
                      ? tookText(m.createdAt.getTime() - before.createdAt.getTime())
                      : null;
                  const n = shown ? plural(qmChangeCount(shown), "change") : "";
                  return (
                    <li key={m.id} className="aib-msg">
                      <ReplyText text={m.text} items={namedItems(layout, drafted)} />
                      {drafted && shown ? (
                        <PlanCard
                          title={shown.summary}
                          groups={live ? groups : []}
                          live={live}
                          status={
                            live
                              ? `${n}, ${applying ? "being applied" : "not applied yet"}`
                              : `${n} · ${
                                  replaced
                                    ? "Updated later"
                                    : discardingIds.has(drafted.id)
                                      ? "Discarding…"
                                      : OUTCOME[drafted.status]
                                }`
                          }
                          href={
                            drafted.status === "applied" || drafted.status === "failed"
                              ? "?tab=history"
                              : undefined
                          }
                        />
                      ) : null}
                      <div className="aib-msg__foot">
                        <CopyReply text={m.text} />
                        <ReplyFeedback
                          guildId={guild.id}
                          messageId={m.id}
                          initial={m.feedback === 1 || m.feedback === -1 ? m.feedback : null}
                        />
                        {m.supplies != null ? (
                          <span className="aib-msg__cost">
                            {[
                              engineLabel(isSmart(m.model) ? "smart" : "fast"),
                              took,
                              m.supplies ? plural(m.supplies, "supply", "supplies") : "free",
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </span>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
                {queued.map((text, i) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: queued messages have no id yet
                  <li key={`q${i}`} className="aib-msg aib-msg--me">
                    <p>{text}</p>
                  </li>
                ))}
                {thinking ? (
                  <li className="aib-msg aib-working" role="status">
                    <span className="aib-working__mark" aria-hidden="true" />
                    <span className="aib-working__step">{step ?? "Reading your message"}</span>
                    <Elapsed since={sentAt} />
                    {slow ? (
                      <span className="aib-msg__cost">
                        Replies that look at your settings take longer.
                      </span>
                    ) : null}
                  </li>
                ) : null}
              </ol>
            )}
          </div>
          <ScrollToEnd marker={`${messages.length}:${queued.length}:${thinking}`} />
          <div className="aib-chat__foot">
            {/* Until the 10-minute request expiry, so a slow reply still shows up by itself. */}
            {thinking ? <WaitingForBot every={2000} forMs={10 * 60_000} /> : null}
            {choices.length ? (
              <form action={requestAction} className="aib-choices">
                {chatHidden}
                <input type="hidden" name="model" value={initialModel} data-model-sync />
                {choices.map((c) => (
                  <button
                    key={c}
                    type="submit"
                    name="message"
                    value={c}
                    className="chip"
                    disabled={blocked !== null}
                  >
                    {c}
                  </button>
                ))}
              </form>
            ) : null}
            {/* Running low is when more AI is worth offering: a pack, or Pro for a Free server. */}
            {runningLow ? (
              <div className="qm-offer" role="note">
                <p className="qm-offer__text">
                  <strong>
                    {canMessage
                      ? "Almost out of supplies this month"
                      : "Out of supplies this month"}
                  </strong>
                  <span>
                    {smartAllowed
                      ? `They renew ${renews}. A pack adds ${num(SUPPLY_PACKS.starter.supplies)} for ${formatPrice(SUPPLY_PACKS.starter.price)}, used once the month's run out and kept a year.`
                      : `They renew ${renews}. Pro gives this server ${num(AI_SUPPLIES_PER_MONTH.pro)} a month and Smart mode for ${formatPrice(PRICING.pro.monthly)}, or a pack adds ${num(SUPPLY_PACKS.starter.supplies)} for ${formatPrice(SUPPLY_PACKS.starter.price)}.`}
                  </span>
                </p>
                <div className="qm-offer__do">
                  {smartAllowed ? null : (
                    <a
                      className="g-btn g-btn--primary g-btn--sm"
                      href={`/servers/${guild.id}/plan#plans`}
                    >
                      See Pro
                    </a>
                  )}
                  <a
                    className={`g-btn ${smartAllowed ? "g-btn--primary" : "g-btn--secondary"} g-btn--sm`}
                    href={`/servers/${guild.id}/plan#supplies`}
                  >
                    Buy supplies
                  </a>
                </div>
              </div>
            ) : null}
            {composer}
            {empty ? (
              <form action={requestAction} className="aib-starters">
                {chatHidden}
                <input type="hidden" name="model" value={initialModel} data-model-sync />
                {starters(featureValues).map((x) => (
                  <button
                    key={x.text}
                    type="submit"
                    name="message"
                    value={x.text}
                    className="aib-starter"
                    disabled={blocked !== null}
                  >
                    <NavIcon name={x.icon} />
                    {x.text}
                  </button>
                ))}
              </form>
            ) : null}
          </div>
        </section>

        <aside className="qm-plan" id="qm-plan" aria-labelledby="qm-plan-title">
          <header className="qm-plan__head">
            <div className="qm-plan__heading">
              <h2 className="qm-plan__title" id="qm-plan-title">
                {plan ? plan.summary : "Your server"}
              </h2>
              {saving || discarding ? (
                <span className="qm-plan__counts" role="status">
                  {saving ? "Saving your changes…" : "Discarding the draft…"}
                </span>
              ) : plan ? (
                <Delta {...total} />
              ) : counts ? (
                <span className="qm-plan__counts">
                  <strong>{counts.channels}</strong> channels, <strong>{counts.roles}</strong>{" "}
                  roles, <strong>{counts.categories}</strong> categories
                </span>
              ) : null}
            </div>
            <PanelClose />
          </header>
          {saving || applying || discarding ? (
            <WaitingForBot every={1500} forMs={5 * 60_000} />
          ) : null}
          {requestError ? (
            <div className="notice qm-plan__status" role="alert">
              {requestError}
            </div>
          ) : outcome ? (
            <div
              className={`notice qm-plan__status${outcome.status === "done" ? " notice--ok" : ""}`}
              role={outcome.status === "done" ? "status" : "alert"}
            >
              {outcome.message ?? (outcome.status === "done" ? "Done." : "That didn't work.")}
            </div>
          ) : null}
          {plan && mine && conflicts.length ? (
            <div className="notice qm-plan__status qm-conflicts" role="alert">
              <p className="qm-conflicts__lead">
                Some of this draft changed in Discord while it waited:
              </p>
              <ul className="qm-conflicts__list">
                {conflicts.map((c) => (
                  <li className="qm-conflicts__row" key={c.id}>
                    <span>{c.text}</span>
                    <span className="qm-conflicts__do">
                      {c.keep ? (
                        <HandButton
                          guildId={guild.id}
                          change={{ change: "rename", target: c.id, name: c.keep }}
                        >
                          Keep
                        </HandButton>
                      ) : null}
                      <form action={requestAction}>
                        <input type="hidden" name="guildId" value={guild.id} />
                        <input type="hidden" name="page" value="quartermaster" />
                        <input type="hidden" name="kind" value="qm_remove" />
                        <input type="hidden" name="id" value={plan.id} />
                        <input type="hidden" name="edit" value={c.id} />
                        <button type="submit" className="g-btn g-btn--ghost g-btn--sm">
                          Drop
                        </button>
                      </form>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {thinking ? <p className="qm-plan__lock">Locked while Garrison replies</p> : null}
          <div className="qm-plan__in" inert={thinking}>
            <fieldset className="qm-tabs">
              <legend className="sr-only">Show</legend>
              {(
                [
                  ["channels", "Channels"],
                  ["roles", "Roles"],
                  ["modules", "Features"],
                  ...(plan ? [["changes", "Changes"]] : []),
                ] as [string, string][]
              ).map(([id, label]) => (
                <label key={id}>
                  <input type="radio" name="qm-tab" value={id} defaultChecked={tab === id} />
                  <span className="qm-tabs__label">
                    {label}
                    {id !== "changes" && inTab(id) ? (
                      <span className="qm-tabs__count">{inTab(id)}</span>
                    ) : null}
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="qm-plan__body" id="change-list">
              {tab === "modules" && flash ? (
                <div
                  className={`notice qm-plan__notice${flash.ok ? " notice--ok" : ""}`}
                  role={flash.ok ? "status" : "alert"}
                >
                  {flash.ok ?? flash.error}
                </div>
              ) : null}
              <FeaturesPanel
                guildId={guild.id}
                values={draftValues(featureValues, plan?.settings ?? [])}
                channels={featureChannels}
                stage={canEdit}
                {...featureOrder(plan?.settings ?? [])}
              />
              {editItems ? (
                <PanelEditing value={editItems}>
                  {tools}
                  {tree}
                  {details}
                </PanelEditing>
              ) : (
                <>
                  {tools}
                  {tree}
                  {details}
                </>
              )}
              {plan ? (
                <div className="qm-plan__changes">
                  {plan.plan.length ? (
                    <div className="qm-settings">
                      <h3 className="g-label">New</h3>
                      <p className="aib-new">
                        {plan.plan.map((o) => (
                          <span className="aib-chip" data-state="new" key={o.ref}>
                            {o.kind === "create_role"
                              ? `@${o.name}`
                              : o.kind === "create_text_channel"
                                ? `#${o.name}`
                                : o.name}
                          </span>
                        ))}
                      </p>
                    </div>
                  ) : null}
                  {diffs.length ? (
                    <div className="qm-settings">
                      <h3 className="g-label">Settings</h3>
                      <dl className="qm-settings__list">
                        {diffs.map((d) => (
                          <div key={d.key}>
                            <dt>{d.label}</dt>
                            <dd>
                              {d.from ? (
                                <>
                                  <span className="qm-settings__from">{d.from}</span>
                                  <span aria-hidden="true"> → </span>
                                  <span className="sr-only"> becomes </span>
                                </>
                              ) : null}
                              <strong>{d.to}</strong>
                            </dd>
                            {removeForm({ setting: d.key }, "Remove")}
                          </div>
                        ))}
                      </dl>
                    </div>
                  ) : null}
                  {edits.length ? (
                    <div className="qm-settings">
                      <h3 className="g-label">Changes to what exists</h3>
                      <dl className="qm-settings__list">
                        {edits.map((e) => (
                          <div key={`${e.gone ? "-" : "~"}${e.what}`}>
                            <dt>{e.what}</dt>
                            <dd>
                              {e.gone ? (
                                <span className="notice" role="alert">
                                  {e.how || "Deleted"}
                                </span>
                              ) : (
                                e.how
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <p className="g-help">
                        {deleting
                          ? `Undo puts every change back, but not ${deleting === 1 ? "the deletion" : `the ${deleting} deletions`}: what's deleted is gone for good.`
                          : "Undo puts every change back as it was."}
                      </p>
                    </div>
                  ) : null}
                  {orders.length ? (
                    <div className="qm-settings">
                      <h3 className="g-label">New order</h3>
                      <dl className="qm-settings__list">
                        {orders.map((o, i) => (
                          <div key={o.key}>
                            <dt>{o.where}</dt>
                            <dd>
                              <ol className="qm-order">
                                {o.names.map((n, j) => (
                                  // biome-ignore lint/suspicious/noArrayIndexKey: names can repeat; the place is the identity
                                  <li key={j}>{n}</li>
                                ))}
                              </ol>
                            </dd>
                            {removeForm({ order: String(i) }, "Remove")}
                          </div>
                        ))}
                      </dl>
                      <p className="g-help">
                        Top to bottom. Only what's listed moves, among the places it holds now.
                      </p>
                    </div>
                  ) : null}
                  {writes.length ? (
                    <WritePreview
                      writes={writes}
                      names={mentionNames}
                      remove={(i) => removeForm({ write: String(i) }, "Remove")}
                    />
                  ) : null}
                  {posts.length ? (
                    <div className="qm-settings">
                      <h3 className="g-label">Posts</h3>
                      <dl className="qm-settings__list">
                        {posts.map((x, i) => (
                          <div key={x.what}>
                            <dt>{x.what}</dt>
                            <dd>
                              in <strong>{x.where}</strong>
                            </dd>
                            {removeForm({ post: String(i) }, "Remove")}
                          </div>
                        ))}
                      </dl>
                    </div>
                  ) : null}
                  <p className="qm-plan__rules">
                    Undo removes what a draft made and puts names, settings, access and the order
                    back. Posts stay, and deletions can't be undone. Staff and bot roles never
                    change.
                  </p>
                  {plan?.notes ? (
                    <div className="qm-notes">
                      <h3 className="g-label">Next, Garrison suggests</h3>
                      <p>{plan.notes}</p>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
            {plan ? (
              <footer className="qm-plan__foot">
                <p className="qm-plan__cost">
                  {mine ? (
                    <>
                      {charged ? `Uses ${plural(charged, "supply", "supplies")}` : "Free to apply"}
                      {deleting ? (
                        <span className="qm-plan__gone">
                          {plural(deleting, "deletion")} can't be undone
                        </span>
                      ) : null}
                    </>
                  ) : (
                    `Only ${plan.requestedByTag} can apply it`
                  )}
                </p>
                {mine ? (
                  <div className="qm-plan__actions">
                    {applying ? null : (
                      <form action={requestAction}>
                        <input type="hidden" name="guildId" value={guild.id} />
                        <input type="hidden" name="page" value="quartermaster" />
                        <input type="hidden" name="kind" value="qm_cancel" />
                        <input type="hidden" name="id" value={plan.id} />
                        <button type="submit" className="g-btn g-btn--ghost">
                          Discard
                        </button>
                      </form>
                    )}
                    <form action={requestAction}>
                      <input type="hidden" name="guildId" value={guild.id} />
                      <input type="hidden" name="page" value="quartermaster" />
                      <input type="hidden" name="kind" value="qm_apply" />
                      <input type="hidden" name="id" value={plan.id} />
                      <button
                        type="submit"
                        className="g-btn g-btn--primary"
                        disabled={applying || saving || conflicts.length > 0}
                        title={
                          saving
                            ? "Wait for your last changes to save"
                            : conflicts.length
                              ? "Keep or drop the changes Discord overtook first"
                              : undefined
                        }
                      >
                        {applying
                          ? `Applying ${Math.min(built, changes)} of ${changes}…`
                          : `Apply ${plural(changes, "change")}`}
                      </button>
                    </form>
                  </div>
                ) : null}
              </footer>
            ) : null}
          </div>
        </aside>
      </TabPanel>
      <TabPanel id="history" tabs={AI_TABS} className="aib__page">
        <div className="qm-stack">
          <RequestsPanel
            guildId={guild.id}
            kinds={[
              "qm_apply",
              "qm_cancel",
              "qm_remove",
              "undo_build",
              "template_save",
              "template_apply",
            ]}
            query={query}
          />

          {history.length ? (
            <section className="g-card" aria-labelledby="builds-title">
              <div className="card-head">
                <h2 className="card-title" id="builds-title">
                  Builds <span className="count">{history.length}</span>
                </h2>
              </div>
              <ListRows>
                {history.map((b) => {
                  const canUndo = b.status === "applied" || b.status === "failed";
                  return (
                    <li className="rec-row" key={b.id}>
                      <RecordSheet
                        id={`build-${b.version}`}
                        title={b.summary}
                        about={`${b.requestedByTag}, ${formatTime(b.appliedAt ?? b.createdAt)}`}
                        row={
                          <RowInside
                            name={b.summary}
                            detail={`${plural(b.created.length, "change")} · ${b.requestedByTag}`}
                            meta={
                              <>
                                {b.status === "applied" ? null : (
                                  <span className="g-badge">{OUTCOME[b.status]}</span>
                                )}{" "}
                                {formatTime(b.appliedAt ?? b.createdAt)}
                              </>
                            }
                          />
                        }
                        foot={
                          canUndo ? (
                            <button
                              type="submit"
                              form={`undo-build-${b.version}`}
                              className="g-btn g-btn--danger"
                            >
                              Undo this build
                            </button>
                          ) : undefined
                        }
                      >
                        <RecordFacts
                          facts={[
                            ["Made", plural(b.created.length, "change")],
                            ["Status", OUTCOME[b.status]],
                          ]}
                        />
                        {canUndo ? (
                          <form action={requestAction} id={`undo-build-${b.version}`}>
                            <input type="hidden" name="guildId" value={guild.id} />
                            <input type="hidden" name="page" value="quartermaster" />
                            <input type="hidden" name="kind" value="undo_build" />
                            <input type="hidden" name="version" value={b.version} />
                            <p className="g-help">
                              Undoing deletes the channels and roles it made, with any messages
                              posted in them since, and puts its settings and any order it changed
                              back. Posts stay. Nothing else is touched.
                            </p>
                          </form>
                        ) : null}
                      </RecordSheet>
                    </li>
                  );
                })}
              </ListRows>
            </section>
          ) : (
            <EmptyState mark="log" title="Nothing built yet">
              Builds you apply show here, each with Undo.
            </EmptyState>
          )}
        </div>
      </TabPanel>
      <TabPanel id="templates" tabs={AI_TABS} className="aib__page">
        <section className="card-col" id="templates" aria-labelledby="templates-title">
          <ListHead
            title="Server templates"
            titleId="templates-title"
            count={`${templates.length} of ${TEMPLATES_PER_USER} saved`}
            action={
              <RecordSheet
                id="save-template"
                title="Save this server"
                about="Its roles, categories, channels and permissions, as they are now."
                button={{
                  label: (
                    <>
                      <PlusIcon /> Save this server
                    </>
                  ),
                  primary: true,
                  disabled:
                    templates.length >= TEMPLATES_PER_USER
                      ? `${TEMPLATES_PER_USER} of ${TEMPLATES_PER_USER} saved: delete one first.`
                      : undefined,
                }}
                openFor="save"
                foot={
                  ent["qm.templates"] ? (
                    <button type="submit" form="template-form" className="g-btn g-btn--primary">
                      Save as a template
                    </button>
                  ) : (
                    <a
                      className="g-btn g-btn--primary"
                      href={`/servers/${guild.id}/plan#plans`}
                      data-pro="Server templates: save a server's layout and copy it into another server you own."
                    >
                      See what Pro adds
                    </a>
                  )
                }
              >
                <form action={requestAction} id="template-form" className="sheet-form">
                  <input type="hidden" name="guildId" value={guild.id} />
                  <input type="hidden" name="page" value="quartermaster" />
                  <input type="hidden" name="kind" value="template_save" />
                  <label className="g-field" htmlFor="template-name">
                    <span className="field-label">
                      Name <ProTag on={ent["qm.templates"]} />
                    </span>
                    <input
                      className="g-input"
                      id="template-name"
                      name="name"
                      maxLength={TEMPLATE_NAME_MAX}
                      placeholder={guild.name}
                    />
                  </label>
                  <p className="g-help">
                    It's kept on your account, to copy into another server you own. No messages or
                    members are saved.
                  </p>
                </form>
              </RecordSheet>
            }
          />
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
          {templates.length ? (
            <ul className="tpl-grid">
              {templates.map((t) => {
                const here = t.sourceGuildId === guild.id;
                return (
                  <li key={t.id} className="g-card tpl-card">
                    <span className="tpl-card__name">{t.name}</span>
                    <span className="tpl-card__from">
                      From {t.sourceGuildName || "a server"} · {formatTime(t.createdAt)}
                    </span>
                    <span className="tpl-card__counts">
                      <span className="g-badge">{t.roleCount} roles</span>
                      <span className="g-badge">{t.channelCount} channels</span>
                      {here ? <span className="g-badge g-badge--go">This server</span> : null}
                    </span>
                    <span className="tpl-card__actions">
                      {isOwner && ent["qm.templates"] && !here ? (
                        <RecordSheet
                          id={`apply-${t.id}`}
                          title={`Apply ${t.name}?`}
                          about="It only adds what this server doesn't have by name. Nothing here changes or goes."
                          button={{ label: "Apply here", small: true }}
                          foot={
                            <button
                              type="submit"
                              form={`apply-${t.id}-form`}
                              className="g-btn g-btn--primary"
                            >
                              Apply it
                            </button>
                          }
                        >
                          <form action={requestAction} id={`apply-${t.id}-form`}>
                            <input type="hidden" name="guildId" value={guild.id} />
                            <input type="hidden" name="page" value="quartermaster" />
                            <input type="hidden" name="kind" value="template_apply" />
                            <input type="hidden" name="templateId" value={t.id} />
                            <p>
                              Up to {t.roleCount} roles and {t.channelCount} channels, with their
                              categories and permissions.
                            </p>
                          </form>
                        </RecordSheet>
                      ) : null}
                      <form action={removeTemplate}>
                        <input type="hidden" name="guildId" value={guild.id} />
                        <input type="hidden" name="templateId" value={t.id} />
                        <button type="submit" className="g-btn g-btn--ghost g-btn--sm">
                          Delete
                        </button>
                      </form>
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              mark="server"
              title="No templates yet"
              action={{ label: "Save this server", href: "?tab=templates&edit=save" }}
            >
              Save a server's roles, channels and permissions, then copy them into another server
              you own.
            </EmptyState>
          )}
          {templates.length && !isOwner ? (
            <p className="g-help">Only the server owner can apply a template here.</p>
          ) : null}
        </section>
      </TabPanel>
    </BuilderShell>
  );
}
