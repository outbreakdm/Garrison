import { HELP, HELP_TOPICS, type HelpEntry, helpPlanLines } from "@garrison/db";
import type { Metadata } from "next";
import { ListRows, RowInside } from "@/components/ListRow";
import { RecordSheet } from "@/components/RecordSheet";
import { requireGuildAccess } from "@/lib/session";

export const metadata: Metadata = { title: "Help" };

type Topic = (typeof HELP_TOPICS)[number];

/** The menu's groups, by the page each feature lives on. */
const SECTIONS: { name: string; pages: string[] }[] = [
  { name: "Safety", pages: ["/watch", "/gatehouse", "/ledger"] },
  { name: "Members", pages: ["/herald", "/insignia", "/invites", "/barracks", "/utilities"] },
  {
    name: "Engagement",
    pages: ["/ranks", "/economy", "/spoils", "/honors", "/suggestions", "/fun"],
  },
  { name: "Posts", pages: ["/dispatch", "/beacon", "/stats"] },
  { name: "Support", pages: ["/parley", "/applications"] },
  { name: "Gaming", pages: ["/rally", "/voice"] },
];

/**
 * How every Garrison feature works, from the same help file the AI assistant answers from
 * (packages/db/src/help.ts), so the page and the assistant never disagree. A card for each
 * part of the menu; a feature opens in place (?edit=<topic>).
 */
export default async function HelpPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "any");
  const base = `/servers/${guild.id}`;
  const pageOf = (t: Topic) => HELP[t].path.split("?")[0] ?? "";
  const placed = new Set(SECTIONS.flatMap((s) => s.pages));
  const groups = [
    ...SECTIONS.map((s) => ({
      name: s.name,
      topics: HELP_TOPICS.filter((t) => s.pages.includes(pageOf(t))),
    })),
    { name: "Your server", topics: HELP_TOPICS.filter((t) => !placed.has(pageOf(t))) },
  ].filter((g) => g.topics.length);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Help</h1>
          <p>
            What each feature does and how to set it up. The AI assistant answers from the same
            pages.
          </p>
        </div>
      </div>
      <div className="help-groups">
        {groups.map((g) => (
          <section className="g-card" key={g.name} aria-label={g.name}>
            <div className="card-head">
              <h2 className="card-title">{g.name}</h2>
            </div>
            <ListRows>
              {g.topics.map((t) => {
                const e: HelpEntry = HELP[t];
                const plan = helpPlanLines(e);
                return (
                  <li className="rec-row" id={t} key={t}>
                    <RecordSheet
                      id={`help-${t}`}
                      title={e.title}
                      about={e.about}
                      row={<RowInside name={e.title} detail={e.about} />}
                      openFor={t}
                      wide
                      foot={
                        <a className="g-btn g-btn--primary" href={`${base}${e.path}`}>
                          Open {e.page}
                        </a>
                      }
                    >
                      <div className="card-col">
                        <ol className="help-steps">
                          {e.steps.map((s) => (
                            <li key={s}>{s}</li>
                          ))}
                        </ol>
                        {e.commands?.length ? (
                          <p className="help-commands">
                            <span className="field-label">Commands</span>
                            {e.commands.map((c) => (
                              <code key={c}>{c}</code>
                            ))}
                          </p>
                        ) : null}
                        {plan.length ? (
                          <dl className="help-plan">
                            {plan.map((line) => {
                              const at = line.lastIndexOf(": Free ");
                              return (
                                <div key={line}>
                                  <dt>{line.slice(0, at)}</dt>
                                  <dd>{line.slice(at + 2)}</dd>
                                </div>
                              );
                            })}
                          </dl>
                        ) : null}
                      </div>
                    </RecordSheet>
                  </li>
                );
              })}
            </ListRows>
          </section>
        ))}
      </div>
    </>
  );
}
