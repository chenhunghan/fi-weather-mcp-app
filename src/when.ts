/** Days and times in Finland. A day is a text such as "2026-12-26", so that it can't turn into another one somewhere else. */

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const FORMAT = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Helsinki", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

export type Day = string;
export interface Days {
  from: Day;
  to: Day;
}

const partsOf = (at: number): Record<string, string> => Object.fromEntries(FORMAT.formatToParts(at).map(({ type, value }) => [type, value]));

/** Of whole hours, whose day is the same all through. An answer asks for thousands of them, and without this they'd take most of its time */
const dates = new Map<number, Day>();
export function dateOf(at: number): Day {
  const hour = Math.floor(at / HOUR);
  const known = dates.get(hour);
  if (known) return known;
  const p = partsOf(at);
  const day = `${p["year"]}-${p["month"]}-${p["day"]}`;
  // A month's hours are more than an answer needs
  if (dates.size > 800) dates.clear();
  dates.set(hour, day);
  return day;
}
/** "15:04" */
export function clock(at: number): string {
  const p = partsOf(at);
  return `${p["hour"]}:${p["minute"]}`;
}

/** Days are counted without a place: every one of them has 24 hours here */
const utc = (day: Day): number => Date.parse(`${day}T00:00:00Z`);
const dayAt = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);
export const isDay = (text: string): boolean => !Number.isNaN(utc(text)) && dayAt(utc(text)) === text;
export const addDays = (day: Day, n: number): Day => dayAt(utc(day) + n * DAY);
export const daysBetween = (from: Day, to: Day): number => Math.round((utc(to) - utc(from)) / DAY);
export const eachDay = ({ from, to }: Days): Day[] => Array.from({ length: Math.max(0, daysBetween(from, to) + 1) }, (_, i) => addDays(from, i));

const split = (day: Day) => ({ name: WEEKDAYS[(new Date(utc(day)).getUTCDay() + 6) % 7]!, n: Number(day.slice(8)), month: MONTHS[Number(day.slice(5, 7)) - 1]!, year: day.slice(0, 4) });
export const weekday = (day: Day): string => split(day).name.slice(0, 3);
/** "14 May", with its year when that isn't this one */
export function sayDay(day: Day, today: Day): string {
  const { n, month, year } = split(day);
  return `${n} ${month}${year === today.slice(0, 4) ? "" : ` ${year}`}`;
}
/** "Tue 29 Dec" */
export const sayShort = (day: Day): string => `${weekday(day)} ${split(day).n} ${split(day).month.slice(0, 3)}`;
/** "15:00", and of another day "Tue 29 Dec 15:00" */
export const sayTime = (at: number, today: Day): string => `${dateOf(at) === today ? "" : `${sayShort(dateOf(at))} `}${clock(at)}`;
/** "15–17 May", or "30 April – 2 May" */
export function sayDays({ from, to }: Days, today: Day): string {
  if (from === to) return sayDay(from, today);
  return from.slice(0, 7) === to.slice(0, 7) ? `${split(from).n}–${sayDay(to, today)}` : `${sayDay(from, today)} – ${sayDay(to, today)}`;
}
/** "tomorrow" and "Tuesday" as days. Undefined when it's neither, nor a day's date */
export function dayIn(text: string, today: Day): Day | undefined {
  const word = text.trim().toLowerCase();
  if (word === "today" || word === "tonight") return today;
  if (word === "tomorrow") return addDays(today, 1);
  // Also as it's said here: "Tue 29 Dec"
  const [name = ""] = word.split(" ");
  const found = name.length < 3 ? undefined : eachDay({ from: today, to: addDays(today, 6) }).find((day) => split(day).name.toLowerCase().startsWith(name));
  if (found) {
    return word.includes(" ") && sayShort(found).toLowerCase() !== word ? undefined : found;
  }
  return isDay(word) ? word : undefined;
}

/** How many hours this day has in Finland: 23 and 25 when the clocks change */
export function hoursIn(day: Day): number {
  const around = Array.from({ length: 30 }, (_, i) => utc(day) + (i - 4) * HOUR);
  return around.filter((at) => dateOf(at) === day).length;
}
