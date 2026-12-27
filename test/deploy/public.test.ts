/** What the Deploy to Cloudflare button, the releases and people's copies read. */
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { parse } from "../../scripts/merge-wrangler.mjs";
import { LIMITS } from "../../src/worker/vault.ts";
import { WORDS } from "../../src/worker/words.ts";

const read = (path: string) => readFileSync(path, "utf8");
const NAME = "fi-weather-mcp-app";
const wrangler = parse(read("wrangler.jsonc"));
const pkg = JSON.parse(read("package.json"));

describe("the Deploy to Cloudflare button", () => {
  test("asks for OWNER_PIN only, prefills nothing, and says what each field is", () => {
    const asked = read(".dev.vars.example").split("\n").filter((l) => /^\s*[A-Z_]+\s*=/.test(l));
    expect(asked).toEqual(["OWNER_PIN="]);
    expect(Object.keys(pkg.cloudflare.bindings).sort()).toEqual(["OAUTH_KV", "OWNER_PIN"]);
    expect(pkg.cloudflare.bindings.OWNER_PIN.description).toContain(`at least ${LIMITS.leastPin} characters`);
    expect(LIMITS.leastPin).toBeLessThanOrEqual(6);
    expect(wrangler.vars).toBeUndefined();
  });

  // Never change these: a copy would lose its assistants, or not deploy any more
  test("makes the storage under the names that copies have", () => {
    expect(wrangler.name).toBe("fi-weather");
    expect(wrangler.kv_namespaces).toEqual([{ binding: "OAUTH_KV" }]);
    expect(wrangler.durable_objects.bindings).toEqual([{ name: "WEATHER", class_name: "Weather" }]);
    expect(wrangler.migrations).toEqual([{ tag: "v1", new_sqlite_classes: ["Weather"] }]);
  });

  test("sends requests to the sources from Finland", () => {
    expect(wrangler.placement).toEqual({ mode: "targeted", region: "gcp:europe-north1" });
  });

  test("gives an address, and keeps no logs", () => {
    expect(wrangler.workers_dev).toBe(true);
    expect(wrangler.observability).toEqual({ enabled: false, logs: { enabled: false, invocation_logs: false } });
    expect(wrangler.upload_source_maps).toBe(false);
  });

  test("runs no build of its own: Cloudflare runs a script named build before each deploy", () => {
    expect(pkg.scripts.build).toBeUndefined();
    expect(pkg.scripts.deploy).toMatch(/^node scripts\/update-bootstrap\.mjs && wrangler deploy /);
  });
});

describe("releases", () => {
  const config = JSON.parse(read("release-please-config.json"));

  test("are tagged as the update workflow looks for them", () => {
    expect(pkg.name).toBe(NAME);
    expect(config["release-type"]).toBe("node");
    expect(Object.keys(config.packages)).toEqual(["."]);
    expect(config["include-component-in-tag"]).not.toBe(false);
    expect(read(`docs/update-${NAME}.yml`)).toContain(`refs/tags/${NAME}-v$1`);
    expect(JSON.parse(read(".release-please-manifest.json"))).toEqual({ ".": pkg.version });
  });

  // People's copies have no .github/ of this repository
  test.skipIf(!existsSync(".github/workflows/release-please.yml"))("are made only here, and not published to npm", () => {
    const workflow = read(".github/workflows/release-please.yml");
    expect(workflow).toContain(`if: github.repository == 'chenhunghan/${NAME}'`);
    expect(workflow).not.toContain("npm publish");
    expect(pkg.private).toBe(true);
  });
});

describe("README.md", () => {
  const text = read("README.md");
  const links = [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]!);
  const before = text.slice(0, text.indexOf("deploy.workers.cloudflare.com"));

  test("says before how to get it that it's unofficial, no emergency service, and what it doesn't know", () => {
    for (const said of ["**Unofficial.**", "**Not for emergencies.**", "call 112", "https://en.ilmatieteenlaitos.fi/warnings", "Epävirallinen", "**“Couldn't be read” isn't “none”.**", "**It isn't a warning service.**", "**It was made in winter.**"]) expect(before).toContain(said);
    // Anybody reads this part
    expect(before.slice(before.indexOf("\n"), before.indexOf("## Two ways"))).not.toMatch(/\b(MCP|OAuth|API|endpoint|Worker|JSON|repository|deploy)\b/);
  });

  test("says what the sources learn, and on what terms they're used", () => {
    expect(text).toMatch(/FMI learns roughly where/);
    for (const said of ["CC BY 4.0", "CC0", "Koneisto/mcp-weather", "[NOTICE](NOTICE)"]) expect(text).toContain(said);
  });

  test("has the button for this repository, and links only to what's there", () => {
    expect(links).toContain(`https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/${NAME}`);
    const headings = [...text.matchAll(/^#+ (.+)$/gm)].map((m) => `#${m[1]!.toLowerCase().replace(/[^\p{L}\d -]/gu, "").replaceAll(" ", "-")}`);
    for (const link of links.filter((l) => !l.startsWith("https://"))) expect(link.startsWith("#") ? headings.includes(link) : existsSync(link.split("#")[0]!), link).toBe(true);
  });

  test("gives the names and numbers as they are", () => {
    for (const name of [WORDS.en.settings, WORDS.en.updates]) expect(text).toContain(`**${name}**`);
    expect(text).toMatch(new RegExp(`OWNER_PIN\\*\\*.*${LIMITS.leastPin} `));
    // Until the name on npm is ours, anyone could take it
    expect(text).not.toMatch(/npx (-y )?fi-weather/);
  });
});

test("what's from others has its source and licence where the licence of the program is, and in the file", () => {
  const notice = read("NOTICE");
  for (const said of ["Koneisto/mcp-weather", "Copyright (c) 2025 Koneisto", "Permission is hereby granted", "Ilmatieteen laitos", "monthly::30year", "CC BY 4.0", "src/usual.ts", "Wikidata", "CC0 1.0"]) expect(notice).toContain(said);
  for (const file of ["src/data/coverage.ts", "src/data/warnings.ts"]) {
    expect(notice).toContain(file);
    for (const said of ["Adapted from", "https://github.com/Koneisto/mcp-weather", "Copyright (c) 2025 Koneisto", "Permission is hereby granted", "THE SOFTWARE IS PROVIDED"]) expect(read(file), file).toContain(said);
  }
  expect(read("src/usual.ts")).toContain("the Finnish Meteorological Institute's open data");
  expect(read("src/usual.ts")).toContain("CC BY 4.0");
  // The readers and the table are in what's built, too
  expect(pkg.files).toContain("NOTICE");
});

test("server.json is this program, in this version, and short enough for the registry", () => {
  const server = JSON.parse(read("server.json"));
  expect(server.name).toBe(`io.github.chenhunghan/${NAME}`);
  expect(server.version).toBe(pkg.version);
  expect(server.description.length).toBeLessThanOrEqual(100);
  expect(JSON.parse(read("release-please-config.json")).packages["."]["extra-files"]).toEqual([{ type: "json", path: "server.json", jsonpath: "$.version" }]);
});
