import { isStaff } from "@garrison/db";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Topbar } from "@/components/Topbar";
import { getDb } from "@/lib/db";
import { requireSession } from "@/lib/session";
import { currentTheme } from "@/lib/theme";

export const metadata: Metadata = { title: "Two-factor · Staff" };

/**
 * Staff whose sign-in didn't have Discord two-factor authentication on land here (lib/staff.ts
 * requireStaff). Everyone else gets the 404, as on every staff page.
 */
export default async function StaffTwoFactorPage() {
  const session = await requireSession("/staff");
  if (!(await isStaff(await getDb(), session.userId))) notFound();
  if (session.mfa) redirect("/staff");

  return (
    <>
      <Topbar username={session.username} theme={await currentTheme()} back="/staff" />
      <main id="content" className="picker staff">
        <div className="picker__head">
          <h1>Turn on two-factor authentication</h1>
          <p>
            The staff pages can see and change every server, so they need your Discord account
            protected by more than a password. This sign-in was made without two-factor
            authentication.
          </p>
        </div>
        <section className="g-card card-col" aria-labelledby="steps-title">
          <h2 className="card-title" id="steps-title">
            Two steps
          </h2>
          <ol className="staff-steps">
            <li>
              In Discord, open <strong>User Settings → My Account</strong> and choose{" "}
              <strong>Enable Authenticator App</strong> (or turn on a security key).
            </li>
            <li>Come back here and sign in again. You'll go straight to the staff pages.</li>
          </ol>
          <div>
            <a className="g-btn g-btn--primary" href="/auth/login?next=%2Fstaff">
              Sign in again
            </a>
          </div>
          <p className="g-help">
            Already on? Discord says whether it's on when you sign in, so a sign-in from before you
            turned it on still reads off. Signing in again fixes that.
          </p>
        </section>
      </main>
    </>
  );
}
