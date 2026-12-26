import type { ReactNode } from "react";

/**
 * One setting on one line: its name and what it does, what it's set to now, and the control
 * (a switch that saves itself, or an EditSheet's button). Rows stack in a SettingRows list, so
 * a page reads as a summary before anything is opened.
 */
export function SettingRows({ children }: { children: ReactNode }) {
  return <div className="set-rows">{children}</div>;
}

export function SettingRow({
  id,
  name,
  help,
  value,
  off = false,
  warn,
  control,
  htmlFor,
}: {
  /** For links that open the page at this setting (#words). */
  id?: string;
  name: ReactNode;
  help?: ReactNode;
  /** What it's set to now: "Same channel", "×2". */
  value?: ReactNode;
  /** The value means "nothing happens": drawn quieter. */
  off?: boolean;
  /** Why it won't work as it is, in a sentence. */
  warn?: string | null;
  control?: ReactNode;
  /** The control's id, when it's a switch: the row's name becomes its label. */
  htmlFor?: string;
}) {
  return (
    <div className="set-row" id={id}>
      <div className="set-row__text">
        {htmlFor ? (
          <label className="set-row__name" htmlFor={htmlFor}>
            {name}
          </label>
        ) : (
          <span className="set-row__name">{name}</span>
        )}
        {help ? <span className="set-row__help">{help}</span> : null}
        {warn ? <span className="set-row__warn">{warn}</span> : null}
      </div>
      {value ? <span className={`set-chip${off ? " set-chip--off" : ""}`}>{value}</span> : null}
      {control ? <div className="set-row__control">{control}</div> : null}
    </div>
  );
}

/** A row's switch. It saves with the AutoSaveCard it sits in, or the one `form` names. */
export function RowSwitch({
  id,
  name,
  form,
  defaultChecked,
}: {
  id: string;
  name: string;
  /** "<panel id>-form", for a row in the panel's footer, outside its form. */
  form?: string;
  defaultChecked: boolean;
}) {
  return (
    <span className="switch set-switch">
      <input type="checkbox" id={id} name={name} form={form} defaultChecked={defaultChecked} />
    </span>
  );
}

/** A list with nothing in it yet: what it's for, and the button that adds the first one. */
export function SettingEmpty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="set-empty">
      <p>{children}</p>
      {action}
    </div>
  );
}
