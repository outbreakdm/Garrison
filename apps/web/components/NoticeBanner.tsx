import { getNotice } from "@garrison/db";
import { getDb } from "@/lib/db";

/**
 * The maintenance banner Garrison staff put up from /staff/controls (docs/ROADMAP.md S5), on
 * every page while it's up. Shown nowhere if the database doesn't answer quickly: a banner must
 * never be why a page fails.
 */
export async function NoticeBanner() {
  const notice = await Promise.race([
    getDb()
      .then((db) => getNotice(db))
      .catch(() => null),
    new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
  ]);
  if (!notice) return null;
  return (
    <div className={`site-notice site-notice--${notice.tone}`} role="status">
      {notice.message}
    </div>
  );
}
