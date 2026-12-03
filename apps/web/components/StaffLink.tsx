import { isStaff } from "@garrison/db";
import { getDb } from "@/lib/db";
import { getSession } from "@/lib/session";

/**
 * "Staff" in the top bar, shown only to Garrison staff (platform_staff): the way in to /staff.
 * Everyone else gets nothing, not even a hidden link. Never fails a page: no answer, no link.
 */
export async function StaffLink() {
  const session = await getSession().catch(() => null);
  if (!session) return null;
  const staff = await getDb()
    .then((db) => isStaff(db, session.userId))
    .catch(() => false);
  if (!staff) return null;
  return (
    <a className="topbar__help topbar__staff" href="/staff" title="Garrison staff tools">
      Staff
    </a>
  );
}
