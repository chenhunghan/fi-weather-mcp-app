/** The weather at a place: a warning first, then what changes, then the numbers. */
import { type Few, type Forecast, type Hour, type Model, MODEL_NAMES } from "../data/forecast.ts";
import { HOUR } from "../data/gate.ts";
import type { Current, Measure } from "../data/stations.ts";
import type { Language, Warnings } from "../data/warnings.ts";
import { nearest, type Point, type Where } from "../places.ts";
import { degrees, direction, exact, isKnown, isRead, type Line, mean, millimetres, round, type Tried, whole } from "../say.ts";
import { Tell } from "../tell.ts";
import { and } from "../text.ts";
import { addDays, clock, dateOf, type Day, hoursIn, sayShort, sayTime } from "../when.ts";
import { sayUsual } from "./usual.ts";
import { sayHere } from "./warnings.ts";

const MINUTE = 60_000;
/** Less in an hour isn't told as rain */
const WET = 0.1;
/** What changes is told so far ahead */
const SOON = 48 * HOUR;
/** Dry for so many hours ends the rain */
const DRY = 3;
/** Gusts from which FMI's words for the wind on land begin to be warnings */
const GUSTY = 15;
const THUNDER = 20;
/** In FMI's own weather service a day over this is hot ("helle") */
const HOT = 25;
/** So much between two forecasts is told */
const APART = { degrees: 4, millimetres: 5 };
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
  models: Record<Model, Tried<Few[]>>;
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
const isWet = (h: Hour): boolean => (h.Precipitation1h ?? 0) >= WET;
const top = <T>(all: T[], of: (one: T) => number | null): T | undefined => all.filter((one) => of(one) !== null).reduce<T | undefined>((most, one) => (most === undefined || of(one)! > of(most)! ? one : most), undefined);
const kinds = (wet: Hour[]): string => and([...new Set(wet.map(kindOf))]);

// What changes

function changes(hours: Hour[], now: number): Line {
  const today = dateOf(now);
  const soon = hours.filter(({ at }) => at > now && at <= now + SOON);
  if (soon.length < 2) return undefined;
  const say = (at: number): string => sayTime(at, today);
  const found: { at: number; what: string }[] = [];
  const icy = soon.filter((h) => (h.Precipitation1h ?? 0) > 0 && ICY.includes(h.PrecipitationForm ?? -1));
  const [isRaining, firstWet] = [isWet(soon[0]!), soon.findIndex(isWet)];
  const isAllKnown = soon.every((h) => h.Precipitation1h !== null);
  if (isRaining) {
    const end = soon.findIndex((_, i) => i + DRY <= soon.length && soon.slice(i, i + DRY).every((h) => h.Precipitation1h !== null && !isWet(h)));
    const kind = kindOf(soon[0]!);
    // The dry hour begins when the last wet one ends
    found.push(end > 0 ? { at: now, what: `${kind} now, over about ${say(soon[end - 1]!.at)}` } : { at: now, what: `${kind} now, and more or less until ${say(soon.at(-1)!.at)}` });
    const turned = soon.slice(1, end > 0 ? end : undefined).find((h) => isWet(h) && h.PrecipitationForm !== null && plainly(h) !== plainly(soon[0]!));
    if (turned) found.push({ at: turned.at - HOUR, what: `it turns to ${kindOf(turned)} about ${say(turned.at - HOUR)}` });
  } else if (firstWet > 0) found.push({ at: soon[firstWet]!.at - HOUR, what: `${kindOf(soon[firstWet]!)} begins about ${say(soon[firstWet]!.at - HOUR)}` });
  else if (isAllKnown) found.push({ at: Infinity, what: `no rain or snow before ${say(soon.at(-1)!.at)}` });
  const warm = soon.map((h) => h.Temperature ?? 0);
  const crossing = soon.findIndex((_, i) => i > 0 && (Math.round(warm[0]!) >= 0 ? Math.round(warm[i]!) < 0 : Math.round(warm[i]!) > 0));
  if (crossing > 0) found.push({ at: soon[crossing]!.at, what: `${warm[0]! >= 0 ? "frost" : "thaw"} from about ${say(soon[crossing]!.at)}` });
  const gust = top(soon, (h) => h.HourlyMaximumGust);
  if (gust && gust.HourlyMaximumGust! >= GUSTY) found.push({ at: gust.at, what: `strong wind, gusts of ${round(gust.HourlyMaximumGust!)} m/s about ${say(gust.at)}` });
  const thunder = soon.find(isThunder);
  if (thunder) found.push({ at: thunder.at, what: `thunder is possible from about ${say(thunder.at)}` });
  const fog = soon.find((h) => h.WeatherSymbol3 === 92);
  if (fog) found.push({ at: fog.at, what: `fog about ${say(fog.at)}` });
  const hot = soon.find((h) => Math.round(h.Temperature!) > HOT);
  if (hot) found.push({ at: hot.at, what: `hot, over ${HOT} °C from about ${say(hot.at)}` });
  const all = found.sort((a, b) => a.at - b.at).map(({ what }) => what);
  if (icy.length) all.unshift(`FREEZING RAIN from about ${say(icy[0]!.at - HOUR)}`);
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
  if (!some.length) throw new Tell(`FMI's forecast has no hours for that day. It goes on to ${sayTime(hours.at(-1)!.at, dateOf(now))}.`);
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

// How sure it is

/** Of a whole day. Undefined when some of its hours aren't there */
function numbersOf(hours: Few[], day: Day): { low: number; high: number; rain: number } | undefined {
  const [warm, rain] = [hours.filter(({ at }) => dateOf(at) === day).flatMap((h) => h.Temperature ?? []), hours.filter((h) => rainDay(h) === day).flatMap((h) => h.Precipitation1h ?? [])];
  const n = hoursIn(day);
  return warm.length === n && rain.length === n ? { low: Math.min(...warm), high: Math.max(...warm), rain: rain.reduce((a, b) => a + b, 0) } : undefined;
}
export function saySure(forecast: Forecast, models: Read["models"], now: number): Line {
  const days = Array.from({ length: DAYS - 1 }, (_, i) => addDays(dateOf(now), i + 1));
  const told: string[] = [];
  const unread: string[] = [];
  const agreeing: string[] = [];
  for (const which of Object.keys(MODEL_NAMES) as Model[]) {
    const read = models[which];
    const { name } = MODEL_NAMES[which];
    if (!isRead(read)) {
      unread.push(`${name} couldn't be read`);
      continue;
    }
    const both = days.flatMap((day) => {
      const [own, other] = [numbersOf(forecast.hours, day), numbersOf(read.value, day)];
      return own && other ? [{ day, own, other }] : [];
    });
    const last = both.at(-1);
    if (!last) {
      unread.push(`${name} has none of these days`);
      continue;
    }
    const isWarmApart = ({ own, other }: (typeof both)[number]): boolean => Math.max(Math.abs(own.low - other.low), Math.abs(own.high - other.high)) >= APART.degrees;
    const isRainApart = ({ own, other }: (typeof both)[number]): boolean => Math.abs(own.rain - other.rain) >= APART.millimetres;
    const differing = both.filter((one) => isWarmApart(one) || isRainApart(one));
    if (!differing.length) agreeing.push(`${name} up to ${sayShort(last.day)}`);
    else told.push(`${name} has ${differing.slice(0, 3).map((one) => `${[isWarmApart(one) && degrees(one.other.low, one.other.high), isRainApart(one) && (one.other.rain >= WET ? millimetres(one.other.rain) : "no rain")].filter(Boolean).join(" and ")} on ${sayShort(one.day)}`).join(", ")}${differing.length > 3 ? `, and differs on ${differing.length - 3} more days` : ""}`);
  }
  return [
    told.length > 0 && `NOT SURE: ${told.join("; ")}. The days above are by FMI's meteorologists.`,
    agreeing.length > 0 && `${told.length ? "It agrees with" : "Quite sure: it agrees with"} ${and(agreeing)}, within ${APART.degrees} degrees and ${APART.millimetres} mm a day.`,
    unread.length > 0 && `Not compared: ${unread.join("; ")}.`,
  ].filter(Boolean).join(" ");
}

// Measured

const NAMES: [Measure, string][] = [["wg_10min", "wind"], ["r_1h", "rain"], ["snow_aws", "snow"]];
/** What was measured a while ago, and where. What the nearest station doesn't measure comes from another one by name, or is said to be missing */
export function sayMeasured(read: Tried<Current[]>, where: Point, now: number): Line {
  if (!isRead(read)) return `Measured now: not known. ${read.why}`;
  const today = dateOf(now);
  const near = (what: Measure) => {
    // An hour's rain is measured at the full hour only
    const all = read.value.filter((s) => s.newest[what] && s.newest[what].at > now - (what === "r_1h" ? 2 * HOUR : FRESH));
    const found = nearest(all, where);
    return found && found.km <= FAR_KM ? { ...found, ...found.one.newest[what]! } : undefined;
  };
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
    else add(found, `${round(Math.max(0, found.value))} cm of snow`);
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
    ...(hours.length ? (day ? sayHours(hours, day, now) : [`${where.name[0]!.toUpperCase()}${where.name.slice(1)}, FMI's forecast${isRead(forecast) && forecast.old ? "" : ", read at most an hour ago"}:`, changes(hours, now), ...sayDays(hours, now), saySure(known!, models, now)]) : []),
    isStale && `NOT THE NEWEST forecast: FMI made this one more than ${STALE / HOUR} hours ago.`,
    !day && sayMeasured(current, where, now),
    !day && sayUsual(where, now, isWhole(tomorrow) ? mean(tomorrow.hours.flatMap((h) => h.Temperature ?? [])) : undefined),
    !day && hours.length > 0 && "By the hour: ask for one day.",
    `Source: Finnish Meteorological Institute, CC BY 4.0${day || !Object.values(models).some(isRead) ? "" : "; models MEPS and ECMWF through it"}.`,
  );
}
