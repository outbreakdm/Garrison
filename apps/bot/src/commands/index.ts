import { commandLocalizations } from "@garrison/db";
import {
  streamDecideButtons,
  streamForms,
  streamPanelButtons,
} from "../modules/alerts/requests.js";
import {
  applicationModals,
  applyButtons,
  decideApplicationButtons,
} from "../modules/applications/service.js";
import { roster } from "../modules/barracks/commands.js";
import { link, linkButtons, linkModals, linkSelects } from "../modules/barracks/link-panel.js";
import { accessCommand } from "../modules/dashboard/access-command.js";
import { economyCommands, purchaseButtons } from "../modules/economy/commands.js";
import { shopBuyButtons, shopForms, shopPickSelects } from "../modules/economy/panel-handlers.js";
import { birthday } from "../modules/fun/birthday.js";
import { trivia, triviaButtons } from "../modules/fun/trivia.js";
import { gatehouseButtons, gatehouseCommands } from "../modules/gatehouse/commands/index.js";
import { questionModals } from "../modules/gatehouse/questions.js";
import { giveaway } from "../modules/giveaways/commands.js";
import { giveawayButtons, giveawayForms } from "../modules/giveaways/handlers.js";
import { health } from "../modules/health/command.js";
import { guide } from "../modules/health/guide.js";
import { logs } from "../modules/ledger/commands.js";
import { opsSelects } from "../modules/ops/answers.js";
import { opsButtons, opsModals, raid } from "../modules/ops/commands.js";
import { qm, qmButtons } from "../modules/quartermaster/commands.js";
import { lfg, rallyButtons } from "../modules/rally/commands.js";
import { rallySelects } from "../modules/rally/host.js";
import { lfgPanelButtons, lfgPanelModals } from "../modules/rally/panel-handlers.js";
import { leaderboard, rank, rankcard, rankcardModals, ranks } from "../modules/ranks/commands.js";
import { tag } from "../modules/responders/commands.js";
import { roleMenuButtons, roleMenuSelects } from "../modules/roles/handlers.js";
import {
  suggest,
  suggestionButtons,
  suggestionModals,
  suggestionPanelButtons,
} from "../modules/suggestions/commands.js";
import { ticket, ticketButtons, ticketModals } from "../modules/tickets/handlers.js";
import { temprole } from "../modules/utilities/commands.js";
import { roomButtons, roomForms, roomPicks } from "../modules/voice/controls.js";
import { vote } from "../modules/votes/command.js";
import {
  watchButtons,
  watchCommands,
  watchContextCommands,
  watchModals,
} from "../modules/watch/commands/index.js";
import type {
  ButtonHandler,
  Command,
  ContextCommand,
  ModalHandler,
  SelectHandler,
} from "./types.js";

export const contextCommands: ContextCommand[] = [...watchContextCommands];
export const contextCommandsByName = new Map(contextCommands.map((c) => [c.data.name, c]));

export const commands: Command[] = [
  ...watchCommands,
  ...gatehouseCommands,
  ...economyCommands,
  health,
  guide,
  lfg,
  raid,
  rank,
  leaderboard,
  ranks,
  rankcard,
  logs,
  qm,
  link,
  roster,
  accessCommand,
  ticket,
  giveaway,
  suggest,
  tag,
  temprole,
  birthday,
  trivia,
  vote,
];
export const buttons: ButtonHandler[] = [
  ...watchButtons,
  ...gatehouseButtons,
  purchaseButtons,
  rallyButtons,
  opsButtons,
  qmButtons,
  roleMenuButtons,
  ticketButtons,
  giveawayButtons,
  suggestionButtons,
  suggestionPanelButtons,
  lfgPanelButtons,
  shopBuyButtons,
  roomButtons,
  streamPanelButtons,
  streamDecideButtons,
  applyButtons,
  decideApplicationButtons,
  triviaButtons,
  linkButtons,
];
export const selects: SelectHandler[] = [
  roleMenuSelects,
  shopPickSelects,
  roomPicks,
  opsSelects,
  rallySelects,
  linkSelects,
];
export const modals: ModalHandler[] = [
  opsModals,
  ticketModals,
  rankcardModals,
  questionModals,
  applicationModals,
  suggestionModals,
  lfgPanelModals,
  shopForms,
  roomForms,
  streamForms,
  giveawayForms,
  linkModals,
  ...watchModals,
];

// Each command's description in Spanish, Portuguese, German and French: Discord shows members
// the one their Discord is set to (packages/db i18n.ts).
for (const c of commands) {
  const localized = commandLocalizations(c.data.name);
  if (localized) c.data.description_localizations = localized;
}

export const commandsByName = new Map(commands.map((c) => [c.data.name, c]));
