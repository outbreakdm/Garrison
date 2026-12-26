/** The cross in a popup's corner. */
export function SheetClose({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      className="edit-sheet__close"
      aria-label="Close"
      disabled={disabled}
      onClick={onClick}
    >
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    </button>
  );
}
