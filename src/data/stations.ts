/** What FMI's stations have measured. One answer has all of the country, so nobody's place is asked about. What was seen: docs/sources.md. */
import { addDays, dateOf, type Day } from "../when.ts";
import { placeOf, readRows, readStations, type Station } from "./coverage.ts";
import { type Gate, HOSTS, HOUR, type Read, utf8, Without } from "./gate.ts";

const MINUTE = 60_000;
const DAY = 24 * HOUR;
/** Finland with its seas, as west, south, east, north */
const FINLAND = "19,59,32,71";

const NOW = ["t2m", "ws_10min", "wg_10min", "wd_10min", "r_1h", "snow_aws"] as const;
export type Measure = (typeof NOW)[number];
/** The newest of each that the station has measured in the last hour or so, and when */
export interface Current extends Station {
  newest: Partial<Record<Measure, { value: number; at: number }>>;
}

const DAILY = ["tday", "tmin", "tmax", "rrday", "snow"] as const;
export type DayMeasure = (typeof DAILY)[number];
/** Each day from the first on, also those without a measurement. By columns, since this is read again for each question */
export interface Past extends Station {
  from: Day;
  days: Record<DayMeasure, (number | null)[]>;
}
/** So many whole days are asked for, and today */
export const BACK = 30;

export function readCurrent(xml: string): Current[] {
  const stations = new Map([...readStations(xml)].map(([place, station]): [string, Current] => [place, { ...station, newest: {} }]));
  for (const { latitude, longitude, at, values } of readRows(xml, NOW)) {
    const station = stations.get(placeOf({ latitude, longitude }));
    if (!station) throw new Error("another form");
    for (const name of NOW) {
      const value = values[name];
      if (value !== null && at >= (station.newest[name]?.at ?? 0)) station.newest[name] = { value, at };
    }
  }
  const measuring = [...stations.values()].filter(({ newest }) => Object.keys(newest).length);
  if (!measuring.length) throw new Without();
  return measuring;
}

export function readPast(xml: string): Past[] {
  const rows = readRows(xml, DAILY);
  const stations = readStations(xml);
  // A day's row has midnight in UTC, whose date is the day's
  const [first, last] = rows.reduce(([a, b], { at }) => [Math.min(a, at), Math.max(b, at)], [Infinity, 0]);
  const from: Day = new Date(first).toISOString().slice(0, 10);
  const n = Math.round((last - first) / DAY) + 1;
  const past = new Map([...stations].map(([place, station]): [string, Past] => [place, { ...station, from, days: Object.fromEntries(DAILY.map((name) => [name, Array<null>(n).fill(null)])) as Past["days"] }]));
  for (const { latitude, longitude, at, values } of rows) {
    const station = past.get(placeOf({ latitude, longitude }));
    if (!station) throw new Error("another form");
    for (const name of DAILY) station.days[name][Math.round((at - first) / DAY)] = values[name];
  }
  const measuring = [...past.values()].filter(({ days }) => DAILY.some((name) => days[name].some((value) => value !== null)));
  if (!measuring.length) throw new Without();
  return measuring;
}

export class Stations {
  private gate: Gate;
  constructor(gate: Gate) {
    this.gate = gate;
  }

  private read<T>(what: string, query: string, ms: number, more: () => Record<string, string>, understand: (xml: string) => T): Promise<Read<T>> {
    const url = () => `https://opendata.fmi.fi/wfs?${new URLSearchParams({ service: "WFS", version: "2.0.0", request: "getFeature", storedquery_id: `fmi::observations::weather::${query}`, bbox: FINLAND, ...more() })}`;
    return this.gate.read(HOSTS.stations, what, ms, () => this.gate.ask(HOSTS.stations, url(), (body) => understand(utf8(body)), { of: what }));
  }

  /** They measure every ten minutes, and the hour's rain only at the full hour. So from the full hour before the last */
  now = (): Promise<Read<Current[]>> =>
    this.read("now", "multipointcoverage", 10 * MINUTE, () => {
      const now = this.gate.now();
      const iso = (at: number, step: number) => new Date(Math.floor(at / step) * step).toISOString().replace(".000", "");
      // Its end makes each ten minutes' address another one: by their headers, FMI's answers may be kept on the way
      return { parameters: NOW.join(","), timestep: "10", starttime: iso(now - 10 * MINUTE, HOUR), endtime: iso(now, 10 * MINUTE) };
    }, readCurrent);

  /** The last days, one row for each. Yesterday's comes in the course of today */
  past = (): Promise<Read<Past[]>> =>
    this.read("past", "daily::multipointcoverage", 3 * HOUR, () => {
      const today = dateOf(this.gate.now());
      return { parameters: DAILY.join(","), starttime: `${addDays(today, -BACK)}T00:00:00Z`, endtime: `${today}T00:00:00Z` };
    }, readPast);
}
