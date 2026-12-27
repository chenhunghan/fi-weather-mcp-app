/** FMI's warnings in FMI's words: for a place, a region, a sea or the whole country. Never softened, and "none" only from a list that was read. */
import { type Area, isIn, type Language, type Unplaced, type Warning, type WarningList, type Warnings } from "../data/warnings.ts";
import { plain, type Point, type Where, type Whole } from "../places.ts";
import { isRead, type Line, type Tried, tried, whole } from "../say.ts";
import { MOST_CHARACTERS, own } from "../text.ts";
import { dateOf, sayTime } from "../when.ts";

export const PAGE: Record<Language, string> = { fi: "https://www.ilmatieteenlaitos.fi/varoitukset", sv: "https://sv.ilmatieteenlaitos.fi/varningar", en: "https://en.ilmatieteenlaitos.fi/warnings" };
export const NOT_NONE = "That doesn't mean that there are none.";
const COLORS = ["red", "orange", "yellow"];
/** A colour that isn't known comes first: it could be worse */
const rank = ({ color }: Warning): number => COLORS.indexOf(color);
const byWeight = (a: Warning, b: Warning): number => rank(a) - rank(b) || Number(a.isAtSea) - Number(b.isAtSea) || a.from - b.from;

/** Where they hold: by FMI's own codes and names, and by the areas' outlines. Any of these is enough */
export interface Target {
  codes: string[];
  names: string[];
  points: Point[];
}
export const targetOf = (where: Where | Whole): Target => ("points" in where ? where : { codes: where.codes ?? [], names: [], points: [where] });
function hits({ codes, names, points }: Target): (area: Area) => boolean {
  const plainly = new Set(names.map(plain));
  return (area) => (area.code !== undefined && codes.includes(area.code)) || Object.values(area.names).some((name) => plainly.has(plain(name))) || points.some((point) => isIn(area.squares, point));
}

export interface Found {
  /** Those that hold there and haven't ended, the worst first */
  here: { warning: Warning; areas: Area[] }[];
  elsewhere: Warning[];
  unplaced: Unplaced[];
}
export function find({ warnings, unplaced }: Warnings, now: number, target?: Target): Found {
  const isHit = target ? hits(target) : () => true;
  const all = warnings.filter(({ to }) => to > now).sort(byWeight).map((warning) => ({ warning, areas: warning.areas.filter(isHit) }));
  return { here: all.filter(({ areas }) => areas.length), elsewhere: all.filter(({ areas }) => !areas.length).map(({ warning }) => warning), unplaced };
}

function sayWarning({ warning, areas }: Found["here"][number], language: Language, now: number): string {
  const { color, words, from, to } = warning;
  const { headline, text, impacts } = words[language];
  const today = dateOf(now);
  const when = from <= now ? `now, until ${sayTime(to, today)}` : `from ${sayTime(from, today)} to ${sayTime(to, today)}`;
  const names = [...new Set(areas.map(({ names }) => names[language]))];
  return `${color.toUpperCase() || "WARNING, its colour isn't known"}, ${when}: ${own([headline, text, impacts].filter(Boolean).map((part) => part!.replace(/[.\s]*$/, ".")).join(" "))} Areas: ${names.join(", ")}.`;
}
/** As many as fit are told whole, the first ones first. Of the others the headline, which has the colour, the area and the time, and in the worst case only how many they are */
function fit(all: { long: string; short: string }[], room: number, language: Language): string[] {
  const length = (lines: string[]): number => lines.join("\n").length;
  const [long, short] = [all.map((one) => one.long), all.map((one) => `Only its headline: ${one.short}`)];
  for (let n = all.length; n >= 0; n--) {
    const lines = [...long.slice(0, n), ...short.slice(n)];
    if (length(lines) <= room) return lines;
  }
  // The worst one stays whole, if there's any room for it
  const first = long[0] && long[0].length <= room / 2 ? long[0] : short[0]!;
  for (let n = all.length - 1; ; n--) {
    const lines = [...(n ? [first] : []), ...short.slice(1, n), `NOT ALL: ${all.length - n} more aren't told here. Look at ${PAGE[language]}.`];
    if (n === 0 || length(lines) <= room) return lines;
  }
}
const isCut = (lines: string[]): boolean => lines.some((line) => /^(?:Only its headline|NOT ALL)/.test(line));
const sayFound = (found: Found, language: Language, now: number, room: number): string[] => fit(found.here.map((one) => ({ long: sayWarning(one, language, now), short: own(one.warning.words[language].headline) })), room, language);
/** What nobody could place may hold here */
function sayLost({ unplaced }: Found, list: string, language: Language, room: number): string[] {
  if (!unplaced.length) return [];
  const [n, isOne] = [unplaced.length, unplaced.length === 1];
  const head = `${n} warning${isOne ? "" : "s"} by ${list} couldn't be placed: where ${isOne ? "it holds" : "they hold"} wasn't read, so ${isOne ? "it" : "any of them"} may hold for the place you ask about:`;
  return [head, ...fit(unplaced.map(({ headline, text }) => ({ long: own(`${headline}. ${text}`), short: own(headline) })), room - head.length, language)];
}

export const sayUnread = (why: string, language: Language): string => `WARNINGS COULDN'T BE READ. ${NOT_NONE} Look at ${PAGE[language]}. ${why}`;
/** When FMI made its list. Alike for everybody, so it shows nothing of who asked */
const listOf = ({ value }: { value: Warnings }, now: number): string => `FMI's list of ${sayTime(value.made, dateOf(now))}`;
const sayOld = ({ old }: { old?: string }): Line => old && `NOT THE NEWEST list of warnings: a newer one couldn't be read. ${old}`;

/** The first lines about a place in any answer */
export function sayHere(read: Tried<Warnings>, where: Where, language: Language, now: number, room: number): Line[] {
  if (!isRead(read)) return [sayUnread(read.why, language)];
  const [found, list] = [find(read.value, now, targetOf(where)), listOf(read, now)];
  const n = found.here.length;
  const lost = sayLost(found, list, language, n ? room / 2 : room);
  const said = n ? sayFound(found, language, now, lost.length ? room / 2 : room) : [];
  return [
    n > 0 && `${n === 1 ? "WARNING" : `${n} WARNINGS`} for ${where.name} by ${list}, in FMI's words:`,
    ...said,
    isCut([...said, ...lost]) && "Ask for this place's warnings alone to have more of them whole.",
    ...lost,
    // One that nobody could place makes "none" a guess
    !n && !lost.length && `No FMI warning for ${where.name}, by ${list}.`,
    sayOld(read),
  ];
}

export async function warningsTool(list: WarningList, now: () => number, language: Language, where?: Where | Whole): Promise<string> {
  const read = await tried(list.newest());
  const at = now();
  if (!isRead(read)) return sayUnread(read.why, language);
  const found = find(read.value, at, where && targetOf(where));
  const [n, of] = [found.here.length, listOf(read, at)];
  const place = where ? where.name : "Finland";
  const old = sayOld(read);
  const head = n ? `${n} warning${n === 1 ? "" : "s"} for ${place} by ${of}, ${n === 1 ? "" : "the worst first, "}in FMI's words:` : found.unplaced.length ? undefined : `No FMI warning for ${place}, by ${of}.`;
  const last = `FMI warns up to 5 days ahead. Source: Finnish Meteorological Institute, CC BY 4.0, ${PAGE[language]}`;
  const room = MOST_CHARACTERS - (head?.length ?? 0) - (old ? old.length : 0) - last.length - 200;
  const lost = sayLost(found, of, language, n ? room / 2 : room);
  const said = sayFound(found, language, at, room - lost.join("\n").length);
  const cut = isCut([...said, ...lost]) && "NOT ALL is told of each: ask about one place, region or sea for the whole.";
  const body = [head, old, cut, ...said, ...lost];
  // Of what holds elsewhere, only what's worse than yellow is named, as far as there's room
  const others = `Elsewhere in Finland and at sea: ${found.elsewhere.length} more`;
  const worse = [...new Set(found.elsewhere.filter(({ color }) => color !== "yellow").map(({ words }) => own(words[language].headline)))];
  const rest = found.elsewhere.length > 0 && [`${others}${worse.length ? `, among them ${worse.join(" ")}` : ", all of them yellow"}. Ask without a place for all of them.`, `${others}, some worse than yellow. Ask without a place for all of them.`].find((line) => [...body, line, last].filter(Boolean).join("\n").length <= MOST_CHARACTERS);
  return whole(...body, rest, last);
}
