/** Forecasts for one place: the one that FMI's meteorologists edit, which is told, and two models that it is compared with. What was seen: docs/sources.md. */
import { plain, type Point, rounded } from "../places.ts";
import { Tell } from "../tell.ts";
import { between, readRows, readSpot, type Spot, type Values } from "./coverage.ts";
import { type Gate, type Host, HOSTS, HOUR, type Read, utf8, Without } from "./gate.ts";

const FMI = "https://opendata.fmi.fi/wfs";
const EDITED = "fmi::forecast::edited::weather::scandinavia::point::multipointcoverage";
/** The edited one had 9 days and some hours, and so did ECMWF's */
const DAYS = 10;
const DAY = 24 * HOUR;

const FIELDS = ["Temperature", "Precipitation1h", "PoP", "WindSpeedMS", "HourlyMaximumGust", "WindDirection", "WeatherSymbol3", "PrecipitationForm", "ProbabilityThunderstorm"] as const;
export type Field = (typeof FIELDS)[number];
export type Hour = { at: number } & Values<Field>;
export interface Forecast {
  spot: Spot;
  /** When FMI made it */
  made: number;
  hours: Hour[];
}
const MODELS = {
  meps: { query: "fmi::forecast::meps::surface::point::multipointcoverage", name: "FMI's model MEPS" },
  ecmwf: { query: "ecmwf::forecast::surface::point::multipointcoverage", name: "the European ECMWF" },
} as const;
export type Model = keyof typeof MODELS;
export const MODEL_NAMES = MODELS;
const FEW = ["Temperature", "Precipitation1h"] as const;
export type Few = { at: number } & Values<(typeof FEW)[number]>;
export interface ModelRun {
  /** When FMI had it */
  made: number;
  hours: Few[];
}

/** "2026-12-27T17:00:00Z": the hour that has begun */
const hourOf = (at: number): string => new Date(Math.floor(at / HOUR) * HOUR).toISOString().replace(".000", "");
const urlOf = (query: string, where: Record<string, string>, fields: readonly string[], from: number, to: number): string =>
  `${FMI}?${new URLSearchParams({ service: "WFS", version: "2.0.0", request: "getFeature", storedquery_id: query, ...where, parameters: fields.join(","), timestep: "60", starttime: hourOf(from), endtime: hourOf(to) })}`;
const at = ({ latitude, longitude }: Point): Record<string, string> => ({ latlon: `${latitude},${longitude}` });

/** Hours after the forecast's end come too, without a temperature */
function hoursIn<K extends string>(xml: string, fields: readonly (K | "Temperature")[]): ({ at: number } & Values<K | "Temperature">)[] {
  const some = readRows(xml, fields).filter(({ values }) => values.Temperature !== null);
  if (!some.length) throw new Without();
  return some.map(({ at, values }) => ({ at, ...values }));
}
function madeAt(xml: string): number {
  const made = Date.parse(between(between(xml, "<om:resultTime>", "</om:resultTime>") ?? "", "<gml:timePosition>", "</gml:timePosition>")?.trim() ?? "");
  if (Number.isNaN(made)) throw new Error("another form");
  return made;
}
export const readForecast = (xml: string): Forecast => ({ spot: readSpot(xml), made: madeAt(xml), hours: hoursIn(xml, FIELDS) });
export const readModel = (xml: string): ModelRun => ({ made: madeAt(xml), hours: hoursIn(xml, FEW) });

/** FMI answered, and has no such place in the area of its forecast */
export class NoPlace extends Tell {}
/** What FMI writes when it knows no place of a name */
const UNKNOWN = "No locations found for the place";

export class Forecasts {
  private gate: Gate;
  constructor(gate: Gate) {
    this.gate = gate;
  }

  /** Where a name is that isn't a municipality's. Of several with the same name FMI gives one, usually the largest */
  async spot(name: string): Promise<Spot> {
    const { gate } = this;
    const now = gate.now();
    const found = await gate.read(HOSTS.forecast, gate.named("spot", plain(name)), 12 * HOUR, async () => {
      const spot = await gate.ask(HOSTS.forecast, urlOf(EDITED, { place: name }, ["Temperature"], now, now + HOUR), (body, status) => {
        const xml = utf8(body);
        if (status === 200) return readSpot(xml);
        // It knows places of the whole world, and has no forecast for most
        if (xml.includes(UNKNOWN) || xml.includes("No data available for")) return undefined;
        throw new Error("another form");
      }, { no: 400 });
      // Not kept: it's only what somebody has typed
      if (!spot) throw new NoPlace(`FMI knows no place in Finland with that name. Give it without an ending ("Nuorgam", not "Nuorgamissa"), or try the municipality, a village near it, or coordinates.`);
      return spot;
    });
    return found.value;
  }

  private read<T>(host: Host, what: string, query: string, where: Point, fields: readonly string[], hours: number, understand: (xml: string) => T): Promise<Read<T>> {
    const { gate } = this;
    // Never finer than this, neither sent nor kept
    const point = rounded(where);
    return gate.read(host, gate.named(what, `${point.latitude} ${point.longitude}`), hours * HOUR, () => {
      const now = gate.now();
      // FMI's answers may be kept for six hours on the way, by their own headers. With the hour in it, the address is another one each hour
      return gate.ask(host, urlOf(query, at(point), fields, now, now + DAYS * DAY), (body) => understand(utf8(body)), { of: `${what} ${point.latitude} ${point.longitude}` });
    });
  }

  edited = (where: Point): Promise<Read<Forecast>> => this.read(HOSTS.forecast, "edited", EDITED, where, FIELDS, 1, readForecast);
  model = (which: Model, where: Point): Promise<Read<ModelRun>> => this.read(HOSTS.models, which, MODELS[which].query, where, FEW, 6, readModel);
}
