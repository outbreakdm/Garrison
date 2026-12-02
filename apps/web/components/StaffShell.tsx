import type { ReactNode } from "react";
import { Topbar } from "@/components/Topbar";
import { STAFF_TABS } from "@/lib/staff";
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
        {children}
      </main>
    </>
  );
}
