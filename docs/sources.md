# The sources

What was seen on 27 December 2026, with an honest `User-Agent`, without signing in and without cookies, in about 40 requests. It was a mild winter's day with 18 warnings. Nothing was seen in summer, or from a server on Cloudflare.

Everything is the Finnish Meteorological Institute's (FMI) open data, [CC BY 4.0](https://en.ilmatieteenlaitos.fi/open-data-licence). ECMWF's forecast comes through it too.

FMI's [documentation](https://en.ilmatieteenlaitos.fi/open-data-manual) allows 20,000 requests a day and 600 in 5 minutes. The headers of `opendata.fmi.fi` said 50,000 and 1,000, and counted down with these requests, so it seems to count by address. Cloudflare's addresses are shared by many, so this program goes by the documentation, and stays far under it:

| | In an hour | In a day |
| --- | --- | --- |
| A person's own server, at most | 160 | 3,840 |
| The public server, at most | 360 | 8,640 |

## Warnings

`https://alerts.fmi.fi/cap/feed/`, made anew by FMI at each change, about 8 to 10 times that day.

- `rss_en-GB.rss`, 13 kB: each warning's headline and text in English, and its number (`guid`). No areas.
- `atom_en-GB.xml`, 2.3 MB, 0.75 MB packed: each warning's whole CAP message, in Finnish, Swedish and English, with the areas as outlines. It was made 14 seconds after the short list.
- Every warning gets a new number at each change, so the long list has to be read again as a whole. Reading it takes 13 to 23 ms, which is more than a handler on Cloudflare's free plan has (10 ms), so the Durable Object does that.
- An area has FMI's name in three languages and mostly a code: `ISO 3166-2` for a region ("FI-14"), `FI-kuntanumero` for a municipality ("241"), `METAREA` for a sea ("B5E"). "Southern Lake Saimaa" had none. One warning can name regions and municipalities together.
- Colours: yellow and orange were seen. An unknown one is told as unknown, and before the others.
- `onset` and `expires` are the times that are told. The headline has them too, as "Sun 17.33 - Mon 0.00".
- The lists say that they have the warnings for the next 0 to 5 days.
- An empty list wasn't seen. It's believed when it's whole, FMI's, says when it was made, and has nothing but the head that was seen. So when FMI adds something to the head, an empty list "couldn't be read" until `HEAD` in `src/data/warnings.ts` has it.
- A message with the status `Test`, `Exercise`, `Draft` or `System`, or with the type `Cancel`, isn't told. None was seen. Any other that isn't `Actual`, or none, is told as one that couldn't be placed, and so is all that isn't understood or contradicts itself.
- Many warnings for the sea name only the sea. So a place within about 30 km of one hears that it's there: Kotka's middle was 3 km from one, Helsinki's 3 and Kalajoki's 27. The 30 km are this program's choice. It doesn't know a coast, so a town a little inland hears of it too. The distance is from the middle of a square to the middle of another. Against the outlines of that day it was 9 km off at most, and as often too long as too short.
- The names of the seas "Merenkurkku" and "Perämeren eteläosa" weren't seen in a warning, only the others. A place in them is also found by its coordinates.

## Numbers

`https://opendata.fmi.fi/wfs`, stored queries that end in `multipointcoverage`: a list of places and times, and a list of numbers in the same order. `NaN` is "not known". What isn't as long as it should be is taken as broken.

A place that FMI doesn't know, or has no forecast for, is a 400 with a text: "No locations found for the place" or "No data available for". Answers say that they may be kept on the way for 6 hours, but the same address gave a new answer after 10 minutes.

### The forecast

`fmi::forecast::edited::weather::scandinavia::point::multipointcoverage`: what FMI's meteorologists edit, by the hour, for a bit over 9 days. It's for Scandinavia, Finland and the Baltic countries.

- It says which place is nearest, in which municipality, and in which country. That's how a place abroad is told from one here. A point at sea was in Finland, with the municipality on the coast.
- `place=` takes a name. Of several with the same name it gives one: "Koskela" was Helsinki's, and "Koskela,Oulu" Oulu's.
- Hours after its end are there, all `NaN`. `WindGust` was `NaN` everywhere, and `HourlyMaximumGust` wasn't.
- `Precipitation1h` is taken as the rain of the hour before, as FMI's description says. `PrecipitationForm` is 0 drizzle, 1 rain, 2 sleet, 3 snow, 4 freezing drizzle, 5 freezing rain, 6 hail, and `NaN` in most hours with very little rain. `WeatherSymbol3` 91 is mist and 92 fog. Of these only 0, 1, 2 and 3 were seen; the others are from FMI's descriptions.

The models for comparison are `fmi::forecast::meps::surface::point::multipointcoverage`, for about 2.5 days, and `ecmwf::forecast::surface::point::multipointcoverage`, for 10. The answer compares whole days, by their lowest and highest temperature and their rain. It calls these a difference: 3 degrees, 5 mm, twice the rain when that's at least 3 mm more, a dry day against 1 mm or more, and frost against none when they're more than a degree apart. A model that was made more than 24 hours ago is told as old. These are this program's choices, and not FMI's. The wind isn't compared.

FMI's edited forecast may itself be made from ECMWF's. That wasn't checked. So it proves little that they show the same, and the answer doesn't call the forecast sure.

### Measurements

- `fmi::observations::weather::multipointcoverage`, all stations of the country in one answer (0.3 MB for two hours), every 10 minutes. `r_1h` comes at the full hour only. `snow_aws`, the snow by a sensor, is never below 0: it was 0 at 51 stations, of which 42 had "none" as the day's value, and the others a few cm of melting snow in the morning. So it's told as "0 cm". Many stations measure only a part, and then the rest is `NaN`.
- `fmi::observations::weather::daily::multipointcoverage`, 31 days of the country in one answer (0.9 MB). A row has midnight in UTC. Today's has only the snow. Yesterday's was there in the evening; when it comes wasn't seen. `rrday` -1 is no rain at all, and `snow` -1 no snow. Snow 0 is taken as under 1 cm or patches, as FMI's description says. Which hours a "day" has isn't said there.

### What's usual

`fmi::observations::weather::monthly::30year::multipointcoverage`, the means of 1991–2020, once, for the table in `src/usual.ts`. 92 stations have a whole year of the mean temperature, 88 of the highest and lowest, 121 of rain and 116 of snow (the 15th of each month). Between two months a day's number changes evenly. That's this program's way, and not FMI's.

## Municipalities

[Wikidata](https://www.wikidata.org) (CC0), once: the 308 municipalities of 2026 with their number, names, place and region, for `src/municipalities.ts`. So a municipality's name isn't sent to anybody. Some are found by more names than one, such as "Pedersören kunta", the official one, and "Pedersöre". Finnish endings are understood for municipalities, regions and seas (`src/names.ts`), but not for villages. Whether FMI understands them wasn't seen, so the answer asks for the name without one.
