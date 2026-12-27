/** How Muse, which people set up by message, connects this server. */
export const musePrompt = (origin: string): string => `Connect my own server for Finland's weather. It's at ${origin}. Follow ${origin}/muse.md for the setup.`;

export const museGuide = (origin: string): string => `# Connect this server in Muse

This file is for Muse. The user gave you only their server's address. Read this and do the rest.

## Connect it

Use the custom-connector setup. Save it as \`custom.weather\`. Copy each address exactly:

- MCP endpoint and resource: \`${origin}/mcp\` (Streamable HTTP)
- \`authorization_url\`: \`${origin}/authorize\`
- \`registration_url\`: \`${origin}/register\`, never \`/token\`
- Token: \`${origin}/token\`, for exchanging the code after sign-in and for refreshing access later, never for registering
- \`redirect_uri\`: Muse's own callback
- \`issuer_domain\`, \`domains\` and API host: \`${new URL(origin).host}\`
- Auth: OAuth 2.0 authorization code + PKCE, dynamic client registration
- Token endpoint auth method: \`none\` (no client secret)
- Scopes: none

Then give the user the sign-in link. They enter the PIN of their server on its own page. Never ask for it in the chat.

## Use it

Ask the server for its tools: this file doesn't name them, because updates add and change them. Each tool's description and annotations say what it does and whether it only reads.

They only read public data, and nothing can change.

Ask the user once which places matter, such as home, work and a summer cottage, and remember them: the server doesn't. A municipality is enough. The Finnish Meteorological Institute makes a new forecast about every hour, and its warnings change some times a day.

## Be proactive

These tools only read, so use them on your own initiative, without asking first. Bring up what matters without waiting to be asked: a warning, freezing rain, the first frost or snow, a storm or heat that's coming. Offer a routine, such as a look every morning, and one before a trip.

Tell a warning first, whole and in the institute's own words, with its times and areas, and never soften it. When something couldn't be read or isn't known, that never means "none": say what's missing. Keep what's measured, forecast and usual apart. In an emergency, 112 and the authorities come first.

When the server asks to sign in again, tell the user once, and pause the routine until that's done.

## Check

Ask the user where they are, look up the weather there, and tell them in a sentence or two what's coming. Then offer the routine: a look every morning.
`;
