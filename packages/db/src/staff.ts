/**
 * Staff support tools: shared rules for the error log's reference codes and fingerprints.
 * Browser- and Worker-safe (no Node imports): the bot and the dashboard both use these.
 */

/** No 0/O, 1/I/L: a code read aloud or retyped from a screenshot still matches. */
const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const REF_LENGTH = 6;

/** A fresh reference code for one error, e.g. "K7QX2M". */
export function newRefCode(): string {
  const bytes = new Uint8Array(REF_LENGTH);
  globalThis.crypto.getRandomValues(bytes);
  let code = "";
  for (const b of bytes) code += REF_ALPHABET[b % REF_ALPHABET.length];
  return code;
}

/** A bot reference code as typed by someone: trimmed, upper-cased, "Ref" and dashes dropped. */
export function readRefCode(raw: string): string | null {
  const code = raw
    .trim()
    .toUpperCase()
    .replace(/^REF(ERENCE)?[\s:#-]*/, "")
    .replace(/[\s`-]/g, "");
  return new RegExp(`^[${REF_ALPHABET}]{${REF_LENGTH}}$`).test(code) ? code : null;
}

/** A dashboard reference: Next's digest, which is digits (sometimes with an "@E" suffix). */
export function readWebRef(raw: string): string | null {
  const code = raw
    .trim()
    .replace(/^ref(erence)?[\s:#-]*/i, "")
    .trim();
  return /^[0-9]{4,20}(@E[0-9]{1,5})?$/.test(code) ? code : null;
}

/**
 * The same problem with different ids, counts or durations reads the same: Discord ids, other
 * numbers, quoted values and hex ids become placeholders.
 */
export function normalizeErrorMessage(message: string): string {
  return message
    .replace(/\b\d{15,21}\b/g, "<id>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/"[^"]{0,200}"|'[^']{0,200}'/g, '"…"')
    .replace(/\b\d+(\.\d+)?\b/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

/** FNV-1a, 32 bits, as 8 hex digits. Not for security: only to group the same message. */
function fnv1a(text: string, seed = 0x811c9dc5): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** One problem's group key: where it happened (bot or web), the context and the message. */
export function errorFingerprint(source: string, context: string | null, message: string) {
  const key = `${source}|${context ?? ""}|${normalizeErrorMessage(message)}`;
  return `${fnv1a(key)}${fnv1a(key, 0x01000193)}`;
}

/** Cut a string to `max` characters, marking the cut. */
export const clipText = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;
