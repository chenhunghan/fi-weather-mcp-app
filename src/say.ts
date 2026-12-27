/** Numbers and pieces that more than one tool says. What isn't known is never a number here. */
import type { Read } from "./data/gate.ts";
import { Tell } from "./tell.ts";
import { MOST_CHARACTERS } from "./text.ts";

export type Line = string | undefined | false;
/** Whole degrees, and never "-0" */
export const round = (n: number): string => String(Math.round(n) + 0);
/** With one decimal, when there is one */
export const exact = (n: number): string => String(Math.round(n * 10) / 10 + 0);
/** "-2 to 3 °C", or "3 °C" */
export const degrees = (low: number, high: number): string => (round(low) === round(high) ? `${round(low)} °C` : `${round(low)} to ${round(high)} °C`);
/** A little isn't 0 */
export const millimetres = (n: number): string => (n > 0 && n < 0.1 ? "under 0.1 mm" : `${exact(n)} mm`);
const FROM = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export const direction = (from: number): string => FROM[Math.round(from / 45) % 8]!;

export const mean = (all: number[]): number => all.reduce((a, b) => a + b, 0) / all.length;
export const isKnown = <T>(value: T | null | undefined): value is T => value !== null && value !== undefined;

export type Tried<T> = Read<T> | { why: string };
export const isRead = <T>(tried: Tried<T>): tried is Read<T> => !("why" in tried);
/** One source's failure is told, and hides no other source. */
export const tried = <T>(work: Promise<Read<T>>): Promise<Tried<T>> =>
  work.catch((err: unknown) => {
    if (err instanceof Tell) return { why: err.message };
    throw err;
  });

/** The answer, never too long: whole lines are left out from the end, but not the last one, which names the sources. */
export function whole(...all: Line[]): string {
  const said = all.filter((line): line is string => Boolean(line));
  const text = said.join("\n");
  if (text.length <= MOST_CHARACTERS) return text;
  const last = said.pop()!;
  const note = "NOT ALL: this answer was too long, and its end is left out.";
  while (said.length > 1 && [...said, note, last].join("\n").length > MOST_CHARACTERS) said.pop();
  return [...said, note, last].join("\n");
}
