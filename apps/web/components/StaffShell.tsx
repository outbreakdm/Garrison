import type { ReactNode } from "react";
import { Topbar } from "@/components/Topbar";
import { getSession } from "@/lib/session";
import { STAFF_TABS, staleForChanges } from "@/lib/staff";
import { currentTheme } from "@/lib/theme";

/** The frame every staff page shares: the top bar, the title and the staff tabs. */
export async function StaffShell({
  username,
  current,
  title,
  intro,
  back,
  children,
}: {
  username: string;
  /** The tab this page belongs to (its href). */
  current: string;
  title: string;
  intro?: ReactNode;
  back: string;
  children: ReactNode;
}) {
  const session = await getSession();
  const stale = session ? staleForChanges(session) : false;
  return (
    <>
      <Topbar username={username} theme={await currentTheme()} back={back} />
      <main id="content" className="picker staff">
        <div className="picker__head">
          <span className="g-label">Garrison staff</span>
          <h1>{title}</h1>
          {intro ? <p>{intro}</p> : null}
        </div>
        <nav className="staff-nav" aria-label="Staff pages">
          {STAFF_TABS.map((t) => (
            <a key={t.href} href={t.href} aria-current={t.href === current ? "page" : undefined}>
              {t.label}
            </a>
          ))}
        </nav>
        {stale ? (
          <div className="notice" role="status">
            You signed in over 12 hours ago. Looking is fine; to change anything,{" "}
            <a href={`/login?next=${encodeURIComponent(back)}`}>sign in again</a>.
          </div>
        ) : null}
        {children}
      </main>
    </>
  );
}
