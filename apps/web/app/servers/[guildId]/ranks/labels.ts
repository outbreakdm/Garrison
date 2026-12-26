import { messagesToLevel } from "@garrison/db/cards";

/** Leveling's numbers in words, for the page and its popups alike. */

export const boostLabel = (m: number) => (m === 0 ? "No XP" : `×${m}`);

/** "About 45 messages from zero.": a level as something a person can picture. */
export function messagesLine(level: number) {
  const n = messagesToLevel(level);
  // Two figures are as exact as a random 15 to 25 XP allows.
  const step = 10 ** Math.max(0, String(n).length - 2);
  return `About ${(Math.round(n / step) * step).toLocaleString("en-US")} messages from zero.`;
}
