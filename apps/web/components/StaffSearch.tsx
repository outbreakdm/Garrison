/** The staff search box: server ID or name, user ID, or an error reference. */
export function StaffSearch({ value = "" }: { value?: string }) {
  return (
    <search>
      <form className="g-card staff-search" method="get" action="/staff/find">
        <label className="g-field" htmlFor="staff-q">
          <span>Find a server, person or error</span>
          <input
            className="g-input"
            id="staff-q"
            name="q"
            defaultValue={value}
            maxLength={100}
            placeholder="Server ID or name, user ID, or a reference like K7QX2M"
            autoComplete="off"
            required
          />
        </label>
        <button type="submit" className="g-btn g-btn--primary">
          Find
        </button>
      </form>
    </search>
  );
}
