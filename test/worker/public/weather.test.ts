/** What's only this project's in its public server: the same tools and answers as a person's own, what one caller with many places leaves for the others, and what's told of who asked. */
import { readFileSync } from "node:fs";
import type { Client } from "@modelcontextprotocol/client";
import { describe, expect, test, vi } from "vitest";
import about from "../../../public.json" with { type: "json" };
import { Gate, HOSTS, HOUR, PATIENCE } from "../../../src/data/gate.ts";
import { KEPT, MOST, serverOver, SOURCES } from "../../../src/public/own.ts";
import { askingFor, groupOf, SharedKept, turns } from "../../../src/public/sharing.ts";
import { ALERTS, nameOf, OPEN_DATA, warning } from "../../emulator/hosts.ts";
import { call, computer } from "../../support/computer.ts";
import { publicServer } from "../../support/public.ts";
import { memory, onDisk, timed } from "../../support/setup.ts";

const JANUARY = "2027-01-11T08:00:00+02:00";
/** Each in another square */
const spot = (i: number) => ({ latitude: 61 + Math.floor(i / 50) / 10, longitude: 23 + (i % 50) / 10 });
const QUESTIONS: [string, Record<string, unknown>][] = [["forecast", { place: "Oulu" }], ["forecast", { place: "Oulu", day: "tomorrow" }], ["forecast", spot(7)], ["forecast", { place: "Nuorgam" }], ["forecast", { place: "Paris" }], ["usual", { place: "Tampere" }], ["usual", spot(7)], ["warnings", {}], ["warnings", { place: "Lapland" }]];
const FORECAST = HOSTS.forecast.id;
const MODELS = HOSTS.models.id;

/** The public server's parts, with a clock that runs as fast as it can */
const parts = (takes: (host: string) => number | undefined = () => 0) => {
  const { database } = memory();
  const at = timed(JANUARY, takes, (send) => {
    const gate = new Gate(new SharedKept(database, undefined, Date.now), send, turns());
    serverOver(gate);
    return gate;
  });
  const heard = (what: RegExp) => at.hosts.asked.filter((name) => what.test(name)).length;
  return { ...at, ask: (caller: string, name: string, args: object) => askingFor(caller, () => at.ask(name, args)), heard, written: () => database.all("SELECT name FROM kept").map(({ name }) => String(name)) };
};
/** Each in another of the 64 groups */
const CALLERS = Array.from({ length: 250 }, (_, i) => `198.51.100.${i}`).filter((a, i, all) => all.findIndex((b) => groupOf(b) === groupOf(a)) === i);

test("has the same tools as a person's own server, and gives the same answers", async () => {
  const [here, at] = [await computer(), await publicServer()];
  const soon = { from: new Date(Date.now() + HOUR).toISOString(), to: new Date(Date.now() + 20 * HOUR).toISOString() };
  for (const { hosts } of [here, at]) hosts.warnings = [warning(soon)];
  const [mine, theirs] = [await here.assistant(), await at.assistant()];
  expect((await theirs.listTools()).tools).toEqual((await mine.listTools()).tools);
  expect(theirs.getInstructions()).toBe(mine.getInstructions());
  const answers = async (client: Client) => {
    const all: string[] = [];
    // The ten minutes and the hour can pass between the two
    for (const [name, args] of QUESTIONS) all.push((await call(client, name, args)).replace(/\d\d:\d\d/g, "hh:mm"));
    return all;
  };
  const all = await answers(theirs);
  expect(all).toEqual(await answers(mine));
  expect(all.filter((text) => text.includes("Source: Finnish Meteorological Institute, CC BY 4.0"))).toHaveLength(8);
  // The words on its page are the server's too
  expect(theirs.getServerVersion()!.title).toBe(about.title.en);
});

test("one caller with many places leaves a part of the forecasts for the others, also after the server has ended, and everybody has the warnings", async () => {
  const at = await publicServer();
  const source = SOURCES.find(({ id }) => id === FORECAST)!;
  let greedy = await at.assistant("192.0.2.1");
  const said: string[] = [];
  // One request for each place, and two for the models
  for (let i = 0; i <= source.most / 2; i++) said.push(await call(greedy, "forecast", spot(i)));
  for (const text of said.slice(0, -1)) expect(text).toContain("FMI's forecast, read at most an hour ago:");
  const no = /\nNO FORECAST for the place you asked about\. FMI's forecast is asked at most 180 times an hour\. Your assistant's internet address, and addresses counted together with yours, have used their share, and the rest is for others\. Ask again after \d\d:\d\d\./;
  expect(said.at(-1)).toMatch(no);
  expect(said.at(-1)).toMatch(/^No FMI warning for /);
  const asked = () => [/^edited /, /^(?:meps|ecmwf) /].map((what) => at.hosts.asked.filter((name) => what.test(name)).length);
  expect(asked()).toEqual([90, 60]);
  // The models' share is smaller, and without it only the comparison is missing
  expect(said[29]).toMatch(/\nThe models show about the same: /);
  expect(said[30]).toMatch(/\nTomorrow, [^]+Not compared: FMI's model MEPS couldn't be read; the European ECMWF couldn't be read\./);

  await at.evict();
  greedy = await at.assistant("192.0.2.1");
  expect(await call(greedy, "forecast", spot(160))).toMatch(no);
  const other = await at.assistant("198.51.100.7");
  expect(await call(other, "forecast", spot(160))).toContain("FMI's forecast, read at most an hour ago:");
  // Then it's there for everyone, also for who's in the same square
  expect(await call(greedy, "forecast", spot(160))).toContain("FMI's forecast, read at most an hour ago:");
  const { latitude, longitude } = spot(160);
  expect(await call(greedy, "forecast", { latitude: latitude + 0.04, longitude: longitude - 0.04 })).toContain("FMI's forecast, read at most an hour ago:");
  expect(asked()).toEqual([91, 62]);
  expect(at.hosts.asked.filter((name) => name === "warnings short")).toHaveLength(1);
});

test("the texts say the numbers that hold", () => {
  const gate = { forAll: undefined } as unknown as Gate;
  serverOver(gate);
  const [most, models] = [gate.forAll![FORECAST]!, gate.forAll![MODELS]!];
  const [security, sources, own] = ["SECURITY.md", "docs/sources.md", "src/public/own.ts"].map((path) => readFileSync(path, "utf8")) as [string, string, string];
  expect(security).toContain(`at most ${most} times an hour, and ${models} times for the models. The other limits are the same.`);
  expect(security).toContain(`In an hour it asks at most ${HOSTS.warnings.most} times for warnings, ${HOSTS.stations.most} times for measurements, ${HOSTS.forecast.most} times for forecasts and ${HOSTS.models.most} times for the models`);
  expect(security).toContain(`One address gets ${MOST.inMinute} requests a minute. All together get ${MOST.fromAll.toLocaleString("en")} an hour`);
  const alike = HOSTS.warnings.most + HOSTS.stations.most;
  for (const [who, hour] of [["A person's own server", alike + HOSTS.forecast.most + HOSTS.models.most], ["The public server", alike + most + models]] as const) {
    expect(sources).toContain(`| ${who}, at most | ${hour} | ${(24 * hour).toLocaleString("en")} |`);
    // FMI allows 20,000 a day and 600 in 5 minutes
    expect(24 * hour).toBeLessThan(20_000 / 2);
    expect(hour).toBeLessThanOrEqual(400);
  }
  expect(own).toContain(`these are ${(24 * (most + models)).toLocaleString("en")}, of the 20,000 that FMI allows`);
  // So long an area can be seen by whoever runs the server
  expect(HOSTS.forecast.lasts).toBe(12 * HOUR);
  for (const [text, said] of [[KEPT.en, "deleted 12 hours after they were last looked up"], [KEPT.fi, "poistetaan 12 tunnin kuluttua viimeisestä hausta"], [security, "and a village's place under its name, for 12 hours"]] as const) expect(text).toContain(said);
  expect([about.limits.en, about.limits.fi]).toEqual([
    expect.stringContaining(`Forecasts are read at most ${most} times an hour, and the models that they're compared with ${models} times`),
    expect.stringContaining(`Ennusteita haetaan enintään ${most} kertaa tunnissa ja vertailumalleja ${models} kertaa`),
  ]);
  for (const text of [about.limits.en, about.limits.fi]) expect(text).toContain(String(MOST.inMinute));
});

describe("the sources' hours", () => {
  test("what's alike for everybody fits into one, also when FMI makes a new list all the time, so everyone has it", async () => {
    const { ask, all, heard, hosts } = parts();
    hosts.warnings = [warning()];
    for (let minute = 0; minute < 60; minute++) {
      hosts.update++;
      for (const caller of CALLERS.slice(0, 3)) {
        const [warnings, usual, forecast] = await all([ask(caller, "warnings", {}), ask(caller, "usual", { place: "Tampere" }), ask(caller, "forecast", { place: "Tampere" })]);
        expect(warnings!.text).toMatch(/^1 warning for Finland/);
        for (const { text } of [usual!, forecast!]) expect(text).not.toMatch(/couldn't|not known|used their share|times in the last hour/);
      }
      await vi.advanceTimersByTimeAsync(60_000);
    }
    const [warnings, stations] = [heard(/^warnings/), heard(/^(now|past)$/)];
    expect([warnings, stations]).toEqual([24, 7]);
    expect(warnings).toBeLessThan(HOSTS.warnings.most);
    expect(stations).toBeLessThan(HOSTS.stations.most);
    for (const { id, alike } of SOURCES) expect([id, alike]).toEqual([id, ![FORECAST, MODELS].includes(id as never)]);
  });

  test("nothing is written down of who made it ask these, and of a forecast it is, as SECURITY.md says", async () => {
    const { ask, all, written } = parts();
    await all([ask(CALLERS[0]!, "warnings", {})]);
    expect(written()).toContain(`times asked ${HOSTS.warnings.id}`);
    expect(written().filter((row) => / by /.test(row))).toEqual([]);
    await all([ask(CALLERS[0]!, "forecast", { place: "Vaasa" })]);
    expect(written()).toContain(`times asked ${HOSTS.stations.id}`);
    expect(written().filter((row) => / by /.test(row))).toEqual([`times asked ${FORECAST} by ${groupOf(CALLERS[0]!)}`, `times asked ${MODELS} by ${groupOf(CALLERS[0]!)}`]);
    const security = readFileSync("SECURITY.md", "utf8");
    expect(security).toContain("made it ask for a forecast or a model,**");
    expect(security).toContain("For warnings and measurements nothing is written down");
  });

  test("forecasts are read for more places than by one person, and 180 an hour at most, whoever asks, and 120 of the models", async () => {
    const { ask, all, heard } = parts();
    let i = 0;
    for (const caller of CALLERS.slice(0, 9)) for (let n = 0; n < 60; n++) await all([ask(caller, "forecast", spot(i++))]);
    expect([heard(/^(?:place|edited) /), heard(/^(?:meps|ecmwf) /)]).toEqual([180, 120]);
    // A person's own server asks as before
    expect([HOSTS.forecast.most, HOSTS.models.most]).toEqual([60, 40]);
    const { text } = (await all([ask("a new one", "forecast", spot(999))]))[0]!;
    expect(text).toContain("FMI's forecast has been asked 180 times in the last hour, the most this server does.");
    expect(text).toMatch(/^No FMI warning for /);
  });
});

describe("when many ask at once", () => {
  test.each([3_000, 19_000, undefined])("and each request takes %s ms, every question ends in time, and nobody is left out for somebody else's questions", async (ms) => {
    const { ask, all, hosts } = parts(() => ms);
    hosts.warnings = [warning()];
    const [greedy, ...others] = CALLERS.slice(0, 7);
    const answers = await all([
      ...Array.from({ length: 12 }, (_, i) => ask(greedy!, "forecast", spot(i))),
      ...others.map((caller, i) => ask(caller, "forecast", spot(100 + i))),
    ]);
    for (const { after } of answers) expect(after).toBeLessThanOrEqual((PATIENCE + 20_000) / 1000);
    for (const { text } of answers) expect(text).toMatch(ms ? /^WARNING for |^No FMI warning for / : /^WARNINGS COULDN'T BE READ\. That doesn't mean that there are none\./);
    if (ms === 3_000) expect(answers.slice(12).filter(({ text }) => text.includes("FMI's forecast, read at most an hour ago:"))).toHaveLength(6);
  });
});

// Finland has about 6,000 squares, and whoever has used up its share gets only those that somebody asked about
test("what's kept of a place never tells when somebody else asked, and is told for 12 hours at most", async () => {
  const { ask, all, hosts } = parts();
  const [one, other] = CALLERS as [string, string];
  const say = async (caller: string, tool: string, args: object) => (await all([ask(caller, tool, args)]))[0]!.text;
  const wait = (minutes: number) => vi.advanceTimersByTimeAsync(minutes * 60_000);
  await wait(7);
  await say(one, "forecast", spot(3));
  await wait(20);
  /** 08:07, in any form */
  const told = /0?8[:.]07/;
  const early = await say(other, "forecast", spot(3));
  expect(early).toContain("FMI's forecast, read at most an hour ago:");
  expect(early).not.toMatch(told);
  await wait(11 * 60 + 30);
  hosts.usual = ({ path }) => ({ status: path.includes("cap") ? 404 : 500 });
  for (const tool of ["forecast", "usual"]) {
    const text = await say(other, tool, spot(3));
    expect(text, tool).toMatch(/at most 12 hours ago/);
    expect(text, tool).toContain("It's asked again within 20 minutes.");
    expect(text, tool).not.toMatch(told);
    // Two questions have failed by now, so all forecasts rest. That time is about all of them, and not about this place
    expect(await say(one, tool, spot(3)), tool).not.toMatch(told);
    await wait(3);
  }
  await wait(8);
  expect(await say(other, "forecast", spot(3))).not.toContain("°C,");
});

test("what's kept shows the area and a village, as the page says, but never the place that was asked about, nor a municipality's name", async () => {
  const at = await publicServer();
  const client = await at.assistant("192.0.2.1");
  await call(client, "forecast", { latitude: 62.2437, longitude: 25.7561 });
  await call(client, "forecast", { place: "Nuorgam" });
  await call(client, "forecast", { place: "Uleåborg" });
  await call(client, "forecast", { place: "Lohikäärmesaari" });
  for (const heard of at.hosts.heard) expect(decodeURIComponent(heard.path)).not.toMatch(/62\.24|25\.7|uleåborg|oulu/i);
  expect(at.hosts.asked).toContain("edited 62.2,25.8");
  expect(at.hosts.heard.every((h) => [ALERTS, OPEN_DATA].includes(h.host))).toBe(true);
  expect(at.hosts.heard.filter((h) => nameOf(h).startsWith("place"))).toHaveLength(2);
  await at.mf.dispose();
  const saved = onDisk(at.folder);
  for (const kept of ["edited 62.2 25.8", "spot nuorgam"]) expect(saved).toContain(kept);
  for (const finer of ["62.24", "25.75", "25.76", "192.0.2.1", "Uleåborg", "uleaborg", "Lohik", "lohik"]) expect(saved, finer).not.toContain(Buffer.from(finer).toString("latin1"));
  // A tenth of a degree is 11 km to the north, and from Hanko to Utsjoki 6 to 4 to the east
  const east = [59.8, 70].map((latitude) => Math.round(11.12 * Math.cos((latitude * Math.PI) / 180)));
  expect(east).toEqual([6, 4]);
  expect([KEPT.en, KEPT.fi]).toEqual([expect.stringContaining("about 5 by 11 kilometres"), expect.stringContaining("noin 5 × 11 kilometrin")]);
  for (const text of [KEPT.en, KEPT.fi]) expect(text).toMatch(/The name of a village is looked up and kept too, but that of a municipality isn't\.|Myös kylän nimi haetaan ja säilytetään, mutta kunnan nimeä ei\./);
  expect(readFileSync("SECURITY.md", "utf8")).toContain("So whoever runs the server can see which areas and villages somebody asked about");
});
