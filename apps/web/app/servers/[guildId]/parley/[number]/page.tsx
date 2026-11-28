import { getOpsTimezone, getTicketConfig, ticketQueueCounts } from "@garrison/db";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { requireGuildAccess } from "@/lib/session";
import { TicketInbox, ticketRef } from "../Inbox";
import { TicketsHead } from "../TicketsHead";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ number: string }>;
}): Promise<Metadata> {
  const n = Number((await params).number);
  return { title: Number.isInteger(n) && n > 0 ? `Ticket ${ticketRef(n)}` : "Ticket" };
}

/** One ticket, open in the inbox: the list stays on the left, the conversation on the right. */
export default async function TicketPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string; number: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId, number: raw } = await params;
  const { guild, session, access } = await requireGuildAccess(guildId, "parley");
  const number = Number(raw);
  if (!Number.isInteger(number) || number < 1 || number > 999_999_999) notFound();
  const query = await searchParams;
  const db = await getDb();
  const [counts, config, tz] = await Promise.all([
    ticketQueueCounts(db, guild.id),
    getTicketConfig(db, guild.id),
    getOpsTimezone(db, guild.id),
  ]);
  return (
    <>
      <TicketsHead
        guildId={guild.id}
        here="ticket"
        waiting={counts.staff}
        panels={config.panels.length}
        intro="Every ticket members open, who it waits on, and the whole conversation."
      />
      <TicketInbox
        guildId={guild.id}
        query={query}
        selected={number}
        userId={session.userId}
        access={access}
        tz={tz}
      />
    </>
  );
}
