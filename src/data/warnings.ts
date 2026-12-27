/**
 * FMI's warnings, in its own words. A short list (RSS) says which ones there are, and
 * a long one (Atom, with each warning's CAP message in it) where they hold.
 *
 * Adapted from parseFmiCap in https://github.com/Koneisto/mcp-weather (src/sources/warnings.ts),
 * whose licence is this. Changed: all languages and all areas are kept, each area as the squares of
 * 0.1 degrees that it touches, and what can't be read is told and not left out.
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
import { gridOf, type Point } from "../places.ts";
import { Tell } from "../tell.ts";
import { decode, tidy } from "../text.ts";
import { between } from "./coverage.ts";
import { type Gate, HOSTS, type Read, utf8 } from "./gate.ts";

export const LANGUAGES = ["fi", "sv", "en"] as const;
export type Language = (typeof LANGUAGES)[number];

/** As FMI wrote it */
export interface Words {
  headline: string;
  text: string;
  /** What can happen, "Trees may fall" */
  impacts?: string;
}
export interface Area {
  names: Record<Language, string>;
  /** "FI-06" or a municipality's "837". A sea or a lake may have none */
  code?: string;
  squares: Squares;
}
export interface Warning {
  id: string;
  /** "yellow", "orange", "red", or another word of FMI's */
  color: string;
  /** For seas and big lakes */
  isAtSea: boolean;
  from: number;
  to: number;
  words: Record<Language, Words>;
  areas: Area[];
}
/** In the short list, but its message couldn't be read: nobody knows where it holds. Only in English */
export type Unplaced = Words & { id: string };
export interface Warnings {
  /** When FMI made the list */
  made: number;
  warnings: Warning[];
  unplaced: Unplaced[];
}

// Where an area is

/** For each row of squares, from south to north, the stretches of them: [row, from, to, row, from, to, …] */
export type Squares = number[];
/** Finer than a square, so that a line can't pass one unseen */
const STEP = 0.02;

/** Every square of 0.1 degrees that these rings touch or have inside. Who asks is known as well as this, and no better. */
export function squaresOf(rings: Point[][]): Squares {
  const rows = new Map<number, Set<number>>();
  const mark = (row: number, column: number): void => {
    let all = rows.get(row);
    if (!all) rows.set(row, (all = new Set()));
    all.add(column);
  };
  for (const ring of rings) {
    const crossed = new Map<number, number[]>();
    let last = ring.at(-1)!;
    for (const next of ring) {
      const [dLat, dLng] = [next.latitude - last.latitude, next.longitude - last.longitude];
      const steps = Math.ceil(Math.max(Math.abs(dLat), Math.abs(dLng)) / STEP) || 1;
      for (let i = 1; i <= steps; i++) mark(gridOf(last.latitude + (dLat * i) / steps), gridOf(last.longitude + (dLng * i) / steps));
      // Through the middles of a row, a line goes in and out
      const [low, high] = [Math.min(last.latitude, next.latitude), Math.max(last.latitude, next.latitude)];
      for (let row = Math.ceil(low * 10); row / 10 < high; row++) {
        if (row / 10 < low) continue;
        const at = last.longitude + (dLng * (row / 10 - last.latitude)) / dLat;
        crossed.set(row, [...(crossed.get(row) ?? []), at]);
      }
      last = next;
    }
    for (const [row, all] of crossed) {
      all.sort((a, b) => a - b);
      for (let i = 0; i + 1 < all.length; i += 2) for (let column = Math.ceil(all[i]! * 10); column <= all[i + 1]! * 10; column++) mark(row, column);
    }
  }
  const squares: Squares = [];
  for (const [row, columns] of [...rows].sort((a, b) => a[0] - b[0])) {
    let end: number | undefined;
    for (const column of [...columns].sort((a, b) => a - b)) {
      if (end !== undefined && column === end + 1) squares[squares.length - 1] = column;
      else squares.push(row, column, column);
      end = column;
    }
  }
  return squares;
}
export function isIn(squares: Squares, { latitude, longitude }: Point): boolean {
  const [row, column] = [gridOf(latitude), gridOf(longitude)];
  for (let i = 0; i < squares.length; i += 3) if (squares[i] === row && squares[i + 1]! <= column && column <= squares[i + 2]!) return true;
  return false;
}

// The two lists

/** Everything between two marks, one after the other */
function* parts(xml: string, start: string, end: string): Generator<string> {
  for (let at = xml.indexOf(start); at >= 0; ) {
    const to = xml.indexOf(end, at);
    const part = to < 0 ? "" : xml.slice(at, to);
    // One without its end would hide the next one
    if (!part || part.includes(start, start.length)) throw new Error("it broke off");
    yield part;
    at = xml.indexOf(start, to);
  }
}
const line = (xml: string, tag: string): string => tidy(decode((between(xml, `<${tag}>`, `</${tag}>`) ?? "").replace(/<!\[CDATA\[|\]\]>/g, "")));
function timeIn(text: string): number {
  const at = Date.parse(text);
  if (Number.isNaN(at)) throw new Error("another form");
  return at;
}

/** The short list. That there are no warnings is only believed of one that's whole, FMI's, and says when it was made. */
export function readShort(xml: string): { made: number; items: Unplaced[] } {
  if (!/<\/rss>\s*$/.test(xml) || !/<title>[^<]*(?:Meteorolog|Ilmatieteen)/.test(xml)) throw new Error("another form");
  const items = [...parts(xml, "<item>", "</item>")].map((item) => ({ id: (between(item, "<guid", "</guid>") ?? "").replace(/^[^>]*>/, "").trim(), headline: line(item, "title"), text: line(item, "description") }));
  if (items.some(({ id, headline }) => !id || !headline)) throw new Error("another form");
  return { made: timeIn(line(xml.slice(0, xml.indexOf("<item>") >>> 0), "pubDate")), items };
}

function ringIn(polygon: string): Point[] {
  const ring = polygon.trim().split(/\s+/).map((pair) => {
    const comma = pair.indexOf(",");
    return { latitude: Number(pair.slice(0, comma)), longitude: Number(pair.slice(comma + 1)) };
  });
  if (ring.length < 3 || ring.some((p) => !(Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180))) throw new Error("another form");
  return ring;
}

function readMessage(alert: string): Warning | undefined {
  if (line(alert, "status") !== "Actual" || line(alert, "msgType") === "Cancel") return undefined;
  // The same in three languages, each with all the areas
  const infos = Object.fromEntries([...parts(alert, "<info>", "</info>")].map((info) => [line(info, "language").slice(0, 2).toLowerCase(), info]));
  const each = <T>(of: (info: string) => T) => Object.fromEntries(LANGUAGES.map((l) => [l, of(infos[l] ?? infos["en"] ?? infos["fi"]!)])) as Record<Language, T>;
  const parameter = (info: string, name: string) => new RegExp(`<valueName>${name}</valueName>\\s*<value>([^<]*)</value>`).exec(info)?.[1];
  const words = each((info) => {
    // Before the areas, which are long
    const start = info.slice(0, info.indexOf("<area>") >>> 0);
    const impacts = tidy(decode(parameter(start, "typicalImpacts") ?? ""));
    return { headline: line(start, "headline"), text: [line(start, "description"), line(start, "instruction")].filter(Boolean).join(" "), ...(impacts && { impacts }) };
  });
  const areas = each((info) => [...parts(info, "<area>", "</area>")]);
  const names = Object.fromEntries(LANGUAGES.map((l) => [l, areas[l].map((area) => line(area, "areaDesc"))])) as Record<Language, string[]>;
  const [first] = Object.values(infos) as [string];
  const start = first.slice(0, first.indexOf("<area>") >>> 0);
  if (!areas.fi.length || LANGUAGES.some((l) => areas[l].length !== areas.fi.length || !words[l].headline)) throw new Error("another form");
  return {
    id: line(alert, "identifier"),
    color: parameter(start, "color")?.toLowerCase() ?? "",
    isAtSea: parameter(start, "profile:cap:https://alerts[^<]*")?.startsWith("sea") ?? false,
    from: timeIn(line(start, "onset") || line(start, "effective") || line(alert, "sent")),
    to: timeIn(line(start, "expires")),
    words,
    areas: areas.fi.map((area, i) => {
      const code = /<valueName>(?:ISO 3166-2|FI-kuntanumero)<\/valueName>\s*<value>([^<]*)</.exec(area)?.[1];
      const rings = [...parts(area, "<polygon>", "</polygon>")].map((p) => ringIn(p.slice("<polygon>".length)));
      if (!rings.length) throw new Error("another form");
      return { names: { fi: names.fi[i]!, sv: names.sv[i]!, en: names.en[i]! }, ...(code && { code }), squares: squaresOf(rings) };
    }),
  };
}
/** The long list: what could be read of it. A message that couldn't be is still in the short one, and is told from there. */
export function readLong(xml: string): { made: number; ids: string[]; warnings: Warning[]; unread: Unplaced[] } {
  if (!/<\/feed>\s*$/.test(xml)) throw new Error("another form");
  const [warnings, unread, ids]: [Warning[], Unplaced[], string[]] = [[], [], []];
  for (const entry of parts(xml, "<entry>", "</entry>")) {
    const id = line(entry, "id");
    if (!id) throw new Error("another form");
    ids.push(id);
    try {
      const warning = readMessage(between(entry, "<alert", "</alert>")!);
      if (warning) warnings.push({ ...warning, id });
    } catch {
      unread.push({ id, headline: line(entry, "title"), text: tidy(decode(/<summary[^>]*>([^<]*)</.exec(entry)?.[1] ?? "")) });
    }
  }
  return { made: timeIn(line(xml.slice(0, xml.indexOf("<entry>") >>> 0), "updated")), ids, warnings, unread };
}

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const FEED = `https://${HOSTS.warnings.id}/cap/feed`;

export class WarningList {
  private gate: Gate;
  constructor(gate: Gate) {
    this.gate = gate;
  }

  /**
   * All warnings of the country, alike for everybody. FMI makes each of them anew
   * whenever one changes, a few times a day, and the long list is over 2 MB. So the
   * short one is read every five minutes, and the long one only when that names a
   * warning that isn't known here.
   */
  newest = (): Promise<Read<Warnings>> => this.gate.read(HOSTS.warnings, "warnings", ({ unplaced }) => (unplaced.length ? 3 : 5) * MINUTE, () => this.load());

  private async load(): Promise<Warnings> {
    const { gate } = this;
    const short = await gate.ask(HOSTS.warnings, `${FEED}/rss_en-GB.rss`, (body) => readShort(utf8(body))).catch((err: unknown) => {
      if (err instanceof Tell) return err;
      throw err;
    });
    const known = gate.known<{ ids: string[]; warnings: Warning[]; unread: Unplaced[] }>(LONG);
    if (!(short instanceof Tell) && short.items.every(({ id }) => known?.ids.includes(id))) return joined(short, known);
    try {
      const long = await gate.ask(HOSTS.warnings, `${FEED}/atom_en-GB.xml`, (body) => readLong(utf8(body)));
      gate.keep(LONG, long, DAY);
      return joined(short instanceof Tell ? { made: long.made } : short, long);
    } catch (err) {
      if (short instanceof Tell || !(err instanceof Tell)) throw short instanceof Tell ? short : err;
      return joined(short, known);
    }
  }
}
const LONG = "warnings long";

/** What the short list names, and as much as is known of each. Without a short list, all of the long one */
function joined({ made, items }: { made: number; items?: Unplaced[] }, long: { ids: string[]; warnings: Warning[]; unread: Unplaced[] } = { ids: [], warnings: [], unread: [] }): Warnings {
  if (!items) return { made, warnings: long.warnings, unplaced: long.unread };
  const named = new Set(items.map(({ id }) => id));
  const unread = new Set(long.unread.map(({ id }) => id));
  return { made, warnings: long.warnings.filter(({ id }) => named.has(id)), unplaced: items.filter(({ id }) => !long.ids.includes(id) || unread.has(id)) };
}
