/** Finland's municipalities, regions and seas by name, and how far things are from each other. */
import { MUNICIPALITIES, type Municipality } from "./municipalities.ts";
import { isFinnishFormOf } from "./names.ts";
import { Tell } from "./tell.ts";
import { or } from "./text.ts";

export interface Point {
  latitude: number;
  longitude: number;
}
const RADIUS_KM = 6371;
const rad = (degrees: number): number => (degrees * Math.PI) / 180;
export function kmBetween(a: Point, b: Point): number {
  const [dLat, dLng] = [rad(b.latitude - a.latitude), rad(b.longitude - a.longitude)];
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * RADIUS_KM * Math.asin(Math.sqrt(h)));
}
export function nearest<T extends Point>(all: T[], to: Point): { one: T; km: number } | undefined {
  let best: { one: T; km: number } | undefined;
  for (const one of all) {
    const km = kmBetween(one, to);
    if (!best || km < best.km) best = { one, km };
  }
  return best;
}

/** The square of 0.1 degrees that it's in, counted from 0° */
export const gridOf = (degrees: number): number => Math.round(degrees * 10);
/** What leaves this server, and what's kept: the middle of a square of about 5 by 11 km */
export const rounded = ({ latitude, longitude }: Point): Point => ({ latitude: gridOf(latitude) / 10, longitude: gridOf(longitude) / 10 });

type Names = [fi: string, sv: string, en: string];
/** By their codes in ISO 3166-2, which FMI's warnings have too */
export const REGIONS: Record<string, Names> = {
  "FI-01": ["Ahvenanmaa", "Åland", "Åland Islands"],
  "FI-02": ["Etelä-Karjala", "Södra Karelen", "South Karelia"],
  "FI-03": ["Etelä-Pohjanmaa", "Södra Österbotten", "South Ostrobothnia"],
  "FI-04": ["Etelä-Savo", "Södra Savolax", "South Savo"],
  "FI-05": ["Kainuu", "Kajanaland", "Kainuu"],
  "FI-06": ["Kanta-Häme", "Egentliga Tavastland", "Tavastia Proper"],
  "FI-07": ["Keski-Pohjanmaa", "Mellersta Österbotten", "Central Ostrobothnia"],
  "FI-08": ["Keski-Suomi", "Mellersta Finland", "Central Finland"],
  "FI-09": ["Kymenlaakso", "Kymmenedalen", "Kymenlaakso"],
  "FI-10": ["Lappi", "Lappland", "Lapland"],
  "FI-11": ["Pirkanmaa", "Birkaland", "Pirkanmaa"],
  "FI-12": ["Pohjanmaa", "Österbotten", "Ostrobothnia"],
  "FI-13": ["Pohjois-Karjala", "Norra Karelen", "North Karelia"],
  "FI-14": ["Pohjois-Pohjanmaa", "Norra Österbotten", "North Ostrobothnia"],
  "FI-15": ["Pohjois-Savo", "Norra Savolax", "North Savo"],
  "FI-16": ["Päijät-Häme", "Päijänne-Tavastland", "Päijänne Tavastia"],
  "FI-17": ["Satakunta", "Satakunta", "Satakunta"],
  "FI-18": ["Uusimaa", "Nyland", "Uusimaa"],
  "FI-19": ["Varsinais-Suomi", "Egentliga Finland", "Southwest Finland"],
};
/** As FMI's warnings divide them, each with a point in it, and the code that FMI gave it where that was seen. A whole sea is all that its name is in */
const SEAS: { names: Names; whole: Names; at: Point; code?: string }[] = [
  { names: ["Perämeren pohjoisosa", "Norra Bottenviken", "Northern Bay of Bothnia"], whole: ["Perämeri", "Bottenviken", "Bay of Bothnia"], at: { latitude: 65.2, longitude: 24.2 }, code: "B1N" },
  { names: ["Perämeren eteläosa", "Södra Bottenviken", "Southern Bay of Bothnia"], whole: ["Perämeri", "Bottenviken", "Bay of Bothnia"], at: { latitude: 64.2, longitude: 22.8 } },
  { names: ["Merenkurkku", "Kvarken", "The Quark"], whole: ["Merenkurkku", "Kvarken", "Kvarken"], at: { latitude: 63.4, longitude: 20.7 } },
  { names: ["Selkämeren pohjoisosa", "Norra Bottenhavet", "Northern Sea of Bothnia"], whole: ["Selkämeri", "Bottenhavet", "Sea of Bothnia"], at: { latitude: 62.4, longitude: 20.5 }, code: "B3N" },
  { names: ["Selkämeren eteläosa", "Södra Bottenhavet", "Southern Sea of Bothnia"], whole: ["Selkämeri", "Bottenhavet", "Sea of Bothnia"], at: { latitude: 61.2, longitude: 20.3 }, code: "B3S" },
  { names: ["Ahvenanmeri", "Ålands hav", "Sea of Åland"], whole: ["Ahvenanmeri", "Ålands hav", "Sea of Åland"], at: { latitude: 60.0, longitude: 19.3 }, code: "B4W" },
  { names: ["Saaristomeri", "Skärgårdshavet", "Sea of Archipelago"], whole: ["Saaristomeri", "Skärgårdshavet", "Archipelago Sea"], at: { latitude: 60.0, longitude: 21.3 }, code: "B4E" },
  { names: ["Pohjois-Itämeren itäosa", "Norra Östersjön östra delen", "Eastern part of Northern Baltic"], whole: ["Pohjois-Itämeri", "Norra Östersjön", "Northern Baltic"], at: { latitude: 59.3, longitude: 21.5 }, code: "B7E" },
  { names: ["Pohjois-Itämeren länsiosa", "Norra Östersjön västra delen", "Western part of Northern Baltic"], whole: ["Pohjois-Itämeri", "Norra Östersjön", "Northern Baltic"], at: { latitude: 59.3, longitude: 19.8 }, code: "B7W" },
  { names: ["Suomenlahden länsiosa", "Västra Finska viken", "Western Gulf of Finland"], whole: ["Suomenlahti", "Finska viken", "Gulf of Finland"], at: { latitude: 59.8, longitude: 24.0 }, code: "B5W" },
  { names: ["Suomenlahden itäosa", "Östra Finska viken", "Eastern Gulf of Finland"], whole: ["Suomenlahti", "Finska viken", "Gulf of Finland"], at: { latitude: 60.1, longitude: 26.5 }, code: "B5E" },
  // The only lake that was seen
  { names: ["Saimaan eteläosa", "Södra Saimen", "Southern Lake Saimaa"], whole: ["Saimaan eteläosa", "Södra Saimen", "Southern Lake Saimaa"], at: { latitude: 61.2, longitude: 28.3 } },
];

export const plain = (name: string): string => name.normalize("NFC").trim().replace(/\s+/g, " ").toLocaleLowerCase("fi");
const isNamed = (names: string[], asked: string): boolean => names.some((name) => name !== "" && plain(name) === asked);

/** The country itself, in the words that people use for all of it */
const COUNTRY = new Set(["finland", "suomi", "suomessa", "koko suomi", "koko suomessa", "koko maa", "koko maassa", "all of finland", "whole finland", "the whole country", "whole country", "hela finland", "hela landet", "i hela landet", "i finland", "in finland"]);
export const isCountry = (asked: string | null | undefined): boolean => COUNTRY.has(plain(asked ?? "").replace(/[.!?]+$/, ""));

/** Names that people use and the table doesn't have, by the municipality's number */
const ALSO: Record<string, string[]> = { "284": ["Koski", "Koski T.l.", "Koski Tl."] };
/** By its own names, then without "the town of", and then with a Finnish ending. Two that fit are asked about */
export function municipalityOf(asked: string): Municipality | undefined {
  const exact = (name: string) => MUNICIPALITIES.find(([number, fi, sv]) => isNamed([fi, sv, ...(ALSO[number] ?? [])], name));
  const name = plain(asked);
  const short = name.replace(/ (?:kaupunki|kunta|stad|kommun|municipality)$|^(?:city|town|municipality) of /, "");
  const found = exact(name) ?? exact(short);
  if (found) return found;
  const fitting = MUNICIPALITIES.filter(([, fi]) => isFinnishFormOf(plain(fi), short));
  if (fitting.length > 1) throw new Tell(`Which one is meant: ${or(fitting.map(([, fi]) => fi))}? Give its name without an ending.`);
  return fitting[0];
}

/** Where somebody asks about. Its point is never finer than a square */
export interface Where extends Point {
  /** For the answer: "Tampere", or "the place you asked about" */
  name: string;
  /** Its region's and its municipality's codes, when it's a municipality that was asked about */
  codes?: string[];
  /** … and their names. FMI's area can have the one and not the other */
  names?: string[];
}
/** For warnings also a whole region or a sea */
export interface Whole {
  name: string;
  codes: string[];
  /** FMI's names of it */
  names: string[];
  points: Point[];
  /** A sea, a lake or another area of FMI's, and not a region */
  isArea?: true;
}
export interface Asked {
  place?: string | null | undefined;
  latitude?: number | "" | null | undefined;
  longitude?: number | "" | null | undefined;
}

export const ONLY_FINLAND = "This server knows only Finland's weather.";
const isFinnish = ({ latitude, longitude }: Point): boolean => latitude >= 59 && latitude <= 70.2 && longitude >= 19 && longitude <= 31.7;
/** So long a name can be */
export const NAME_AT_MOST = 60;
/** Letters of any language, and what stands in names. FMI is asked with it, so nothing else is let through */
const NAME = /^[\p{L}\p{M}][\p{L}\p{M}\d .'’,()/-]*$/u;

/** What FMI's warnings can call a municipality: by itself, or its region */
export const inWarnings = ([number, fi, sv, , , region]: Municipality) => ({ codes: [number, region], names: [fi, sv, ...REGIONS[region]!].filter(Boolean) });
/** All that this server says of the country after a name */
const withoutCountry = (name: string): string => name.replace(/\s+/g, " ").replace(/,\s*(?:finland|suomi)\s*$/i, "").trim();
const isIt = (names: string[], asked: string): boolean => isNamed(names, asked) || isFinnishFormOf(plain(names[0]!), asked);
const regionOf = (asked: string): string | undefined => Object.entries(REGIONS).find(([, names]) => isIt(names, asked))?.[0];
/** "Tampere, Pirkanmaa" is Tampere. Undefined when it isn't a municipality and a region */
function withRegion(asked: string): Municipality | undefined {
  const [, first = "", last = ""] = /^([^,]+),([^,]+)$/.exec(asked) ?? [];
  const region = regionOf(plain(last));
  const found = region && municipalityOf(first);
  if (!found) return undefined;
  if (found[5] !== region) throw new Tell(`${found[1]} is in ${REGIONS[found[5]]![2]}, not in ${REGIONS[region]![2]}. Which one is meant? For a village with that name, give its municipality after a comma.`);
  return found;
}

/** Undefined when nothing was given, and a text when it's a name that isn't a municipality's */
export function whereIs({ place, latitude, longitude }: Asked): Where | string | undefined {
  const name = withoutCountry(place ?? "");
  const given = [latitude, longitude].filter((n): n is number => typeof n === "number");
  if (name && given.length) throw new Tell("Give a place or coordinates, not both.");
  if (given.length === 1) throw new Tell("Give both the latitude and the longitude.");
  if (given.length) {
    const point = { latitude: given[0]!, longitude: given[1]! };
    if (!isFinnish(point)) throw new Tell(`${ONLY_FINLAND} Those coordinates aren't in it: latitude is from 59 to 70.2 there, and longitude from 19 to 31.7.`);
    return { ...rounded(point), name: "the place you asked about" };
  }
  if (!name) return undefined;
  const found = municipalityOf(name) ?? withRegion(name);
  if (found) {
    const [, fi, , lat, lng] = found;
    return { ...rounded({ latitude: lat, longitude: lng }), name: fi, ...inWarnings(found) };
  }
  if (!NAME.test(name)) throw new Tell(`That isn't a name of a place. Give a municipality or a village in Finland, or coordinates.`);
  return name;
}

/** A region or a sea of this name */
export function wholeOf(asked: string | null | undefined): Whole | undefined {
  const name = plain(withoutCountry(asked ?? ""));
  if (!name) return undefined;
  const region = regionOf(name);
  if (region) {
    const inside = MUNICIPALITIES.filter((m) => m[5] === region);
    return { name: REGIONS[region]![2], codes: [region, ...inside.map(([number]) => number)], names: [...REGIONS[region]!, ...inside.flatMap(([, fi, sv]) => [fi, sv].filter(Boolean))], points: inside.map(([, , , latitude, longitude]) => ({ latitude, longitude })) };
  }
  const seas = SEAS.filter(({ names, whole }) => isIt(names, name) || isIt(whole, name));
  if (!seas.length) return undefined;
  return { name: seas.length > 1 ? seas[0]!.whole[2] : seas[0]!.names[2], codes: seas.flatMap(({ code }) => code ?? []), names: seas.flatMap(({ names }) => names), points: seas.map(({ at }) => at), isArea: true };
}
/** One of the areas that FMI's warnings name now, whatever it is */
export function areaOf(asked: string, areas: Names[]): Whole | undefined {
  const names = areas.find((names) => isIt(names, plain(withoutCountry(asked))));
  return names && { name: names[2], codes: [], names, points: [], isArea: true };
}
