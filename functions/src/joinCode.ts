import { randomInt } from "node:crypto";

// No 0/O/1/I/L to avoid look-alike characters when a code is read out or typed.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Random code like "K7QH-X2MD" (8 characters, ~40 bits). */
export function generateJoinCode(): string {
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${s.slice(0, 4)}-${s.slice(4)}`;
}

/** Normalises user input (case, spaces, missing dash) to the stored form, or null if malformed. */
export function normalizeJoinCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[\s-]/g, "");
  if (raw.length !== 8 || [...raw].some((c) => !ALPHABET.includes(c))) return null;
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}
