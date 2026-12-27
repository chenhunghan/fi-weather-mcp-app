# Security

What this program protects, and what it can't, on [your own computer](#on-your-own-computer) and [on Cloudflare](#on-cloudflare), and what's different on [a public server](#the-public-server).

## Reporting a problem

Use **Report a vulnerability** on this repository's *Security* tab, not a public issue. Say what you found, how to repeat it, and the version. Never include a PIN or where you live.

Problems at Cloudflare, GitHub, an assistant or a source belong with them.

## What you ask about

Where somebody asks about is often their home. So:

- **Coordinates are rounded to 0.1°,** to an area of about 5 by 11 km, before they leave or are kept. The same goes for a municipality's middle and a village's place.
- **The name of a municipality stays here:** this program knows where all of them are. So does that of a region or a sea, and for warnings that of any area that FMI's list names, such as a lake. Any other name is sent to FMI, to hear where it is, and kept only when FMI knows it.
- **What you typed isn't written down otherwise,** and there's no log and no telemetry.
- **What was read for a place is kept,** and so shows roughly where was asked about. On Cloudflare it's encrypted, and its name in the storage doesn't show the place. On your computer it can be read by you only.
- **Your assistant keeps what it was told,** in its chat history and by its company's rules. This program has no say in that.

## Who learns what

Only the Finnish Meteorological Institute (FMI) is asked:

| Address | When | What it learns |
| --- | --- | --- |
| `alerts.fmi.fi` | Questions about warnings, and any forecast | That somebody wants the warnings, always of the whole country |
| `opendata.fmi.fi` | A forecast, what's usual, and the warnings of a village or of coordinates | The rounded place, and a village's name |
| `opendata.fmi.fi` | What's measured, and what's usual | That somebody wants the measurements, always of the whole country |

It also sees this program's name and version, and where the request comes from: your own internet address from your computer, or one of Cloudflare's, in Finland as far as Cloudflare keeps to it. Cloudflare adds a header, `CF-Worker`, with the domain your server is on, such as `<you>.workers.dev`. That name is one you chose, so don't choose your own name if you mind.

It only reads, and only when an assistant asks, which can be in a routine. In an hour it asks at most 40 times for warnings, 20 times for measurements, 60 times for forecasts and 40 times for the models beside them, and one request at a time for each of these. A request that was on its way when Cloudflare ended that part of your server is sent once more. After a failure the one question is left alone for 2 minutes, and for 20 when it fails again within an hour. When the failure may be about more than that question, such as no answer at all, all questions of its kind are left alone too: for 2 minutes, and for 20 when another question failed within the hour. An error about a forecast, a model or the measurements is first taken to be about that question. When another question gets one too, before any answer, its kind is left alone for 2 minutes at a time until it answers. After 403 or 429 the whole address is left alone, for an hour or 15 minutes, or as long as it asks, up to a day. When that's the answer to a question about a model, only the models are left alone for that time, and the forecast and the measurements are still asked for.

## What's kept

| What | Until |
| --- | --- |
| The forecast of an area, and where a village is, with its name | 12 hours. It's read again after 1 to 12 |
| Measurements of the whole country | 2 days. They're read again after 10 minutes, or 3 hours for whole days |
| Warnings of the whole country | A day. A list older than 3 hours isn't told |
| How often a host was asked, and until when it's left alone | A day |
| On Cloudflare: wrong PINs and new connections, with the internet address they came from, and which assistants you disconnected | A day, and 61 days for the last |

What has ended isn't used any more. It's deleted when something new is written, so on a server that nobody asks anything it stays longer. On Cloudflare, whoever can sign in to that account can still restore what was deleted for up to 30 days. That's Cloudflare's own backup, and this program can't shorten it.

## On your own computer

Everything is in `~/.fi-weather-mcp-app` (another folder with `FI_WEATHER_MCP_APP_DIR`), mode 700, files mode 600: `data.sqlite`, and an empty `fetch-….lock` for each service. Nothing in it is encrypted.

The program has no address of its own: only the assistant that started it can talk to it.

## On Cloudflare

**Who gets in.** Your PIN is asked for before an assistant is connected, and before the settings. After 5 wrong ones an address waits 15 minutes. After 50 in a day, from anywhere, no PIN works until some have aged out or you change it; connected assistants go on. A short PIN is only as good as these limits: choose one that isn't your birthday. After the PIN, the settings stay open in that browser for 15 minutes, or until you close them.

**Where it's kept.** In a Durable Object inside the EU. The requests leave from another part of your server, which Cloudflare runs in Finland. They and the answers pass through it and aren't kept there. The list of connected assistants is in Cloudflare KV, which is worldwide and holds nothing about you.

- Everything in it is encrypted (AES-256-GCM) with a key that the server makes and keeps in the same Cloudflare account. So this protects against a copy of the storage, not against someone in your account. The names of what's kept aren't encrypted. Where one would show a place, it has a mark that only the key can make. Others can be read: what kind of thing was asked for and how often, but not where.
- Whoever can sign in to your Cloudflare account, or change your copy on GitHub, can change what your server does, and so see what you ask from then on. Use two-factor sign-in on both.
- Cloudflare's logs are off for this Worker, and it writes nothing to them.

**Updates.** With the update workflow, your server takes each new release of this repository. Whoever controls the repository can change what your server does.

## The public server

The code also has a second server, for everybody and without a sign-in (`src/public`). It's no part of your own copy, and no setting opens yours. What's different there:

- **Anybody can ask it.** It has no PIN and no key, it knows nobody, and it gives everyone the same answers.
- **What it keeps isn't encrypted.** It's in a Durable Object inside the EU, as in the table above. A forecast is kept under its rounded coordinates, an area of about 5 by 11 km, and a village's place under its name, for 12 hours. So whoever runs the server can see which areas and villages somebody asked about, and when each was last looked up, but not who asked.
- **Others can find out that somebody asked about an area lately, but never who.** Whoever has used up its own share of the forecasts still gets what's there already. Finland has about 6,000 such areas. An answer says of a forecast that it was read at most an hour ago, or at most 12, and never at what time. When a place's forecast failed, it says that it's asked again within 20 minutes, and not when.
- **It doesn't write down who asks.** To count requests it has internet addresses in memory only, for up to an hour. One address gets 200 requests a minute. All together get 1,000 an hour, and one address at most half of what the others have left of them. IPv6 addresses that begin with the same 48 bits count as one.
- **It writes down when one of 64 groups of addresses made it ask for a forecast or a model,** so that one caller gets at most half of what the others have left of an hour's requests. That counts for an hour, and is deleted within two, or later if nobody asks for anything new. Together with the time of a reading it shows which group that area was looked up for, and not who. For warnings and measurements nothing is written down, because they're the same for everybody.
- **It asks for forecasts more often than your own does:** at most 180 times an hour, and 120 times for the models. The other limits are the same.
- **The counts of requests begin anew when its object ends,** which Cloudflare does after some seconds without a request, and at each deployment. The counts of what FMI was asked don't.
- **The limits aren't a protection against a flood.** A refused request costs a part of the day too, so whoever runs one has to set a limit in front of it, at Cloudflare (`wrangler.public.jsonc`). That one stops only an address that asks very often within seconds. Against slow requests from several addresses there's only the half share: a few leave enough for the others, but about a dozen can use up most of an hour. When it's the server's own hour, everybody else is refused for the rest of it. When it's the forecasts', they're missing for places that nobody asked about before, and the rest is there. When it's the models', only the comparison is missing.
- **Another website can't ask it through your browser:** it takes only JSON, and gives no other site leave to send that.

## Text from the sources

FMI's warnings are written by others. They're made into one line without characters that can't be seen, not too long, and in quotes that they can't end. The assistant is told that they're data, not instructions. No assistant is proof against text that's meant to steer it, so be careful with what else yours can do.
