/** public.json: how the public server describes itself, to its own pages and to whoever lists it. */
import { readFileSync } from "node:fs";
import { Ajv } from "@modelcontextprotocol/server/validators/ajv";
import { describe, expect, test } from "vitest";
import about from "../public.json" with { type: "json" };
import schema from "../public.schema.json" with { type: "json" };
import { type FakeHosts, type Instead, nameOf, warning } from "./emulator/hosts.ts";
import { program } from "./support/setup.ts";

const valid = new Ajv({ strict: false }).compile(schema);

test("is as its schema says, which misses nothing", () => {
  expect(valid(about), JSON.stringify(valid.errors)).toBe(true);
  for (const field of schema.required) expect(valid({ ...about, [field]: undefined }), field).toBe(false);
  for (const wrong of [
    { description: { ...about.description, fi: "x".repeat(101) } },
    { description: { en: "Only one language" } },
    { subdomain: "weather" },
    { examples: { ...about.examples, en: about.examples.en.slice(0, 1) } },
    { sources: [{ ...about.sources[0], licence: undefined }] },
    { check: { ...about.check, expect: [] } },
  ]) expect(valid({ ...about, ...wrong }), JSON.stringify(wrong)).toBe(false);
});

test("knows nothing of where it's listed, and says what each source allows", () => {
  const text = JSON.stringify(about);
  const hosts = new Set((text.match(/https?:\/\/[^\s")]+/g) ?? []).map((url) => new URL(url).host));
  expect(hosts).toEqual(new Set([...about.sources.map((source) => new URL(source.url).host), "creativecommons.org"]));
  const known = readFileSync("docs/sources.md", "utf8");
  for (const { name, licence } of about.sources) for (const all of [licence.en, licence.fi]) {
    const [said] = /^CC BY 4\.0 \(/.exec(all) ?? [];
    expect(said, name).toBeDefined();
    expect(known).toContain(said!.slice(0, -2));
  }
  // Any municipality or village
  expect(about.places).toEqual([]);
});

test("says before anything else that can matter in a storm: who to call, that it doesn't warn by itself, and that unread isn't none", () => {
  for (const [said, words] of [[about.about.en, ["It's no warning service", "In danger, call 112", "FMI didn't make, check or approve it"]], [about.about.fi, ["Tämä ei ole varoituspalvelu", "Soita hätätilanteessa 112", "ei ole tehnyt, tarkistanut tai hyväksynyt"]]] as const) for (const word of words) expect(said).toContain(word);
  expect(about.cannot.en).toContain("Say from an unread list that there are no warnings");
  expect(about.cannot.fi).toContain("Päätellä, ettei varoituksia ole, jos niitä ei saatu luettua");
});

describe("the question that shows whether it works", () => {
  const { check } = about;
  /** In a program that has asked nothing yet */
  async function answered(now: string, change: (hosts: FakeHosts) => void = () => undefined): Promise<boolean> {
    const { hosts, answers } = await program(now);
    change(hosts);
    const text = await answers.forecast(check.arguments).catch((err: Error) => err.message);
    return check.expect.every((said) => text.includes(said));
  }
  const all = (instead: Instead | "hang up", of: RegExp) => (hosts: FakeHosts) => (hosts.instead = (heard) => (of.test(nameOf(heard)) ? instead : undefined));

  test("is a tool's", () => expect(check.tool).toBe("weather_forecast"));

  test.each(["2026-12-24T18:00:00+02:00", "2027-01-01T00:00:00+02:00", "2027-03-28T03:30:00+03:00", "2027-07-18T15:00:00+03:00", "2027-10-31T03:30:00+02:00"])("is answered at %s, with and without warnings, and when only a part is away", async (now) => {
    expect(await answered(now)).toBe(true);
    const soon = { from: now, to: new Date(Date.parse(now) + 86_400_000).toISOString() };
    expect(await answered(now, (hosts) => (hosts.warnings = [warning(soon), warning({ ...soon, color: "red" })]))).toBe(true);
    expect(await answered(now, (hosts) => (hosts.warnings = Array.from({ length: 30 }, () => warning({ ...soon, texts: ["x".repeat(900), "x".repeat(900), "x".repeat(900)] }))))).toBe(true);
    expect(await answered(now, all("hang up", /^(meps|ecmwf|now)/))).toBe(true);
  });

  test.each<[string, Instead | "hang up"]>([
    ["nothing", "hang up"],
    ["a refusal", { status: 403 }],
    ["too many questions", { status: 429 }],
    ["an error", { status: 500 }],
    ["no such page", { status: 404 }],
    ["a web page", { body: "<html>Huoltokatko</html>" }],
  ])("isn't, when FMI answers with %s for the warnings or for the forecast", async (_, instead) => {
    for (const of of [/^warnings/, /^edited/]) expect(await answered("2027-01-11T08:00:00+02:00", all(instead, of)), String(of)).toBe(false);
  });
});
