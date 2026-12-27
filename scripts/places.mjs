/**
 * Makes src/municipalities.ts from Wikidata (CC0): the 308 municipalities of Finland,
 * their numbers, names and middles, and the region of each.
 *
 *   node scripts/places.mjs <answer.json> > src/municipalities.ts
 *
 * The answer comes from https://query.wikidata.org/sparql, asked for JSON, with this:
 *
 *   SELECT ?m ?number ?fi ?sv ?coord ?iso WHERE {
 *     ?m wdt:P31/wdt:P279* wd:Q856076 ; wdt:P1203 ?number ; wdt:P625 ?coord .
 *     ?m rdfs:label ?fi . FILTER(LANG(?fi)="fi")
 *     OPTIONAL { ?m rdfs:label ?sv . FILTER(LANG(?sv)="sv") }
 *     OPTIONAL { ?m wdt:P131 ?r . ?r wdt:P300 ?iso . FILTER(STRSTARTS(?iso,"FI-")) }
 *     FILTER NOT EXISTS { ?m wdt:P576 ?end }
 *   }
 */
import { readFileSync } from "node:fs";

/** As many as there were on 1 January 2026 */
const ALL = 308;
/** Joined to others, but Wikidata gives them a region and no end */
const JOINED = new Set(["Juankoski", "Kuorevesi", "Maaninka", "Peräseinäjoki", "Säynätsalo", "Ylihärmä"]);

const found = new Map();
for (const { number, fi, sv, coord, iso } of JSON.parse(readFileSync(process.argv[2], "utf8")).results.bindings) {
  if (!/^FI-\d\d$/.test(iso?.value ?? "") || JOINED.has(fi.value)) continue;
  const [, longitude, latitude] = /^Point\(([\d.]+) ([\d.]+)\)$/.exec(coord.value);
  const name = fi.value.replace(/^Pedersören kunta$/, "Pedersöre");
  found.set(number.value, [number.value, name, sv && sv.value !== name ? sv.value : "", Math.round(latitude * 100) / 100, Math.round(longitude * 100) / 100, iso.value]);
}
if (found.size !== ALL) throw new Error(`${found.size} municipalities, not ${ALL}: has one been joined to another?`);
const rows = [...found.values()].sort((a, b) => a[0].localeCompare(b[0]));
process.stdout.write(`/** The municipalities of Finland in 2026. Made by scripts/places.mjs from Wikidata (CC0). */

/** Its number, its names in Finnish and in Swedish when that's another, its middle, and its region's code */
export type Municipality = [number: string, fi: string, sv: string, latitude: number, longitude: number, region: string];
export const MUNICIPALITIES: Municipality[] = [
${rows.map((row) => `  ${JSON.stringify(row).replaceAll(",", ", ")},`).join("\n")}
];
`);
