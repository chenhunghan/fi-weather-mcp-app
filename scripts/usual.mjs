/**
 * Makes src/usual.ts: what each month was like in 1991–2020 at FMI's stations.
 *
 *   node scripts/usual.mjs <answer.xml> > src/usual.ts
 *
 * The answer is FMI's open data, CC BY 4.0, all of it in one request:
 *
 *   https://opendata.fmi.fi/wfs?service=WFS&version=2.0.0&request=getFeature&storedquery_id=fmi::observations::weather::monthly::30year::multipointcoverage&bbox=19,59,32,71&starttime=1991-01-01T00:00:00Z&endtime=1991-12-31T00:00:00Z
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { placeOf, readRows, readStations } from "../src/data/coverage.ts";

/** The table's columns by FMI's names, in this order */
export const COLUMNS = ["TAP1M", "TAMAXP1M", "TAMINP1M", "PRAP1M", "SND15P1M"];

/** One row for each station that has a whole year of any of them. A column that isn't whole is null */
export function rowsOf(xml) {
  const months = new Map();
  for (const { latitude, longitude, at, values } of readRows(xml, COLUMNS)) {
    const place = placeOf({ latitude, longitude });
    if (!months.has(place)) months.set(place, COLUMNS.map(() => Array(12).fill(null)));
    COLUMNS.forEach((name, i) => (months.get(place)[i][new Date(at).getUTCMonth()] = values[name]));
  }
  return [...readStations(xml)]
    .map(([place, { id, name, latitude, longitude }]) => [id, name, latitude, longitude, ...(months.get(place) ?? []).map((year) => (year.includes(null) ? null : year))])
    .filter((row) => row.slice(4).some(Boolean))
    .sort((a, b) => a[2] - b[2]);
}

export const written = (rows) => `/**
 * What each month was usually like at FMI's stations: means of 1991–2020. Made by
 * scripts/usual.mjs from the Finnish Meteorological Institute's open data,
 * "fmi::observations::weather::monthly::30year", CC BY 4.0. Changed: only
 * some columns, in another form. Never change it by hand.
 */
type Year = [number, number, number, number, number, number, number, number, number, number, number, number];
/** Mean, usual highest and usual lowest of a day in °C, a month's rain in mm, and the snow's depth on the 15th in cm: -1 is none, and 0 is under 1 */
export type UsualRow = [id: string, name: string, latitude: number, longitude: number, mean: Year | null, highest: Year | null, lowest: Year | null, rain: Year | null, snow: Year | null];
export const USUAL: UsualRow[] = [
${rows.map((row) => `  ${JSON.stringify(row)},`).join("\n")}
];
`;

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.stdout.write(written(rowsOf(readFileSync(process.argv[2], "utf8"))));
