/**
 * FMI's answers in the form "multipointcoverage": numbers for some points at some times.
 *
 * Adapted from parseFmiMultipoint in https://github.com/Koneisto/mcp-weather (src/sources/fmi-forecast.ts),
 * whose licence is this. Changed: points and stations are read too, and what isn't whole is a failure.
 *
 * MIT License
 *
 * Copyright (c) 2025 Koneisto
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import type { Point } from "../places.ts";
import { decode, tidy } from "../text.ts";

/** Null is "not known", never 0 */
export type Values<K extends string> = Record<K, number | null>;
export type Row<K extends string> = Point & { at: number } & { values: Values<K> };

/** What stands between two marks, from `from` on. Without a pattern: these answers can be large */
export function between(xml: string, start: string, end: string, from = 0): string | undefined {
  const at = xml.indexOf(start, from);
  const to = at < 0 ? -1 : xml.indexOf(end, at + start.length);
  return to < 0 ? undefined : xml.slice(at + start.length, to);
}
const words = (text: string): string[] => text.trim().split(/\s+/).filter(Boolean);
/** "NaN" isn't measured or not known. Any other text that isn't a number is another form than this */
function numberIn(text: string): number | null {
  if (/^nan$/i.test(text)) return null;
  const n = Number(text);
  if (!Number.isFinite(n)) throw new Error("another form");
  return n;
}

/** Each point at each time, with the values that were asked for. One that FMI doesn't know any more is a failure, and so is an answer that broke off. */
export function readRows<K extends string>(xml: string, wanted: readonly K[]): Row<K>[] {
  const [positions, tuples] = ["gmlcov:positions", "gml:doubleOrNilReasonTupleList"].map((tag) => words(between(xml, `<${tag}>`, `</${tag}>`) ?? "")) as [string[], string[]];
  const fields = [...xml.matchAll(/<swe:field name="([^"]+)"/g)].map((m) => m[1]!);
  const columns = wanted.map((name) => fields.indexOf(name));
  if (!positions.length || columns.includes(-1) || positions.length % 3 || tuples.length !== (positions.length / 3) * fields.length) throw new Error("another form");
  return Array.from({ length: positions.length / 3 }, (_, i) => {
    const [latitude, longitude, seconds] = positions.slice(i * 3, i * 3 + 3).map(numberIn);
    if (latitude == null || longitude == null || seconds == null) throw new Error("another form");
    return { latitude, longitude, at: seconds * 1000, values: Object.fromEntries(wanted.map((name, j) => [name, numberIn(tuples[i * fields.length + columns[j]!]!)])) as Values<K> };
  });
}

/** Where a forecast is for: the nearest name that FMI knows, and its municipality */
export interface Spot extends Point {
  name: string;
  region: string;
  country: string;
}
const textIn = (xml: string, start: RegExp): string => tidy(decode(start.exec(xml)?.[1] ?? ""));
export function readSpot(xml: string): Spot {
  const [latitude, longitude] = words(between(xml, "<gml:pos>", "</gml:pos>") ?? "").map(numberIn);
  const [name, region, country] = [/<gml:name codeSpace="[^"]*locationcode\/name">([^<]*)</, /<target:region[^>]*>([^<]*)</, /<target:country[^>]*>([^<]*)</].map((start) => textIn(xml, start)) as [string, string, string];
  if (latitude == null || longitude == null || !name || !country) throw new Error("another form");
  return { latitude, longitude, name, region, country };
}

export interface Station extends Point {
  id: string;
  name: string;
}
/** The stations in an answer, by their place: that's all that a row says of its station */
export function readStations(xml: string): Map<string, Station> {
  const found = new Map<string, Station>();
  for (const point of xml.matchAll(/<gml:Point gml:id="point-(\d+)"[^>]*>\s*<gml:name>([^<]*)<\/gml:name>\s*<gml:pos>\s*([-\d.]+)\s+([-\d.]+)/g)) {
    const [latitude, longitude] = [Number(point[3]), Number(point[4])];
    found.set(placeOf({ latitude, longitude }), { id: point[1]!, name: tidy(decode(point[2]!)), latitude, longitude });
  }
  if (!found.size) throw new Error("another form");
  return found;
}
export const placeOf = ({ latitude, longitude }: Point): string => `${latitude} ${longitude}`;
