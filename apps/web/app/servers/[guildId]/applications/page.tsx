import {
  APPLICATION_LIMITS,
  APPLICATIONS_DAYS,
  type ApplicationForm,
  applicationCounts,
  applicationsPerDay,
  entitlements,
  getApplicationForms,
  getGuildPlan,
  listApplications,
  readApplicationForms,
} from "@garrison/db";
import type { Metadata } from "next";
import { EmptyState } from "@/components/EmptyState";
import { formatTime } from "@/components/format";
import { HowItWorks } from "@/components/HowItWorks";
import { Chart } from "@/components/insights/Chart";
import { ListHead, PlusIcon } from "@/components/ListHead";
import { ListRows, RowInside } from "@/components/ListRow";
import { HeadStatus } from "@/components/ModuleHead";
import { PlansLink } from "@/components/ProUpsell";
import { RecordFacts, RecordSheet } from "@/components/RecordSheet";
import { RequestsPanel } from "@/components/RequestsPanel";
import { dayPoints } from "@/lib/chart-days";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels } from "@/lib/discord";
import { contentKey, readFlash } from "@/lib/flash";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import { ago } from "../parley/when";
import { requestAction } from "../requests";
import { undoChange } from "../settings/actions";
import { removeForm, saveForm } from "./actions";
import { ApplicationPreview, FormEditor } from "./FormEditor";

export const metadata: Metadata = { title: "Applications" };

const DAYS = 30;
/** The list filters (?show=), in pill order: what waits for staff comes first. */
const SHOWS = ["waiting", "accepted", "declined"] as const;
const SHOW_LABELS: Record<(typeof SHOWS)[number], string> = {
  waiting: "Waiting",
  accepted: "Accepted",
  declined: "Declined",
};
const BADGE = { waiting: "g-badge--accent", accepted: "g-badge--go", declined: "g-badge--off" };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default async function ApplicationsPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "applications");
  const query = await searchParams;
  const show = SHOWS.find((k) => k === query.show) ?? "waiting";
  const db = await getDb();
  const [raw, plan, list, counts, perDay, channels, allRoles, flash] = await Promise.all([
    getApplicationForms(db, guild.id),
    getGuildPlan(db, guild.id),
    listApplications(db, guild.id, 50, show),
    applicationCounts(db, guild.id),
    applicationsPerDay(db, guild.id, DAYS),
    listTextChannels(guild.id).catch(() => []),
    listGuildRoles(guild.id).catch(() => []),
    readFlash(),
  ]);
  const forms = readApplicationForms(raw);
  const limit = entitlements(plan)["applications.forms"];
  const full = forms.length >= limit;
  const paused = Math.max(0, forms.length - limit);
  const roles = allRoles
    .filter((r) => r.id !== guild.id && !r.managed && !isDangerousRole(r.permissions))
    .sort((a, b) => b.position - a.position)
    .map((r) => ({ id: r.id, name: r.name }));
  const textChannels = channels.map((c) => ({ id: c.id, name: c.name }));
  const channelName = new Map(channels.map((c) => [c.id, c.name]));
  const roleName = new Map(allRoles.map((r) => [r.id, r.name]));
  const total = counts.waiting + counts.accepted + counts.declined;
  const base = `/servers/${guild.id}/applications`;
  const gives = (f: ApplicationForm | undefined) =>
    f?.acceptRoleIds.map((r) => `@${roleName.get(r) ?? "deleted role"}`).join(", ") || null;
  const edits = { guildId: guild.id, channels: textChannels, roles, undo: undoChange };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Applications</h1>
          <p>Recruitment and staff forms: members apply in Discord, staff accept or decline.</p>
          <HowItWorks>
            Post a form's panel; its button opens Discord's form. Answers go to your staff channel
            with Accept and Decline, and accepting gives the form's roles.
          </HowItWorks>
        </div>
        <HeadStatus
          on={counts.waiting > 0}
          word={null}
          text={
            counts.waiting
              ? `${plural(counts.waiting, "application")} waiting`
              : forms.length
                ? `${plural(forms.length, "form")}, nothing waiting`
                : "No forms yet"
          }
          href={forms.length ? undefined : "?edit=new"}
          action="Make one"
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
      {paused ? (
        <div className="notice notice--pro" role="status">
          <span>
            This server has {forms.length} forms and its plan runs {limit}, so the last{" "}
            {plural(paused, "form is", "forms are")} paused: still saved, not taking applications.{" "}
            <PlansLink guildId={guild.id} className="" />
          </span>
        </div>
      ) : null}

      <RequestsPanel
        guildId={guild.id}
        kinds={["post_application_panel", "application_decide"]}
        query={query}
      />

      {total ? (
        <>
          <section className="g-card card-col" aria-labelledby="sent-title">
            <div className="card-head">
              <h2 className="card-title" id="sent-title">
                Applications a day
              </h2>
              <span className="g-help">Last {DAYS} days.</span>
            </div>
            <Chart
              label={`Applications a day, last ${DAYS} days`}
              names={{ value: "applications" }}
              points={dayPoints(perDay, (value) => ({ value }))}
              height={120}
              empty={`Nobody applied in the last ${DAYS} days.`}
            />
          </section>

          <ListHead
            filters={SHOWS.map((k) => ({
              key: k,
              label: SHOW_LABELS[k],
              n: counts[k],
              href: k === "waiting" ? base : `${base}?show=${k}`,
            }))}
            current={show}
          />
          <section className="g-card" id="review" aria-labelledby="review-title">
            <h2 className="card-title" id="review-title">
              {show === "waiting" ? "Waiting for staff" : SHOW_LABELS[show]}{" "}
              <span className="count">{list.length}</span>
            </h2>
            {list.length ? (
              <ListRows>
                {list.map((a) => {
                  const st = a.status as (typeof SHOWS)[number];
                  const formId = `decide-${a.id}`;
                  const roles = gives(forms.find((f) => f.id === a.formId));
                  return (
                    <li className="rec-row" key={a.id}>
                      <RecordSheet
                        id={`application-${a.id}`}
                        title={a.username}
                        about={`${a.formName}, ${ago(a.createdAt)}`}
                        triggerLabel={`Open the ${a.formName} application from ${a.username}`}
                        row={
                          <RowInside
                            name={a.username}
                            detail={[a.formName, a.answers[0]?.value].filter(Boolean).join(" · ")}
                            meta={
                              <>
                                {ago(a.createdAt)}
                                {st === "waiting" ? null : (
                                  <span className={`g-badge ${BADGE[st]}`}>{SHOW_LABELS[st]}</span>
                                )}
                              </>
                            }
                          />
                        }
                        foot={
                          st === "waiting" ? (
                            <>
                              <button
                                type="submit"
                                form={formId}
                                name="op"
                                value="decline"
                                className="g-btn g-btn--ghost"
                              >
                                Decline
                              </button>
                              <button
                                type="submit"
                                form={formId}
                                name="op"
                                value="accept"
                                className="g-btn g-btn--primary"
                              >
                                Accept
                              </button>
                            </>
                          ) : null
                        }
                      >
                        <dl className="answers">
                          {a.answers.map((x) => (
                            <div key={x.label}>
                              <dt>{x.label}</dt>
                              <dd>{x.value}</dd>
                            </div>
                          ))}
                        </dl>
                        <RecordFacts
                          facts={[
                            ["Sent", formatTime(a.createdAt)],
                            ...(st === "waiting"
                              ? [["Accept gives", roles ?? "No role"] as [string, string]]
                              : [
                                  [
                                    SHOW_LABELS[st],
                                    [
                                      a.decidedBy ? `by ${a.decidedBy}` : null,
                                      a.decidedAt ? formatTime(a.decidedAt) : null,
                                    ]
                                      .filter(Boolean)
                                      .join(", ") || "—",
                                  ] as [string, string],
                                ]),
                          ]}
                        />
                        {st === "waiting" ? (
                          <form action={requestAction} id={formId}>
                            <input type="hidden" name="guildId" value={guild.id} />
                            <input type="hidden" name="page" value="applications" />
                            <input type="hidden" name="kind" value="application_decide" />
                            <input type="hidden" name="id" value={a.id} />
                          </form>
                        ) : null}
                      </RecordSheet>
                    </li>
                  );
                })}
              </ListRows>
            ) : (
              <EmptyState compact mark="inbox" title={`Nothing ${show}`}>
                {show === "waiting"
                  ? "New applications show here and in each form's staff channel."
                  : `Applications are kept ${APPLICATIONS_DAYS} days.`}
              </EmptyState>
            )}
          </section>
        </>
      ) : null}

      <section id="forms" aria-labelledby="forms-title" className="card-col">
        <ListHead
          title="Forms"
          titleId="forms-title"
          count={`${forms.length} of ${limit} ${limit === 1 ? "form" : "forms"}`}
          create={
            full
              ? {
                  label: "New form",
                  href: base,
                  disabled: `${limit} of ${limit} forms used${plan === "free" ? `. Pro runs ${APPLICATION_LIMITS.forms}` : ""}.`,
                }
              : undefined
          }
          action={
            full ? undefined : (
              <FormEditor
                {...edits}
                saved={null}
                action={saveForm}
                stamp={`new-${forms.length}`}
                trigger={
                  <>
                    <PlusIcon /> New form
                  </>
                }
              />
            )
          }
        />
        {forms.length ? (
          <div className="menu-tiles">
            {forms.map((f, i) => {
              const review = channelName.get(f.reviewChannelId);
              const facts = [
                plural(f.questions.length, "question"),
                review ? `to #${review}` : "staff channel deleted",
                gives(f) ? `gives ${gives(f)}` : null,
              ].filter(Boolean);
              const off = i >= limit;
              return (
                <article className="g-card menu-tile" id={`form-${f.id}`} key={f.id}>
                  <div className="menu-tile__look">
                    <ApplicationPreview words={f} />
                  </div>
                  <div className="menu-tile__text">
                    <h3 className="menu-tile__name">{f.name}</h3>
                    {off || !review ? (
                      <span className="g-badge g-badge--caution">
                        {off ? "Paused" : "Needs a channel"}
                      </span>
                    ) : null}
                    <p className="menu-tile__facts">{facts.join(" · ")}</p>
                  </div>
                  <div className="menu-tile__foot">
                    <FormEditor
                      {...edits}
                      saved={f}
                      action={saveForm}
                      remove={removeForm}
                      stamp={contentKey(f)}
                    />
                    <RecordSheet
                      id={`${f.id}-post`}
                      title={`Post ${f.name}`}
                      about="Garrison posts the panel as itself. Its button opens the saved form."
                      button={{
                        label: "Post in Discord",
                        small: true,
                        disabled: off
                          ? "Paused: the server has more forms than its plan runs."
                          : undefined,
                      }}
                      foot={
                        <button
                          type="submit"
                          form={`${f.id}-post-form`}
                          className="g-btn g-btn--primary"
                        >
                          Post panel
                        </button>
                      }
                    >
                      <form id={`${f.id}-post-form`} action={requestAction}>
                        <input type="hidden" name="guildId" value={guild.id} />
                        <input type="hidden" name="page" value="applications" />
                        <input type="hidden" name="kind" value="post_application_panel" />
                        <input type="hidden" name="formId" value={f.id} />
                        <label className="g-field" htmlFor={`${f.id}-channel`}>
                          <span>Channel</span>
                          <select
                            className="g-input"
                            id={`${f.id}-channel`}
                            name="channelId"
                            required
                            defaultValue=""
                          >
                            <option value="" disabled>
                              Pick a channel
                            </option>
                            {textChannels.map((c) => (
                              <option key={c.id} value={c.id}>
                                #{c.name}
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
            mark="inbox"
            title="No forms yet"
            action={{ label: "New form", href: "?edit=new" }}
          >
            Write a few questions and pick a staff channel, then post the panel where members can
            apply.
          </EmptyState>
        )}
      </section>
    </>
  );
}
