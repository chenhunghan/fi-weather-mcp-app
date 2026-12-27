/** The readers of FMI's answers: what they make of the usual form, and that anything else is a failure and never less. */
import { describe, expect, test } from "vitest";
import { readRows, readSpot, readStations } from "../src/data/coverage.ts";
import { readForecast } from "../src/data/forecast.ts";
import { Without } from "../src/data/gate.ts";
import { readCurrent, readPast } from "../src/data/stations.ts";
import { isIn, readLong, readShort, squaresOf } from "../src/data/warnings.ts";
import { rowsOf, written } from "../scripts/usual.mjs";
import { USUAL } from "../src/usual.ts";
import { coverage, FakeHosts, TAMPERE, warning } from "./emulator/hosts.ts";

const NOW = Date.parse("2027-01-11T12:00:00Z");
const HOUR = 3_600_000;
const PLACE = { ...TAMPERE, id: "1", name: "Härmälä", region: "Tampere", country: "Finland" };
const answer = (rows: Record<string, number>[], fields: string[], step = HOUR) => coverage([PLACE], rows.map((values, i) => ({ ...TAMPERE, at: NOW + i * step, values })), fields, NOW);
/** As when a connection ends early, but the rest looks fine */
const without = (xml: string, text: string | RegExp): string => {
  const less = xml.replace(text, "");
  expect(less).not.toBe(xml);
  return less;
};

describe("FMI's numbers", () => {
  const xml = answer([{ a: 1.5, b: -1 }, { b: 0 }], ["a", "b"]);
  test("are read by their names, and what isn't known is null and never 0", () => {
    expect(readRows(xml, ["b", "a"])).toEqual([
      { ...TAMPERE, at: NOW, values: { b: -1, a: 1.5 } },
      { ...TAMPERE, at: NOW + HOUR, values: { b: 0, a: null } },
    ]);
  });
  test("are a failure when one is missing, or isn't a number, or a field isn't there", () => {
    expect(() => readRows(xml, ["a", "c"])).toThrow("another form");
    for (const less of [without(xml, / 1\.50(?= )/), without(xml, `${NOW / 1000}`), without(xml, new RegExp(`\\S+ \\S+ +${(NOW + HOUR) / 1000}`)), xml.replace(" 1.50 ", " n/a "), xml.replace("NaN", "-"), without(xml, "</gml:doubleOrNilReasonTupleList>"), without(xml, "<gmlcov:positions>"), "", "<html>Huoltokatko</html>"]) expect(() => readRows(less, ["a", "b"])).toThrow("another form");
  });
  test("belong to a place with a name, a municipality and a country", () => {
    expect(readSpot(xml)).toEqual({ ...TAMPERE, name: "Härmälä", region: "Tampere", country: "Finland" });
    expect(() => readSpot(without(xml, /<target:country.*<\/target:country>/))).toThrow("another form");
    expect(readStations(xml).get("61.5 23.8")).toEqual({ ...TAMPERE, id: "1", name: "Härmälä" });
    expect(() => readStations("<gml:Point>")).toThrow("another form");
  });
});

describe("a forecast", () => {
  const FIELDS = ["Temperature", "Precipitation1h", "PoP", "WindSpeedMS", "HourlyMaximumGust", "WindDirection", "WeatherSymbol3", "PrecipitationForm", "ProbabilityThunderstorm"];
  test("ends with its last temperature, and one without any is none", () => {
    const { hours, made } = readForecast(answer([{ Temperature: 0 }, { Temperature: 1, Precipitation1h: 0.2 }, {}], FIELDS));
    expect(hours.map((h) => [h.at - NOW, h.Temperature, h.Precipitation1h])).toEqual([[0, 0, null], [HOUR, 1, 0.2]]);
    expect(made).toBe(NOW);
    expect(() => readForecast(answer([{}, {}], FIELDS))).toThrow(Without);
  });
});

describe("measurements", () => {
  const FIELDS = ["t2m", "ws_10min", "wg_10min", "wd_10min", "r_1h", "snow_aws"];
  test("the newest of each, with its own time, and nothing for what a station doesn't measure", () => {
    const xml = answer([{ t2m: 1, r_1h: 0.4 }, { t2m: 0 }, {}], FIELDS, HOUR / 6);
    expect(readCurrent(xml)).toEqual([{ ...TAMPERE, id: "1", name: "Härmälä", newest: { t2m: { value: 0, at: NOW + HOUR / 6 }, r_1h: { value: 0.4, at: NOW } } }]);
    expect(() => readCurrent(answer([{}], FIELDS))).toThrow(Without);
  });
  test("days in a row, with a hole where one is missing", () => {
    const DAILY = ["tday", "tmin", "tmax", "rrday", "snow"];
    const days = [{ tday: -3, rrday: -1 }, {}, { snow: 0 }];
    const start = Date.parse("2027-01-09T00:00:00Z");
    const xml = coverage([PLACE], days.map((values, i) => ({ ...TAMPERE, at: start + i * 24 * HOUR, values })), DAILY, NOW);
    expect(readPast(xml)).toEqual([{ ...TAMPERE, id: "1", name: "Härmälä", from: "2027-01-09", days: { tday: [-3, null, null], tmin: [null, null, null], tmax: [null, null, null], rrday: [-1, null, null], snow: [null, null, 0] } }]);
  });
});

describe("the lists of warnings", () => {
  const hosts = new FakeHosts(() => NOW);
  test("each warning is read whole, in three languages", () => {
    hosts.warnings = [warning(), warning({ color: "red", impacts: undefined!, isAtSea: true, areas: [{ names: ["Saimaan eteläosa", "Södra Saimen", "Southern Lake Saimaa"], polygon: "61,28 61,28.5 61.2,28.5 61,28" }] })];
    const { warnings, unread, ids, made } = readLong(hosts.long());
    expect([made, unread, ids]).toEqual([NOW, [], readShort(hosts.short()).items.map(({ id }) => id)]);
    expect(warnings[0]).toEqual({
      id: ids[0], color: "yellow", isAtSea: false, from: Date.parse("2027-01-12T04:00:00Z"), to: Date.parse("2027-01-12T16:00:00Z"),
      words: {
        fi: { headline: "Keltainen liikennesää: Pirkanmaa, ti 6.00 - 18.00", text: "Liikennesää: Ajokeli on keksityn huono.", impacts: "Matka kestää kauemmin." },
        sv: { headline: "Gult trafikväder: Birkaland, ti 6.00 - 18.00", text: "Trafikväder: Väglaget är påhittat dåligt.", impacts: "Resan tar längre tid." },
        en: { headline: "Yellow traffic weather warning: Pirkanmaa, Tue 6.00 - 18.00", text: "Traffic weather warning: Road conditions are poor by invention.", impacts: "Journeys take longer." },
      },
      areas: [{ names: { fi: "Pirkanmaa", sv: "Birkaland", en: "Pirkanmaa" }, code: "FI-11", squares: expect.any(Array) }],
    });
    expect(warnings[1]).toMatchObject({ color: "red", isAtSea: true });
    expect([warnings[1]!.words.en.impacts, warnings[1]!.areas[0]!.code]).toEqual([undefined, undefined]);
  });
  test("an empty short one is only believed when it's whole, FMI's, and says when it was made", () => {
    hosts.warnings = [];
    const empty = hosts.short();
    expect(readShort(empty)).toEqual({ made: NOW, items: [] });
    for (const wrong of [without(empty, "</rss>"), without(empty, /<pubDate>.*<\/pubDate>/), empty.replace("Finnish Meteorological Institute warnings", "Welcome"), "", "<html></html>", "{}"]) expect(() => readShort(wrong)).toThrow("another form");
    hosts.warnings = [warning()];
    const one = hosts.short();
    for (const wrong of [without(one, /<guid.*<\/guid>/), without(one, /<title>Yellow.*<\/title>/), without(one, "</item>")]) expect(() => readShort(wrong)).toThrow();
  });
  test("an empty one with anything more than its head isn't believed, and beside others what looks like another isn't either", () => {
    hosts.warnings = [];
    expect(readLong(hosts.long())).toEqual({ made: NOW, ids: [], warnings: [], unread: [] });
    const odd = ["<guid>1</guid>", "<title>Red</title>", "<itm><title>Red</title></itm>", "&lt;item>", "&amp;lt;item>", "<![CDATA[<item>]]>", "Red", "<!-- red -->", "<ns:entry>1</ns:entry>", "<description>Red</description>"];
    for (const more of odd) {
      expect(() => readShort(hosts.short().replace("</channel>", `${more}</channel>`)), more).toThrow();
      expect(() => readShort(hosts.short().replace("<title>", `${more}<title>`)), more).toThrow();
      expect(() => readLong(hosts.long().replace("</feed>", `${more.replaceAll("description", "subtitle")}</feed>`)), more).toThrow();
    }
    // Inside what the head has
    expect(() => readShort(hosts.short().replace("open data (CAP)", "&lt;item&gt;"))).toThrow("another form");
    hosts.warnings = [warning()];
    for (const more of ["<itm><guid>2</guid></itm>", "&lt;item&gt;"]) expect(() => readShort(hosts.short().replace("</channel>", `${more}</channel>`)), more).toThrow("another form");
    expect(() => readLong(hosts.long().replace("</feed>", "<warning><content>1</content></warning></feed>"))).toThrow("another form");
    // Something new and harmless hides none of those that are there
    expect(readShort(hosts.short().replace("</channel>", "<ttl>5</ttl><cloud/></channel>")).items).toHaveLength(1);
  });
  test("a message that can't be read, or has no outline, is still told by its headline, and the others are read", () => {
    hosts.warnings = [warning(), warning({ from: "soon" }), warning({ areas: [{ names: ["a", "b", "c"], code: "FI-11" }] }), warning({ areas: [{ names: ["a", "b", "c"], polygon: "61,x 62,23 61,24" }] }), warning({ areas: [] })];
    const { warnings, unread, ids } = readLong(hosts.long());
    expect([warnings.length, unread.map(({ id }) => id)]).toEqual([1, ids.slice(1)]);
    expect(unread[0]).toMatchObject({ headline: hosts.warnings[1]!.headlines[2], text: hosts.warnings[1]!.texts[2] });
    for (const wrong of [hosts.long().replace("Finnish Meteorological Institute warnings", "Welcome"), without(hosts.long(), "</feed>"), without(hosts.long(), "</entry>"), ""]) expect(() => readLong(wrong)).toThrow();
  });
  test("a cancelled one, and one that says it isn't for real, isn't one, and any other status or type is told as unread", () => {
    const kinds = [{ type: "Cancel" }, { type: "CANCEL" }, { status: "Test" }, { status: "exercise" }, { status: "Draft" }, { status: "System" }, { status: "ACTUAL" }, { type: "Alert" }, { status: "Real" }, { status: "" }, { type: "Ack" }, { type: "" }];
    hosts.warnings = kinds.map((kind) => warning(kind));
    const { warnings, unread, ids } = readLong(hosts.long());
    expect([warnings, unread].map((all) => all.map(({ id }) => ids.indexOf(id)))).toEqual([[6, 7], [8, 9, 10, 11]]);
  });
  test("a warning is read the same with attributes in its tags and in other cases, and what contradicts itself is told as unread", () => {
    hosts.warnings = [warning({ color: "red" })];
    const long = hosts.long();
    const [plain] = readLong(long).warnings;
    const readsAs = (xml: string) => (expect(xml).not.toBe(long), readLong(xml));
    for (const tag of ["status", "msgType", "info", "language", "onset", "expires", "headline", "area", "polygon", "geocode", "value", "alert", "entry"]) {
      expect(readsAs(long.replaceAll(`<${tag}>`, `<${tag} a="b">`).replaceAll(`<${tag} xml`, `<${tag} a="b" xml`)).warnings, tag).toEqual([plain]);
      expect(readsAs(long.replaceAll(`<${tag}>`, `<${tag.toUpperCase()}>`).replaceAll(`<${tag} xml`, `<${tag.toUpperCase()} xml`).replaceAll(`</${tag}>`, `</${tag.toUpperCase()}>`)).warnings, tag).toEqual([plain]);
    }
    // Two parts in one language: neither may hide the other
    const infos = long.replace("sv-FI", "en-GB");
    for (const xml of [infos, long.replace("<expires>", "<expires>2026-01-01T00:00:00+02:00</expires><expires>"), long.replace(/<onset>.*?<\/onset>/g, "<onset>2027-01-14T06:00:00+02:00</onset>"), long.replaceAll("+02:00</expires>", "</expires>"), long.replace(/<polygon>/g, "<polygon>1,2 "),
      long.replace("<expires>", "<expires>2027-01-15T00:00:00+02:00</expires><expires>"),
      // A second outline that never ends
      long.replace("</polygon>", "</polygon><polygon>61,28 61,29 62,29 61,28"),
      // An area less in one language, one without a name, a headline too few, another message beside it, and two colours
      long.replace(/(<language>sv-FI[^]*?)<area>[^]*?<\/area>/, "$1"), long.replace(/<areaDesc>[^<]*/, "<areaDesc>"), long.replace(/<headline>[^<]*/, "<headline>"), long.replace(/<alert[^]*<\/alert>/, "$&$&"), long.replace("<value>red</value>", "<value>yellow</value>"),
    ]) {
      const { warnings, unread } = readsAs(xml);
      expect([warnings.length, unread.length]).toEqual([0, 1]);
    }
  });
});

describe("an area's squares", () => {
  const ring = (text: string) => text.split(" ").map((pair) => ({ latitude: Number(pair.split(",")[0]), longitude: Number(pair.split(",")[1]) }));
  test("are all that it has inside and all that its edge touches, and no other", () => {
    const squares = squaresOf([ring("61.02,23.02 61.02,23.48 61.38,23.48 61.38,23.02 61.02,23.02")]);
    const touched: string[] = [];
    for (let lat = 608; lat <= 616; lat++) for (let lng = 228; lng <= 237; lng++) if (isIn(squares, { latitude: lat / 10, longitude: lng / 10 })) touched.push(`${lat},${lng}`);
    expect(touched).toEqual([610, 611, 612, 613, 614].flatMap((lat) => [230, 231, 232, 233, 234, 235].map((lng) => `${lat},${lng}`)));
  });
  test("a hole or a bay of more than a square isn't in it, and a narrow one is", () => {
    // Like a U that's open to the north
    const squares = squaresOf([ring("61,23 61,24 62,24 62,23.7 61.3,23.7 61.3,23.3 62,23.3 62,23 61,23")]);
    const at = (latitude: number, longitude: number) => isIn(squares, { latitude, longitude });
    expect([at(61.1, 23.5), at(61.8, 23.1), at(61.8, 23.9), at(61.8, 23.5), at(62.2, 23.1), at(60.8, 23.5)]).toEqual([true, true, true, false, false, false]);
  });
  test("a place in the same square as a corner gets the warning too", () => {
    const squares = squaresOf([ring("61.96,23.96 62.5,23.96 62.5,24.5 61.96,23.96")]);
    expect(isIn(squares, { latitude: 62.04, longitude: 24.04 })).toBe(true);
  });
});

describe("the table of usual months", () => {
  test("is what the script makes of FMI's answer: whole years only, and -1 stays -1", () => {
    const FIELDS = ["TAP1M", "TAMAXP1M", "TAMINP1M", "PRAP1M", "SND15P1M"];
    const months = Array.from({ length: 12 }, (_, m) => ({ ...TAMPERE, at: Date.UTC(1991, m, 1), values: { TAP1M: m - 5.5, SND15P1M: m < 6 ? 10 : -1, ...(m !== 3 && { PRAP1M: 40 }) } }));
    const rows = rowsOf(coverage([PLACE], months, FIELDS, NOW));
    expect(rows).toEqual([["1", "Härmälä", 61.5, 23.8, Array.from({ length: 12 }, (_, m) => m - 5.5), null, null, null, [10, 10, 10, 10, 10, 10, -1, -1, -1, -1, -1, -1]]]);
    expect(written(rows)).toContain('  ["1","Härmälä",61.5,23.8,[-5.5,');
    expect(written(rows)).toMatch(/Finnish Meteorological Institute's open data[^]*CC BY 4\.0/);
  });
  test("is whole, and has numbers that can be true in Finland", () => {
    const columns = (i: number) => USUAL.flatMap((row) => (row[i] as number[] | null) ?? []);
    expect([4, 5, 6, 7, 8].map((i) => columns(i).length / 12)).toEqual([92, 88, 88, 121, 116]);
    for (const [i, low, high] of [[4, -16, 20], [5, -11, 25], [6, -23, 17], [7, 10, 110], [8, -1, 110]] as const) {
      expect(Math.min(...columns(i)), String(i)).toBeGreaterThanOrEqual(low);
      expect(Math.max(...columns(i)), String(i)).toBeLessThanOrEqual(high);
    }
    expect(new Set(USUAL.map(([id]) => id)).size).toBe(USUAL.length);
  });
});
