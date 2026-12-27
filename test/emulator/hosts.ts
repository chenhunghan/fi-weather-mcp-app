/** Everything this server asks, imitated: each request is led here under the name it asked for. All words and numbers are invented, in the forms that were seen in December 2026. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import type { Field } from "../../src/data/forecast.ts";
import type { DayMeasure, Measure } from "../../src/data/stations.ts";
import { MUNICIPALITIES } from "../../src/municipalities.ts";
import { nearest, type Point } from "../../src/places.ts";
import { dateOf, type Day } from "../../src/when.ts";

export const OPEN_DATA = "opendata.fmi.fi";
export const ALERTS = "alerts.fmi.fi";
const HOUR = 3_600_000;

type Some<K extends string> = Partial<Record<K, number>>;
export interface FakeStation extends Point {
  id: string;
  name: string;
  /** At each ten minutes. What it doesn't say is NaN */
  now: (at: number) => Some<Measure>;
  /** Of each day */
  day: (day: Day) => Some<DayMeasure>;
}
export interface FakeWarning {
  color: string;
  from: string;
  to: string;
  /** Finnish, Swedish, English */
  headlines: [string, string, string];
  texts: [string, string, string];
  impacts?: [string, string, string];
  isAtSea?: boolean;
  areas: { names: [string, string, string]; code?: string; polygon?: string }[];
  type?: string;
  status?: string;
}
export interface Heard {
  method: string;
  host: string;
  path: string;
  headers: IncomingMessage["headers"];
}
export interface Instead {
  status?: number;
  headers?: Record<string, string>;
  body?: string | Uint8Array;
}

/** What was asked for, in a word or two */
export function nameOf({ host, path }: Pick<Heard, "host" | "path">): string {
  const url = new URL(path, `https://${host}`);
  if (host === ALERTS) return url.pathname.endsWith(".rss") ? "warnings short" : "warnings long";
  const [q, query] = [url.searchParams, url.searchParams.get("storedquery_id") ?? ""];
  const where = q.get("place") ?? q.get("latlon") ?? "";
  if (query.startsWith("fmi::forecast::edited")) return `${q.has("place") ? "place" : "edited"} ${where}`;
  if (query.startsWith("fmi::forecast::meps")) return `meps ${where}`;
  if (query.startsWith("ecmwf")) return `ecmwf ${where}`;
  return query.includes("::daily::") ? "past" : "now";
}

const NAMES = [["fi-FI", "Liikennesää", "Ilmatieteen laitos"], ["sv-FI", "Trafikväder", "Meteorologiska institutet"], ["en-GB", "Traffic weather", "Finnish Meteorological Institute"]] as const;
const escaped = (text: string): string => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
/** A square around a place, as FMI writes an outline: closed */
export const around = ({ latitude, longitude }: Point, by = 0.3): string => [[-1, -1], [-1, 1], [1, 1], [1, -1], [-1, -1]].map(([a, b]) => `${latitude + a! * by},${longitude + b! * by}`).join(" ");
const PIRKANMAA = around({ latitude: 61.6, longitude: 23.7 }, 0.6);
export const warning = (more: Partial<FakeWarning> = {}): FakeWarning => ({
  color: "yellow",
  from: "2027-01-12T06:00:00+02:00",
  to: "2027-01-12T18:00:00+02:00",
  headlines: ["Keltainen liikennesää: Pirkanmaa, ti 6.00 - 18.00", "Gult trafikväder: Birkaland, ti 6.00 - 18.00", "Yellow traffic weather warning: Pirkanmaa, Tue 6.00 - 18.00"],
  texts: ["Liikennesää: Ajokeli on keksityn huono.", "Trafikväder: Väglaget är påhittat dåligt.", "Traffic weather warning: Road conditions are poor by invention."],
  impacts: ["Matka kestää kauemmin.", "Resan tar längre tid.", "Journeys take longer."],
  areas: [{ names: ["Pirkanmaa", "Birkaland", "Pirkanmaa"], code: "FI-11", polygon: PIRKANMAA }],
  ...more,
});

export const TAMPERE: Point = { latitude: 61.5, longitude: 23.8 };
const iso = (at: number): string => new Date(at).toISOString().replace(".000", "");

export class FakeHosts {
  /** Each request, in the order they came */
  heard: Heard[] = [];
  now: () => number;
  /** Another answer than the usual one, "hang up", or nothing */
  instead: (heard: Heard) => Instead | "hang up" | undefined | Promise<Instead | "hang up" | undefined> = () => undefined;

  warnings: FakeWarning[] = [];
  /** Another number for each update: FMI makes all warnings anew */
  update = 1;
  /** The forecasts' hours. `edited` ends after `days` days and is NaN from there on */
  edited: (at: number) => Some<Field> = () => ({ Temperature: -4, Precipitation1h: 0, PoP: 10, WindSpeedMS: 3, HourlyMaximumGust: 6, WindDirection: 225, WeatherSymbol3: 3, PrecipitationForm: 3, ProbabilityThunderstorm: 0 });
  meps: (at: number) => Some<Field> = (at) => this.edited(at);
  ecmwf: (at: number) => Some<Field> = (at) => this.edited(at);
  ends = { edited: 9.5, meps: 2.5, ecmwf: 10 };
  /** Names that FMI knows beside the municipalities */
  names: Record<string, Point & { name: string; region: string; country: string }> = {
    nuorgam: { latitude: 70.08, longitude: 27.9, name: "Nuorgam", region: "Utsjoki", country: "Finland" },
    koskela: { latitude: 60.22, longitude: 24.96, name: "Koskela", region: "Helsinki", country: "Finland" },
    "koskela, oulu": { latitude: 65.03, longitude: 25.45, name: "Koskela", region: "Oulu", country: "Finland" },
    tallinn: { latitude: 59.44, longitude: 24.75, name: "Tallinn", region: "", country: "Estonia" },
  };
  /** Which place FMI names for a point */
  spot = (point: Point): { name: string; region: string; country: string } => {
    const { one } = nearest(MUNICIPALITIES.map((m) => ({ name: m[1], latitude: m[3], longitude: m[4] })), point)!;
    return { name: `${one.name} village`, region: one.name, country: "Finland" };
  };
  stations: FakeStation[] = [
    { id: "101124", name: "Tampere Härmälä", latitude: 61.46561, longitude: 23.74678, now: () => ({ t2m: -5.2, ws_10min: 3, wg_10min: 5.4, wd_10min: 225, r_1h: 0, snow_aws: 21 }), day: () => ({ tday: -5, tmin: -9.5, tmax: -2.1, rrday: 1, snow: 20 }) },
    { id: "101786", name: "Oulu Oulunsalo Pellonpää", latitude: 64.93698, longitude: 25.37165, now: () => ({ t2m: -11, wg_10min: 4, ws_10min: 2, wd_10min: 0 }), day: () => ({ tday: -10, tmin: -15, tmax: -6 }) },
  ];

  private server?: Server;
  url = "";
  constructor(now: () => number = Date.now) {
    this.now = now;
  }
  /** What was asked for, in a word or two each */
  get asked(): string[] {
    return this.heard.map(nameOf);
  }

  async start(): Promise<this> {
    this.server = createServer(this.handle).listen(0, "127.0.0.1");
    await new Promise((done) => this.server!.once("listening", done));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }
  stop(): void {
    this.server?.close();
    this.server?.closeAllConnections();
  }

  handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const heard: Heard = { method: String(req.method), host: String(req.headers["x-meant-for"] ?? req.headers.host), path: String(req.url), headers: req.headers };
    this.heard.push(heard);
    const other = await this.instead(heard);
    if (other === "hang up") return void req.socket.destroy();
    const { status = 200, headers = {}, body = "" } = other ?? this.usual(heard);
    const packed = /\bgzip\b/.test(String(req.headers["accept-encoding"]));
    res.writeHead(status, { ...(packed && { "Content-Encoding": "gzip" }), ...headers }).end(packed ? gzipSync(body) : body);
  };

  usual({ method, host, path }: Heard): Instead {
    const url = new URL(path, `https://${host}`);
    const answer = method !== "GET" ? undefined : host === ALERTS ? this.feed(url.pathname) : host === OPEN_DATA && url.pathname === "/wfs" ? this.wfs(url.searchParams) : undefined;
    return answer ?? { status: 404, body: "<!DOCTYPE html><title>404</title>" };
  }

  // The warnings

  private idOf = (i: number): string => `urn:oid:2.49.0.1.246.0.0.2027.${this.update}.${i + 1}`;
  /** When FMI made the lists: at the last full hour */
  private get made(): number {
    return Math.floor(this.now() / HOUR) * HOUR;
  }
  private feed(path: string): Instead | undefined {
    if (path === "/cap/feed/rss_en-GB.rss") return { body: this.short() };
    if (path === "/cap/feed/atom_en-GB.xml") return { body: this.long() };
    return undefined;
  }
  short(): string {
    const made = new Date(this.made).toUTCString();
    const items = this.warnings.map((w, i) => `<item>
      <title>${escaped(w.headlines[2])}</title>
      <link>https://alerts.fmi.fi/cap/2027/${i}.xml</link>
      <description>${escaped(w.texts[2])}</description>
      <pubDate>${made}</pubDate>
      <guid isPermaLink="false">${this.idOf(i)}</guid>
    </item>`);
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss xmlns:dc="http://purl.org/dc/elements/1.1/" version="2.0">
  <channel>
    <title>Finnish Meteorological Institute warnings</title>
    <link>https://en.ilmatieteenlaitos.fi/warnings</link>
    <description>Finnish Meteorological Institute open data (CAP) warnings in effect for the next 0-5 days</description>
    <language>en-GB</language>
    <copyright>Copyright Finnish Meteorological Institute. Licensed under Creative Commons BY 4.0</copyright>
    <pubDate>${made}</pubDate>
    <dc:rights>Copyright Finnish Meteorological Institute. Licensed under Creative Commons BY 4.0</dc:rights>
    ${items.join("\n    ")}
  </channel>
</rss>
`;
  }
  long(): string {
    const entries = this.warnings.map((w, i) => `<entry>
    <title>${escaped(w.headlines[2])}</title>
    <id>${this.idOf(i)}</id>
    <updated>${iso(this.made)}</updated>
    <content type="text/xml">
      <alert xmlns="urn:oasis:names:tc:emergency:cap:1.2">
        <identifier>${this.idOf(i)}</identifier>
        <sender>urn:oid:2.49.0.0.246.0</sender>
        <sent>${iso(this.made)}</sent>
        <status>${w.status ?? "Actual"}</status>
        <msgType>${w.type ?? "Update"}</msgType>
        <scope>Public</scope>
        <code>profile:cap:https://alerts.fmi.fi/cap/profile/v1.1.0</code>
        <references>urn:oid:2.49.0.0.246.0,${this.idOf(i)}.0,${iso(this.made - HOUR)}</references>
${NAMES.map(([language, event, sender], l) => `        <info>
          <language>${language}</language>
          <category>Met</category>
          <event>${event}</event>
          <urgency>Future</urgency>
          <severity>Moderate</severity>
          <certainty>Possible</certainty>
          <eventCode>
            <valueName>profile:cap:https://alerts.fmi.fi/cap/profile/v1.1.0</valueName>
            <value>${w.isAtSea ? "seaWind" : "trafficWeather"}</value>
          </eventCode>
          <onset>${w.from}</onset>
          <expires>${w.to}</expires>
          <senderName>${sender}</senderName>
          <headline>${escaped(w.headlines[l]!)}</headline>
          <description>${escaped(w.texts[l]!)}</description>
          <web>https://www.ilmatieteenlaitos.fi/varoitukset</web>
          <contact>https://www.ilmatieteenlaitos.fi/yhteystiedot</contact>
          <parameter>
            <valueName>eventCause</valueName>
            <value>snow</value>
          </parameter>
          <parameter>
            <valueName>color</valueName>
            <value>${w.color}</value>
          </parameter>${w.impacts ? `
          <parameter>
            <valueName>typicalImpacts</valueName>
            <value>${escaped(w.impacts[l]!)}</value>
          </parameter>` : ""}
${w.areas.map((a) => `          <area>
            <areaDesc>${escaped(a.names[l]!)}</areaDesc>
            ${a.polygon === undefined ? "" : `<polygon>${a.polygon}</polygon>`}
            ${a.code ? `<geocode>
              <valueName>${a.code.startsWith("FI-") ? "ISO 3166-2" : a.code.startsWith("B") ? "METAREA" : "FI-kuntanumero"}</valueName>
              <value>${a.code}</value>
            </geocode>` : ""}
          </area>`).join("\n")}
        </info>`).join("\n")}
      </alert>
    </content>
    <summary type="text">${escaped(w.texts[2])}</summary>
  </entry>`);
    return `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:lang="en-GB">
  <title>Finnish Meteorological Institute warnings</title>
  <link rel="related" href="https://en.ilmatieteenlaitos.fi/warnings" hreflang="en-GB" />
  <link rel="self" href="https://alerts.fmi.fi/cap/feed/atom_en-GB.xml" />
  <author>
    <name>Finnish Meteorological Institute</name>
    <uri>https://en.ilmatieteenlaitos.fi/</uri>
    <email>cap@example.com</email>
  </author>
  <subtitle>Finnish Meteorological Institute open data (CAP) warnings in effect for the next 0-5 days</subtitle>
  <id>https://alerts.fmi.fi/cap/feed/atom_en-GB.xml</id>
  <rights>Copyright Finnish Meteorological Institute. Licensed under Creative Commons BY 4.0</rights>
  <updated>${iso(this.made)}</updated>
  <dc:rights>Copyright Finnish Meteorological Institute. Licensed under Creative Commons BY 4.0</dc:rights>
  ${entries.join("\n  ")}
</feed>
`;
  }

  // The numbers

  private wfs(q: URLSearchParams): Instead | undefined {
    if (q.get("service") !== "WFS" || q.get("version") !== "2.0.0" || q.get("request") !== "getFeature") return undefined;
    const [query, fields] = [q.get("storedquery_id") ?? "", (q.get("parameters") ?? "").split(",")];
    const [from, to] = [Date.parse(q.get("starttime") ?? ""), Date.parse(q.get("endtime") ?? "")];
    if (!(from <= to)) return refusal("Invalid time interval!");
    const isDaily = query === "fmi::observations::weather::daily::multipointcoverage";
    const step = isDaily ? 24 * HOUR : Number(q.get("timestep")) * 60_000;
    const times = Array.from({ length: Math.floor((to - from) / step) + 1 }, (_, i) => from + i * step);
    if (isDaily || query === "fmi::observations::weather::multipointcoverage") {
      if (q.get("bbox") !== "19,59,32,71") return undefined;
      const valuesOf = (s: FakeStation, at: number): Some<string> | undefined => {
        // Yesterday's row comes in the course of the day, and today's has only the snow
        const day = iso(at).slice(0, 10);
        if (isDaily) return day === dateOf(this.now()) ? { snow: s.day(day).snow! } : s.day(day);
        const { r_1h, ...rest } = s.now(at);
        return at > this.now() ? undefined : at % HOUR ? rest : { ...rest, ...(r_1h !== undefined && { r_1h }) };
      };
      const rows = this.stations.flatMap((s) => times.flatMap((at) => (valuesOf(s, at) ? [{ ...s, at, values: valuesOf(s, at)! }] : [])));
      return { body: coverage(this.stations.map((s) => ({ ...s, region: s.name.split(" ")[0]!, country: "" })), rows, fields, this.now()) };
    }
    const model = ({ "fmi::forecast::edited::weather::scandinavia::point::multipointcoverage": "edited", "fmi::forecast::meps::surface::point::multipointcoverage": "meps", "ecmwf::forecast::surface::point::multipointcoverage": "ecmwf" } as const)[query];
    if (!model) return undefined;
    let where: (Point & { name: string; region: string; country: string }) | undefined;
    const name = q.get("place");
    if (name === null) {
      const [latitude, longitude] = q.get("latlon")!.split(",").map(Number) as [number, number];
      where = { latitude, longitude, ...this.spot({ latitude, longitude }) };
    } else where = this.names[name.toLowerCase()];
    if (!where) return refusal("No locations found for the place with the requested language!");
    const end = this.now() + this.ends[model] * 24 * HOUR;
    return { body: coverage([{ ...where, id: "658225" }], times.map((at) => ({ ...where, at, values: at > end ? {} : this[model](at) })), fields, this.now()) };
  }
}

const refusal = (text: string): Instead => ({
  status: 400,
  body: `<?xml version="1.0" encoding="UTF-8"?>
<ExceptionReport xmlns="http://www.opengis.net/ows/1.1" version="2.0.0" xml:lang="eng">
  <Exception exceptionCode="OperationParsingFailed">
    <ExceptionText>${text}</ExceptionText>
  </Exception>
</ExceptionReport>
`,
});

type Placed = Point & { id: string; name: string; region: string; country: string };
export function coverage(points: Placed[], rows: (Point & { at: number; values: Some<string> })[], fields: string[], made: number): string {
  const position = ({ latitude, longitude }: Point) => `${latitude.toFixed(5)} ${longitude.toFixed(5)} `;
  return `<?xml version="1.0" encoding="UTF-8"?>
<wfs:FeatureCollection timeStamp="${iso(made)}" numberMatched="1" numberReturned="1">
  <wfs:member>
    <omso:GridSeriesObservation gml:id="WFS-invented">
      <om:phenomenonTime><gml:TimePeriod><gml:beginPosition>${iso(made)}</gml:beginPosition></gml:TimePeriod></om:phenomenonTime>
      <om:resultTime>
        <gml:TimeInstant gml:id="time-1-1">
          <gml:timePosition>${iso(made)}</gml:timePosition>
        </gml:TimeInstant>
      </om:resultTime>
      <om:featureOfInterest>
        <target:LocationCollection>
${points.map((p) => `          <target:member><target:Location gml:id="loc-${p.id}">
            <gml:name codeSpace="http://xml.fmi.fi/namespace/locationcode/name">${escaped(p.name)}</gml:name>
            <gml:name codeSpace="http://xml.fmi.fi/namespace/locationcode/geoid">${p.id}</gml:name>
            ${p.country && `<target:country codeSpace="http://xml.fmi.fi/namespace/location/country">${p.country}</target:country>`}
            <target:region codeSpace="http://xml.fmi.fi/namespace/location/region">${escaped(p.region)}</target:region>
          </target:Location></target:member>`).join("\n")}
        </target:LocationCollection>
        <gml:MultiPoint gml:id="mp-1">
${points.map((p) => `          <gml:Point gml:id="point-${p.id}" srsName="http://www.opengis.net/def/crs/EPSG/0/4258" srsDimension="2">
            <gml:name>${escaped(p.name)}</gml:name>
            <gml:pos>${position(p)}</gml:pos>
          </gml:Point>`).join("\n")}
        </gml:MultiPoint>
      </om:featureOfInterest>
      <gmlcov:positions>
${rows.map((r) => `        ${position(r)} ${r.at / 1000}`).join("\n")}
      </gmlcov:positions>
      <gml:doubleOrNilReasonTupleList>
${rows.map(({ values }) => `        ${fields.map((name) => (values[name] === undefined ? "NaN" : values[name].toFixed(2))).join(" ")} `).join("\n")}
      </gml:doubleOrNilReasonTupleList>
      <swe:DataRecord>
${fields.map((name) => `        <swe:field name="${name}"  xlink:href="https://opendata.fmi.fi/meta?param=${name}"/>`).join("\n")}
      </swe:DataRecord>
    </omso:GridSeriesObservation>
  </wfs:member>
</wfs:FeatureCollection>
`;
}
