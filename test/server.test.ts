/** What an assistant is told about the tools, and what it hears when this program has a fault. */
import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { describe, expect, test } from "vitest";
import type { Answers } from "../src/answers.ts";
import { createServer } from "../src/server.ts";
import { Tell } from "../src/tell.ts";
import { later } from "./support/setup.ts";

async function connected(answers: Partial<Answers> = {}): Promise<Client> {
  const [here, there] = InMemoryTransport.createLinkedPair();
  await createServer(answers as Answers).connect(there);
  const client = new Client({ name: "test", version: "1" });
  await client.connect(here);
  later(() => client.close());
  return client;
}

describe("the tools", () => {
  test("each says what it's for, and about which places", async () => {
    const client = await connected();
    expect(client.getServerVersion()).toMatchObject({ name: "fi-weather-mcp-app", title: "Weather in Finland (unofficial)" });
    const { tools } = await client.listTools();
    const said = Object.fromEntries(tools.map((t) => [t.name, t]));
    expect(tools.map((t) => t.title)).toEqual(["Weather at a place", "Is this usual?", "Weather warnings"]);
    expect(said["weather_forecast"]!.description).toContain("FMI's warnings for it first");
    expect(said["weather_usual"]!.description).toContain("against 1991–2020");
    expect(said["weather_warnings"]!.description).toContain("FMI's warnings in its own words");
    for (const tool of tools) {
      const { place, latitude } = tool.inputSchema.properties as unknown as Record<string, { description: string }>;
      expect(place!.description, tool.name).toMatch(/^A municipality or a village in Finland, in Finnish or Swedish\./);
      expect(latitude!.description, tool.name).toContain("with longitude");
    }
  });

  test("a fault of this program is one, and its words stay here: they could hold what was asked", async () => {
    const failing = (err: Error) => connected({ forecast: () => Promise.reject(err) }).then((client) => client.callTool({ name: "weather_forecast", arguments: { place: "Tampere" } }));
    expect(await failing(new TypeError("Tampere is undefined"))).toMatchObject({ isError: true, content: [{ type: "text", text: "Something in this program went wrong." }] });
    expect(await failing(new Tell("Try again."))).toMatchObject({ isError: true, content: [{ type: "text", text: "Try again." }] });
  });
});
