/** What the tools say: each finds out where, asks its sources side by side, and puts the answer together. One source that fails hides no other. */
import { type Forecast, Forecasts, NoPlace } from "./data/forecast.ts";
import type { Gate } from "./data/gate.ts";
import { Stations } from "./data/stations.ts";
import { LANGUAGES, type Language, WarningList } from "./data/warnings.ts";
import { type Asked, inWarnings, isCountry, municipalityOf, ONLY_FINLAND, plain, rounded, type Where, whereIs, wholeOf } from "./places.ts";
import { isRead, type Tried, tried } from "./say.ts";
import { Tell } from "./tell.ts";
import { forecastTool } from "./tools/forecast.ts";
import { usualTool } from "./tools/usual.ts";
import { namedIn, warningsTool } from "./tools/warnings.ts";
import { dateOf, dayIn } from "./when.ts";

interface InWords {
  language?: Language | "" | null | undefined;
}
const languageOf = ({ language }: InWords): Language => LANGUAGES.find((l) => l === language) ?? "en";

/** Its codes and names in FMI's warnings */
const known = (municipality: string): { codes: string[]; names?: string[] } => {
  const found = municipalityOf(municipality);
  return found ? inWarnings(found) : { codes: [] };
};

interface Located {
  where: Where;
  forecast: Tried<Forecast>;
}

export class Answers {
  private gate: Gate;
  private forecasts: Forecasts;
  private stations: Stations;
  private warningList: WarningList;

  constructor(gate: Gate) {
    this.gate = gate;
    this.forecasts = new Forecasts(gate);
    this.stations = new Stations(gate);
    this.warningList = new WarningList(gate);
  }
  /** Asked again after every wait: midnight can pass while a source is slow */
  private now = (): number => this.gate.now();

  /** Where a name or coordinates are. FMI's forecast for a point says which country and municipality it's in */
  private async locate(asked: Asked): Promise<Located> {
    if (isCountry(asked.place)) throw new Tell("Finland is too large for one answer: name a municipality or a village, or give coordinates. Its warnings can be asked for as a whole.");
    const found = whereIs(asked);
    if (found === undefined) throw new Tell("Say where: a municipality or a village in Finland, or coordinates.");
    if (typeof found === "string") {
      const whole = wholeOf(found);
      if (whole) throw new Tell(`${whole.name} is too large for one answer: name a municipality or a village in it, or give coordinates. Its warnings can be asked for as a whole.`);
      const spot = await this.forecasts.spot(found).catch((err: unknown) => {
        // Nothing can be told about a place that nobody knows, not even its warnings
        throw err instanceof Tell && !(err instanceof NoPlace) ? new Tell(`${err.message} So it isn't known where that is. A municipality needs no looking up: ask with its name for the warnings at least.`) : err;
      });
      if (spot.country !== "Finland") throw new Tell(`${ONLY_FINLAND} The ${spot.name} that FMI knows is in another country: ${spot.country}. For one in Finland, add its municipality after a comma, or give coordinates.`);
      const name = spot.region && plain(spot.region) !== plain(spot.name) ? `${spot.name} (${spot.region})` : spot.name;
      const where = { ...rounded(spot), name, ...known(spot.region) };
      return { where, forecast: await tried(this.forecasts.edited(where)) };
    }
    const forecast = await tried(this.forecasts.edited(found));
    if (found.codes || !isRead(forecast)) return { where: found, forecast };
    const { country, region } = forecast.value.spot;
    if (country !== "Finland") throw new Tell(`${ONLY_FINLAND} Those coordinates are in another country: ${country}.`);
    return { where: { ...found, name: `${found.name}${region ? ` (${region})` : ""}`, ...known(region) }, forecast };
  }

  async forecast({ day, ...asked }: Asked & InWords & { day?: string | null | undefined }): Promise<string> {
    if (day && !dayIn(day, dateOf(this.now()))) throw new Tell("Give the day as “today”, “tomorrow”, a weekday, or a date such as 2027-01-31.");
    const [warnings, current, { located, models }] = await Promise.all([
      tried(this.warningList.newest()),
      // A day by the hour has no room for what's measured
      day ? { why: "" } : tried(this.stations.now()),
      this.locate(asked).then(async (located) => {
        const model = (which: "meps" | "ecmwf") => (day || !isRead(located.forecast) ? { why: "" } : tried(this.forecasts.model(which, located.where)));
        const [meps, ecmwf] = await Promise.all([model("meps"), model("ecmwf")]);
        return { located, models: { meps, ecmwf } };
      }),
    ]);
    const now = this.now();
    return forecastTool(located.where, { warnings, forecast: located.forecast, current, models }, languageOf(asked), now, day ? dayIn(day, dateOf(now)) : undefined);
  }

  async usual(asked: Asked): Promise<string> {
    const [past, { where, forecast }] = await Promise.all([tried(this.stations.past()), this.locate(asked)]);
    return usualTool(where, past, forecast, this.now());
  }

  async warnings({ place, ...others }: Asked & InWords): Promise<string> {
    // All of it is what's told without a place
    const asked: Asked & InWords = isCountry(place) ? others : { ...others, place };
    const whole = wholeOf(asked.place);
    const isNear = [asked.latitude, asked.longitude].some((n) => typeof n === "number");
    if (whole && isNear) throw new Tell("Give a place or coordinates, not both.");
    const found = whole ?? whereIs(asked);
    let where = typeof found === "string" ? undefined : found;
    if (typeof found === "string") {
      // FMI can name areas that aren't known here, such as a lake. Without its list nothing can be told about any place
      const read = await tried(this.warningList.newest());
      if (isRead(read)) where = namedIn(found, read.value.warnings) ?? (await this.placed(asked));
    } else if (found && !("points" in found)) where = await this.placed(asked);
    return warningsTool(this.warningList, this.now, languageOf(asked), where);
  }
  /** A municipality is known here, without a question to FMI */
  private async placed(asked: Asked): Promise<Where> {
    const known = whereIs(asked);
    if (typeof known === "object" && known.codes) return known;
    const { where } = await this.locate(asked);
    return where.codes ? where : { ...where, name: `${where.name} (whether it's in Finland couldn't be looked up)` };
  }
}
