import type { Db } from "@garrison/db";
import type {
  AutocompleteInteraction,
  ButtonInteraction,
  ChatInputCommandInteraction,
  MessageContextMenuCommandInteraction,
  ModalSubmitInteraction,
  RESTPostAPIChatInputApplicationCommandsJSONBody,
  RESTPostAPIContextMenuApplicationCommandsJSONBody,
  StringSelectMenuInteraction,
  UserContextMenuCommandInteraction,
} from "discord.js";
import type { Controls } from "../lib/controls.js";
import type { Logger } from "../lib/logger.js";
import type { Metrics } from "../lib/metrics.js";
import type { Planner } from "../modules/quartermaster/planner.js";

export interface BotContext {
  db: Db;
  logger: Logger;
  /** Quartermaster's planner (Fast). Absent when no Claude API key is configured. */
  planner?: Planner;
  /** The AI assistant's Smart planner, for Pro and Agency. Absent: Smart is off. */
  smartPlanner?: Planner;
  /** Quartermaster's spend cap for all servers per UTC day, in dollars. Absent: no cap (tests). */
  qmDailyBudgetUsd?: number;
  /** Activity and response-time counters. Absent in tests. */
  metrics?: Metrics;
  /** The dashboard's address, for links Garrison posts. */
  appUrl?: string;
  /** Staff kill switches and blocks (lib/controls.ts). Absent in tests: nothing is paused. */
  controls?: Controls;
}

export interface Command {
  data: RESTPostAPIChatInputApplicationCommandsJSONBody;
  execute(interaction: ChatInputCommandInteraction<"cached">, ctx: BotContext): Promise<void>;
  /** Suggestions while someone types an option marked autocomplete. */
  autocomplete?(interaction: AutocompleteInteraction<"cached">, ctx: BotContext): Promise<void>;
}

/** A message or user context-menu command (right-click). */
export interface ContextCommand {
  data: RESTPostAPIContextMenuApplicationCommandsJSONBody;
  execute(
    interaction:
      | MessageContextMenuCommandInteraction<"cached">
      | UserContextMenuCommandInteraction<"cached">,
    ctx: BotContext,
  ): Promise<void>;
}

/** Handles buttons whose custom ID starts with `prefix:`. */
export interface ButtonHandler {
  prefix: string;
  execute(interaction: ButtonInteraction<"cached">, ctx: BotContext): Promise<void>;
}

/** Handles dropdowns (string selects) whose custom ID starts with `prefix:`. */
export interface SelectHandler {
  prefix: string;
  execute(interaction: StringSelectMenuInteraction<"cached">, ctx: BotContext): Promise<void>;
}

/** Handles modal (form) submissions whose custom ID starts with `prefix:`. */
export interface ModalHandler {
  prefix: string;
  execute(interaction: ModalSubmitInteraction<"cached">, ctx: BotContext): Promise<void>;
}
