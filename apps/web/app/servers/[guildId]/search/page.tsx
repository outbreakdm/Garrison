import { cleanQuery } from "@garrison/db";
import type { Metadata } from "next";
import { EmptyState } from "@/components/EmptyState";
import { ListRow, ListRows } from "@/components/ListRow";
import { searchServer } from "@/lib/search";
import { requireGuildAccess } from "@/lib/session";

export const metadata: Metadata = { title: "Search" };

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild, access } = await requireGuildAccess(guildId, "any");
  const q = cleanQuery((await searchParams).q);
  const groups = await searchServer({ guildId: guild.id, access, q, limit: 10 });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{q ? `Results for “${q}”` : "Search"}</h1>
          <p>Settings, pages, members and cases in {guild.name}.</p>
        </div>
      </div>
      <search>
        <form className="search-form" action={`/servers/${guild.id}/search`} method="get">
          <input
            className="g-input"
            name="q"
            type="search"
            maxLength={64}
            autoComplete="off"
            aria-label="Search settings, members, cases"
            placeholder="A setting, a member's name or ID, or a case like #12"
            defaultValue={q ?? ""}
            key={q ?? ""}
          />
          <button type="submit" className="g-btn g-btn--secondary">
            Search
          </button>
        </form>
      </search>
      {groups.length ? (
        <div className="grid-cards">
          {groups.map((g) => (
            <section key={g.name} className="g-card" aria-label={g.name}>
              <div className="card-head">
                <h2 className="card-title">{g.name}</h2>
              </div>
              <ListRows>
                {g.hits.map((h) => (
                  <ListRow
                    key={`${h.href}-${h.title}`}
                    href={h.href}
                    name={h.title}
                    detail={h.detail === "Page" ? undefined : h.detail}
                  />
                ))}
              </ListRows>
            </section>
          ))}
        </div>
      ) : (
        <EmptyState mark="log" title={q ? "Nothing matches" : "Search this server"}>
          {q
            ? "Try a shorter word, a member's ID, or a case number like #12."
            : "Type a setting, a page, a member's name or ID, or a case number like #12."}
        </EmptyState>
      )}
    </>
  );
}
