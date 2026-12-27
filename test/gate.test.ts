/** How often the sources are asked, what happens when one says no, and what's kept: with a clock that the test moves. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test, vi } from "vitest";
import about from "../public.json" with { type: "json" };
import { Answers } from "../src/answers.ts";
import { type Alone, AWAY, Gate, type Host, HOST_IDS, HOSTS, oneQuestion, PATIENCE, queues, type Read, STILL_AWAY, utf8 } from "../src/data/gate.ts";
import { type Answer, NoAnswer, read, send, type Send } from "../src/data/send.ts";
import { Kept } from "../src/kept.ts";
import { openKept } from "../src/local/files.ts";
import type { Asked } from "../src/places.ts";
import { Tell } from "../src/tell.ts";
import { ALERTS, FakeHosts, type Heard, type Instead, nameOf, OPEN_DATA, warning } from "./emulator/hosts.ts";
import { later, memory, program, temporaryFolder, timed } from "./support/setup.ts";

const NOW = "2027-06-02T10:00:00+03:00";
const TAMPERE = { place: "Tampere" };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const bytes = (text: string) => new TextEncoder().encode(text);
const HOST = HOSTS.warnings;
const URL_A = "https://alerts.fmi.fi/a";

/** One gate whose answers the test makes */
function gate(answer: (url: string) => Partial<Omit<Answer, "body">> & { body?: string } | Error) {
  const clock = { at: Date.parse(NOW) };
  const { kept } = memory(() => clock.at);
  const sent = vi.fn<Send>(async (url) => {
    const a = answer(url);
    if (a instanceof Error) throw a;
    return { status: 200, headers: {}, ...a, body: bytes(a.body ?? "ok") };
  });
  const alone: Alone = (_, run) => run();
  const g = new Gate(kept, sent, alone);
  const ask = (url = URL_A) => g.ask(HOST, url, utf8).catch((err: unknown) => (err instanceof Tell ? err.message : Promise.reject(err)));
  return { clock, kept, send: sent, gate: g, ask };
}

describe("a host that's in trouble", () => {
  test.each([
    ["silence", new NoAnswer(), "FMI's list of warnings didn't answer.", 2],
    ["500", { status: 500 }, "FMI's list of warnings answered with an error (500).", 2],
    ["403", { status: 403 }, "FMI's list of warnings turned this server's request away.", 60],
    ["429", { status: 429 }, "FMI's list of warnings turned this server's request away.", 15],
    ["429 for longer", { status: 429, headers: { "retry-after": "7200" } }, "FMI's list of warnings turned this server's request away.", 120],
    ["429 until a time", { status: 429, headers: { "retry-after": "Wed, 02 Jun 2027 08:00:00 GMT" } }, "FMI's list of warnings turned this server's request away.", 60],
    ["429 for less than we wait", { status: 429, headers: { "retry-after": "1" } }, "FMI's list of warnings turned this server's request away.", 15],
    ["429 for a year", { status: 429, headers: { "retry-after": "31536000" } }, "FMI's list of warnings turned this server's request away.", 24 * 60],
  ])("%s: isn't asked for anything until the time that's told", async (_, first, said, minutes) => {
    let answer: Parameters<typeof gate>[0] = () => first;
    const { clock, ask, send } = gate((url) => answer(url));
    const told = await ask();
    const at = new Date(clock.at + minutes * MINUTE + MINUTE - 1).toLocaleTimeString("en-GB", { timeZone: "Europe/Helsinki", hour: "2-digit", minute: "2-digit" });
    expect(told).toBe(`${said} It's asked again after ${at}${minutes === 24 * 60 ? " on 3 June" : ""}.`);
    answer = () => ({});
    clock.at += minutes * MINUTE - 1;
    expect([await ask(), await ask(`${URL_A}b`)]).toEqual([told, told]);
    expect(send).toHaveBeenCalledOnce();
    clock.at += 1;
    expect(await ask()).toBe("ok");
  });
  test.each([
    ["404", { status: 404 }, "answered with an error (404)"],
    ["a page that leads elsewhere", { status: 302 }, "answered with an error (302)"],
    ["bytes that aren't UTF-8", { body: "\uFFFF" }, "answered in a form that this server doesn't know"],
  ])("%s says nothing about its other questions", async (_, answer, said) => {
    const { clock, send, gate: g } = gate((url) => (url === URL_A ? answer : {}));
    const wrong = (body: Uint8Array) => (utf8(body) === "ok" ? "ok" : utf8(Uint8Array.of(0xff)));
    const ask = (url: string) => g.ask(HOST, url, wrong).catch((err: Error) => err.message);
    expect(await ask(URL_A)).toBe(`FMI's list of warnings ${said}. It's asked again after 10:02.`);
    expect(await ask(URL_A)).toContain(said);
    expect(await ask(`${URL_A}b`)).toBe("ok");
    expect(send).toHaveBeenCalledTimes(2);
    clock.at += 2 * MINUTE;
    await ask(URL_A);
    expect(send).toHaveBeenCalledTimes(3);
  });
  test("a pause that ends on another day says which", async () => {
    for (const [now, said] of [["2027-06-02T15:00:00+03:00", "11:00 on 3 June"], ["2027-06-02T03:58:00+03:00", "23:58"], ["2027-06-02T03:59:01+03:00", "00:00 on 3 June"], ["2027-12-31T15:00:00+02:00", "11:00 on 1 January 2028"]] as const) {
      const { ask, clock } = gate(() => ({ status: 429, headers: { "retry-after": "72000" } }));
      clock.at = Date.parse(now);
      expect(await ask()).toContain(` It's asked again after ${said}.`);
    }
  });
  test.each([
    [403, "11:00"],
    [429, "10:15"],
  ])("a %i is a no as soon as it begins, however its page ends", async (status, until) => {
    const cancel = vi.fn();
    const pages: Record<string, () => ReadableStream> = {
      "breaks off": () => new ReadableStream({ start: (c) => (c.enqueue(bytes("<html>")), c.error(new Error("gone"))) }),
      "never ends": () => new ReadableStream({ start: (c) => c.enqueue(bytes("<html>")), cancel }),
      "is too large": () => new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(500_000)) }),
    };
    for (const [how, page] of Object.entries(pages)) {
      vi.stubGlobal("fetch", async () => new Response(page(), { status }));
      later(() => vi.unstubAllGlobals());
      const { kept } = memory(() => Date.parse(NOW));
      const g = new Gate(kept, send, queues());
      await expect(g.ask(HOST, URL_A, utf8), how).rejects.toThrow(`FMI's list of warnings turned this server's request away. It's asked again after ${until}.`);
    }
    // Nobody reads it, so it isn't left open
    expect(cancel).toHaveBeenCalledTimes(1);
  });
  // Each place is another question about the forecast, and one may be somewhere that it fails for
  test.each<[string, Instead | "hang up", number]>([
    ["comes as an error", { status: 500 }, 100],
    ["never comes", "hang up", 85],
  ])("one place whose forecast %s doesn't close it for the others, also when somebody asks all the time", async (_, instead, least) => {
    const { answers, hosts, clock } = await program(NOW);
    const isIt = (h: Heard) => nameOf(h) === "edited 61.5,23.8";
    hosts.instead = (h) => (isIt(h) ? instead : undefined);
    let got = 0;
    for (let i = 0; i < 100; i++) {
      for (let half = 0; half < 10; half++, clock.at += MINUTE / 2) {
        await answers.forecast(TAMPERE);
        // At another moment each time, about another square, a few an hour
        if (half !== (i * 7) % 10) continue;
        if ((await answers.forecast({ latitude: 61 + (i % 10) / 10, longitude: 25 + Math.floor(i / 10) / 10 })).includes("\nTomorrow, ")) got++;
      }
    }
    expect(got).toBeGreaterThanOrEqual(least);
    expect(hosts.heard.filter(isIt).length).toBeLessThanOrEqual(4 + 3 * 8);
  });
  test("a model that fails for every place hides no forecast, and is said to be missing", async () => {
    const { answers, hosts } = await program(NOW);
    hosts.instead = (h) => (/^(?:meps|ecmwf) /.test(nameOf(h)) ? { status: 400 } : undefined);
    for (let i = 0; i < 4; i++) expect(await answers.forecast({ latitude: 61 + i, longitude: 25 })).toMatch(/\nTomorrow, [^]+\nNot compared: FMI's model MEPS couldn't be read; the European ECMWF couldn't be read\.\n/);
  });
  test("forecasts are asked for every 2 minutes while they're down, whoever asks about whatever place, and the measurements are still there", async () => {
    const { answers, hosts, clock, gate: g } = await program(NOW);
    g.forAll = { [HOSTS.forecast.id]: 180, [HOSTS.models.id]: 120 };
    const squares = Array.from({ length: 75 }, (_, i) => ({ latitude: 61 + (i % 10) / 10, longitude: 24 + Math.floor(i / 10) / 10 }));
    const isForecast = (name: string) => /^(?:edited|meps|ecmwf) /.test(name);
    hosts.instead = (h) => (isForecast(nameOf(h)) ? { status: 500 } : undefined);
    // Each minute somebody asks about a new place, and all the others ask again about theirs
    for (let i = 0; i < 15; i++, clock.at += MINUTE) for (const at of squares.slice(0, i + 1)) expect(await answers.forecast(at)).toMatch(/\nNO FORECAST for .+\nMeasured: /);
    expect(hosts.asked.filter(isForecast).length).toBeLessThanOrEqual(9);
    hosts.instead = () => undefined;
    let got = 0;
    for (const at of squares.slice(15)) if ((await answers.forecast(at)).includes("\nTomorrow, ")) got++;
    expect(got).toBe(60);
  });
  test.each<[string, RegExp, Instead | "hang up"]>([
    ["ECMWF is silent", /^ecmwf /, "hang up"],
    ["both models are silent", /^(?:meps|ecmwf) /, "hang up"],
    ["both models answer with an error", /^(?:meps|ecmwf) /, { status: 500 }],
  ])("while %s, nobody loses the forecast in an hour with a new place each minute", async (_, which, instead) => {
    const { answers, hosts, clock } = await program(NOW);
    hosts.instead = (h) => (which.test(nameOf(h)) ? instead : undefined);
    for (let i = 0; i < 60; i++, clock.at += MINUTE) expect(await answers.forecast({ latitude: 61 + (i % 10) / 10, longitude: 24 + Math.floor(i / 10) / 10 }), String(i)).toMatch(/\nTomorrow, [^]+Not compared: .*the European ECMWF couldn't be read/);
    // And the models are left alone meanwhile
    expect(hosts.asked.filter((name) => which.test(name)).length).toBeLessThanOrEqual(35);
  });
  test.each([403, 429])("a model that's refused for a day by %s takes no forecast from anybody, and is left alone for that day", async (status) => {
    const { answers, hosts, clock } = await program(NOW);
    hosts.instead = (h) => (/^(?:meps|ecmwf) /.test(nameOf(h)) ? { status, headers: { "retry-after": "86400" } } : undefined);
    for (let i = 0; i < 143; i++, clock.at += 10 * MINUTE) {
      const text = await answers.forecast({ latitude: 61 + (i % 12) / 10, longitude: 24 + Math.floor(i / 12) / 10 });
      expect(text, String(i)).toMatch(/\nTomorrow, [^]+Not compared: FMI's model MEPS couldn't be read; the European ECMWF couldn't be read\.\nMeasured: /);
    }
    expect(hosts.asked.filter((name) => /^(?:meps|ecmwf) /.test(name))).toHaveLength(1);
    // And a no to the forecast is one to them all
    hosts.instead = (h) => (nameOf(h).startsWith("edited") ? { status } : undefined);
    clock.at += 20 * MINUTE;
    const before = hosts.asked.length;
    expect(await answers.forecast({ latitude: 64, longitude: 26 })).toContain("FMI's forecast turned this server's request away.");
    await answers.forecast({ latitude: 64.5, longitude: 26 });
    expect(hosts.asked.slice(before).filter((name) => !/^warnings|^now/.test(name))).toEqual(["edited 64,26"]);
  });
  test("a place's failure doesn't tell when somebody asked, and one of a whole service does: that's alike for everybody", async () => {
    const { answers, hosts, clock } = await program(NOW);
    hosts.instead = (h) => (nameOf(h) === "edited 61.5,23.8" ? { status: 500 } : undefined);
    const why = "\nNO FORECAST for Tampere. FMI's forecast answered with an error (500). It's asked again within 20 minutes.\n";
    // The first time, a minute later, and after another failure, which rests for longer
    for (const minutes of [0, 1, 1, 7]) {
      clock.at += minutes * MINUTE;
      expect(await answers.forecast(TAMPERE)).toContain(why);
    }
    expect(hosts.asked.filter((a) => a === "edited 61.5,23.8")).toHaveLength(2);
    hosts.instead = (h) => (h.host === OPEN_DATA ? { status: 429 } : undefined);
    expect(await answers.forecast({ place: "Oulu" })).toContain("turned this server's request away. It's asked again after 10:24.");
  });
  test("a no to a forecast is a no to the measurements too, since it's one server, and not to the warnings", async () => {
    const { gate: g, send } = gate((url) => (url === "one" ? { status: 403 } : {}));
    const ask = (host: Host, url: string) => g.ask(host, url, utf8).catch((err: Error) => err.message);
    const why = "FMI's forecast turned this server's request away. It's asked again after 11:00.";
    expect(await ask(HOSTS.forecast, "one")).toBe(why);
    expect([await ask(HOSTS.forecast, "two"), await ask(HOSTS.stations, "three"), await ask(HOSTS.warnings, "four")]).toEqual([why, why, "ok"]);
    expect(send).toHaveBeenCalledTimes(2);
    for (const { id, server } of Object.values<Host>(HOSTS)) expect(server ?? id).toBe(id === ALERTS ? ALERTS : OPEN_DATA);
  });
  test("an error says nothing about the other places and measurements, and it does about the warnings", async () => {
    const { gate: g } = gate((url) => (url.endsWith("wrong") ? { status: 500 } : {}));
    const others: string[] = [];
    for (const host of Object.values<Host>(HOSTS)) {
      const ask = (what: string) => g.ask(host, `https://${host.id}/${what}`, utf8).catch((err: Error) => err.message);
      const why = `${host.name} answered with an error (500). It's asked again ${host.places ? "within 20 minutes" : "after 10:02"}.`;
      expect(await ask("wrong")).toBe(why);
      const other = await ask("other");
      if (other === "ok") others.push(host.id);
      else expect(other).toBe(why);
    }
    expect(others).toEqual([HOSTS.stations.id, HOSTS.forecast.id, HOSTS.models.id]);
  });
  test("errors to two different questions in a row are about the host too, for 2 minutes and never longer", async () => {
    let answer: Parameters<typeof gate>[0] = () => ({ status: 500 });
    const { clock, gate: g, send } = gate((url) => answer(url));
    const after = (minutes: number, url: string) => ((clock.at += minutes * MINUTE), g.ask(HOSTS.stations, url, utf8).catch((err: Error) => err.message));
    const until = (time: string) => `FMI's measurements answered with an error (500). It's asked again after ${time}.`;
    expect(await after(0, "one")).toBe(until("10:02"));
    // The same one again is no other, however often
    expect(await after(2, "one")).toBe(until("10:22"));
    expect(await after(1, "two")).toBe(until("10:05"));
    expect(await after(1, "three")).toBe(until("10:05"));
    expect(send).toHaveBeenCalledTimes(3);
    expect(await after(1, "three")).toBe(until("10:07"));
    expect(await after(0, "four")).toBe(until("10:07"));
    // One that has failed before rests for longer by itself, and the host doesn't
    expect(await after(2, "two")).toBe(until("10:27"));
    expect(await after(1, "four")).toBe(until("10:09"));
    answer = () => ({});
    expect(await after(1, "four")).toBe("ok");
    // After an answer, one alone is about itself again
    answer = (url) => (url === "five" ? { status: 500 } : {});
    expect(await after(0, "five")).toBe(until("10:11"));
    expect(await after(0, "six")).toBe("ok");
  });
  test("silence after another question's error closes a host for 2 minutes: 20 are only for silence twice", async () => {
    let answer: Parameters<typeof gate>[0] = () => ({ status: 500 });
    const { clock, gate: g } = gate((url) => answer(url));
    const ask = (url: string) => g.ask(HOSTS.stations, url, utf8).catch((err: Error) => err.message);
    await ask("one");
    answer = () => new NoAnswer();
    expect(await ask("two")).toMatch(/didn't answer\. It's asked again after 10:02\.$/);
    clock.at += 2 * MINUTE;
    expect(await ask("three")).toMatch(/didn't answer\. It's asked again after 10:22\.$/);
  });
  test("a host that's silent to two different questions is left alone for longer, and to one question only that one is", async () => {
    let answer: Parameters<typeof gate>[0] = () => new NoAnswer();
    const { clock, ask, send } = gate((url) => answer(url));
    const after = (minutes: number, url: string) => ((clock.at += minutes * MINUTE), ask(url));
    expect(await after(0, "one")).toMatch(/It's asked again after 10:02\.$/);
    expect(await after(2, "one")).toMatch(/It's asked again after 10:22\.$/);
    // The others wait for as long as it takes to see whether it's the host, and this one hears its own time
    expect(await after(0, "two")).toMatch(/It's asked again after 10:04\.$/);
    expect(await after(0, "one")).toMatch(/It's asked again after 10:22\.$/);
    expect(await after(2, "two")).toMatch(/It's asked again after 10:24\.$/);
    expect(await after(0, "one")).toMatch(/It's asked again after 10:24\.$/);
    expect(await after(10, "three")).toMatch(/It's asked again after 10:24\.$/);
    expect(send).toHaveBeenCalledTimes(3);
    answer = () => ({});
    expect(await after(10, "three")).toBe("ok");
    answer = () => new NoAnswer();
    // Any answer shows that the host is there, but says nothing about a question of its own
    expect(await after(0, "four")).toMatch(/It's asked again after 10:26\.$/);
    expect(await after(2, "one")).toMatch(/It's asked again after 10:46\.$/);
    expect(await after(0, "five")).toMatch(/It's asked again after 10:46\.$/);
  });
  test("another question's failure counts once, and not each time that this one fails", async () => {
    const { clock, ask } = gate(() => new NoAnswer());
    const after = (minutes: number, url: string) => ((clock.at += minutes * MINUTE), ask(url));
    await after(0, "two");
    await after(2, "one");
    expect(await after(0, "three")).toMatch(/It's asked again after 10:22\.$/);
    await after(20, "one");
    expect(await after(0, "three")).toMatch(/It's asked again after 10:24\.$/);
  });
  test("a question's own failures are forgotten when it's answered", async () => {
    let status = 404;
    const { clock, ask } = gate(() => ({ status }));
    const after = async (minutes: number, now: number) => ((clock.at += minutes * MINUTE), (status = now), ask());
    expect(await after(0, 404)).toMatch(/after 10:02\.$/);
    expect(await after(2, 404)).toMatch(/after 10:22\.$/);
    expect(await after(20, 200)).toBe("ok");
    expect(await after(1, 404)).toMatch(/after 10:25\.$/);
  });
  test("a pause that the host itself asks for isn't cut short by an earlier failure", async () => {
    let answer: Parameters<typeof gate>[0] = () => ({ status: 500 });
    const { clock, ask, send } = gate((url) => answer(url));
    await ask();
    clock.at += 2 * MINUTE;
    answer = () => ({ status: 429, headers: { "retry-after": "7200" } });
    expect(await ask()).toBe("FMI's list of warnings turned this server's request away. It's asked again after 12:02.");
    clock.at += 2 * HOUR - 1;
    expect(await ask(`${URL_A}b`)).toContain("turned this server's request away");
    expect(send).toHaveBeenCalledTimes(2);
  });
  test("one that fails again is left alone for longer, until it has answered", async () => {
    let answer: Parameters<typeof gate>[0] = () => ({ status: 500 });
    const { clock, ask, send } = gate((url) => answer(url));
    const after = async (minutes: number) => ((clock.at += minutes * MINUTE), ask());
    expect(await ask()).toMatch(/It's asked again after 10:02\.$/);
    expect(await after(2)).toMatch(/It's asked again after 10:22\.$/);
    expect(await after(20)).toMatch(/It's asked again after 10:42\.$/);
    answer = () => ({});
    expect(await after(20)).toBe("ok");
    answer = () => ({ status: 500 });
    expect(await after(1)).toMatch(/It's asked again after 10:45\.$/);
    // Long after the last failure, one is the first again
    expect(await after(61)).toMatch(/It's asked again after 11:46\.$/);
    expect(send).toHaveBeenCalledTimes(6);
  });
  test("a mistake of this program isn't told as the host's", async () => {
    const { ask, kept } = gate(() => new Error("a bug"));
    await expect(ask()).rejects.toThrow("a bug");
    expect(kept.get(`away ${HOST.id}`)).toBeUndefined();
  });
  test("what a reader throws isn't told: it could hold a part of the answer", async () => {
    const { gate: g } = gate(() => ({}));
    await expect(g.ask(HOST, URL_A, () => { throw new Error("secret part"); })).rejects.toThrow(/^FMI's list of warnings answered in a form that this server doesn't know\. It's asked again after 10:02\.$/);
  });
});

describe("the most requests in an hour", () => {
  test("hold for each host by itself, and the time that's told is true", async () => {
    const { ask, clock, send, gate: g } = gate(() => ({}));
    for (let i = 0; i < HOST.most; i++) expect(await ask(`${URL_A}${i}`)).toBe("ok");
    clock.at += 10 * MINUTE;
    expect(await ask()).toBe("FMI's list of warnings has been asked 40 times in the last hour, the most this server does. It can go on after 11:00.");
    expect(await g.ask(HOSTS.stations, "https://opendata.fmi.fi/", utf8)).toBe("ok");
    expect(send).toHaveBeenCalledTimes(HOST.most + 1);
    clock.at += 50 * MINUTE;
    expect(await ask()).toBe("ok");
  });
  test("a request that has to be sent twice counts twice", async () => {
    const { kept } = memory(() => Date.parse(NOW));
    let twice: boolean[] = [];
    const g = new Gate(kept, async (_, { again }) => ((twice = [again(), again(), again(), again()]), { status: 200, headers: {}, body: bytes("ok") }), (_, run) => run());
    await g.ask({ ...HOST, most: 4 }, URL_A, utf8);
    expect(twice).toEqual([true, true, true, false]);
  });
  test("are few enough for FMI, which allows 20,000 a day and 600 in 5 minutes, and may count others' with these", () => {
    const all = Object.values(HOSTS).map(({ most }) => most);
    const sum = all.reduce((a, b) => a + b, 0);
    expect([24 * sum <= 20_000 / 5, sum <= 600 / 3]).toEqual([true, true]);
    expect([...HOST_IDS].sort()).toEqual([ALERTS, `stations.${OPEN_DATA}`, `forecast.${OPEN_DATA}`, `models.${OPEN_DATA}`].sort());
    // As the texts say
    const [security, sources] = ["SECURITY.md", "docs/sources.md"].map((file) => readFileSync(file, "utf8")) as [string, string];
    expect(security).toContain(`In an hour it asks at most ${HOSTS.warnings.most} times for warnings, ${HOSTS.stations.most} times for measurements, ${HOSTS.forecast.most} times for forecasts and ${HOSTS.models.most} times for the models`);
    expect(security).toContain(`is left alone for ${AWAY / MINUTE} minutes, and for ${STILL_AWAY / MINUTE} when it fails again within an hour.`);
    expect(sources).toContain(`| A person's own server, at most | ${sum} | ${(24 * sum).toLocaleString("en")} |`);
  });
});

describe("what's kept", () => {
  const reads = (value: () => string, answers = gate(() => ({}))) => {
    const load = vi.fn(async () => value());
    return { ...answers, load, read: () => answers.gate.read(HOST, "a", HOUR, load) };
  };
  test("is told without asking until it's too old, with the time that it was read", async () => {
    const { read: r, load, clock } = reads(() => "x");
    const start = clock.at;
    expect(await r()).toEqual({ at: start, value: "x" });
    clock.at += HOUR - 1;
    expect(await r()).toEqual({ at: start, value: "x" });
    expect(load).toHaveBeenCalledOnce();
    clock.at += 1;
    expect(await r()).toEqual({ at: start + HOUR, value: "x" });
  });
  test("an old one is told with the reason when it can't be read again, for as long as it may be and no longer", async () => {
    let fails = false;
    const { read: r, clock } = reads(() => {
      if (fails) throw new Tell("It's away.");
      return "x";
    });
    const start = clock.at;
    await r();
    fails = true;
    clock.at += HOST.lasts - 1;
    expect(await r()).toEqual({ at: start, value: "x", old: "It's away." });
    clock.at += 1;
    await expect(r()).rejects.toThrow("It's away.");
  });
  test("a mistake of this program isn't hidden behind an old one", async () => {
    let fails = false;
    const { read: r, clock } = reads(() => {
      if (fails) throw new Error("a bug");
      return "x";
    });
    await r();
    fails = true;
    clock.at += HOUR;
    await expect(r()).rejects.toThrow("a bug");
  });
  test("whoever waited for the same doesn't ask again", async () => {
    const { kept } = memory();
    let last: Promise<unknown> = Promise.resolve();
    const g = new Gate(kept, async () => ({ status: 200, headers: {}, body: bytes("ok") }), (_, run) => {
      const next = last.then(run);
      last = next.catch(() => undefined);
      return next;
    });
    const load = vi.fn(async () => "x");
    const all = await Promise.all([1, 2, 3].map(() => g.read(HOST, "a", HOUR, load)));
    expect([all.map((r: Read<string>) => r.value), load.mock.calls.length]).toEqual([["x", "x", "x"], 1]);
  });
  test("what's new enough is told at once, also while the same host is being asked", async () => {
    const { kept } = memory();
    let busy = false;
    const g = new Gate(kept, vi.fn(), (_, run) => (busy ? new Promise(() => undefined) : run()));
    await g.read(HOST, "a", HOUR, async () => "x");
    busy = true;
    expect((await g.read(HOST, "a", HOUR, async () => "y")).value).toBe("x");
  });
  test("a question that has taken too long doesn't ask any more, also not for its next request, and says why; the next one does", async () => {
    const { gate: g, clock, send } = gate(() => ({}));
    const load = vi.fn(async () => "x");
    const WHY = "FMI's list of warnings wasn't asked this time: the answers before it took too long. Ask again in a minute.";
    const told = (ask: Promise<unknown>) => ask.then(String, (err: Error) => err.message);
    /** Its first request, and what it hears so much later */
    const later = (ms: number, next: () => Promise<unknown>) =>
      oneQuestion(async () => {
        await g.ask(HOST, `${URL_A}${ms}`, utf8);
        clock.at += ms;
        return told(next());
      });
    const queued = vi.spyOn(g as unknown as { alone: Alone }, "alone");
    expect(await later(PATIENCE, () => g.read(HOST, "a", HOUR, load))).toBe(WHY);
    // It doesn't even wait for its turn
    expect([load.mock.calls.length, queued.mock.calls.length]).toEqual([0, 0]);
    expect(await later(PATIENCE, () => g.ask(HOST, `${URL_A}b`, utf8))).toBe(WHY);
    expect(send).toHaveBeenCalledTimes(2);
    expect(await later(PATIENCE - 1, async () => (await g.read(HOST, "a", HOUR, load)).value)).toBe("x");
    // What somebody else has read meanwhile is told all the same
    expect(await later(PATIENCE, async () => (await g.read(HOST, "a", HOUR, load)).value)).toBe("x");
    clock.at += HOUR;
    expect(await later(PATIENCE, async () => (await g.read(HOST, "a", HOUR, load)).old)).toBe(WHY);
    expect((await g.read(HOST, "a", HOUR, load)).value).toBe("x");
    expect(load).toHaveBeenCalledTimes(2);
  });
  // Cloudflare can end the part that asks (src/worker/relay.ts). That's no failure of the source
  test("nor for one that was lost on its way, once it has taken too long", async () => {
    const { kept } = memory(() => clock.at);
    const clock = { at: Date.parse(NOW) };
    const lost = (ms: number) => vi.fn<Send>(async (_, { again }) => ((clock.at += ms), again() ? { status: 200, headers: {}, body: bytes("ok") } : Promise.reject(new NoAnswer())));
    const ask = (ms: number) => oneQuestion(() => new Gate(kept, lost(ms), queues()).ask(HOST, URL_A, utf8)).then(String, (err: Error) => err.message);
    expect(await ask(PATIENCE - 1)).toBe("ok");
    expect(await ask(PATIENCE)).toBe("FMI's list of warnings wasn't asked this time: the answers before it took too long. Ask again in a minute.");
    expect(kept.get(`away ${HOST.id}`)).toBeUndefined();
    // Two for the first one, and one for the other
    expect(kept.get<number[]>(`times asked ${HOST.id}`)).toHaveLength(3);
  });
  test("or it says what trouble the next host is in, when it's in some", async () => {
    const { gate: g, clock, ask } = gate((url) => (url === URL_A ? new NoAnswer() : {}));
    const why = await ask();
    expect(why).toMatch(/^FMI's list of warnings didn't answer\. It's asked again after /);
    const said = await oneQuestion(async () => {
      await g.ask(HOSTS.stations, "https://opendata.fmi.fi/a", utf8);
      clock.at += PATIENCE;
      return g.read(HOST, "a", HOUR, async () => "x").then(String, (err: Error) => err.message);
    });
    expect(said).toBe(why);
  });
  describe("while others are asked", () => {
    /** Each question reads this first, and then something more, when it has seconds left */
    const waiting = async (names: string[], answer: () => ReturnType<Send>, alone = queues()) => {
      vi.useFakeTimers({ now: Date.parse(NOW) });
      later(() => vi.useRealTimers());
      const heard: string[] = [];
      const g = new Gate(memory(Date.now).kept, async (url) => (heard.push(url), await new Promise((r) => setTimeout(r, 19_000)), answer()), alone);
      const start = Date.now();
      const seconds = () => (Date.now() - start) / 1000;
      const r = (name: string) => g.read(HOST, name, HOUR, () => g.ask(HOST, name, utf8)).then(({ value }) => value, (err: Error) => err.message);
      let done = false;
      const all = Promise.all(names.map((name) => oneQuestion(async () => ({ first: await r(name), at: seconds(), more: await r(`${name} more`), end: seconds() })))).finally(() => (done = true));
      while (!done) await vi.advanceTimersByTimeAsync(500);
      // On Cloudflare one that's left would keep the object awake, which the free plan counts
      return { all: await all, heard, timers: vi.getTimerCount() };
    };
    const ok = async () => ({ status: 200, headers: {}, body: bytes("ok") });
    const LATE = expect.stringMatching(/^FMI's list of warnings wasn't asked this time/);

    test("a question gets what another one brings, also after it would ask itself, and then doesn't wait for more", async () => {
      const { all, heard, timers } = await waiting(["one", "two", "two"], ok);
      expect(all.slice(1)).toEqual(Array(2).fill({ first: "ok", at: 38, more: LATE, end: 38 }));
      expect(heard).toEqual(["one", "two"]);
      expect(timers).toBe(0);
    });
    test("it hears why it took long when the host doesn't answer", async () => {
      const { all, heard } = await waiting(["one", "two"], () => Promise.reject(new NoAnswer()));
      for (const { first, more } of all) for (const said of [first, more]) expect(said).toMatch(/^FMI's list of warnings didn't answer\. It's asked again after /);
      expect(heard).toEqual(["one"]);
    });
    test("one whose turn never comes gives up after 45 seconds", async () => {
      const { all, timers } = await waiting(["one"], ok, () => new Promise(() => undefined));
      expect(all).toEqual([{ first: LATE, at: 45, more: LATE, end: 45 }]);
      expect(timers).toBe(0);
    });
    test("that's counted from its beginning, also when another host has taken a part of it", async () => {
      vi.useFakeTimers({ now: Date.parse(NOW) });
      later(() => vi.useRealTimers());
      const start = Date.now();
      const slow: Send = async () => (await new Promise((r) => setTimeout(r, 19_000)), ok());
      const g = new Gate(memory(Date.now).kept, slow, (name, run) => (name === HOST.id ? new Promise(() => undefined) : run()));
      const ended = oneQuestion(async () => {
        await g.read(HOSTS.stations, "a", HOUR, () => g.ask(HOSTS.stations, "a", utf8));
        return g.read(HOST, "b", HOUR, async () => "b").then(String, () => (Date.now() - start) / 1000);
      });
      await vi.advanceTimersByTimeAsync(70_000);
      expect(await ended).toBe(45);
    });
  });
  test("each host has its own queue, in the order they came, and a failure doesn't stop it", async () => {
    const [inTurn, done] = [queues(), [] as string[]];
    let go = (): void => undefined;
    const slow = inTurn("a", () => new Promise<void>((resolve) => (go = resolve)).then(() => Promise.reject(new Error("no"))));
    const rest = ["a", "a", "b"].map((host, i) => inTurn(host, async () => void done.push(`${host}${i}`)));
    await rest[2];
    expect(done).toEqual(["b2"]);
    go();
    await expect(slow).rejects.toThrow("no");
    await Promise.all(rest);
    expect(done).toEqual(["b2", "a0", "a1"]);
  });
  test("without room in the storage the answer is told all the same", async () => {
    const { kept } = memory();
    vi.spyOn(kept, "put").mockImplementation(() => {
      throw new Error("SQLITE_FULL");
    });
    expect((await new Gate(kept, vi.fn(), (_, run) => run()).read(HOST, "a", HOUR, async () => "x")).value).toBe("x");
  });
});

describe("the tools ask no more than they need", () => {
  const ask = (answers: Answers, asked: Asked) => Promise.all([answers.forecast(asked), answers.usual(asked), answers.warnings(asked)]);
  test("a second question soon after makes no request, whichever tool it is", async () => {
    const { answers, hosts, clock } = await program(NOW);
    await ask(answers, TAMPERE);
    expect(hosts.asked.sort()).toEqual(["ecmwf 61.5,23.8", "edited 61.5,23.8", "meps 61.5,23.8", "now", "past", "warnings short"]);
    clock.at += 4 * MINUTE;
    await ask(answers, TAMPERE);
    expect(hosts.heard).toHaveLength(6);
  });
  test("each has its own time: the warnings 5 minutes, what's measured 10, the forecast an hour, past days 3 and the models 6", async () => {
    const { answers, hosts, clock } = await program(NOW);
    const asked = async () => {
      const before = hosts.heard.length;
      await ask(answers, TAMPERE);
      return hosts.asked.slice(before).map((name) => name.split(" ")[0]!).sort();
    };
    await asked();
    const start = clock.at;
    const news: Record<string, number> = {};
    for (let minute = 1; minute <= 6 * 60; minute++) {
      clock.at = start + minute * MINUTE - 1;
      expect(await asked(), String(minute)).toEqual([]);
      clock.at += 1;
      for (const name of await asked()) news[name] ??= minute;
    }
    expect(news).toEqual({ warnings: 5, now: 10, edited: 60, past: 180, meps: 360, ecmwf: 360 });
    // As public.json says it to everybody, and SECURITY.md
    expect(about.limits.en).toContain("are read again after 5 minutes, measurements after 10, a forecast after an hour, and the models after 6.");
    expect(about.limits.fi).toContain("haetaan uudelleen 5 minuutin, mittaukset 10 minuutin, ennuste tunnin ja mallit 6 tunnin kuluttua.");
    const security = readFileSync("SECURITY.md", "utf8");
    for (const said of ["| 12 hours. It's read again after 1 to 12 |", "| 2 days. They're read again after 10 minutes, or 3 hours for whole days |", "| A day. A list older than 3 hours isn't told |"]) expect(security).toContain(said);
    expect(Object.values(HOSTS).map(({ lasts }) => lasts / HOUR)).toEqual([3, 48, 12, 12]);
  });
  test("a village's name is looked up once in 12 hours", async () => {
    const { answers, hosts, clock } = await program(NOW);
    for (let i = 0; i < 12; i++, clock.at += HOUR) await answers.forecast({ place: i % 2 ? "Nuorgam" : " nuorgam " });
    const looked = () => hosts.asked.filter((a) => a.startsWith("place")).length;
    expect(looked()).toBe(1);
    await answers.forecast({ place: "Nuorgam" });
    expect(looked()).toBe(2);
  });
  test("at most 7 requests for a question, whatever fails, none of them twice: Cloudflare allows 50", async () => {
    for (const instead of [undefined, { status: 500 }, { status: 404 }, { body: "x" }, "hang up"] as const) for (const tool of ["forecast", "usual", "warnings"] as const) {
      const { answers, hosts } = await program(NOW);
      hosts.warnings = [warning()];
      hosts.instead = (h) => (nameOf(h).startsWith("place") ? undefined : instead);
      await answers[tool]({ place: "Nuorgam" }).catch(() => undefined);
      expect(hosts.heard.length).toBeLessThanOrEqual(7);
      if (tool === "forecast" && !instead) expect(hosts.heard).toHaveLength(7);
      expect(new Set(hosts.heard.map((h) => h.path)).size).toBe(hosts.heard.length);
    }
  });
  test("slow warnings hide no forecast, and the other way round", async () => {
    for (const slow of [ALERTS, OPEN_DATA]) {
      const { ask: say, all } = timed(NOW, (host) => (host === slow ? undefined : 0));
      const [{ text, after }] = (await all([say("forecast", TAMPERE)])) as [Awaited<ReturnType<typeof say>>];
      if (slow === ALERTS) expect(text).toMatch(/^WARNINGS COULDN'T BE READ\. [^]+\nTomorrow, /);
      else expect(text).toMatch(/^No FMI warning for Tampere, by [^]+\nNO FORECAST for Tampere\. FMI's forecast didn't answer/);
      expect(after).toBeLessThanOrEqual(45);
    }
  });

  // Assistants give up after about a minute
  describe.each([
    ["never answers", undefined],
    ["takes 9 seconds", 9_000],
    ["takes 13 seconds", 13_000],
    ["takes 19 seconds", 19_000],
  ])("when FMI %s", (_, ms) => {
    /** Each about another place */
    const places = (n: number) => Array.from({ length: n }, (_, i) => ({ latitude: 61 + i / 4, longitude: 25 }));
    test.each([1, 3, 8, 12])("each of %i different questions at once has its answer within 45 seconds", async (n) => {
      for (const tool of ["forecast", "usual", "warnings"]) {
        const { ask: say, all, hosts } = timed(NOW, () => ms);
        hosts.warnings = [warning()];
        const said = await all([...places(n), { place: "Nuorgam" }].map((place) => say(tool, place)));
        expect(Math.max(...said.map((s) => s.after))).toBeLessThanOrEqual(45);
        // And nobody waited for nothing: the first one has all that there was time for
        expect(said[0]!.text).toMatch(ms === undefined ? /didn't answer/ : { forecast: /\nTomorrow, /, usual: /\nMeasured \(/, warnings: /by FMI's list of / }[tool]!);
        expect(hosts.heard.length).toBeLessThanOrEqual(30);
      }
    });
    test("and so has each that comes while others wait", async () => {
      const { ask: say, all } = timed(NOW, () => ms);
      const said = await all(places(20).map((place, i) => new Promise((go) => setTimeout(go, i * 4_000)).then(() => say(i % 2 ? "forecast" : "usual", place))));
      expect(Math.max(...said.map((s) => s.after))).toBeLessThanOrEqual(45);
    });
  });
  test("what was asked, and a no, are still known after a restart", async () => {
    const file = join(temporaryFolder(), "kept.sqlite");
    const clock = { at: Date.parse(NOW) };
    const hosts = await new FakeHosts(() => clock.at).start();
    process.env["FAKE_HOSTS"] = hosts.url;
    later(() => (delete process.env["FAKE_HOSTS"], hosts.stop()));
    const run = async (work: (answers: Answers, kept: Kept) => Promise<void>) => {
      const { kept, close } = openKept(file, () => clock.at);
      await work(new Answers(new Gate(kept, send, (_, r) => r())), kept);
      close();
    };
    await run(async (answers) => void (await answers.warnings({})));
    hosts.instead = () => ({ status: 429 });
    for (const place of ["Oulu", "Vaasa"]) await run(async (answers, kept) => {
      expect(await answers.forecast({ place })).toMatch(/^No FMI warning for .+\nNO FORECAST for .+ turned this server's request away/);
      expect(kept.get<number[]>(`times asked ${HOSTS.forecast.id}`)).toHaveLength(1);
    });
    expect(hosts.asked.sort()).toEqual(["edited 65,25.5", "now", "warnings short"]);
  });
});

describe("an answer", () => {
  const LIMITS = { ms: 50, bytes: 10, again: () => true };
  test("is taken whole or not at all: not one that's too long, too slow, or that breaks off", async () => {
    const of = (body: ConstructorParameters<typeof Response>[0], limits = LIMITS) => read(limits, async () => new Response(body, { status: 201, headers: { a: "b" } }));
    expect(await of("0123456789")).toMatchObject({ status: 201, headers: { a: "b" }, body: bytes("0123456789") });
    await expect(of("0123456789x")).rejects.toBeInstanceOf(NoAnswer);
    await expect(of(new ReadableStream({ start: (c) => c.enqueue(bytes("0")) }))).rejects.toBeInstanceOf(NoAnswer);
    await expect(of(new ReadableStream({ start: (c) => (c.enqueue(bytes("0")), c.error(new Error("gone"))) }))).rejects.toBeInstanceOf(NoAnswer);
    await expect(read(LIMITS, async () => undefined)).rejects.toBeInstanceOf(NoAnswer);
  });
  test("without a body is an answer too, and leaves nothing running", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    expect(await read(LIMITS, async (s) => ((signal = s), new Response(null, { status: 404 })))).toMatchObject({ status: 404, body: new Uint8Array() });
    expect([vi.getTimerCount(), signal!.aborted]).toEqual([0, true]);
    vi.useRealTimers();
  });
  test("a mistake of this program is one, and never told as a source's failure", async () => {
    const answers = (bad: string) => new Answers(new Gate(memory(() => Date.parse(NOW)).kept, async (url) => {
      if (url.includes(bad)) throw new Error("a bug");
      return { status: 404, headers: {}, body: new Uint8Array() };
    }, (_, run) => run()));
    for (const bad of [ALERTS, OPEN_DATA]) await expect(answers(bad).forecast(TAMPERE), bad).rejects.toThrow("a bug");
    await expect(answers(OPEN_DATA).usual(TAMPERE)).rejects.toThrow("a bug");
    await expect(answers(ALERTS).warnings({})).rejects.toThrow("a bug");
  });
  test("is asked for by this program's own name, without anything personal, and isn't followed elsewhere", async () => {
    const { answers, hosts } = await program(NOW);
    hosts.instead = (h) => (h.host === ALERTS ? { status: 301, headers: { Location: `${hosts.url}/elsewhere` } } : undefined);
    await answers.forecast({ latitude: 62.24, longitude: 25.75 });
    for (const h of hosts.heard) {
      expect(h.headers["user-agent"]).toMatch(/^fi-weather-mcp-app\/\d+\.\d+\.\d+ \(\+https:\/\/github\.com\/chenhunghan\/fi-weather-mcp-app\)$/);
      expect(h.headers["accept"]).toBe("*/*");
      for (const name of ["origin", "referer", "cookie", "from"]) expect(h.headers).not.toHaveProperty(name);
      expect(h.path).not.toContain("elsewhere");
    }
  });
});
