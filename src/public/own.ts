/**
 * All that's only this project's in its public server, beside public.json. The
 * other files in this folder name no source, tool or town, and are the same in
 * every project that has them.
 */
import { Answers } from "../answers.ts";
import { type ForAll, type Gate, type Host, HOSTS } from "../data/gate.ts";
import { createServer } from "../server.ts";

/**
 * Requests at most, in a minute from one address, and in an hour from all of them.
 * public.json says them too. Computing doesn't set them: the dearest question
 * (weather_usual, over the whole country's last 30 days) takes 1.5 ms when its sources
 * are kept, so a minute's 200 hold up everybody for less than half a second (measured
 * on a computer in December 2026, not on Cloudflare).
 * The account's day does: this hour, 24 times, is a quarter of what Cloudflare gives
 * for free to all of its servers together.
 */
export const MOST = { inMinute: 200, fromAll: 1_000 };

/** Another answer for each place: a new one takes one request, or two for a village, and two for the models. All day long these are 7,200, of the 20,000 that FMI allows, and it may count them by address, which Cloudflare shares among many */
const FOR_ALL: ForAll = { [HOSTS.forecast.id]: 180, [HOSTS.models.id]: 120 };
/** One answer has all of the country, and the first who asks brings it for everybody */
const ALIKE: Host[] = [HOSTS.warnings, HOSTS.stations];

/** The services that have a limit, by their ids in the storage. Of one that isn't `alike`, each caller gets a share */
export const SOURCES: { id: string; name: string; most: number; alike?: boolean }[] = Object.values(HOSTS).map((host: Host) => ({ ...host, most: FOR_ALL[host.id] ?? host.most, alike: ALIKE.includes(host) }));

/** What the page says about what's kept, right after what's true of every public server */
export const KEPT = {
  en: "What the Finnish Meteorological Institute answers is kept for a while for whoever asks next. So the times of the notes can show which of the 64 groups something was looked up for, but not for whom. When you ask about a place, only the area of about 5 by 11 kilometres that it's in is looked up and kept. The name of a village is looked up and kept too, but that of a municipality isn't. These are deleted 12 hours after they were last looked up, or later if nobody asks for anything new. Others can find out that somebody asked about an area or a village lately, but never who. Whoever runs this server can see which areas and villages were asked about.",
  fi: "Ilmatieteen laitoksen vastaukset säilytetään jonkin aikaa seuraavaa kysyjää varten. Merkintöjen ajoista voi siis päätellä, minkä ryhmän kysymystä varten jotakin haettiin, mutta ei sitä, kuka kysyi. Kun kysyt jostakin paikasta, tietoja haetaan ja säilytetään vain noin 5 × 11 kilometrin alueen tarkkuudella. Myös kylän nimi haetaan ja säilytetään, mutta kunnan nimeä ei. Nämä poistetaan 12 tunnin kuluttua viimeisestä hausta tai myöhemmin, jos kukaan ei kysy mitään uutta. Muut voivat saada selville, että joku on hiljattain kysynyt jostakin alueesta tai kylästä, mutta eivät koskaan sitä, kuka kysyi. Palvelimen ylläpitäjä näkee, mistä alueista ja kylistä on kysytty.",
};

/** Makes a server for each request, with the same tools as a person's own */
export function serverOver(gate: Gate): () => ReturnType<typeof createServer> {
  gate.forAll = FOR_ALL;
  const answers = new Answers(gate);
  return () => createServer(answers);
}
