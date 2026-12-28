import {
  allows,
  type DashboardRole,
  QM_SETTINGS,
  type ResolvedAccess,
  SETTINGS_AREAS,
} from "@garrison/db";

/**
 * May this person change `module` from the assistant's Features panel? Same boundary as
 * Settings history undo: managers may change any module; anyone else needs Edit on that
 * module's area, and manager-only modules (member pages) stay with managers.
 */
export function maySaveQmFeature(
  who: { role: DashboardRole; access: ResolvedAccess | null },
  module: string,
): boolean {
  if (!Object.hasOwn(QM_SETTINGS, module)) return false;
  if (who.role === "manager") return true;
  const area = SETTINGS_AREAS[module];
  if (!area) return false;
  return !!who.access && allows(who.access, area, "edit");
}
