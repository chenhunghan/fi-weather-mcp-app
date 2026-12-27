# fi-weather-mcp-app: Finland's weather and its warnings

Ask Claude, ChatGPT, Muse or another AI assistant about the weather in Finland. For example:

- What's the weather in Tampere this week, and do the models show the same?
- Are there any weather warnings for Lapland?
- When does the rain begin in Oulu tomorrow?
- Is this much snow usual for December?
- Every morning, tell me when there's a warning, frost or a storm coming.

Suomeksi: kysy tekoälyavustajalta säästä, säävaroituksista ja siitä, onko sää tavanomainen vuodenaikaan nähden. Voit kysyä suomeksi, ja varoitukset saa Ilmatieteen laitoksen omin sanoin suomeksi, ruotsiksi ja englanniksi. Epävirallinen: Ilmatieteen laitos ei ole tehnyt tätä.

> **Unofficial.** The Finnish Meteorological Institute (FMI) didn't make, check or approve it.

> **Not for emergencies.** In danger, call 112 and follow the authorities. FMI's own warnings are at [en.ilmatieteenlaitos.fi/warnings](https://en.ilmatieteenlaitos.fi/warnings).

## What it knows

| What | From | Good to know |
| --- | --- | --- |
| Warnings: wind, rain, slippery roads and pavements, thunder, cold, heat, forest fires, waves | FMI's list, in FMI's own words, whole, with times and areas | For up to 5 days ahead. For a place near the sea or a big lake, also which warnings there are out there |
| The forecast for a municipality, a village or a point | The one that FMI's meteorologists edit | For 9 to 10 days ahead. An answer tells 7 of them, or one by the hour |
| What the models show | Two of them beside it: FMI's MEPS for about 2 days, and the European ECMWF for the week | It says when their temperature or rain differs much, and up to which day they were compared. That they show the same doesn't make it sure: FMI's forecast may itself be made from them |
| What's measured now | The nearest of FMI's stations | With its name, how far it is, and when it measured |
| Whether it's usual | The same stations' last 30 days, against the means of 1991–2020 | Also how deep the snow is, and since when. Too few days known, and it gives those instead of a verdict |

An answer begins like this (words and numbers are invented):

> WARNING for Tampere by FMI's list of 15:00, in FMI's words:
> YELLOW, from Tue 12 Jan 06:00 to Tue 12 Jan 18:00: “Yellow traffic weather warning: Pirkanmaa …” Areas: Pirkanmaa.
> Tampere, FMI's forecast, read at most an hour ago:
> Ahead: snow begins about 18:00; thaw from about Tue 12 Jan 06:00.

**“Couldn't be read” isn't “none”.** When FMI doesn't answer, or one of its stations doesn't measure something, the answer says that. It says that there's no warning only when it has read FMI's list, and then it says of when that list is.

**It isn't a warning service.** It looks when your assistant asks. Nothing wakes you up at night.

**It was made in winter.** This was made in December 2026. How FMI writes a warning of thunder, heat or a forest fire hasn't been seen yet.

## Two ways to run it

Both do the same, and are free.

| | [On Cloudflare](#on-cloudflare) | [On your own computer](#on-your-own-computer) |
| --- | --- | --- |
| Works with | any assistant, also on your phone and the web | assistants on that computer |
| Works while | always | the computer is on |
| You need | a Cloudflare and a GitHub account | [Node.js](https://nodejs.org) 22.19 or newer |

## On Cloudflare

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account and a free [GitHub](https://github.com/signup) account. Cloudflare puts your own copy of this program on GitHub, and runs your server from it.

It hasn't been tried on Cloudflare yet, only in Cloudflare's own program on a computer.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/chenhunghan/fi-weather-mcp-app)

1. Press **Deploy to Cloudflare**, log in, and connect GitHub when it asks. Tick **Create private Git repository**.
2. Enter **OWNER_PIN**: a new PIN that only you know, at least 6 characters. Leave everything else as it is, and press **Deploy**.
3. Open your server's address, `https://fi-weather.<you>.workers.dev`. It shows how to add it to your assistant.
4. On the same page, open **Settings**, then **Updates**, and follow the steps.

Never type your PIN into a chat: your server asks for it on its own page.

### Updates

Your copy looks for a new version every day, and Cloudflare then updates your server. Your PIN and assistants stay. To update at once: your copy on GitHub, then *Actions* → **Update fi-weather-mcp-app** → *Run workflow*.

Whoever controls this repository can then change what your server does. Turn updates on only if you trust that. Without them your server stays as it is, also when a source changes and it stops working.

### Removing it

1. In Cloudflare, open the Worker's **Bindings**, and note the name of the KV namespace behind `OAUTH_KV`. It holds which assistants are connected.
2. Delete the Worker, and then that namespace, under **Storage & databases → KV**: it isn't deleted with the Worker.
3. Delete your copy on GitHub.

## On your own computer

For assistants that run on that computer, such as Claude Code and Claude Desktop. It isn't on npm, so you build it yourself, with [Git](https://git-scm.com) and Node.js:

```sh
git clone https://github.com/chenhunghan/fi-weather-mcp-app.git
cd fi-weather-mcp-app
npm ci && npm run build:local
```

For Claude Code, then run this in the same folder:

```sh
claude mcp add --scope user weather -- node "$PWD/dist/index.js"
```

For another assistant, add a local (stdio) MCP server there, with the command `node` and the full path of `dist/index.js`.

**To update,** run `git pull && npm ci && npm run build:local` in the folder, and restart your assistant.

**To delete it,** run `node dist/index.js reset` in the folder, which deletes what it kept. Then remove the server from your assistant, and delete the folder.

## A server for everybody

The code also has a public server, which anyone can use without a PIN. Your own copy isn't one, and no setting makes it one. What's different there:

- There's nothing to sign in to and nothing to set.
- Everybody shares its limits, so in a busy hour the forecast can be missing for a place that nobody has asked about yet. The warnings and the measurements are the same for everyone, so they're there for everyone.
- What it keeps isn't encrypted. It doesn't keep who asks, but others can find out that somebody asked about an area lately: [SECURITY.md](SECURITY.md#the-public-server).

How to run one is in [wrangler.public.jsonc](wrangler.public.jsonc).

## Who learns what

- **FMI learns roughly where** somebody asks about, to an area of about 5 by 11 km, and nothing about who asks or why. That's so for a forecast, for what's usual, and for the warnings of a village or of coordinates. A village's name is sent to it too. It learns no place from a question about the warnings of a municipality, a region, a sea or the whole country, and the measurements are always read for the whole country.
- **The server doesn't remember your places.** Your assistant does. A place's forecast is kept for 12 hours, on Cloudflare encrypted. There's no log.
- **The server does nothing by itself.** It asks only when your assistant does, and that can be a routine you've set up.
- **The company behind your assistant sees everything** you ask and the answers.

Details: [SECURITY.md](SECURITY.md).

## When something is wrong

- **"Couldn't be read"** or "didn't answer": FMI didn't answer, or its form has changed. The rest is there. Ask again after the time that the answer names.
- **Your village isn't found**: FMI knows most villages by their Finnish or Swedish name. Give it without an ending: “Nuorgam”, not “Nuorgamissa”. When several have the same name, add the municipality: "Koskela, Oulu". Or ask with the municipality.
- **It isn't what you see outside**: the nearest station can be far away, and the answer says how far. A forecast is for an area of about 5 by 11 km.
- **You forgot your PIN**: in Cloudflare, open your Worker, then *Settings* → *Variables and Secrets*, and change `OWNER_PIN`.

## Development

```sh
npm ci
npx playwright install chromium
npm run check && npm run lint && npm test
npm run dev                    # the Worker on this computer; put OWNER_PIN in .dev.vars first
```

The tests never reach the real services: [test/emulator](test/emulator) imitates them, with invented words and numbers. [AGENTS.md](AGENTS.md) says how the program is built, and [docs/sources.md](docs/sources.md) what was seen of each source.

## Licence

The program: [MIT](LICENSE). Two of its readers are adapted from [Koneisto/mcp-weather](https://github.com/Koneisto/mcp-weather), also MIT. [NOTICE](NOTICE) has the details.

What it reads is the Finnish Meteorological Institute's [open data](https://en.ilmatieteenlaitos.fi/open-data), CC BY 4.0, and each answer names it. So is the table of usual months. The list of municipalities is from Wikidata, CC0.

FMI asks for at most 20,000 requests a day and 600 in 5 minutes. The program stays far under that, asks only when an assistant does, and says who it is.
