/** Is this usual? The last days and the next ones against the usual month of 1991–2020. */
import type { Forecast } from "../data/forecast.ts";
import type { DayMeasure, Past } from "../data/stations.ts";
import { nearest, type Where } from "../places.ts";
import { degrees, exact, isKnown, isRead, type Line, mean, millimetres, round, type Tried, whole } from "../say.ts";
import { Tell } from "../tell.ts";
import { USUAL, type UsualRow } from "../usual.ts";
import { addDays, dateOf, type Day, daysBetween, eachDay, hoursIn, sayDay, sayDays } from "../when.ts";

const FAR_KM = 100;
/** Older days say nothing about now */
const FRESH_DAYS = 3;
const WEEK = 7;
const MONTH = 30;

const STATIONS = USUAL.map(([id, name, latitude, longitude, mean, highest, lowest, rain, snow]) => ({ id, name, latitude, longitude, mean, highest, lowest, rain, snow }));
type Column = "mean" | "highest" | "lowest" | "rain" | "snow";
type Year = NonNullable<UsualRow[4]>;
const near = (where: Where, column: Column) => {
  const found = nearest(STATIONS.filter((s) => s[column]), where);
  return found && found.km <= FAR_KM ? found : undefined;
};
const daysIn = (day: Day): number => new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate();
/** Of one day: a month's number is that of its middle, and between two middles it changes evenly */
export function onDay(year: Year, day: Day): number {
  const month = Number(day.slice(5, 7)) - 1;
  const off = (Number(day.slice(8)) - 0.5) / daysIn(day) - 0.5;
  const other = year[(month + (off < 0 ? 11 : 1)) % 12]!;
  return year[month]! + (other - year[month]!) * Math.abs(off);
}
const usualMean = (year: Year, days: Day[]): number => mean(days.map((day) => onDay(year, day)));
const usualRain = (year: Year, days: Day[]): number => days.reduce((n, day) => n + year[Number(day.slice(5, 7)) - 1]! / daysIn(day), 0);

const PARTS = ["early", "mid-", "late"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "late December" */
const sayPart = (day: Day): string => {
  const part = PARTS[Math.min(2, Math.floor((Number(day.slice(8)) - 1) / 10))]!;
  return `${part}${part === "mid-" ? "" : " "}${MONTHS[Number(day.slice(5, 7)) - 1]}`;
};
function compared(difference: number): string {
  const n = Math.round(Math.abs(difference));
  return Math.abs(difference) < 1 ? "about usual" : `${n} degree${n === 1 ? "" : "s"} ${difference > 0 ? "warmer" : "colder"} than usual`;
}

/** One line for the forecast. `tomorrow` is its mean, when all of its hours are known */
export function sayUsual(where: Where, now: number, tomorrow: number | undefined): Line {
  const found = nearest(STATIONS.filter((s) => s.mean && s.highest && s.lowest), where);
  if (!found || found.km > FAR_KM) return undefined;
  const { one, km } = found;
  const day = addDays(dateOf(now), 1);
  return `Usual in ${sayPart(day)}: ${degrees(onDay(one.lowest!, day), onDay(one.highest!, day))} (${one.name}, ${km} km, 1991–2020).${tomorrow === undefined ? "" : ` Tomorrow is ${compared(tomorrow - onDay(one.mean!, day))}.`}`;
}

/** A station whose usual numbers are known is asked first, up to so far away: against another one's, a lake or a hill would look like the weather */
const SAME_KM = 50;
const COLUMN: Record<DayMeasure, Column> = { tday: "mean", tmin: "lowest", tmax: "highest", rrday: "rain", snow: "snow" };
/** The nearest station that has told this lately, and whose numbers are the usual ones for it */
function measuredNear(all: Past[], where: Where, what: DayMeasure, today: Day) {
  const from = addDays(today, -FRESH_DAYS);
  const fresh = all.filter((s) => s.days[what].slice(Math.max(0, daysBetween(s.from, from))).some((n) => n !== null));
  const usualOf = ({ id }: { id: string }) => STATIONS.find((s) => s.id === id && s[COLUMN[what]]);
  const same = nearest(fresh.filter(usualOf), where);
  const found = same && same.km <= SAME_KM ? same : nearest(fresh, where);
  if (!found || found.km > FAR_KM) return undefined;
  const own = usualOf(found.one);
  const usual = own ? { one: own, km: found.km } : near(where, COLUMN[what]);
  const { one, km } = found;
  const values = one.days[what].map((value, i) => ({ day: addDays(one.from, i), value })).filter(({ day }) => day <= today);
  return { one, km, usual, values, last: values.findLast(({ value }) => value !== null)!.day };
}
type Measured = NonNullable<ReturnType<typeof measuredNear>>;
function lastDays({ values, last }: Measured, n: number): { days: Day[]; numbers: number[]; from: Day } {
  const from = addDays(last, 1 - n);
  const known = values.filter((v): v is { day: Day; value: number } => v.value !== null && v.day >= from && v.day <= last);
  return { days: known.map(({ day }) => day), numbers: known.map(({ value }) => value), from };
}
/** With fewer than 5 of 7 days, a mean says little about the week, and as few of a month's little about that */
const isEnough = (known: number, n: number): boolean => known * 7 >= n * 5;
const sayKnown = (known: number, n: number): string => (known < n ? ` (${n - known} of these ${n} days not known)` : "");
const sayStation = ({ one, km }: { one: { name: string }; km: number }): string => `${one.name}, ${km} km`;

function sayWarmth(found: Measured | undefined, today: Day): Line[] {
  if (!found) return [`The last days' temperatures: not known. No station within ${FAR_KM} km has told them.`];
  const say = (n: number): string => {
    const { days, numbers, from } = lastDays(found, n);
    if (!isEnough(days.length, n)) return `${sayDays({ from, to: found.last }, today)}: only ${days.length} of these ${n} days known, too few to compare: ${n === WEEK ? days.map((day, i) => `${sayDay(day, today)} ${exact(numbers[i]!)} °C`).join(", ") : `their mean is ${exact(mean(numbers))} °C`}`;
    const was = mean(numbers);
    const base = found.usual && usualMean(found.usual.one.mean!, days);
    return `${sayDays({ from, to: found.last }, today)}: mean ${exact(was)} °C${sayKnown(days.length, n)}${base === undefined ? "" : `, usually ${exact(base)}: ${compared(was - base)}`}`;
  };
  const [low, high] = (["tmin", "tmax"] as const).map((what) => {
    const all = found.one.days[what].flatMap((value, i) => (value === null || addDays(found.one.from, i) > today ? [] : [{ value, day: addDays(found.one.from, i) }]));
    const [first] = all.sort((a, b) => (what === "tmin" ? a.value - b.value : b.value - a.value));
    return first && { ...first, known: Math.min(all.length, MONTH) };
  });
  return [
    `Measured (${sayStation(found)}). ${say(WEEK)}. ${say(MONTH)}.`,
    low && high && `In those ${MONTH} days${sayKnown(Math.min(low.known, high.known), MONTH)}: lowest ${exact(low.value)} °C on ${sayDay(low.day, today)}, highest ${exact(high.value)} on ${sayDay(high.day, today)}.`,
  ];
}

function sayRain(past: Past[], where: Where, today: Day): Line {
  const found = measuredNear(past, where, "rrday", today);
  if (!found) return `Rain and snowfall of the last days: not known. No station within ${FAR_KM} km has told them.`;
  const { days, numbers, from } = lastDays(found, MONTH);
  // -1 is "none at all"
  const sum = numbers.reduce((n, value) => n + Math.max(0, value), 0);
  const usual = isEnough(days.length, MONTH) ? found.usual : undefined;
  return `Rain and melted snow, ${sayDays({ from, to: found.last }, today)}: ${millimetres(sum)}${sayKnown(days.length, MONTH)}${usual ? `, usually ${round(usualRain(usual.one.rain!, days))}${days.length < MONTH ? " on the others" : ""}` : ""} (${sayStation(found)}${usual && usual.one.id !== found.one.id ? `; usual at ${sayStation(usual)}` : ""}).`;
}

/** Snow on the ground. In FMI's days -1 is none, and 0 is under 1 cm, or only patches. Without measurements, why not is said elsewhere */
export function saySnow(past: Past[] | undefined, where: Where, today: Day): Line {
  const found = past && measuredNear(past, where, "snow", today);
  const usual = found ? found.usual : near(where, "snow");
  const base = usual && onDay(usual.one.snow!.map((n) => Math.max(0, n)) as Year, today);
  const usually = base === undefined ? "" : ` Usual in ${sayPart(today)}: ${base < 0.5 ? "none" : `about ${round(base)} cm`}${usual!.one.id === found?.one.id ? "" : ` (${sayStation(usual!)})`}.`;
  if (!found) return `Snow on the ground: not known.${past ? ` No station within ${FAR_KM} km has told it.` : ""}${usually}`;
  const { values, last } = found;
  const now = values.find(({ day }) => day === last)!.value!;
  const state = (n: number): string => (n > 0 ? "snow" : n < 0 ? "none" : "patches");
  // Back to the last day that was different
  let since = last;
  let [isStart, isGap] = [true, false];
  for (const { day, value } of values.filter((v) => v.day < last).reverse()) {
    if (value === null) isGap = true;
    else if (state(value) === state(now)) [since, isGap] = [day, false];
    else {
      isStart = false;
      break;
    }
  }
  const how = isStart ? `for at least ${daysBetween(since, today)} days` : `since ${sayDay(since, today)}${isGap ? " or a little earlier" : ""}`;
  const what = now > 0 ? `${round(now)} cm of snow on ${sayDay(last, today)}, and snow on the ground ${how}` : now < 0 ? `No snow on the ground on ${sayDay(last, today)}, and none ${how}` : `Under 1 cm of snow or only patches on ${sayDay(last, today)}, ${how}`;
  return `${what} (${sayStation(found)}).${usually}`;
}

export function usualTool(where: Where, past: Tried<Past[]>, forecast: Tried<Forecast>, now: number): string {
  const today = dateOf(now);
  const last = isRead(past) ? measuredNear(past.value, where, "tday", today) : undefined;
  const usual = last?.usual ?? near(where, "mean");
  if (!isRead(past) && !isRead(forecast)) throw new Tell([past.why, forecast.why].join(" "));
  const days = isRead(forecast)
    ? eachDay({ from: addDays(today, 1), to: addDays(today, WEEK) }).map((day) => ({ day, warm: forecast.value.hours.filter(({ at }) => dateOf(at) === day).flatMap((h) => h.Temperature ?? []) })).filter(({ day, warm }) => warm.length === hoursIn(day))
    : [];
  const ahead = days.length ? mean(days.map(({ warm }) => mean(warm))) : undefined;
  const base = usual && days.length ? usualMean(usual.one.mean!, days.map(({ day }) => day)) : undefined;
  const span = days.length ? sayDays({ from: days[0]!.day, to: days.at(-1)!.day }, today) : "";
  const week = last && usual ? lastDays(last, WEEK) : undefined;
  const verdict = week && isEnough(week.days.length, WEEK) ? mean(week.numbers) - usualMean(usual!.one.mean!, week.days) : undefined;
  const verdicts = [verdict !== undefined && `the last week was ${compared(verdict)}`, isKnown(ahead) && base !== undefined && `the coming days look ${compared(ahead - base)}`].filter(Boolean).join(", and ");
  return whole(
    verdicts ? `${where.name[0]!.toUpperCase()}${where.name.slice(1)}: ${verdicts}.` : `${where.name[0]!.toUpperCase()}${where.name.slice(1)}: what's here can't be compared with what's usual.`,
    ...(isRead(past) ? [...sayWarmth(last, today), sayRain(past.value, where, today), saySnow(past.value, where, today), past.old && `NOT THE NEWEST measurements. ${past.old}`] : [`The last days: not known. ${past.why}`, saySnow(undefined, where, today)]),
    ahead !== undefined ? `Forecast by FMI's meteorologists, ${span}: mean ${round(ahead)} °C${base === undefined ? "" : `, usually ${round(base)}`}.${isRead(forecast) && forecast.old ? ` It was read earlier, at most 12 hours ago. ${forecast.old}` : ""}` : `The coming days: not known. ${isRead(forecast) ? "The forecast has no whole day." : forecast.why}`,
    usual ? `Usual temperatures are the means of 1991–2020 at ${sayStation(usual)}. One warm or cold month says nothing about the climate.` : `No station within ${FAR_KM} km has usual temperatures.`,
    "Source: Finnish Meteorological Institute, CC BY 4.0.",
  );
}
