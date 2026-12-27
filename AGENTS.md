# Instructions for agents

An MCP server for Finland's weather: FMI's warnings, forecasts, measurements and what's usual. It runs on the person's own computer, or in their own Cloudflare account, with the same tools and answers. It only reads. Keep it small. Ask the maintainer before changing a rule.

## Never

- Let missing become 0 or "none". A value that's NaN is null and is told as not known; a station that doesn't measure rain says nothing about rain. "No warning" is only said after a whole list of FMI's was read, with the time of that list. An entry of it that isn't understood, in any way, is told as one that couldn't be placed. A list with none is only believed when nothing but its known head is left (`checkRest`). When an area's name says another place than its code or outline, the warning is told for both.
- Shorten, soften or reword a warning. It's told in FMI's words, whole, with its times and areas, and first in the answer. When there's no room for all, the others' headlines are told, or how many they are, with "NOT ALL". A warning that couldn't be placed is told for every place.
- Mix what's measured, forecast and usual, or tell a model's numbers as the forecast: FMI's edited forecast is what's told, and of the models it's only said where they differ from it. Never call a forecast sure because they don't: it may be made from them.
- Hide a station's name, distance or time.
- Say that a warm or cold month shows a change of the climate, or doesn't.
- Take, send, keep or log finer coordinates than 0.1°.
- Contact a real service from a test. While developing, fetch an answer once, keep it outside the project and work from that.
- Pass for a browser, send a cookie, or ask more often than `src/data/gate.ts` lets. A refusal is respected.
- Treat `opendata.fmi.fi`'s refusal as one question's: forecasts and measurements come from the same server, so its 403 or 429 to either rests all that's asked there (`server` in `gate.ts`). `alerts.fmi.fi` is another one. Only a no to a model's query rests the models alone (`alone`), for as long as it asks: the forecast can do without them, and nobody may lose it for them.
- Forbid an assistant to use the tools by itself, in a routine or in a summary. They're told to be proactive. The server itself has no schedule and no background work.
- Tell anyone to run `npx fi-weather-mcp-app`: the name on npm isn't ours.

## How it's built

Shared by both versions:

- `src/data/gate.ts`: the only way to a source: its hosts and limits, pauses after a failure, what's kept and for how long. A host here is one kind of question (warnings, stations, forecast, models), with a queue and an hour of its own. A 403 or 429 rests the whole server, but to a model only the models. Any other failure rests that question, for 2 minutes, and for 20 after another one within an hour. Silence rests its host too, for 2 minutes, and for 20 only when another question failed within the hour. A 5xx of a host that's `apart` is about that question only, until another question gets one too before any answer: then each rests the host for 2 minutes, and never for 20, or two places that always fail would close it for good. A question about a place (`places`) says "within 20 minutes" and no time, because a time would show when somebody else asked. One question at a time asks a host, in the order they came. After 25 seconds a question asks for nothing more and says so (`PATIENCE`), and after 45 it no longer waits for its turn either: assistants give up after about a minute. `send.ts` sends.
- `src/data/coverage.ts`: the form in which FMI gives numbers. `forecast.ts`, `stations.ts`, `warnings.ts`: one file for each kind. A reader that can't use an answer throws, and never returns less. What was seen of each: `docs/sources.md`.
- `src/data/warnings.ts` reads two lists: a short one (13 kB) every 5 minutes, and the long one with the areas (2.3 MB, about 20 ms to read) only when the short one names a warning that isn't known yet. An area is kept as the squares of 0.1° that it touches, so a place at its edge gets the warning too.
- `src/usual.ts` and `src/municipalities.ts`: tables, made by `scripts/usual.mjs` and `scripts/places.mjs`. Never change them by hand.
- `src/places.ts`: names, regions, seas, distances, and what an assistant may ask. `src/names.ts`: whether a word is a name with a Finnish ending. When it fits two names, the person is asked. `src/when.ts`: days and times in Finland. `src/text.ts`: others' texts made safe. `src/say.ts`: numbers and pieces that several tools say.
- `src/tools`: one file for each tool, with what it says. They get what was read and the time, and ask nothing by themselves (`warnings.ts` reads its one list).
- `src/answers.ts`: finds out where, asks the sources side by side, and gives it to the tool. `src/server.ts`: the tools and the instructions for assistants.
- `src/kept.ts`: what's remembered: values by name, each until its time, in SQLite. Synchronous, so nothing comes between reading and writing. A name that shows a place goes through `named()`.

On a computer, `src/local`: `index.ts` is the command, one process for each assistant. They share a folder (`files.ts`). For each host, those in one process take turns, and a lock lets one process at a time ask it.

On Cloudflare, `src/worker`:

- `index.ts`: OAuth, limits, and which page. It passes an assistant's request on to one Durable Object, `object.ts`, which does everything else.
- `relay.ts`: where requests to the sources leave from: the Worker's `fetch` handler, which `placement` runs in Finland. It doesn't apply to Durable Objects, so the object decides what's asked and when, has the handler send it, and reads the answer itself: the handler has little computing time. Every call that may ask a source goes through `visit()`. Packed answers go on packed, and the object unpacks them. It may send a request again after the handler was lost: they only read. A change of anything would need another way. It's not a way around a refusal.
- `vault.ts`: wrong PINs and disconnected assistants. `keys.ts`: sealing and signing.
- `words.ts`: every text on the pages, in English and Finnish.
- `wrangler.jsonc`: people's copies get resource ids written into it. Never rename a binding, the class or the objects "owner" and "keyring", and only add migrations.
- `docs/update-fi-weather-mcp-app.yml` is the update workflow for people's copies, which don't get `.github/`. The one in `.github/workflows` is the same file. A copy's workflow can't update itself, so its logic is in `scripts/merge-wrangler.mjs`.
- No script named `build`: Cloudflare would run it before each deploy.
- `durable.ts` and `address.ts`: the little that both Workers need.

For everybody, `src/public`: a second Worker, without a sign-in and with the same tools. Nobody's own copy has or needs it.

- It's a Worker, a class and an object of its own (`wrangler.public.jsonc`, with how to deploy it), and never a setting of a person's own server: one mistake would open that. `test/worker/public/apart.test.ts` keeps them apart. The domain and the list that it's in stay out of this repository.
- `public.json` (and `public.schema.json`) says what it is, in English and Finnish. The page, the server card and whoever lists the server take their texts from there.
- `own.ts` has all that's only this project's: the limits' numbers, the sources, and what the page says about what's kept. The other files, and their tests but `weather.test.ts`, name no source, tool or town, so that another project can take them unchanged. Keep it so.
- `index.ts` refuses what isn't JSON, and a list of several questions, before the object hears of it. One question can't come near the 50 requests that Cloudflare allows for a request: 7 at most (`test/gate.test.ts`).
- `limits.ts`: requests of a minute from one address, and of an hour from all, only in memory. One address gets half of what the others have left of the hour (`untilShare`). `sharing.ts`: the same share of a source's hour, but only of the forecasts' and the models'. Warnings and measurements are `alike`: they're the same for everybody, and all of them fit into an hour. A share is in the storage, because Cloudflare ends an idle object after some seconds, but by one of 64 groups. Never write an address to the storage, also not hashed, nor a row for a request: the free plan counts them.
- Anyone can try all places and see which ones somebody asked about, because an answer that's kept costs no share. So what's read for a place is kept for 12 hours only, and it's told as "at most an hour" or "at most 12 hours" old, never with the time it was read. A new source with another answer for each place needs the same.
- `caller.ts` alone decides who's counted: an address, or the first 48 bits of an IPv6 one. Its `networkOf`, and `asker()` in `sharing.ts`, are for a project that keeps answers only for whoever asked, by the first 64 bits. Nothing here uses them: these answers are everybody's.
- What `noted` in `pages.ts`, `KEPT` in `own.ts` and `SECURITY.md` say about who's remembered, what's kept, and for how long, must stay exactly true. `noted` is only for what's true of every public server.
- How much a busy day asks of the sources: `docs/sources.md`.

## Adding a source

Roads, northern lights and water are meant to come. Each is a file in `src/data`, a file in `src/tools`, a method in `src/answers.ts` and a tool in `src/server.ts`. Nothing that's there has to change.

1. Write in `docs/sources.md` what was seen: address, size, form, how old, what its licence says.
2. Imitate it in `test/emulator`, with invented values in the form that was seen, and write the test first.
3. Its host in `HOSTS` in `gate.ts`, with a limit, so that a reset waits for it too. Ask through `gate.ask`, whose reader throws at what it can't use, and keep through `gate.read`.
4. A line of its own in the answer, with its time, its kind and its source.
5. In the public server, `alike` in `own.ts` when its answers are the same for everybody and all of them fit into an hour, or else a limit for everybody together. And a line in `sources` in `public.json`, with its licence.

## Work

- `npm run check`, `npm run lint`, `npm test`, `npm run build:local`, `npm run build:check` (both Workers' bundles and their size). `npx playwright install chromium` once.
- `PAGES_OUT=file` saves the pages that the tests see.
- Three tools. Whatever a tool says must be the same in both versions: `test/worker/assistants.test.ts` asks both.
- Answers are short: about 1,000 characters, never over 4,000 (`whole()` in `say.ts`, whatever a source sends). What matters comes first: a warning, then what changes, then the numbers. By the hour only for one day that was asked for.
- A day is a text in Finland's time. A kept answer is read again with today's date.
- Tests stay on this computer (`test/support/offline.mjs` for Node.js, `--host-resolver-rules` for the browser), and wait for a result, not for a time.
- Each rule has a test that fails without it.
- Pages: one question, few words, English and Finnish, WCAG 2.2 AA.
- A pressed button says that its answer is on its way (`BUSY_SCRIPT` in `src/worker/html.ts`, on every page with a form). Every form must work without the script.
- Exact versions in package.json, the newest MCP SDK, few packages.
- `server.json` is the entry in the official MCP registry. The job `registry` in the release workflow sends it at each release (GitHub's sign-in, no token). It leads only to the README, and an entry can't be erased.
- Comments only for a why that isn't obvious. Conventional commits: release-please makes the releases from them. A change to only the public server is `fix(public)` or `feat(public)`, so that it's released and whoever runs one can deploy it. People's own copies then get an update that changes nothing for them. `chore`, `refactor`, `test` and `docs` make no release.
