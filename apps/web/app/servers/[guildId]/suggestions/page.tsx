import {
  countSuggestions,
  entitlements,
  getGuildPlan,
  getSuggestionSettings,
  listSuggestions,
  SUGGESTION_LIMITS,
  SUGGESTION_STATUS_LABEL,
  SUGGESTION_STATUSES,
  type SuggestionStatus,
  suggestionPanel,
  suggestionQuestions,
  topSuggestions,
  type VerifyAnswer,
} from "@garrison/db";
import type { Metadata } from "next";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { EditSheet } from "@/components/EditSheet";
import { EmptyState } from "@/components/EmptyState";
import { formatTime } from "@/components/format";
import { HowItWorks } from "@/components/HowItWorks";
import { BarList } from "@/components/insights/BarList";
import { ListHead } from "@/components/ListHead";
import { ListRows, RowInside } from "@/components/ListRow";
import { HeadNote, HeadSwitch } from "@/components/ModuleHead";
import { PanelPostSheet } from "@/components/panels/PanelPostSheet";
import { RecordFacts, RecordSheet } from "@/components/RecordSheet";
import { RequestsPanel } from "@/components/RequestsPanel";
import { RowSwitch, SettingRow, SettingRows } from "@/components/SettingRow";
import { SettingsNotice } from "@/components/settings";
import { getDb } from "@/lib/db";
import { listTextChannels } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { pageStatus } from "@/lib/module-states";
import { requireGuildAccess } from "@/lib/session";
import { ago } from "../parley/when";
import { requestAction } from "../requests";
import { undoChange } from "../settings/actions";
import { saveSuggestionPanel, saveSuggestions } from "./actions";
import { PanelEditor, PanelPreview } from "./PanelEditor";

export const metadata: Metadata = { title: "Suggestions" };

const BADGE: Record<SuggestionStatus, string> = {
  open: "g-badge--accent",
  planned: "g-badge--intel",
  done: "g-badge--go",
  declined: "g-badge--off",
};

export default async function SuggestionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "suggestions");
  // On but can't work (a missing channel, a missing permission): said in the head.
  const status = await pageStatus(guild.id, "/suggestions");
  const query = await searchParams;
  const filter = SUGGESTION_STATUSES.find((s) => s === query.status) ?? null;
  const db = await getDb();
  const [config, plan, list, counts, top, channels, flash] = await Promise.all([
    getSuggestionSettings(db, guild.id),
    getGuildPlan(db, guild.id),
    listSuggestions(db, guild.id, filter, 50),
    countSuggestions(db, guild.id),
    topSuggestions(db, guild.id),
    listTextChannels(guild.id).catch(() => []),
    readFlash(),
  ]);
  const ent = entitlements(plan);
  const total = SUGGESTION_STATUSES.reduce((n, s) => n + (counts[s] ?? 0), 0);
  const base = `/servers/${guild.id}/suggestions`;
  const channelName = (id: string | null) => channels.find((c) => c.id === id)?.name ?? null;
  const panel = { ...suggestionPanel(config), questions: suggestionQuestions(config) };

  const posted =
    config.panelChannelId && config.panelMessageId
      ? { channelId: config.panelChannelId, messageId: config.panelMessageId }
      : null;
  const blocked =
    config.enabled && config.channelId ? null : "Turn suggestions on and pick their channel first.";
  const to = channelName(config.channelId);
  const saves = {
    action: saveSuggestions,
    undo: undoChange,
    guildId: guild.id,
    stamp: contentKey(config),
  };

  const settings = (
    <>
      <AutoSaveCard
        {...saves}
        id="settings"
        title="Settings"
        saveLabel="Save suggestions"
        fields={["enabled", "anonymous"]}
        footer={
          <SettingRows>
            <SettingRow
              name="Channel"
              help="Where the cards go. One members can read but not post in stays tidy."
              value={to ? `#${to}` : config.channelId ? "Deleted channel" : "Not picked"}
              off={!to}
              warn={
                config.channelId && channels.length && !to
                  ? "That channel was deleted, so nothing is posted. Pick another."
                  : null
              }
              control={
                <EditSheet
                  {...saves}
                  id="channel-edit"
                  title="Suggestions channel"
                  trigger={to ? "Edit" : "Pick a channel"}
                  triggerLabel={to ? "Edit the suggestions channel" : undefined}
                  fields={["channelId"]}
                  saveLabel="Save channel"
                  narrow
                >
                  <label className="g-field" htmlFor="channelId">
                    <span className="field-label">Post suggestions in</span>
                    <select
                      className="g-input"
                      id="channelId"
                      name="channelId"
                      defaultValue={config.channelId ?? ""}
                    >
                      <option value="">Pick a channel</option>
                      {channels.map((c) => (
                        <option key={c.id} value={c.id}>
                          #{c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </EditSheet>
              }
            />
          </SettingRows>
        }
      >
        <SettingRows>
          <SettingRow
            name={
              <>
                Anonymous suggestions <ProTag on={ent["suggestions.anonymous"]} />
              </>
            }
            help="Cards don't say who posted. You still see it here, to deal with abuse."
            value={ent["suggestions.anonymous"] || config.anonymous ? undefined : "Off"}
            off
            htmlFor={ent["suggestions.anonymous"] || config.anonymous ? "anonymous-on" : undefined}
            control={
              ent["suggestions.anonymous"] || config.anonymous ? (
                <RowSwitch id="anonymous-on" name="anonymous" defaultChecked={config.anonymous} />
              ) : null
            }
          />
        </SettingRows>
      </AutoSaveCard>

      <section className="g-card" id="panel" aria-labelledby="panel-title">
        <div className="card-head">
          <h2 className="card-title" id="panel-title">
            Suggestion panel
          </h2>
          <PanelEditor
            guildId={guild.id}
            saved={panel}
            sticky={config.panelSticky}
            channel={to}
            action={saveSuggestionPanel}
            undo={undoChange}
            stamp={contentKey({ ...panel, sticky: config.panelSticky })}
          />
          <PanelPostSheet
            id="post-panel"
            guildId={guild.id}
            page="suggestions"
            kind="post_suggestion_panel"
            channels={channels}
            posted={posted}
            suggested={config.channelId}
            blocked={blocked}
          />
        </div>
        <div className="msg-look">
          <div className={`msg-look__clip${posted ? "" : " msg-look__clip--off"}`}>
            <PanelPreview words={panel} channel={channelName(posted?.channelId ?? null) ?? to} />
          </div>
          <SettingRows>
            <SettingRow
              name="Posted in"
              help={
                posted ? (
                  <a
                    href={`https://discord.com/channels/${guild.id}/${posted.channelId}/${posted.messageId}`}
                  >
                    Open in Discord
                  </a>
                ) : null
              }
              value={
                posted
                  ? channelName(posted.channelId)
                    ? `#${channelName(posted.channelId)}`
                    : "Deleted channel"
                  : "Not posted"
              }
              off={!posted}
              warn={blocked}
            />
            <SettingRow
              name="Form"
              help={panel.questions.map((q) => q.label).join(" · ")}
              value={`${panel.questions.length} ${panel.questions.length === 1 ? "question" : "questions"}`}
            />
            <SettingRow
              name="Stays at the bottom"
              help="Posted again under each new suggestion in its channel."
              value={config.panelSticky ? "On" : "Off"}
              off={!config.panelSticky}
            />
          </SettingRows>
        </div>
      </section>
    </>
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Suggestions</h1>
          <p>
            Members post ideas from the suggestions panel or <code>/suggest</code>, and the server
            votes on them.
          </p>
          <HowItWorks>
            The panel's button opens a form. Each idea becomes a card in your suggestions channel
            with For and Against buttons. Mark it Planned, Done or Declined here, with a note the
            card shows.
          </HowItWorks>
        </div>
        <HeadSwitch
          key={contentKey(config)}
          label="Suggestions"
          name="enabled"
          form="settings-form"
          defaultChecked={config.enabled}
        />
        {status.state === "blocked" ? (
          <HeadNote
            reason={status.reason ?? "Something it needs is missing."}
            href="#settings"
            action="Pick a channel"
          />
        ) : null}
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
      <SettingsNotice query={query} />
      <RequestsPanel
        guildId={guild.id}
        kinds={["suggestion_status", "post_suggestion_panel"]}
        query={query}
      />

      {/* What members sent comes first; with nothing yet, setting it up does. */}
      {total ? null : settings}

      {top.length ? (
        <section className="g-card card-col" aria-labelledby="top-title">
          <div className="card-head">
            <h2 className="card-title" id="top-title">
              Most wanted
            </h2>
            <span className="g-help">Open and planned ideas with the most votes for them.</span>
          </div>
          <BarList
            unit="for"
            items={top.map((t) => ({
              key: t.id,
              name: `#${t.number}`,
              note: <span className="clip-line">{t.text}</span>,
              value: t.up,
              text: `${t.up} for, ${t.down} against`,
            }))}
          />
        </section>
      ) : null}

      <ListHead
        filters={[
          { key: "all", label: "All", n: total, href: base },
          ...SUGGESTION_STATUSES.map((st) => ({
            key: st,
            label: SUGGESTION_STATUS_LABEL[st],
            n: counts[st] ?? 0,
            href: `${base}?status=${st}`,
          })),
        ]}
        current={filter ?? "all"}
      />
      {list.length ? (
        <section className="g-card" aria-labelledby="sg-title">
          <h2 className="card-title" id="sg-title">
            {filter ? SUGGESTION_STATUS_LABEL[filter] : "Board"}{" "}
            <span className="count">{list.length}</span>
          </h2>
          <ListRows>
            {list.map((s) => {
              const st = s.status as SuggestionStatus;
              const votes = s.up + s.down;
              const formId = `decide-${s.id}`;
              return (
                <li className="rec-row" key={s.id}>
                  <RecordSheet
                    id={`suggestion-${s.id}`}
                    title={`Suggestion #${s.number}`}
                    about={`From ${s.authorName}${s.anonymous ? " (hidden on the card)" : ""}, ${ago(s.createdAt)}`}
                    triggerLabel={`Open suggestion ${s.number}: ${s.text.slice(0, 80)}`}
                    row={
                      <RowInside
                        name={s.text}
                        detail={`#${s.number} · ${s.authorName} · ${ago(s.createdAt)} · ${s.up} for, ${s.down} against`}
                        meta={
                          <span className={`g-badge ${BADGE[st]}`}>
                            {SUGGESTION_STATUS_LABEL[st]}
                          </span>
                        }
                      />
                    }
                    foot={
                      <>
                        {s.messageId && s.channelId ? (
                          <a
                            className="g-btn g-btn--ghost"
                            href={`https://discord.com/channels/${guild.id}/${s.channelId}/${s.messageId}`}
                            target="_blank"
                            rel="noreferrer noopener"
                          >
                            Open in Discord
                          </a>
                        ) : null}
                        <button type="submit" form={formId} className="g-btn g-btn--primary">
                          Update
                        </button>
                      </>
                    }
                  >
                    <p className="rec-words">{s.text}</p>
                    <RecordFacts
                      facts={[
                        ...((Array.isArray(s.answers) ? s.answers : []) as VerifyAnswer[])
                          .slice(1)
                          .map((a) => [a.label, a.value] as [string, string]),
                        [
                          "Votes",
                          `${s.up} for, ${s.down} against${votes ? ` (${Math.round((s.up / votes) * 100)}% for)` : ""}`,
                        ],
                        ["Sent", formatTime(s.createdAt)],
                        ...(s.decidedBy ? [["Decided by", s.decidedBy] as [string, string]] : []),
                      ]}
                    />
                    <form action={requestAction} id={formId} className="sheet-form">
                      <input type="hidden" name="guildId" value={guild.id} />
                      <input type="hidden" name="page" value="suggestions" />
                      <input type="hidden" name="kind" value="suggestion_status" />
                      <input type="hidden" name="id" value={s.id} />
                      <label className="g-field" htmlFor={`status-${s.id}`}>
                        <span className="field-label">Status</span>
                        <select
                          className="g-input"
                          id={`status-${s.id}`}
                          name="status"
                          defaultValue={st}
                        >
                          {SUGGESTION_STATUSES.map((x) => (
                            <option key={x} value={x}>
                              {SUGGESTION_STATUS_LABEL[x]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="g-field" htmlFor={`note-${s.id}`}>
                        <span className="field-label">Note on the card (optional)</span>
                        <input
                          className="g-input"
                          id={`note-${s.id}`}
                          name="note"
                          maxLength={SUGGESTION_LIMITS.note}
                          defaultValue={s.staffNote ?? ""}
                        />
                      </label>
                    </form>
                  </RecordSheet>
                </li>
              );
            })}
          </ListRows>
        </section>
      ) : (
        <EmptyState
          mark="inbox"
          title={
            filter
              ? `Nothing ${SUGGESTION_STATUS_LABEL[filter].toLowerCase()}`
              : "No suggestions yet"
          }
        >
          {config.enabled
            ? "When a member suggests something from the panel or /suggest, it shows up here."
            : "Turn suggestions on and pick a channel, then post the panel."}
        </EmptyState>
      )}

      {total ? settings : null}
    </>
  );
}
