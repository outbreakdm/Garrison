/**
 * A role, as Discord shows it: a dot in the role's own color, then its name. The color is an
 * SVG attribute because the CSP forbids inline styles. A role without a color (0) gets the
 * grey Discord gives it.
 */
export function RoleChip({ name, color = 0 }: { name: string; color?: number }) {
  return (
    <span className="role-chip">
      <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true">
        <circle
          cx="5"
          cy="5"
          r="5"
          fill={color ? `#${color.toString(16).padStart(6, "0")}` : "#99aab5"}
        />
      </svg>
      {name}
    </span>
  );
}
