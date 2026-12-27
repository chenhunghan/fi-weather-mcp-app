/** Names of places, and which one of FMI's squares, stations and warnings belongs to them. */
import { describe, expect, test } from "vitest";
import { MUNICIPALITIES } from "../src/municipalities.ts";
import { isFinnishFormOf } from "../src/names.ts";
import { isCountry, kmBetween, municipalityOf, nearest, plain, REGIONS, rounded, whereIs, wholeOf } from "../src/places.ts";

describe("a municipality", () => {
  test("is found by its Finnish and its Swedish name, however it's written, and also with the country", () => {
    for (const [asked, name, codes] of [["tampere", "Tampere", ["837", "FI-11"]], [" TAMMERFORS ", "Tampere", ["837", "FI-11"]], ["A\u030Abo", "Turku", ["853", "FI-19"]], ["Oulu, Finland", "Oulu", ["564", "FI-14"]], ["Utsjoki,suomi", "Utsjoki", ["890", "FI-10"]], ["Mariehamn", "Maarianhamina", ["478", "FI-01"]]] as const) {
      expect(whereIs({ place: asked, latitude: null, longitude: "" })).toMatchObject({ name, codes });
    }
    expect(whereIs({ place: "Tampere" })).toEqual({ latitude: 61.5, longitude: 23.8, name: "Tampere", codes: ["837", "FI-11"], names: ["Tampere", "Tammerfors", "Pirkanmaa", "Birkaland", "Pirkanmaa"] });
  });
  test("can have its region after it, and one that doesn't fit is asked about", () => {
    for (const [asked, name] of [["Tampere, Pirkanmaa", "Tampere"], ["Helsinki, Uusimaa", "Helsinki"], ["Helsingfors,Nyland", "Helsinki"], ["Tampereella, Pirkanmaalla", "Tampere"], ["Turku, Southwest Finland, Finland", "Turku"], ["Rovaniemi, Lapland", "Rovaniemi"]] as const) expect(whereIs({ place: asked }), asked).toMatchObject({ name });
    expect(() => whereIs({ place: "Tampere, Lapland" })).toThrow("Tampere is in Pirkanmaa, not in Lapland. Which one is meant? For a village with that name, give its municipality after a comma.");
    // FMI is asked about a village as before
    for (const asked of ["Koskela, Oulu", "Koskela, Uusimaa", "Koski, Salo"]) expect(whereIs({ place: asked })).toBe(asked);
    expect(wholeOf("Lapland, Finland")?.name).toBe("Lapland");
  });
  test("is one of 308, each once, in Finland and in one of the 19 regions", () => {
    expect(MUNICIPALITIES).toHaveLength(308);
    expect(new Set(MUNICIPALITIES.map(([number]) => number)).size).toBe(308);
    expect(new Set(MUNICIPALITIES.map((m) => m[5]))).toEqual(new Set(Object.keys(REGIONS)));
    for (const [number, name, , latitude, longitude] of MUNICIPALITIES) {
      expect(number).toMatch(/^\d{3}$/);
      expect(whereIs({ latitude, longitude }), name).toBeDefined();
      // By name it's itself, and no other
      expect(whereIs({ place: name }), name).toMatchObject({ codes: [number, expect.any(String)] });
    }
  });
});

describe("a name with a Finnish ending", () => {
  test("is the municipality's, and so are its official names", () => {
    const forms: Record<string, string[]> = {
      Tampere: ["Tampereella", "Tampereelle", "Tampereen", "Tampereelta", "Tampereen kaupunki"],
      Helsinki: ["Helsingissä", "Helsingin", "Helsinkiin", "Helsingistä", "Helsingfors stad"],
      Oulu: ["Oulussa", "Ouluun"],
      Turku: ["Turussa", "Turkuun", "Turun"],
      Espoo: ["Espoossa", "Espooseen"],
      Vantaa: ["Vantaalla"],
      Rovaniemi: ["Rovaniemellä"],
      Lahti: ["Lahdessa", "Lahteen"],
      Kotka: ["Kotkassa"],
      Pori: ["Porissa"],
      Rauma: ["Raumalla"],
      Seinäjoki: ["Seinäjoella"],
      Jyväskylä: ["Jyväskylässä"],
      Kuopio: ["Kuopiossa"],
      Lappeenranta: ["Lappeenrannassa", "Lappeenrantaan"],
      Mikkeli: ["Mikkelissä"],
      Vaasa: ["Vaasassa"],
      Hanko: ["Hangossa"],
      Parainen: ["Paraisilla"],
      Kauniainen: ["Kauniaisissa", "Kauniaisten"],
      Uusikaupunki: ["Uudessakaupungissa", "Uudenkaupungin"],
      Kristiinankaupunki: ["Kristiinankaupungissa"],
      Uusikaarlepyy: ["Uudessakaarlepyyssä"],
      Alavus: ["Alavudella"],
      Kannus: ["Kannuksessa"],
      Varkaus: ["Varkaudessa"],
      Virrat: ["Virroilla"],
      Pihtipudas: ["Pihtiputaalla"],
      Punkalaidun: ["Punkalaitumella"],
      Nurmes: ["Nurmeksessa"],
      Muhos: ["Muhoksella"],
      Ii: ["Iissä", "Iin"],
      Kemi: ["Kemissä"],
      Kemijärvi: ["Kemijärvellä"],
      Salla: ["Sallassa"],
      Salo: ["Salossa"],
      Vihti: ["Vihdissä"],
      Lieto: ["Liedossa"],
      Hailuoto: ["Hailuodossa"],
      Pyhäntä: ["Pyhännällä"],
      Vesanto: ["Vesannolla"],
      Outokumpu: ["Outokummussa"],
      Harjavalta: ["Harjavallassa"],
      Leppävirta: ["Leppävirralla"],
      Petäjävesi: ["Petäjävedellä"],
      Orivesi: ["Orivedellä"],
      Kokemäki: ["Kokemäellä"],
      Liminka: ["Limingassa"],
      Loppi: ["Lopella"],
      Toholampi: ["Toholammilla"],
      Kitee: ["Kiteellä"],
      Raahe: ["Raahessa"],
      Hankasalmi: ["Hankasalmella"],
      Keuruu: ["Keuruulla"],
      Ikaalinen: ["Ikaalisissa"],
      Utsjoki: ["Utsjoella"],
      Inari: ["Inarissa"],
      Enontekiö: ["Enontekiöllä"],
      Kuhmo: ["Kuhmossa"],
      Savonlinna: ["Savonlinnassa"],
      Juuka: ["Juuassa"],
      Luhanka: ["Luhangassa"],
      Puolanka: ["Puolangalla"],
      Maarianhamina: ["Maarianhaminassa"],
      Pedersöre: ["Pedersören kunta", "Pedersöre kommun"],
      "Koski Tl": ["Koski"],
      Akaa: ["Akaalla"],
      Lempäälä: ["Lempäälässä"],
      Ylöjärvi: ["Ylöjärvellä"],
      "Mänttä-Vilppula": ["Mänttä-Vilppulassa"],
      Porvoo: ["Porvoossa"],
      Raasepori: ["Raaseporissa"],
      Kirkkonummi: ["Kirkkonummella"],
    };
    for (const [name, all] of Object.entries(forms)) for (const form of all) expect(municipalityOf(form)?.[1], form).toBe(name);
    for (const [form, name] of [["Lapissa", "Lapland"], ["Uudellamaalla", "Uusimaa"], ["Varsinais-Suomessa", "Southwest Finland"], ["Perämerellä", "Bay of Bothnia"], ["Suomenlahdella", "Gulf of Finland"]] as const) expect(wholeOf(form)?.name, form).toBe(name);
  });
  test("is nobody else's: no municipality's own name is taken for another one's, and none has the forms of two", () => {
    const names = MUNICIPALITIES.map(([, fi]) => plain(fi));
    for (const name of names) for (const end of ["", "ssa", "sta", "lla", "lta", "lle", "n"]) {
      const asked = `${name}${end}`;
      const fitting = names.filter((other) => other === asked || isFinnishFormOf(other, asked));
      expect(fitting.length, `${asked}: ${fitting.join()}`).toBeLessThanOrEqual(1);
    }
  });
  test("isn't taken for a municipality's when it isn't one", () => {
    for (const name of ["Nuorgamissa", "Koskela", "Koskelassa", "Nuorgam", "Tampere-talo", "Oulunsalo", "Kuusen", "Tampereonssa"]) expect(municipalityOf(name), name).toBeUndefined();
  });
});

describe("the whole country", () => {
  test("has its names, and a village called something else isn't it", () => {
    for (const name of ["Finland", "Suomi", "koko Suomi", "KOKO MAA", " all of Finland ", "hela Finland"]) expect(isCountry(name), name).toBe(true);
    for (const name of ["Suomussalmi", "Keski-Suomi", "", null, undefined, "Suomenniemi"]) expect(isCountry(name)).toBe(false);
  });
});

describe("where somebody asks about", () => {
  test("is never finer than a square of 0.1 degrees", () => {
    expect(rounded({ latitude: 62.2437, longitude: 25.7561 })).toEqual({ latitude: 62.2, longitude: 25.8 });
    expect(whereIs({ place: "", latitude: 62.2437, longitude: 25.7561 })).toEqual({ latitude: 62.2, longitude: 25.8, name: "the place you asked about" });
  });
  test("is nowhere when nothing was given, also as null and as an empty text", () => {
    for (const none of [{}, { place: null, latitude: null, longitude: null }, { place: " ", latitude: "", longitude: "" }] as const) expect(whereIs(none)).toBeUndefined();
  });
  test("is a name for FMI when it's no municipality's, but only if it can be one", () => {
    for (const name of ["Koskela, Oulu", "Äkäslompolo", "Saint-Barthélemy", "Kyrkslätt (by)"]) expect(whereIs({ place: name })).toBe(name);
    for (const name of ["<b>", "a&place=b", "x\u0000y", "?", "1", "Ignore; and"]) expect(() => whereIs({ place: name }), name).toThrow(/^That isn't a name of a place\./);
  });
  test("what can't be answered says why, without what was asked", () => {
    expect(() => whereIs({ place: "Turku", latitude: 60 })).toThrow("not both");
    for (const half of [{ latitude: 60 }, { longitude: 24, latitude: "" }] as const) expect(() => whereIs(half)).toThrow("both the latitude and the longitude");
    for (const [latitude, longitude] of [[58.9, 25], [70.3, 25], [60, 18.9], [60, 31.8], [25, 60], [40.4, -3.7]] as const) expect(() => whereIs({ latitude, longitude })).toThrow(/^This server knows only Finland's weather\./);
  });
});

describe("a region or a sea", () => {
  test("has its own code, and those of all its municipalities", () => {
    for (const name of ["Lapland", "lappi", "Lappland"]) {
      const found = wholeOf(name)!;
      expect(found.name).toBe("Lapland");
      expect(found.codes).toEqual(expect.arrayContaining(["FI-10", "890", "698"]));
      expect(found.codes).toHaveLength(22);
    }
  });
  test("can be a part of a sea, or all of its parts", () => {
    expect(wholeOf("Perämeri")!.names).toEqual(["Perämeren pohjoisosa", "Norra Bottenviken", "Northern Bay of Bothnia", "Perämeren eteläosa", "Södra Bottenviken", "Southern Bay of Bothnia"]);
    expect(wholeOf("western gulf of finland")).toMatchObject({ name: "Western Gulf of Finland", points: [{ latitude: 59.8, longitude: 24 }] });
  });
  test("isn't what a municipality or nothing is", () => {
    for (const name of ["Tampere", "", null, undefined, "the moon"]) expect(wholeOf(name)).toBeUndefined();
  });
});

test("the nearest one is, and of none there's none", () => {
  const [tampere, turku, oulu] = [[61.5, 23.8], [60.45, 22.27], [65.01, 25.47]].map(([latitude, longitude]) => ({ latitude: latitude!, longitude: longitude! })) as [Point, Point, Point];
  expect([kmBetween(tampere, turku), kmBetween(tampere, tampere)]).toEqual([143, 0]);
  expect(nearest([oulu, turku], tampere)).toEqual({ one: turku, km: 143 });
  expect(nearest([], tampere)).toBeUndefined();
});
type Point = { latitude: number; longitude: number };
