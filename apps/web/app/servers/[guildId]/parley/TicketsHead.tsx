import { PageTabs } from "@/components/PageTabs";

/**
 * The Tickets heading and its tabs. Inbox, Setup and Panels are tabs of /parley; a single
 * ticket (/parley/42) and Analytics (/parley/analytics) are pages of their own, so on those
 * every tab is a link.
 */
export const TICKET_TABS = ["inbox", "setup", "panels"] as const;

export function TicketsHead({
  guildId,
  here,
  waiting,
  panels,
  intro,
  side,
}: {
  guildId: string;
  here: "tabs" | "ticket" | "analytics";
  /** Open tickets waiting on staff, beside Inbox. */
  waiting: number;
  panels: number;
  intro: string;
  side?: React.ReactNode;
}) {
  const base = `/servers/${guildId}/parley`;
  const linked = here !== "tabs";
  return (
    <>
      <div className="page-head">
        <div>
          <h1>{here === "analytics" ? "Analytics" : "Tickets"}</h1>
          <p>{intro}</p>
        </div>
        {side}
      </div>
      <PageTabs
        label="Tickets"
        tabs={[
          {
            id: "inbox",
            label: "Inbox",
            count: waiting,
            ...(linked ? { href: base, current: here === "ticket" } : {}),
          },
          {
            id: "analytics",
            label: "Analytics",
            href: `${base}/analytics`,
            current: here === "analytics",
          },
          { id: "setup", label: "Setup", ...(linked ? { href: `${base}?tab=setup` } : {}) },
          {
            id: "panels",
            label: "Panels",
            count: panels,
            ...(linked ? { href: `${base}?tab=panels` } : {}),
          },
        ]}
      />
    </>
  );
}
