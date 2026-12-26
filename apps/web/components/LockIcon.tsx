/** The small lock beside anything that needs Pro. */
export function LockIcon() {
  return (
    <svg
      className="pro-tag__lock"
      viewBox="0 0 12 12"
      width="12"
      height="12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      aria-hidden="true"
    >
      <path d="M3.75 5.25V3.75a2.25 2.25 0 0 1 4.5 0v1.5" />
      <rect x="2.25" y="5.25" width="7.5" height="5.25" rx="0.75" />
    </svg>
  );
}
