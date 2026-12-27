/** FMI's warnings in FMI's words: for a place, a region, a sea or the whole country. Never softened, and "none" only from a list that was read. */
import { type Area, isIn, type Language, type Squares, type Unplaced, type Warning, type WarningList, type Warnings } from "../data/warnings.ts";
import { areaOf, kmBetween, NAME_AT_MOST, plain, type Point, type Where, whereIs, type Whole, wholeOf } from "../places.ts";
import { isRead, type Line, type Tried, tried, whole } from "../say.ts";
import { MOST_CHARACTERS, own } from "../text.ts";
import { dateOf, sayTime } from "../when.ts";

export const PAGE: Record<Language, string> = { fi: "https://www.ilmatieteenlaitos.fi/varoitukset", sv: "https://sv.ilmatieteenlaitos.fi/varningar", en: "https://en.ilmatieteenlaitos.fi/warnings" };
export const NOT_NONE = "That doesn't mean that there are none.";
const COLORS = ["red", "orange", "yellow"];
/** A colour that isn't known comes first: it could be worse */
const rank = ({ color }: Warning): number => COLORS.indexOf(color);
const byWeight = (a: Warning, b: Warning): number => rank(a) - rank(b) || Number(a.isAtSea) - Number(b.isAtSea) || a.from - b.from;

/** A colour that isn't known is told as that */
const sayColor = (color: string): string => color.toUpperCase() || "COLOUR NOT KNOWN";
const sayWorst = (color: string): string => `the worst of them ${COLORS.includes(color) ? color : "of a colour that isn't known here"}`;

/** Where they hold: by FMI's own codes and names, and by the areas' outlines. Any of these is enough */
export interface Target {
  codes: string[];
  names: string[];
  points: Point[];
  isArea?: true;
}
export const targetOf = (where: Where | Whole): Target => ("points" in where ? where : { codes: where.codes ?? [], names: where.names ?? [], points: [where] });
/** By the name of an area in these warnings. FMI can name lakes that aren't known here */
export const namedIn = (asked: string, warnings: Warning[]): Whole | undefined => areaOf(asked, warnings.flatMap(({ areas }) => areas.map(({ names }): [string, string, string] => [names.fi, names.sv, names.en])));
function hits({ codes, names, points }: Target): (area: Area) => boolean {
  const plainly = new Set(names.map(plain));
  return (area) => (area.code !== undefined && codes.includes(area.code)) || Object.values(area.names).some((name) => plainly.has(plain(name))) || points.some((point) => isIn(area.squares, point));
}

/** So near, a warning for a sea or a big lake is told too. A town's middle is some way from its shore */
const NEAR_KM = 30;
/** From a place to the nearest square of an area */
function kmTo(squares: Squares, point: Point): number {
  let best = Infinity;
  for (let i = 0; i < squares.length; i += 3) {
    const longitude = Math.min(Math.max(point.longitude, squares[i + 1]! / 10), squares[i + 2]! / 10);
    best = Math.min(best, kmBetween(point, { latitude: squares[i]! / 10, longitude }));
  }
  return best;
}

export interface Found {
  /** Those that hold there and haven't ended, the worst first */
  here: { warning: Warning; areas: Area[] }[];
  /** For a sea or a big lake close by, with those of its areas */
  near: { warning: Warning; areas: Area[] }[];
  elsewhere: Warning[];
  unplaced: Unplaced[];
}
export function find({ warnings, unplaced }: Warnings, now: number, target?: Target): Found {
  const isHit = target ? hits(target) : () => true;
  const all = warnings.filter(({ to }) => to > now).sort(byWeight).map((warning) => ({ warning, areas: warning.areas.filter(isHit) }));
  // Whoever asks about a sea gets that sea
  const points = target && !target.isArea ? target.points : [];
  const others = all.filter(({ areas }) => !areas.length).map(({ warning }) => ({ warning, areas: warning.isAtSea ? warning.areas.filter((area) => points.some((point) => kmTo(area.squares, point) <= NEAR_KM)) : [] }));
  return { here: all.filter(({ areas }) => areas.length), near: others.filter(({ areas }) => areas.length), elsewhere: others.filter(({ areas }) => !areas.length).map(({ warning }) => warning), unplaced };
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
function fit(all: { long: string; short: string; color?: string }[], room: number, language: Language): string[] {
  const length = (lines: string[]): number => lines.join("\n").length;
  const [long, short] = [all.map((one) => one.long), all.map((one) => `Only its headline: ${one.color === undefined ? "" : `${sayColor(one.color)}, `}${one.short}`)];
  for (let n = all.length; n >= 0; n--) {
    const lines = [...long.slice(0, n), ...short.slice(n)];
    if (length(lines) <= room) return lines;
  }
  // The worst one is always told, and whole if there's any room for it
  const first = long[0] && long[0].length <= room / 2 ? long[0] : short[0]!;
  for (let n = all.length - 1; ; n--) {
    const { color } = all[n] ?? {};
    const lines = [first, ...short.slice(1, n), n < all.length && `NOT ALL: ${all.length - n} more aren't told here${color === undefined ? "" : `, ${sayWorst(color)}`}. Look at ${PAGE[language]}.`].filter((line) => line !== false);
    if (n <= 1 || length(lines) <= room) return lines;
  }
}
const isCut = (lines: string[]): boolean => lines.some((line) => /^(?:Only its headline|NOT ALL)/.test(line));
const sayFound = (found: Found, language: Language, now: number, room: number): string[] => fit(found.here.map((one) => ({ long: sayWarning(one, language, now), short: own(one.warning.words[language].headline), color: one.warning.color })), room, language);
/** What nobody could place may hold here */
function sayLost({ unplaced }: Found, list: string, language: Language, room: number): string[] {
  if (!unplaced.length) return [];
  const [n, isOne] = [unplaced.length, unplaced.length === 1];
  const head = `${n} warning${isOne ? "" : "s"} by ${list} couldn't be placed: where ${isOne ? "it holds" : "they hold"} wasn't read, so ${isOne ? "it" : "any of them"} may hold for the place you ask about:`;
  return [head, ...fit(unplaced.map(({ headline, text }) => ({ long: own(`${headline}. ${text}`), short: own(headline) })), room - head.length, language)];
}

/** The worst first, and that one always. Of what there's no room for, how many they are and the worst colour */
function sayNear({ near }: Found, language: Language, room: number): Line {
  if (!near.length) return undefined;
  const all = near.map(({ warning }) => `${sayColor(warning.color)}, ${own(warning.words[language].headline)}`);
  let n = all.length;
  while (n > 1 && all.slice(0, n).join("; ").length > room) n--;
  const left = near[n] && `; NOT ALL: ${near.length - n} more, ${sayWorst(near[n]!.warning.color)}`;
  return `At sea or on a big lake within about ${NEAR_KM} km there ${near.length === 1 ? "is 1 warning" : `are ${near.length} warnings, the worst first`}: ${all.slice(0, n).join("; ")}${left ?? ""}. ${sayAsk(near, language)}`;
}
/** In a forecast, and in an answer about warnings only */
const FOR_NEAR = [500, 1_000] as const;
/** So many names are few enough to ask for */
const NAMES_AT_MOST = 3;
/** Names that are understood here and have all of these between them, or no place at all */
function sayAsk(near: Found["near"], language: Language): string {
  const warnings = near.map(({ warning }) => warning);
  const names = [...new Set(near.flatMap(({ areas }) => areas.map((area) => area.names[language])))];
  const bring = new Map(names.map((name) => [name, broughtBy(name, warnings)]));
  const said: string[] = [];
  let left = new Set(warnings);
  while (left.size && said.length < NAMES_AT_MOST) {
    const gain = (name: string): number => bring.get(name)!.filter((one) => left.has(one)).length;
    const best = names.reduce((a, b) => (gain(b) > gain(a) ? b : a));
    if (!gain(best)) break;
    said.push(`“${best}”`);
    left = new Set([...left].filter((one) => !bring.get(best)!.includes(one)));
  }
  return left.size ? "Ask without a place for all of them." : `Ask for ${said.join(", and for ")} for the whole.`;
}
/** Which of these somebody hears who asks for this name */
function broughtBy(name: string, warnings: Warning[]): Warning[] {
  if (name.length > NAME_AT_MOST) return [];
  try {
    const where = wholeOf(name) ?? whereIs({ place: name });
    const target = typeof where === "object" ? where : namedIn(name, warnings);
    return target ? warnings.filter(({ areas }) => areas.some(hits(targetOf(target)))) : [];
  } catch {
    return [];
  }
}
/** "None" is about the place only */
const sayNone = ({ near }: Found, place: string, list: string): string => `No FMI warning for ${place}${near.length ? " itself" : ""}, by ${list}.`;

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
    !n && !lost.length && sayNone(found, where.name, list),
    sayNear(found, language, FOR_NEAR[0]),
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
  const head = n ? `${n} warning${n === 1 ? "" : "s"} for ${place} by ${of}, ${n === 1 ? "" : "the worst first, "}in FMI's words:` : found.unplaced.length ? undefined : sayNone(found, place, of);
  const near = sayNear(found, language, FOR_NEAR[1]);
  const last = `FMI warns up to 5 days ahead. Source: Finnish Meteorological Institute, CC BY 4.0, ${PAGE[language]}`;
  const room = MOST_CHARACTERS - (head?.length ?? 0) - (old ? old.length : 0) - (near ? near.length : 0) - last.length - 300;
  const lost = sayLost(found, of, language, n ? room / 2 : room);
  const said = sayFound(found, language, at, room - lost.join("\n").length);
  const cut = isCut([...said, ...lost]) && "NOT ALL is told of each: ask about one place, region or sea for the whole.";
  const body = [head, old, cut, ...said, ...lost, near];
  // Of what holds elsewhere, only what's worse than yellow is named, as far as there's room
  const others = `Elsewhere in Finland and at sea: ${found.elsewhere.length} more`;
  const worse = [...new Set(found.elsewhere.filter(({ color }) => color !== "yellow").map(({ words }) => own(words[language].headline)))];
  const rest = found.elsewhere.length > 0 && [`${others}${worse.length ? `, among them ${worse.join("; ")}` : ", all of them yellow"}. Ask without a place for all of them.`, `${others}, ${sayWorst(found.elsewhere[0]!.color)}. Ask without a place for all of them.`].find((line) => [...body, line, last].filter(Boolean).join("\n").length <= MOST_CHARACTERS);
  return whole(...body, rest, last);
}
