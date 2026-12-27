/**
 * The way to every source: how often its host is asked, how long it's left
 * alone after a failure, and what's kept of its answers. Everything it knows is in
 * the storage, so another process, or the server after a restart, knows it too.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import type { Kept } from "../kept.ts";
import { Tell } from "../tell.ts";
import { clock, dateOf, sayDay } from "../when.ts";
import { type Answer, NoAnswer, pauseOf, type Send } from "./send.ts";

const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** So long a failure is remembered. Waiting for a service that's down takes long each time */
export const AWAY = 2 * MINUTE;
/** … and after another one within the hour. Every two minutes, one place that always fails would use up the requests of the others. The host itself only when another question failed too, or that place would close it for all */
export const STILL_AWAY = 20 * MINUTE;

export interface Host {
  /** For the storage, and in HOST_IDS */
  id: string;
  /** Begins a sentence */
  name: string;
  /** Requests an hour at most */
  most: number;
  /** So long an answer is shown when there's no newer one, in milliseconds */
  lasts: number;
  /** Several of these can be one server, each with a queue and a limit of its own. A no to one is a no to all */
  server?: string;
  /** … but a no to this one is about it alone: the others can do without it */
  alone?: true;
  /** One question's 5xx says nothing about the others. Only when another one's follows, before any answer, does it */
  apart?: true;
  /** Its questions are places that people ask about. When one of them rests, no time is told: that would show when somebody else asked */
  places?: true;
}
/** FMI allows 20,000 requests a day and 600 in 5 minutes. All of these together ask for less than a fifth of the first */
const OPEN_DATA = "opendata.fmi.fi";
export const HOSTS = {
  warnings: { id: "alerts.fmi.fi", name: "FMI's list of warnings", most: 40, lasts: 3 * HOUR },
  // Of the whole country in one answer
  stations: { id: "stations.opendata.fmi.fi", name: "FMI's measurements", most: 20, lasts: 2 * DAY, server: OPEN_DATA, apart: true },
  // Another answer for each place. Whoever runs a public server can see which ones were asked about, so they don't stay for long
  forecast: { id: "forecast.opendata.fmi.fi", name: "FMI's forecast", most: 60, lasts: 12 * HOUR, server: OPEN_DATA, apart: true, places: true },
  // The models beside it. Their trouble, a no to them, or many places must not take the forecast from anybody, so they have an hour and a queue of their own
  models: { id: "models.opendata.fmi.fi", name: "FMI's models", most: 40, lasts: 12 * HOUR, server: OPEN_DATA, alone: true, apart: true, places: true },
} as const satisfies Record<string, Host>;
/** On a computer, a reset waits for all of them */
export const HOST_IDS = Object.values(HOSTS).map((h) => h.id);

/** A whole answer has to be there in this time, and isn't larger than this. FMI's long list of 18 warnings had 2.3 MB */
const LIMITS = { ms: 20_000, bytes: 12_000_000 };
/** A question that has taken so long, also waiting for its turn, asks for nothing more. Assistants give up after about a minute, and the last answer can take 20 seconds */
export const PATIENCE = 25_000;

const question = new AsyncLocalStorage<{ since?: number }>();
/** All that `run` asks for is one question. It begins with the first of it */
export const oneQuestion = <T>(run: () => T): T => question.run({}, run);

/** Runs one at a time for each host: on a computer over all of its processes. Whoever asked waits for `left` more milliseconds */
export type Alone = <T>(name: string, run: () => Promise<T>, left?: () => number) => Promise<T>;
/** One at a time for each host in this process, in the order they came. */
export function queues(): Alone {
  const last = new Map<string, Promise<unknown>>();
  return (name, run) => {
    const next = (last.get(name) ?? Promise.resolve()).then(run);
    last.set(
      name,
      next.catch(() => undefined),
    );
    return next;
  };
}

/** A host, or one question to it */
type Resting = Pick<Host, "id" | "name" | "places">;

export interface Read<T> {
  /** When it was read */
  at: number;
  value: T;
  /** Why it isn't newer, when it should be */
  old?: string;
}

/** Requests an hour in a server for everybody, by the hosts' ids, in place of their `most` */
export type ForAll = Record<string, number>;

/** A reader's word for an answer in the usual form that doesn't have what was asked for */
export class Without extends Error {}

/** Bytes that aren't UTF-8 are a failure, and never question marks in an answer */
export const utf8 = (body: Uint8Array): string => new TextDecoder("utf-8", { fatal: true }).decode(body);

export class Gate {
  private kept: Kept;
  private send: Send;
  private alone: Alone;
  forAll?: ForAll;

  constructor(kept: Kept, send: Send, alone: Alone) {
    this.kept = kept;
    this.send = send;
    this.alone = alone;
  }

  now = (): number => this.kept.now();
  /** How long the question that asks has taken. The first call begins the count */
  private taken(): number {
    const now = this.now();
    const asking = question.getStore();
    return asking ? now - (asking.since ??= now) : 0;
  }
  named: Kept["named"] = (...parts) => this.kept.named(...parts);
  /** What `keep` was given, for what isn't an answer by itself */
  known = <T>(name: string): T | undefined => this.kept.get<T>(name);

  /**
   * Runs it when its turn at this host has come. After PATIENCE it asks for nothing
   * then, but another question may have brought the same by that time. So it waits
   * for as long as an answer to one that was asked in time can take. A question that
   * has taken too long already doesn't begin to wait.
   */
  private async turn<T>(host: Host, run: () => Promise<T>): Promise<T> {
    const taken = this.taken();
    if (taken >= PATIENCE) throw this.late(host);
    const ms = PATIENCE + LIMITS.ms - taken;
    const end = this.now() + ms;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(this.late(host)), ms);
    });
    try {
      return await Promise.race([this.alone(host.id, run, () => end - this.now()), late]);
    } finally {
      clearTimeout(timer);
    }
  }
  private late = (host: Host): Tell => this.away([host.server ?? host.id, host.id]) ?? new Tell(`${host.name} wasn't asked this time: the answers before it took too long. Ask again in a minute.`);
  /** Why one of these rests, and of two the one that does so for longer. */
  private away(ids: string[]): Tell | undefined {
    const [longest] = ids.flatMap((id) => this.kept.get<{ why: string; until: number }>(`away ${id}`) ?? []).sort((a, b) => b.until - a.until);
    return longest && new Tell(longest.why);
  }

  /**
   * What `load` brings, `ms` old at most, which can depend on what it is. When it can't be read again it's the last
   * answer, with the reason, or without one a Tell. Whoever asks for the same
   * meanwhile waits for it. `load` can't use this for the same host: it would wait
   * for itself.
   */
  async read<T>(host: Host, name: string, ms: number | ((value: T) => number), load: () => Promise<T>): Promise<Read<T>> {
    const kept = () => this.kept.get<Read<T>>(name);
    const isFresh = (one: Read<T>): boolean => this.now() - one.at < (typeof ms === "number" ? ms : ms(one.value));
    const had = kept();
    if (had && isFresh(had)) return had;
    try {
      return await this.turn(host, async () => {
        const meanwhile = kept();
        if (meanwhile && isFresh(meanwhile)) return meanwhile;
        const read = { at: this.now(), value: await load() };
        this.keep(name, read, host.lasts);
        return read;
      });
    } catch (err) {
      if (!had || !(err instanceof Tell)) throw err;
      return { ...had, old: err.message };
    }
  }

  keep(name: string, value: unknown, ms: number): void {
    try {
      this.kept.put(name, value, ms);
    } catch {
      // No room in the storage. The answer is here all the same, and is only asked for again next time
    }
  }

  /**
   * What `understand` makes of an answer. One that it can't use is a failure like any
   * other, never an empty answer. When one thing takes several requests, each says what
   * it's `of`: they rest together, and only the `last` one's answer ends that. With
   * `no`, an answer with that status is understood too: it can say that there's no such place.
   */
  async ask<T>(host: Host, url: string, understand: (body: Uint8Array, status: number) => T, { of = url, last = true, no }: { of?: string; last?: boolean; no?: number } = {}): Promise<T> {
    // Only this question rests when its failure says nothing about the others: another station may be fine
    const question = { id: this.named("question", createHash("sha256").update(of).digest("base64url")), name: host.name, ...(host.places && { places: host.places }) };
    const { body, status } = await this.answer(host, question, url, no);
    try {
      const understood = understand(body, status);
      if (last) for (const name of [`failed ${host.id}`, `error ${host.id}`, `failed ${question.id}`]) this.kept.remove(name);
      return understood;
    } catch (err) {
      // Not what was thrown: its text could hold a part of the answer
      throw this.failed(question, err instanceof Without ? "came without what was asked for this time" : "answered in a form that this server doesn't know");
    }
  }

  /** An answer of 200, or a Tell with the reason. */
  private async answer(host: Host, question: Resting, url: string, no?: number): Promise<Answer> {
    const away = this.away([host.server ?? host.id, host.id, question.id]);
    if (away) throw away;
    if (this.taken() >= PATIENCE) throw this.late(host);
    const most = this.forAll?.[host.id] ?? host.most;
    const limit = { what: `asked ${host.id}`, most, ms: HOUR };
    const allowed = this.kept.allow(limit);
    if (!allowed.ok) throw new Tell(`${host.name} has been asked ${most} times in the last hour, the most this server does. It can go on after ${this.after(allowed.waitMs)}.`);
    let answer: Answer;
    try {
      const again = (): boolean => {
        // Not the source's failure, so nothing rests
        if (this.taken() >= PATIENCE) throw this.late(host);
        return this.kept.allow(limit).ok;
      };
      answer = await this.send(url, { ...LIMITS, again });
    } catch (err) {
      if (err instanceof NoAnswer) throw this.failed(question, "didn't answer", host);
      throw err;
    }
    const pause = pauseOf(answer, this.now());
    if (pause !== undefined) throw this.rest({ id: host.alone ? host.id : (host.server ?? host.id), name: host.name }, "turned this server's request away", pause);
    if (answer.status !== 200 && answer.status !== no) throw this.failed(question, `answered with an error (${answer.status})`, answer.status < 500 ? undefined : host, host.apart);
    return answer;
  }

  /** Remembers that a question failed, and says so. With `host`, the others may fail too. When it's `apart`, that takes two of them */
  private failed(question: Resting, what: string, host?: Host, apart = false): Tell {
    let ms = this.kept.get(`failed ${question.id}`) === undefined ? AWAY : STILL_AWAY;
    this.kept.put(`failed ${question.id}`, 1, HOUR);
    if (host) {
      const name = `${apart ? "error" : "failed"} ${host.id}`;
      const last = this.kept.get<string>(name);
      const areTwo = last !== undefined && last !== question.id;
      // Two are enough until it answers
      this.kept.put(name, apart && areTwo ? "two" : question.id, HOUR);
      if (areTwo || !apart) {
        // Never for longer when it's `apart`: two places that always fail would close the others for good
        const all = areTwo && !apart ? STILL_AWAY : AWAY;
        this.rest({ id: host.id, name: host.name }, what, all);
        ms = Math.max(ms, all);
      }
    }
    return this.rest(question, what, ms);
  }
  private rest({ id, name, places }: Resting, what: string, ms: number): Tell {
    const why = `${name} ${what}. It's asked again ${places ? `within ${STILL_AWAY / MINUTE} minutes` : `after ${this.after(ms)}`}.`;
    this.kept.put(`away ${id}`, { why, until: this.now() + ms }, ms);
    return new Tell(why);
  }
  /** With its day when that isn't today's, and never "tomorrow": it's kept. The minute after, so that it's true from its start on */
  private after(ms: number): string {
    const [today, at] = [dateOf(this.now()), this.now() + ms + MINUTE - 1];
    return `${clock(at)}${dateOf(at) === today ? "" : ` on ${sayDay(dateOf(at), today)}`}`;
  }
}
