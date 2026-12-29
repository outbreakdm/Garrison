import type {
  ButtonHandler,
  Command,
  ContextCommand,
  ModalHandler,
} from "../../../commands/types.js";
import { ban } from "./ban.js";
import { caseCommand } from "./case.js";
import { history } from "./history.js";
import { kick } from "./kick.js";
import { moderation } from "./moderation.js";
import { note } from "./note.js";
import { purge } from "./purge.js";
import { report, reportButtons, reportMessage, reportModalHandler, reportUser } from "./report.js";
import { timeout } from "./timeout.js";
import { undoButton } from "./undo.js";
import { warn } from "./warn.js";

export const watchCommands: Command[] = [
  warn,
  timeout,
  kick,
  ban,
  purge,
  caseCommand,
  history,
  moderation,
  note,
  report,
];
export const watchContextCommands: ContextCommand[] = [reportMessage, reportUser];
export const watchButtons: ButtonHandler[] = [undoButton, reportButtons];
export const watchModals: ModalHandler[] = [reportModalHandler];
