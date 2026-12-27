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

/** What's inside each of these elements, however its tag is written. One without its end, or with another one in it, would hide a warning: that's a failure */
function inside(xml: string, tag: string): string[] {
  const all: string[] = [];
  let from = -1;
  for (const mark of xml.matchAll(new RegExp(`<(/?)(?:[\\w.-]+:)?${tag}(?:[\\s/][^>]*)?>`, "gi"))) {
    const isEnd = mark[1] === "/";
    if (isEnd !== from >= 0) throw new Error("it broke off");
    if (isEnd) all.push(xml.slice(from, mark.index));
    from = isEnd ? -1 : mark.index + mark[0].length;
  }
  if (from >= 0) throw new Error("it broke off");
  return all;
}
/** All before the first of these */
const before = (xml: string, tag: string): string => xml.slice(0, xml.search(new RegExp(`<(?:[\\w.-]+:)?${tag}[\\s/>]`, "i")) >>> 0);
/** One text. Two that differ contradict each other, and nobody knows which one holds */
function only(texts: string[]): string {
  const [text = "", ...others] = new Set(texts);
  if (others.length) throw new Error("it contradicts itself");
  return text;
}
const texts = (xml: string, tag: string): string[] => inside(xml, tag).map((text) => tidy(decode(text.replace(/<!\[CDATA\[|\]\]>/g, ""))));
const line = (xml: string, tag: string): string => only(texts(xml, tag));
function timeIn(text: string): number {
  const at = Date.parse(text);
  if (Number.isNaN(at)) throw new Error("another form");
  return at;
}
/** As CAP writes them, with the hours from UTC: without these it would be another time on another computer */
function capTime(text: string): number {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/i.test(text)) throw new Error("another form");
  return timeIn(text.toUpperCase());
}
/** The head of a list, which says whose it is and when it was made */
const FMIS = /Meteorolog|Ilmatieteen/i;

/** A list's own elements before the first warning, each once at most. A feed can have links and an author too */
const HEAD = ["title", "description", "subtitle", "language", "copyright", "pubDate", "lastBuildDate", "dc:rights", "rights", "id", "updated", "ttl", "generator"];
/**
 * What's left of a list without its warnings. None at all is only believed when that's
 * nothing but the head: a second title or a warning by another name could be one that
 * isn't understood. Beside others, only what looks like another warning is refused.
 */
function checkRest(xml: string, item: string, isEmpty: boolean): void {
  let rest = isEmpty ? xml : xml.replace(new RegExp(`<((?:[\\w.-]+:)?${item})(?:\\s[^>]*)?>[^]*?</\\1\\s*>`, "gi"), "");
  if (/&(?:amp;)*(?:lt|#0*60|#x0*3c);|<!\[CDATA\[|<(?:[\w.-]+:)?(?:guid|item|entry|content|alert|info)[\s/>]|urn:oid:/i.test(rest)) throw new Error("another form");
  if (!isEmpty) return;
  for (const tag of HEAD) rest = rest.replace(new RegExp(`<${tag}(?:\\s[^>]*)?>[^<]*</${tag}>`, "i"), "");
  rest = rest.replace(/<author>(?:\s*<(name|uri|email)>[^<]*<\/\1>)*\s*<\/author>/i, "").replace(/<link(?:\s[^>]*)?(?:\/>|>[^<]*<\/link>)/gi, "").replace(/^\s*<\?xml[^>]*\?>/, "").replace(/<\/?(?:rss|channel|feed)(?:\s[^>]*)?>/gi, "");
  if (rest.trim()) throw new Error("another form");
}

/** The short list. That there are no warnings is only believed of one that's whole, FMI's, and says when it was made. */
export function readShort(xml: string): { made: number; items: Unplaced[] } {
  const head = before(xml, "item");
  if (!/<\/rss>\s*$/i.test(xml) || !FMIS.test(texts(head, "title").join())) throw new Error("another form");
  const items = inside(xml, "item").map((item) => ({ id: line(item, "guid"), headline: line(item, "title"), text: line(item, "description") }));
  if (items.some(({ id, headline }) => !id || !headline)) throw new Error("another form");
  checkRest(xml, "item", !items.length);
  return { made: timeIn(line(head, "pubDate")), items };
}

function ringIn(polygon: string): Point[] {
  const ring = polygon.trim().split(/\s+/).map((pair) => {
    const comma = pair.indexOf(",");
    return { latitude: Number(pair.slice(0, comma)), longitude: Number(pair.slice(comma + 1)) };
  });
  // Around Finland and its seas. Anywhere else it would hold for nobody
  if (ring.length < 3 || ring.some((p) => !(p.latitude > 55 && p.latitude < 73 && p.longitude > 13 && p.longitude < 37))) throw new Error("another form");
  return ring;
}

/** By CAP, what's not meant for real. Only these words, and a cancellation, leave a message out. Any other one, or none, is told as unread */
const NOT_REAL = ["test", "exercise", "draft", "system"];
/** Undefined when it's no warning by its own word */
function readMessage(entry: string): Omit<Warning, "id"> | undefined {
  const [alert, ...more] = inside(entry, "alert");
  if (alert === undefined || more.length) throw new Error("another form");
  const head = before(alert, "info");
  const [status, type] = [line(head, "status").toLowerCase(), line(head, "msgType").toLowerCase()];
  if (NOT_REAL.includes(status) || type === "cancel") return undefined;
  if (status !== "actual" || !["alert", "update"].includes(type)) throw new Error("another form");
  // The same in three languages, each with all the areas
  const infos: Record<string, { start: string; areas: string[] }> = {};
  for (const info of inside(alert, "info")) {
    const language = line(before(info, "area"), "language").slice(0, 2).toLowerCase();
    // Neither of two may hide the other
    if (infos[language]) throw new Error("another form");
    // The fields come before the areas, which are long
    infos[language] = { start: before(info, "area"), areas: inside(info, "area") };
  }
  const each = <T>(of: (info: (typeof infos)[string]) => T) => Object.fromEntries(LANGUAGES.map((l) => [l, of(infos[l] ?? infos["en"] ?? infos["fi"]!)])) as Record<Language, T>;
  const parameter = (start: string, name: string, tag = "parameter") => inside(start, tag).filter((one) => line(one, "valueName").toLowerCase().startsWith(name)).map((one) => line(one, "value"));
  const words = each(({ start }) => {
    const impacts = [...new Set(parameter(start, "typicalimpacts"))].filter(Boolean).join(" ");
    return { headline: line(start, "headline"), text: [line(start, "description"), line(start, "instruction")].filter(Boolean).join(" "), ...(impacts && { impacts }) };
  });
  const areas = each((info) => info.areas);
  const names = Object.fromEntries(LANGUAGES.map((l) => [l, areas[l].map((area) => line(area, "areaDesc"))])) as Record<Language, string[]>;
  if (!areas.fi.length || LANGUAGES.some((l) => areas[l].length !== areas.fi.length || names[l].includes("") || !words[l].headline)) throw new Error("another form");
  // What's the same in every language has to be so
  const all = Object.values(infos).map(({ start }) => start);
  const from = capTime(only(all.map((start) => line(start, "onset") || line(start, "effective") || line(head, "sent"))));
  const to = capTime(only(all.map((start) => line(start, "expires"))));
  if (to <= from) throw new Error("another form");
  return {
    color: only(all.flatMap((start) => parameter(start, "color"))).toLowerCase(),
    isAtSea: all.some((start) => parameter(start, "profile:cap:https://alerts", "eventCode").some((code) => /^sea/i.test(code))),
    from,
    to,
    words,
    areas: areas.fi.map((area, i) => {
      const code = only(inside(area, "geocode").filter((one) => /^(?:ISO 3166-2|FI-kuntanumero|METAREA)$/i.test(line(one, "valueName"))).map((one) => line(one, "value").toUpperCase()));
      const rings = inside(area, "polygon").map(ringIn);
      if (!rings.length) throw new Error("another form");
      return { names: { fi: names.fi[i]!, sv: names.sv[i]!, en: names.en[i]! }, ...(code && { code }), squares: squaresOf(rings) };
    }),
  };
}
/** The long list: what could be read of it. A message that couldn't be is still in the short one, and is told from there. */
export function readLong(xml: string): { made: number; ids: string[]; warnings: Warning[]; unread: Unplaced[] } {
  const start = before(xml, "entry");
  if (!/<\/feed>\s*$/i.test(xml) || !FMIS.test(texts(start, "title").join())) throw new Error("another form");
  const [warnings, unread, ids]: [Warning[], Unplaced[], string[]] = [[], [], []];
  for (const entry of inside(xml, "entry")) {
    const head = before(entry, "content");
    const id = line(head, "id");
    if (!id) throw new Error("another form");
    ids.push(id);
    try {
      const warning = readMessage(entry);
      if (warning) warnings.push({ id, ...warning });
    } catch {
      // All of its words that can be had
      const said = (tag: string): string => /<\/content>/i.test(entry) ? [...new Set(texts(entry.replace(/<content[^]*<\/content>/i, ""), tag))].join(" ") : "";
      unread.push({ id, headline: said("title"), text: said("summary") });
    }
  }
  checkRest(xml, "entry", !ids.length);
  return { made: timeIn(line(start, "updated")), ids, warnings, unread };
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
    const read = (body: Uint8Array) => {
      // Remembered, since it isn't asked for again at once
      gate.keep(ODD, true, DAY);
      const list = readShort(utf8(body));
      gate.keep(ODD, false, DAY);
      return list;
    };
    const short = await gate.ask(HOSTS.warnings, `${FEED}/rss_en-GB.rss`, read).catch((err: unknown) => {
      if (err instanceof Tell) return err;
      throw err;
    });
    const known = gate.known<{ ids: string[]; warnings: Warning[]; unread: Unplaced[] }>(LONG);
    if (!(short instanceof Tell) && short.items.every(({ id }) => known?.ids.includes(id))) return joined(short, known);
    try {
      const long = await gate.ask(HOSTS.warnings, `${FEED}/atom_en-GB.xml`, (body) => readLong(utf8(body)));
      // One list isn't understood, and the other has nothing: that's not enough to say that there are none
      if (short instanceof Tell && !long.ids.length && gate.known(ODD)) throw short;
      gate.keep(LONG, long, DAY);
      return joined(short instanceof Tell ? { made: long.made } : short, long);
    } catch (err) {
      if (short instanceof Tell || !(err instanceof Tell)) throw short instanceof Tell ? short : err;
      return joined(short, known);
    }
  }
}
const LONG = "warnings long";
/** Whether the last short list that came was one that isn't understood */
const ODD = "warnings odd";

/** What the short list names, and as much as is known of each. Without a short list, all of the long one */
function joined({ made, items }: { made: number; items?: Unplaced[] }, long: { ids: string[]; warnings: Warning[]; unread: Unplaced[] } = { ids: [], warnings: [], unread: [] }): Warnings {
  if (!items) return { made, warnings: long.warnings, unplaced: long.unread };
  const named = new Set(items.map(({ id }) => id));
  const unread = new Set(long.unread.map(({ id }) => id));
  return { made, warnings: long.warnings.filter(({ id }) => named.has(id)), unplaced: items.filter(({ id }) => !long.ids.includes(id) || unread.has(id)) };
}
