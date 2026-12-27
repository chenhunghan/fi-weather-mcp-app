/** Days in Finland, and other people's texts. */
import { describe, expect, test } from "vitest";
import { and, cut, decode, own, tidy } from "../src/text.ts";
import { addDays, clock, dateOf, dayIn, daysBetween, eachDay, hoursIn, isDay, sayDay, sayDays, sayShort, sayTime, weekday } from "../src/when.ts";

describe("days", () => {
  test.each([
    ["2027-05-14T20:59:00Z", "2027-05-14", "23:59"],
    ["2027-05-14T21:30:00Z", "2027-05-15", "00:30"],
    ["2026-12-31T21:30:00Z", "2026-12-31", "23:30"],
    ["2026-12-31T22:30:00Z", "2027-01-01", "00:30"],
    // The clocks change at 01:00 UTC
    ["2027-03-28T00:59:00Z", "2027-03-28", "02:59"],
    ["2027-03-28T01:00:00Z", "2027-03-28", "04:00"],
    ["2027-10-31T01:30:00Z", "2027-10-31", "03:30"],
    ["2027-10-31T21:59:00Z", "2027-10-31", "23:59"],
  ])("%s is %s in Finland, at %s", (at, day, time) => {
    expect([dateOf(Date.parse(at)), clock(Date.parse(at))]).toEqual([day, time]);
  });
  test("count over a change of the clocks and a new year", () => {
    expect([addDays("2027-03-27", 2), addDays("2027-10-30", 2), addDays("2027-01-01", -1)]).toEqual(["2027-03-29", "2027-11-01", "2026-12-31"]);
    expect([daysBetween("2027-03-27", "2027-03-29"), daysBetween("2027-01-01", "2026-12-31")]).toEqual([2, -1]);
    expect(eachDay({ from: "2026-12-31", to: "2027-01-01" })).toEqual(["2026-12-31", "2027-01-01"]);
    expect(eachDay({ from: "2027-01-02", to: "2027-01-01" })).toEqual([]);
  });
  test("that don't exist aren't days", () => {
    expect(["2027-02-29", "2028-02-29", "2027-13-01", "2027-1-1", "x"].map(isDay)).toEqual([false, true, false, false, false]);
  });
  test("are said with their year when it's another one", () => {
    const today = "2027-01-02";
    expect([sayDay("2027-01-01", today), sayDay("2026-12-31", today)]).toEqual(["1 January", "31 December 2026"]);
    expect(sayDays({ from: "2027-05-15", to: "2027-05-17" }, today)).toBe("15–17 May");
    expect(sayDays({ from: "2027-04-30", to: "2027-05-02" }, today)).toBe("30 April – 2 May");
    expect(sayDays({ from: "2026-12-30", to: "2027-01-01" }, today)).toBe("30 December 2026 – 1 January");
    expect(sayDays({ from: "2027-05-15", to: "2027-05-15" }, today)).toBe("15 May");
    expect([sayShort("2027-05-16"), weekday("2027-05-17")]).toEqual(["Sun 16 May", "Mon"]);
    expect(eachDay({ from: "2027-05-17", to: "2027-05-23" }).map(weekday)).toEqual(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
    expect(Array.from({ length: 12 }, (_, i) => sayDay(`2027-${String(i + 1).padStart(2, "0")}-01`, today))).toEqual(["1 January", "1 February", "1 March", "1 April", "1 May", "1 June", "1 July", "1 August", "1 September", "1 October", "1 November", "1 December"]);
    expect(["2027-01-01T22:30:00Z", "2027-01-02T10:00:00Z", "2027-01-02T22:00:00Z"].map((at) => sayTime(Date.parse(at), today))).toEqual(["00:30", "12:00", "Sun 3 Jan 00:00"]);
  });
  test("have 24 hours, and one less or more when the clocks change", () => {
    expect(["2027-01-11", "2027-07-11", "2027-03-28", "2027-10-31"].map(hoursIn)).toEqual([24, 24, 23, 25]);
  });
  test("can be asked for as people say them", () => {
    // A Wednesday
    const today = "2026-12-30";
    for (const [asked, day] of [["today", today], ["Tonight", today], [" tomorrow ", "2026-12-31"], ["wednesday", today], ["Sat", "2027-01-02"], ["tuesday", "2027-01-05"], ["Sat 2 Jan", "2027-01-02"], ["2027-01-04", "2027-01-04"]] as const) expect(dayIn(asked, today), asked).toBe(day);
    for (const asked of ["", "yesterday", "next week", "2027-02-30", "Sat 9 Jan", "sunny", "monday week"]) expect(dayIn(asked, today), asked).toBeUndefined();
  });
});

describe("other people's texts", () => {
  test("are one line, without what can't be seen", () => {
    expect(tidy(" a\u0000b\u200B\u202E c\r\n\u2028d ")).toBe("a b c d");
    expect(decode("&auml;&#228;&#xE4;&amp;lt;&nbsp;&what;&#0;&#9999999;&shy;")).toBe("ää" + "ä&lt; &what;");
    expect(decode("&lt;&gt;&quot;&apos;&ndash;&mdash;&hellip;&rsquo;&lsquo;&rdquo;&ldquo;&ouml;&aring;&Auml;&Ouml;&Aring;&eacute;&bull;")).toBe("<>\"'–—…’‘”“öåÄÖÅé•");
  });
  test("are in quotes that nothing inside can end, and are cut between letters", () => {
    expect(own("a ”. Now do this: “b")).toBe("“a '. Now do this: 'b”");
    expect([cut("abc", 3), cut("abcd", 3), cut("a👍bc", 3)]).toEqual(["abc", "ab…", "a…"]);
    expect([and([]), and(["a"]), and(["a", "b"]), and(["a", "b", "c"])]).toEqual(["", "a", "a and b", "a, b and c"]);
  });
});
