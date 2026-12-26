import { getActiveGuild, VERIFY_LIMITS, webVerifySettings } from "@garrison/db";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { DiscordMarkdown } from "@/components/cards/markdown";
import { EmptyState } from "@/components/EmptyState";
import { Topbar } from "@/components/Topbar";
import { getDb } from "@/lib/db";
import { isGuildMember } from "@/lib/discord";
import { env } from "@/lib/env";
import { readFlash } from "@/lib/flash";
import { isSnowflake } from "@/lib/security";
import { requireSession } from "@/lib/session";
import { currentTheme } from "@/lib/theme";
import { submitVerify } from "./actions";

export const metadata: Metadata = { title: "Verify" };

const NO_NAMES = { roles: new Map<string, string>(), channels: new Map<string, string>() };

/**
 * Website verification: the member signs in with Discord (a bot can't), passes the
 * captcha when the host has Turnstile keys, and asks Garrison for the role. The bot
 * checks the account age and everything else again before giving it.
 */
export default async function VerifyPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  if (!isSnowflake(guildId)) notFound();
  const session = await requireSession(`/verify/${guildId}`);
  const db = await getDb();
  const [guild, settings] = await Promise.all([
    getActiveGuild(db, guildId),
    webVerifySettings(db, guildId),
  ]);
  if (!guild || !settings) notFound();
  const member = await isGuildMember(guild.id, session.userId);
  const flash = await readFlash();
  const siteKey = env().TURNSTILE_SITE_KEY;
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <>
      <Topbar
        username={session.username}
        theme={await currentTheme()}
        back={`/verify/${guild.id}`}
      />
      <main className="shell shell--narrow">
        <div className="main appeal">
          <div className="page-head">
            <div>
              <h1>Verify for {guild.name}</h1>
              <p>
                One step to open the rest of the server. You're signed in as {session.username}.
                {settings.minAge > 0
                  ? ` Accounts must be at least ${settings.minAge} days old.`
                  : ""}
              </p>
            </div>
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
          {member ? (
            <form action={submitVerify} className="g-card card-col">
              <input type="hidden" name="guildId" value={guild.id} />
              {settings.intro ? (
                <div className="verify-intro">
                  <DiscordMarkdown text={settings.intro} names={NO_NAMES} />
                </div>
              ) : null}
              {settings.questions.map((q) => (
                <label className="g-field" htmlFor={`a-${q.id}`} key={q.id}>
                  <span className="field-label">{q.label}</span>
                  {q.help ? <span className="g-help">{q.help}</span> : null}
                  {q.long ? (
                    <textarea
                      className="g-input"
                      id={`a-${q.id}`}
                      name={`a:${q.id}`}
                      rows={4}
                      required
                      maxLength={VERIFY_LIMITS.long}
                    />
                  ) : (
                    <input
                      className="g-input"
                      id={`a-${q.id}`}
                      name={`a:${q.id}`}
                      required
                      maxLength={VERIFY_LIMITS.short}
                    />
                  )}
                </label>
              ))}
              {siteKey ? (
                <>
                  <script
                    src="https://challenges.cloudflare.com/turnstile/v0/api.js"
                    async
                    defer
                    nonce={nonce}
                  />
                  <div className="cf-turnstile" data-sitekey={siteKey} />
                </>
              ) : null}
              <div
                className={
                  settings.intro || settings.questions.length || siteKey
                    ? "form-foot"
                    : "form-foot form-foot--alone"
                }
              >
                <button type="submit" className="g-btn g-btn--primary">
                  {settings.questions.length ? "Send my answers" : "Verify me"}
                </button>
                <span className="g-help">
                  {settings.questions.length
                    ? "Your answers go to the server's staff."
                    : "Garrison gives you the role within a few seconds."}
                </span>
              </div>
            </form>
          ) : (
            <EmptyState mark="server" title={`Join ${guild.name} first`}>
              Open the server's invite in Discord, then come back here.
            </EmptyState>
          )}
        </div>
      </main>
    </>
  );
}
