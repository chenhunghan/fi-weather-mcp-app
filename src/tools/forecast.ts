/** The weather at a place: a warning first, then what changes, then the numbers. */
import { type Few, type Forecast, type Hour, type Model, MODEL_NAMES, type ModelRun } from "../data/forecast.ts";
import { HOUR } from "../data/gate.ts";
import type { Current, Measure } from "../data/stations.ts";
import type { Language, Warnings } from "../data/warnings.ts";
import { nearest, type Point, type Where } from "../places.ts";
import { degrees, direction, exact, isKnown, isRead, type Line, mean, millimetres, round, type Tried, whole } from "../say.ts";
import { Tell } from "../tell.ts";
import { and } from "../text.ts";
import { addDays, clock, dateOf, type Day, daysBetween, eachDay, hoursIn, sayShort, sayTime } from "../when.ts";
import { sayUsual } from "./usual.ts";
import { sayHere } from "./warnings.ts";

const MINUTE = 60_000;
/** Less in an hour isn't told as rain */
const WET = 0.1;
/** What changes is told so far ahead */
const SOON = 48 * HOUR;
/** Dry for so many hours ends the rain */
const DRY = 3;
/** Gusts from which the wind is told as strong. This program's choice: FMI's yellow warnings for land say 20 m/s */
const GUSTY = 15;
const THUNDER = 20;
/** In FMI's own weather service a day over this is hot ("helle") */
const HOT = 25;
/** So much between two forecasts is told. `twice` is for rain that's twice as much in one as in the other. Frost in one of them is another day than none, and so is a dry one than a wet one */
const APART = { degrees: 3, frost: 1, millimetres: 5, wet: 1, twice: 3 };
/** ECMWF makes a new one twice a day, and MEPS every few hours */
const OLD_MODEL = 24 * HOUR;
/** Further away, a station says nothing about a place */
export const FAR_KM = 100;
/** Older isn't "now" */
const FRESH = 90 * MINUTE;
const DAYS = 7;
/** FMI makes a new one about every hour. Of an older one it's said */
const STALE = 14 * HOUR;

export interface Read {
  warnings: Tried<Warnings>;
  forecast: Tried<Forecast>;
  current: Tried<Current[]>;
  models: Record<Model, Tried<ModelRun>>;
}

/** PrecipitationForm. One that isn't here is told by its number */
const FORMS: Record<number, string> = { 0: "drizzle", 1: "rain", 2: "sleet", 3: "snow", 4: "freezing drizzle", 5: "freezing rain", 6: "hail" };
const ICY = [4, 5];
/** WeatherSymbol3, without rain, whose kind and amount have fields of their own */
const SKY: Record<number, string> = { 1: "clear", 2: "partly cloudy", 3: "cloudy", 91: "mist", 92: "fog" };
const isThunder = (h: Hour): boolean => (h.ProbabilityThunderstorm ?? 0) >= THUNDER || [61, 62, 63, 64].includes(h.WeatherSymbol3 ?? 0);

/** An hour's rain is what has come since the hour before, so that of midnight belongs to the day that ends */
const rainDay = (h: { at: number }): Day => dateOf(h.at - 1);
const kindOf = (h: Hour): string => {
  const form = h.PrecipitationForm;
  return form === null ? "rain or snow" : (FORMS[form] ?? `precipitation of a kind that isn't known here (${form})`);
};
/** Drizzle that turns to rain is no news */
const plainly = ({ PrecipitationForm: form }: Hour): number | null => (form === 0 ? 1 : form);
/** However little it is, it makes everything slippery */
const isIcy = (h: Hour): boolean => (h.Precipitation1h ?? 0) > 0 && ICY.includes(h.PrecipitationForm ?? -1);
const isWet = (h: Hour): boolean => (h.Precipitation1h ?? 0) >= WET || isIcy(h);
const top = <T>(all: T[], of: (one: T) => number | null): T | undefined => all.filter((one) => of(one) !== null).reduce<T | undefined>((most, one) => (most === undefined || of(one)! > of(most)! ? one : most), undefined);
const kinds = (wet: Hour[]): string => and([...new Set(wet.map(kindOf))]);

// What changes

function changes(hours: Hour[], measured: string, now: number): Line {
  const today = dateOf(now);
  const soon = hours.filter(({ at }) => at > now && at <= now + SOON);
  if (soon.length < 2) return undefined;
  const say = (at: number): string => sayTime(at, today);
  const found: { at: number; what: string }[] = [];
  const icy = soon.filter(isIcy);
  const [isRaining, firstWet] = [isWet(soon[0]!), soon.findIndex(isWet)];
  const isAllKnown = soon.every((h) => h.Precipitation1h !== null);
  if (isRaining) {
    const end = soon.findIndex((_, i) => i + DRY <= soon.length && soon.slice(i, i + DRY).every((h) => h.Precipitation1h !== null && !isWet(h)));
    const kind = kindOf(soon[0]!);
    // From there on nobody knows, so it isn't told as an end
    const unknown = soon.findIndex((h) => h.Precipitation1h === null);
    const isOver = end > 0 && !(unknown > 0 && unknown < end);
    const next = isOver ? soon.find((h, i) => i > end && isWet(h)) : undefined;
    const again = next && `, ${kindOf(next) === kind ? "and again" : `then ${kindOf(next)}`} from about ${say(next.at - HOUR)}`;
    // The dry hour begins when the last wet one ends
    const until = isOver ? `over about ${say(soon[end - 1]!.at)}${again ?? ""}` : unknown > 0 ? `and what comes after ${say(soon[unknown - 1]!.at)} isn't known` : `and more or less until ${say(soon.at(-1)!.at)}`;
    found.push({ at: now, what: `${kind} now by the forecast${measured}, ${until}` });
    const turned = soon.slice(1, isOver ? end : unknown > 0 ? unknown : undefined).find((h) => isWet(h) && h.PrecipitationForm !== null && plainly(h) !== plainly(soon[0]!));
    if (turned) found.push({ at: turned.at - HOUR, what: `it turns to ${kindOf(turned)} about ${say(turned.at - HOUR)}` });
  } else if (firstWet > 0) {
    // Freezing rain is told before all else
    if (soon[firstWet] !== icy[0]) found.push({ at: soon[firstWet]!.at - HOUR, what: `${kindOf(soon[firstWet]!)} begins about ${say(soon[firstWet]!.at - HOUR)}` });
  } else if (isAllKnown) found.push({ at: Infinity, what: `no rain or snow before ${say(soon.at(-1)!.at)}` });
  // As it's told, in whole degrees
  const warm = soon.map((h) => Math.round(h.Temperature ?? 0));
  const isFrost = warm[0]! < 0;
  const crossing = warm.findIndex((n) => (isFrost ? n > 0 : n < 0));
  if (crossing > 0) found.push({ at: soon[crossing]!.at, what: `${isFrost ? "thaw" : "frost"} from about ${say(soon[crossing]!.at)}` });
  const gust = top(soon, (h) => h.HourlyMaximumGust);
  if (gust && gust.HourlyMaximumGust! >= GUSTY) found.push({ at: gust.at, what: `strong wind, gusts of ${round(gust.HourlyMaximumGust!)} m/s about ${say(gust.at)}` });
  const thunder = soon.find(isThunder);
  if (thunder) found.push({ at: thunder.at, what: `thunder is possible from about ${say(thunder.at)}` });
  const fog = soon.find((h) => h.WeatherSymbol3 === 92);
  if (fog) found.push({ at: fog.at, what: `fog about ${say(fog.at)}` });
  const hot = soon.find((h) => h.Temperature! > HOT);
  if (hot) found.push({ at: hot.at, what: `hot, over ${HOT} °C from about ${say(hot.at)}` });
  const all = found.sort((a, b) => a.at - b.at).map(({ what }) => what);
  if (icy.length) all.unshift(`${kindOf(icy.find((h) => h.PrecipitationForm === 5) ?? icy[0]!).toUpperCase()} from about ${say(icy[0]!.at - HOUR)}`);
  return all.length > 0 && `Ahead: ${all.join("; ")}.`;
}

// Days and hours

interface DayPart {
  day: Day;
  hours: Hour[];
  wet: Hour[];
}
/** Hours that haven't ended, by day. `isWhole` is false when some of the day's hours aren't in the forecast */
const partOf = (hours: Hour[], day: Day): DayPart => ({ day, hours: hours.filter(({ at }) => dateOf(at) === day), wet: hours.filter((h) => rainDay(h) === day) });
const isWhole = ({ day, hours }: DayPart): boolean => hours.length === hoursIn(day);

function sayRain(wet: Hour[]): string {
  const known = wet.filter((h) => h.Precipitation1h !== null);
  if (!known.length) return "rain not known";
  const sum = known.reduce((n, h) => n + h.Precipitation1h!, 0);
  const some = known.filter(isWet);
  const missing = wet.length - known.length;
  const part = missing ? ` (${missing} of ${wet.length} hours not known)` : "";
  if (!some.length) return `${sum >= WET ? `hardly any rain or snow, ${millimetres(sum)}` : "dry"}${part}`;
  const chance = top(some, (h) => h.PoP)?.PoP;
  return `${kinds(some)} ${millimetres(sum)}${isKnown(chance) && chance < 70 ? ` (at most ${round(chance)} % likely)` : ""}${part}`;
}
function sayWind(hours: Hour[]): string {
  const most = top(hours, (h) => h.WindSpeedMS);
  if (!most) return "wind not known";
  const gust = top(hours, (h) => h.HourlyMaximumGust)?.HourlyMaximumGust;
  return `wind up to ${round(most.WindSpeedMS!)} m/s${most.WindDirection === null ? "" : ` ${direction(most.WindDirection)}`}${isKnown(gust) ? `, gusts ${round(gust)}` : ""}`;
}
/** The commonest sky by day, or of what's left of it */
function saySky(hours: Hour[]): string | undefined {
  const light = hours.filter(({ at }) => clock(at) >= "08:00" && clock(at) <= "20:00");
  const seen = (light.length ? light : hours).flatMap((h) => SKY[h.WeatherSymbol3 ?? 0] ?? []);
  return top([...new Set(seen)], (sky) => seen.filter((s) => s === sky).length);
}
function sayDay({ hours, wet }: DayPart): string {
  const warm = hours.flatMap((h) => h.Temperature ?? []);
  const sky = wet.some(isWet) ? undefined : saySky(hours);
  return `${[degrees(Math.min(...warm), Math.max(...warm)), sky, sayRain(wet), sayWind(hours)].filter(Boolean).join(", ")}.`;
}
/** Hours that have begun and not ended count for the temperature, and those that end later for the rain */
const ahead = (hours: Hour[], now: number): Hour[] => hours.filter(({ at }) => at > now - HOUR);

function sayDays(hours: Hour[], now: number): Line[] {
  const today = dateOf(now);
  const left = partOf(ahead(hours, now), today);
  left.wet = left.wet.filter(({ at }) => at > now);
  const days = Array.from({ length: DAYS - 1 }, (_, i) => partOf(hours, addDays(today, i + 1)));
  const told = days.filter(isWhole);
  const missing = days.filter((day) => !isWhole(day)).map(({ day }) => sayShort(day));
  return [
    left.hours.length > 0 && `Today, ${sayShort(today)}, from now on: ${sayDay(left)}`,
    ...told.map((part, i) => `${part.day === addDays(today, 1) && i === 0 ? "Tomorrow, " : ""}${sayShort(part.day)}: ${sayDay(part)}`),
    missing.length > 0 && `NOT ALL: FMI's forecast has no whole day for ${and(missing)}.`,
  ];
}
function sayHours(hours: Hour[], day: Day, now: number): Line[] {
  const some = ahead(hours, now).filter(({ at }) => dateOf(at) === day);
  if (!some.length) return [`NO FORECAST for ${day}: FMI's forecast goes from now to ${sayTime(hours.at(-1)!.at, dateOf(now))}.`];
  const isPart = day !== dateOf(now) && some.length !== hoursIn(day);
  const said = new Set<string>();
  return [
    `${sayShort(day)} by the hour. Rain and snow are those of the hour before:`,
    ...some.map((h) => {
      const time = clock(h.at);
      const again = said.has(time) ? " again, in winter time" : "";
      said.add(time);
      const rain = h.Precipitation1h === null ? "rain ?" : h.Precipitation1h > 0 ? `${kindOf(h)} ${millimetres(h.Precipitation1h)}` : (SKY[h.WeatherSymbol3 ?? 0] ?? "dry");
      return `${time}${again}: ${round(h.Temperature!)} °C, ${rain}${h.PoP === null ? "" : ` (${round(h.PoP)} %)`}, ${h.WindSpeedMS === null ? "wind ?" : `${round(h.WindSpeedMS)} m/s${h.WindDirection === null ? "" : ` ${direction(h.WindDirection)}`}`}${isKnown(h.HourlyMaximumGust) ? `, gusts ${round(h.HourlyMaximumGust)}` : ""}`;
    }),
    "In brackets: how likely rain or snow is.",
    isPart && `NOT ALL: the forecast has only these ${some.length} hours of that day.`,
  ];
}

// What the models show

/** Of a whole day. Undefined when some of its hours aren't there */
function numbersOf(hours: Few[], day: Day): { low: number; high: number; rain: number } | undefined {
  const [warm, rain] = [hours.filter(({ at }) => dateOf(at) === day).flatMap((h) => h.Temperature ?? []), hours.filter((h) => rainDay(h) === day).flatMap((h) => h.Precipitation1h ?? [])];
  const n = hoursIn(day);
  return warm.length === n && rain.length === n ? { low: Math.min(...warm), high: Math.max(...warm), rain: rain.reduce((a, b) => a + b, 0) } : undefined;
}
type Numbers = NonNullable<ReturnType<typeof numbersOf>>;
/** One has frost and the other doesn't, and it's more than a hair's breadth */
const isFrostApart = (a: number, b: number): boolean => a < 0 !== b < 0 && Math.abs(a - b) > APART.frost;
const isWarmApart = (own: Numbers, other: Numbers): boolean => ([[own.low, other.low], [own.high, other.high]] as const).some(([a, b]) => Math.abs(a - b) >= APART.degrees || isFrostApart(a, b));
const isDryApart = (a: number, b: number): boolean => a < WET && b >= APART.wet;
const isRainApart = ({ rain: a }: Numbers, { rain: b }: Numbers): boolean => Math.abs(a - b) >= APART.millimetres || (Math.abs(a - b) >= APART.twice && Math.max(a, b) >= 2 * Math.min(a, b)) || isDryApart(a, b) || isDryApart(b, a);
/** "up to Sat 2 Jan", or the days themselves when some between them are missing */
const sayUpTo = (days: Day[], from: Day): string => (daysBetween(from, days.at(-1)!) + 1 === days.length ? `up to ${sayShort(days.at(-1)!)}` : `for ${and(days.map(sayShort))}`);

/** What two models have for the same days. That they show the same proves little: the edited forecast may be made from one of them */
export function sayModels(forecast: Forecast, models: Read["models"], now: number): Line {
  const from = addDays(dateOf(now), 1);
  const [differing, same, old, unread]: [string[], string[], string[], string[]] = [[], [], [], []];
  for (const which of Object.keys(MODEL_NAMES) as Model[]) {
    const read = models[which];
    const { name } = MODEL_NAMES[which];
    if (!isRead(read)) {
      unread.push(`${name} couldn't be read`);
      continue;
    }
    const both = eachDay({ from, to: addDays(from, DAYS - 2) }).flatMap((day) => {
      const [own, other] = [numbersOf(forecast.hours, day), numbersOf(read.value.hours, day)];
      return own && other ? [{ day, own, other }] : [];
    });
    if (!both.length) {
      unread.push(`${name} has none of these days`);
      continue;
    }
    const upTo = sayUpTo(both.map(({ day }) => day), from);
    const apart = both.filter(({ own, other }) => isWarmApart(own, other) || isRainApart(own, other));
    if (!apart.length) same.push(`${name} ${upTo}`);
    else {
      const days = apart.slice(0, 3).map(({ day, own, other }) => `${[isWarmApart(own, other) && degrees(other.low, other.high), isRainApart(own, other) && (other.rain >= WET ? millimetres(other.rain) : "no rain")].filter(Boolean).join(" and ")} on ${sayShort(day)}`);
      differing.push(`${name} has ${days.join(", ")}${apart.length > 3 ? `, and differs on ${apart.length - 3} more days` : ""} (compared ${upTo})`);
    }
    if (read.old) old.push(`${name} was read at most 12 hours ago, and a newer one couldn't be`);
    else if (now - read.value.made > OLD_MODEL) old.push(`${name} is more than ${OLD_MODEL / HOUR} hours old`);
  }
  return [
    differing.length > 0 && `NOT SURE: ${differing.join("; ")}. The days above are by FMI's meteorologists.`,
    same.length > 0 && `${same.length > 1 ? "The models show" : "One model shows"} about the same: ${same.join(", ")} (temperature and rain, not wind).`,
    old.length > 0 && `Not the newest: ${old.join("; ")}.`,
    unread.length > 0 && `Not compared: ${unread.join("; ")}.`,
  ].filter(Boolean).join(" ");
}

// What's measured

/** The nearest station that has told this lately */
function measuredNear({ value }: { value: Current[] }, where: Point, what: Measure, now: number) {
  // An hour's rain is measured at the full hour only
  const found = nearest(value.filter((s) => s.newest[what] && s.newest[what].at > now - (what === "r_1h" ? 2 * HOUR : FRESH)), where);
  return found && found.km <= FAR_KM ? { ...found, ...found.one.newest[what]! } : undefined;
}
/** Beside the forecast's "rain now", what a station has measured. -1 is none at all */
function sayRainNow(read: Tried<Current[]>, where: Point, now: number): string {
  const found = isRead(read) && measuredNear(read, where, "r_1h", now);
  return found ? ` (measured ${millimetres(Math.max(0, found.value))} in the hour to ${sayTime(found.at, dateOf(now))} at ${found.one.name}, ${found.km} km)` : "";
}
const NAMES: [Measure, string][] = [["wg_10min", "wind"], ["r_1h", "rain"], ["snow_aws", "snow"]];
/** What was measured a while ago, and where. What the nearest station doesn't measure comes from another one by name, or is said to be missing */
export function sayMeasured(read: Tried<Current[]>, where: Point, now: number): Line {
  if (!isRead(read)) return `Measured now: not known. ${read.why}`;
  const today = dateOf(now);
  const near = (what: Measure) => measuredNear(read, where, what, now);
  const warm = near("t2m");
  if (!warm) return `Measured now: no station within ${FAR_KM} km has told its temperature in the last hour and a half.${read.old ? ` ${read.old}` : ""}`;
  const said = new Map<string, string[]>();
  const missing: string[] = [];
  const add = (station: { one: Current; km: number }, what: string) => {
    const name = `${station.one.name} (${station.km} km)`;
    said.set(name, [...(said.get(name) ?? []), what]);
  };
  add(warm, `${exact(warm.value)} °C at ${sayTime(warm.at, today)}`);
  for (const [what, name] of NAMES) {
    const found = near(what);
    if (!found) missing.push(name);
    else if (what === "wg_10min") {
      const { ws_10min: speed, wd_10min: from } = found.one.newest;
      add(found, `${speed?.at === found.at ? `wind ${round(speed.value)} m/s${from?.at === found.at ? ` ${direction(from.value)}` : ""}, ` : ""}gusts ${round(found.value)} m/s${found.at === warm.at ? "" : ` at ${sayTime(found.at, today)}`}`);
    } else if (what === "r_1h") add(found, `${millimetres(Math.max(0, found.value))} of rain or melted snow in the hour to ${sayTime(found.at, today)}`);
    // Its sensor says 0 also where the day's value says "none", so 0 is told as it is
    else add(found, `${round(Math.max(0, found.value))} cm of snow${found.one === warm.one && found.at === warm.at ? "" : ` at ${sayTime(found.at, today)}`}`);
  }
  return `Measured: ${[...said].map(([name, what]) => `${name}: ${what.join(", ")}`).join(". ")}.${missing.length ? ` Not measured within ${FAR_KM} km: ${and(missing)}.` : ""}`;
}

/** So many characters the warnings can take, so that the forecast still fits */
const FOR_WARNINGS = 2_000;
export function forecastTool(where: Where, { warnings, forecast, current, models }: Read, language: Language, now: number, day?: Day): string {
  // Nothing at all was read
  if (!isRead(warnings) && !isRead(forecast) && !isRead(current)) throw new Tell([...sayHere(warnings, where, language, now, 0), forecast.why, current.why].filter(Boolean).join(" "));
  const known = isRead(forecast) ? forecast.value : undefined;
  const hours = known?.hours.filter(({ at }) => at > now - HOUR) ?? [];
  const isOver = known && !hours.length;
  // Its own time, but no finer than this: when it was read is nobody else's business
  const isStale = known && now - known.made > STALE;
  const tomorrow = partOf(hours, addDays(dateOf(now), 1));
  return whole(
    ...sayHere(warnings, where, language, now, day ? FOR_WARNINGS / 2 : FOR_WARNINGS),
    !isRead(forecast) ? `NO FORECAST for ${where.name}. ${forecast.why}` : isOver ? `NO FORECAST for ${where.name}: the last one that was read is over. ${forecast.old ?? ""}` : forecast.old && `NOT THE NEWEST forecast: this one was read earlier, at most 12 hours ago. ${forecast.old}`,
    ...(hours.length ? (day ? sayHours(hours, day, now) : [`${where.name[0]!.toUpperCase()}${where.name.slice(1)}, FMI's forecast${isRead(forecast) && forecast.old ? "" : ", read at most an hour ago"}:`, changes(hours, sayRainNow(current, where, now), now), ...sayDays(hours, now), sayModels(known!, models, now)]) : []),
    isStale && `NOT THE NEWEST forecast: FMI made this one more than ${STALE / HOUR} hours ago.`,
    !day && sayMeasured(current, where, now),
    !day && sayUsual(where, now, isWhole(tomorrow) ? mean(tomorrow.hours.flatMap((h) => h.Temperature ?? [])) : undefined),
    !day && hours.length > 0 && "By the hour: ask for one day.",
    `Source: Finnish Meteorological Institute, CC BY 4.0${day || !Object.values(models).some(isRead) ? "" : "; models MEPS and ECMWF through it"}.`,
  );
}
