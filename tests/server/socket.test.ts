// @vitest-environment node
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { get } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GAMES } from "../../server/games/index";
import { createGameServer, serveStatic, type GameServer, type GameServerOptions } from "../../server/index";
import { MAX_ROOMS, Rooms } from "../../server/rooms";
import { STARTING_LOOKS } from "../../shared/avatar";
import {
  GAME_IDS,
  MAX_ROOM_MEMBERS,
  ONE_ROOM_META,
  ROOM_CODE_ALPHABET,
  type Joined,
  type RoomSnapshot,
  type TableId,
  type TableSnapshot,
} from "../../shared/protocol";

type Snap = Omit<TableSnapshot, "view"> & { view: any };

interface Client {
  socket: Socket;
  rooms: RoomSnapshot[];
  tables: Snap[];
  left: { tableId: TableId; reason?: string }[];
  poses: Record<string, unknown>[];
  /** Every reply this client got to a request that was refused. */
  refusals: unknown[];
  joined?: Joined;
  /** The seat this client holds at its table; null for the host. */
  seat?: number | null;
}

let server: GameServer;
let clients: Client[] = [];
let tokens: string[] = [];
let nextId = 0;

// Tests act at bot speed, far faster than the default limit allows a person.
const UNLIMITED = { burst: 1e9, perSecond: 1e9 };

/** The same deals on every run: Fisher-Yates on a seeded generator (mulberry32). */
function seededShuffle(seed: number): <T>(deck: T[]) => T[] {
  const random = (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return (deck) => {
    const cards = [...deck];
    for (let i = cards.length - 1; i > 0; i -= 1) {
      const j = Math.floor(random() * (i + 1));
      [cards[i], cards[j]] = [cards[j], cards[i]];
    }
    return cards;
  };
}

async function boot(options: GameServerOptions = {}): Promise<void> {
  server = createGameServer({ rateLimit: UNLIMITED, holdMs: 60, ...options });
  await new Promise<void>((resolve) => server.http.listen(0, resolve));
}

async function client(): Promise<Client> {
  if (!server) await boot();
  const { port } = server.http.address() as AddressInfo;
  const socket = connect(`http://localhost:${port}`, { transports: ["websocket"], forceNew: true, reconnection: false });
  const made: Client = { socket, rooms: [], tables: [], left: [], poses: [], refusals: [] };
  socket.on("room", (snap) => made.rooms.push(snap));
  socket.on("table", (snap) => made.tables.push(snap));
  socket.on("table:left", (payload) => made.left.push(payload));
  socket.on("poses", (poses) => made.poses.push(poses));
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  clients.push(made);
  return made;
}

afterEach(async () => {
  vi.useRealTimers();
  // The secret token goes to its owner in the Joined reply and nowhere else.
  for (const c of clients) {
    const seen = JSON.stringify([c.rooms, c.tables, c.left, c.poses, c.refusals]);
    for (const token of tokens) expect(seen.includes(token)).toBe(false);
  }
  clients.forEach((c) => c.socket.close());
  clients = [];
  tokens = [];
  await server?.io.close();
  server = undefined as unknown as GameServer;
});

async function send(c: Client, event: string, payload: unknown = {}): Promise<any> {
  const reply = await c.socket.emitWithAck(event, payload);
  if (!reply.ok) c.refusals.push(reply);
  return reply;
}

async function until(condition: () => boolean, what = "the server"): Promise<void> {
  for (let i = 0; i < 5000; i += 1) {
    if (condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const lastRoom = (c: Client): RoomSnapshot => c.rooms[c.rooms.length - 1];
const lastTable = (c: Client): Snap => c.tables[c.tables.length - 1];
const summaryOf = (c: Client, tableId: TableId) => lastRoom(c).tables.find((t) => t.id === tableId)!;

/** A new connection that creates a room (no code) or joins one. */
async function enter(name: string, code?: string): Promise<Client> {
  const c = await client();
  const reply = code ? await send(c, "room:join", { code, name }) : await send(c, "room:create", { name });
  expect(reply).toMatchObject({ ok: true });
  c.joined = reply;
  tokens.push(reply.token);
  return c;
}

const serverMatch = (code: string, tableId: TableId) => server.rooms.rooms.get(code)!.tables.find((t) => t.id === tableId)!.match;
const revision = (code: string, tableId: TableId) => serverMatch(code, tableId)!.revision;
const settled = (all: Client[], code: string, tableId: TableId) =>
  until(() => all.every((c) => lastTable(c)?.revision === revision(code, tableId) && lastTable(c).view), "table snapshots");

/** A room whose first table of `game` has `humans` seated players and, optionally, a host; not yet started. */
async function table(humans: number, withHost = false, game: string = "bid-whist") {
  const tableId = `${game}-1` as TableId;
  const players: Client[] = [];
  for (let i = 0; i < humans; i += 1) players.push(await enter(`P${i}`, players[0]?.joined!.code));
  const code = players[0].joined!.code;
  for (const [seat, player] of players.entries()) {
    expect(await send(player, "table:sit", { tableId, role: "player", seat })).toEqual({ ok: true, seat });
    player.seat = seat;
  }
  const host = withHost ? await enter("Host", code) : null;
  if (host) expect(await send(host, "table:sit", { tableId, role: "host" })).toEqual({ ok: true, seat: null });
  if (host) host.seat = null;
  const all = host ? [...players, host] : players;
  return { code, tableId, players, host, all };
}

type Table = Awaited<ReturnType<typeof table>>;

async function begin({ code, tableId, players, host, all }: Table): Promise<void> {
  for (const player of players) expect(await send(player, "table:ready", { ready: true })).toEqual({ ok: true });
  expect(await send(host ?? players[0], "table:start")).toEqual({ ok: true });
  await settled(all, code, tableId);
}

const act = (c: Client, action: unknown, expectedRevision = lastTable(c).revision) =>
  send(c, "table:action", { actionId: `t${(nextId += 1)}`, expectedRevision, action });

/** People act from what their own snapshot tells them, until `done` or the game is over. */
async function play(
  { code, tableId, game }: { code: string; tableId: TableId; game: string },
  players: Client[],
  all: Client[],
  done: (view: any) => boolean = () => false,
): Promise<void> {
  for (let guard = 0; guard < 20000; guard += 1) {
    const view = lastTable(players[0]).view;
    if (view.phase === "game-over" || done(view)) return;
    const actor = view.phase === "hand-over" ? players[0] : players.find((p) => lastTable(p).view.legal)!;
    const action = view.phase === "hand-over" ? { type: "next-hand" } : GAMES[game].chooseAction(lastTable(actor).view);
    expect(await act(actor, action)).toMatchObject({ ok: true });
    await settled(all, code, tableId);
  }
  throw new Error("Game did not finish");
}

const CARD = /"((?:clubs|diamonds|hearts|spades)-\d+|joker-(?:little|big))"/g;
const cardIds = (value: unknown): string[] => [...JSON.stringify(value ?? null).matchAll(CARD)].map((m) => m[1]);

/** At every revision of a live hand, nobody's snapshot contains a card from someone else's hand. */
function expectHandsPrivate(all: Client[]): void {
  const byRevision = new Map<number, Snap[]>();
  for (const c of all) {
    for (const snap of c.tables) {
      if (!snap.view) continue;
      // Each connection only ever gets its own seat's view.
      expect(snap.you).toBe(c.seat);
      if (snap.you === null) {
        expect(snap.view.hand).toBeNull();
        expect(snap.view.legal).toBeNull();
      }
      if (snap.view.phase === "hand-over" || snap.view.phase === "game-over") continue;
      byRevision.set(snap.revision, [...(byRevision.get(snap.revision) ?? []), snap]);
    }
  }
  let compared = 0;
  for (const snaps of byRevision.values()) {
    for (const owner of snaps) {
      if (owner.you === null) continue;
      const held = new Set(cardIds(owner.view.hand));
      for (const other of snaps) {
        // The same seat's snapshot can arrive twice for one revision.
        if (other.you === owner.you) continue;
        expect(cardIds(other.view).filter((id) => held.has(id))).toEqual([]);
        compared += 1;
      }
    }
  }
  expect(compared).toBeGreaterThan(0);
}

/** Card faces never travel in the public room snapshot. */
function expectRoomsPublic(all: Client[]): void {
  // Table ids such as "spades-2" look like card ids, so they are left out of the search.
  const rooms = all.flatMap((c) => c.rooms).map((room) => room.tables.map(({ seats, host, options }) => [seats, host, options]));
  expect(cardIds(rooms)).toEqual([]);
}

describe("rooms", () => {
  it("creates a room with a code and lets others join by it in any letter case", async () => {
    const a = await enter("  Ada\u0007  ");
    const { code, memberId, token } = a.joined!;
    expect(code).toHaveLength(8);
    expect([...code].every((ch) => ROOM_CODE_ALPHABET.includes(ch))).toBe(true);
    expect(token.length).toBeGreaterThanOrEqual(22); // 128 bits in base64url
    const b = await enter("Bo", `  ${code.toLowerCase()} `);
    expect(b.joined!.code).toBe(code);
    expect(b.joined!.memberId).not.toBe(memberId);
    await until(() => lastRoom(a)?.members.length === 2 && lastRoom(b)?.members.length === 2);
    expect(lastRoom(a)).toMatchObject({ code, you: memberId });
    expect(lastRoom(b).you).toBe(b.joined!.memberId);
    expect(lastRoom(a).members).toEqual([
      { id: memberId, name: "Ada", connected: true, tableId: null, look: STARTING_LOOKS[0] },
      { id: b.joined!.memberId, name: "Bo", connected: true, tableId: null, look: STARTING_LOOKS[1] },
    ]);
    expect(lastRoom(a).tables.map((t) => [t.id, t.game, t.status])).toEqual([
      ["tonk-1", "tonk", "available"],
      ["tonk-2", "tonk", "available"],
      ["spades-1", "spades", "available"],
      ["spades-2", "spades", "available"],
      ["bid-whist-1", "bid-whist", "available"],
      ["bid-whist-2", "bid-whist", "available"],
    ]);
  });

  it("refuses bad codes, bad names and requests from outside a room", async () => {
    const a = await enter("Ada");
    const c = await client();
    for (const code of ["ZZZZZZZZ", "", 7, null, undefined]) {
      expect(await send(c, "room:join", { code, name: "Cy" })).toMatchObject({ ok: false, error: "no-such-room" });
    }
    for (const name of ["", "   ", "\u0000\u0007", "x".repeat(21), 5, null, undefined, { a: 1 }]) {
      expect(await send(c, "room:create", { name })).toMatchObject({ ok: false, error: "bad-request" });
      expect(await send(c, "room:join", { code: a.joined!.code, name })).toMatchObject({ ok: false, error: "bad-request" });
    }
    for (const event of ["room:leave", "table:stand", "table:start", "table:reset", "table:action", "table:sit"]) {
      expect(await send(c, event, { tableId: "tonk-1", role: "player" })).toMatchObject({ ok: false, error: "not-in-room" });
    }
    expect(await send(c, "room:resume", { token: "nope" })).toMatchObject({ ok: false, error: "bad-token" });
    expect(await send(c, "room:resume", { token: a.joined!.memberId })).toMatchObject({ ok: false, error: "bad-token" });
    expect(await send(a, "room:create", { name: "Again" })).toMatchObject({ ok: false, error: "bad-request" });
    expect(server.rooms.rooms.size).toBe(1);
  });

  it("refuses the 33rd member", async () => {
    const first = await enter("M0");
    for (let i = 1; i < MAX_ROOM_MEMBERS; i += 1) await enter(`M${i}`, first.joined!.code);
    const extra = await client();
    expect(await send(extra, "room:join", { code: first.joined!.code, name: "Late" })).toMatchObject({ ok: false, error: "room-full" });
    await until(() => lastRoom(first).members.length === MAX_ROOM_MEMBERS);
  });

  it("deletes a room when its last member leaves or times out", async () => {
    const a = await enter("Ada");
    const b = await enter("Bo", a.joined!.code);
    expect(await send(a, "room:leave")).toEqual({ ok: true });
    await until(() => lastRoom(b).members.length === 1);
    expect(server.rooms.rooms.size).toBe(1);
    expect(await send(a, "room:resume", { token: a.joined!.token })).toMatchObject({ ok: false, error: "bad-token" });
    b.socket.close();
    await until(() => server.rooms.rooms.size === 0, "the hold to expire");
  });

  it("answers an event sent with no payload, a non-object payload or extra arguments", async () => {
    const c = await client();
    const reply = (...args: unknown[]) => new Promise((resolve) => c.socket.emit("table:stand", ...args, resolve));
    for (const args of [[], [{}, "extra"], ["text"], [null], [[1, 2]]]) {
      expect(await reply(...args)).toMatchObject({ ok: false, error: "not-in-room" });
    }
    c.socket.emit("room:create"); // no ack at all
    c.socket.emit("pose");
    c.socket.emit("pose", "text");
    const joined = await send(c, "room:create", { name: "Still here" });
    expect(joined).toMatchObject({ ok: true });
    tokens.push(joined.token);
  });

  it("throttles a socket that sends too fast and lets it back in at the refill rate", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); // the clock only moves when the test moves it
    await boot({ rateLimit: { burst: 2, perSecond: 2 } });
    const c = await enter("Ada");
    expect(await send(c, "table:sit", { tableId: "tonk-1", role: "player" })).toMatchObject({ ok: true });
    expect(await send(c, "table:ready", { ready: true })).toMatchObject({ ok: false, error: "rate-limited" });
    vi.setSystemTime(Date.now() + 500); // half a second at 2 per second is one more event
    expect(await send(c, "table:ready", { ready: true })).toMatchObject({ ok: true });
    expect(await send(c, "table:start")).toMatchObject({ ok: false, error: "rate-limited" });
    expect(lastRoom(c).tables[0].status).toBe("lobby");
  });

  it("refuses a new room once the server holds MAX_ROOMS", () => {
    const rooms = new Rooms(() => {});
    try {
      for (let i = 0; i < MAX_ROOMS; i += 1) rooms.create("Ada");
      expect(() => rooms.create("Ada")).toThrow("The server is full");
      expect(rooms.rooms.size).toBe(MAX_ROOMS);
    } finally {
      rooms.close();
    }
  });

  it("accepts a handshake only from its own or an allowed Origin", async () => {
    process.env.ALLOWED_ORIGINS = "https://play.example";
    try {
      await boot();
      const { port } = server.http.address() as AddressInfo;
      const connects = (origin: string) =>
        new Promise<boolean>((resolve) => {
          const socket = connect(`http://localhost:${port}`, {
            transports: ["websocket"],
            forceNew: true,
            reconnection: false,
            extraHeaders: { Origin: origin },
          });
          socket.once("connect", () => (socket.close(), resolve(true)));
          socket.once("connect_error", () => (socket.close(), resolve(false)));
        });
      expect(await connects("https://evil.example")).toBe(false);
      expect(await connects("null")).toBe(false);
      expect(await connects("https://play.example")).toBe(true);
      expect(await connects(`http://localhost:${port}`)).toBe(true);
    } finally {
      delete process.env.ALLOWED_ORIGINS;
    }
  });

  it("shares valid poses about ten times a second and drops invalid ones", async () => {
    const a = await enter("Ada");
    const b = await enter("Bo", a.joined!.code);
    a.socket.emit("pose", { x: 1, z: -2, ry: 0.5, extra: "dropped" });
    await until(() => a.joined!.memberId in (b.poses.at(-1) ?? {}), "poses");
    expect(b.poses.at(-1)).toEqual({ [a.joined!.memberId]: { x: 1, z: -2, ry: 0.5 } });
    for (const bad of [{ x: 201, z: 0, ry: 0 }, { x: 0, z: "1", ry: 0 }, { x: 0, z: 0 }, { x: null, z: 0, ry: 0 }, { x: 0, z: 0, ry: -1e9 }]) {
      a.socket.emit("pose", bad);
    }
    b.socket.emit("pose", { x: 3, z: 4, ry: 0 });
    await until(() => Object.keys(a.poses.at(-1) ?? {}).length === 2, "both poses");
    expect(a.poses.at(-1)).toEqual({ [a.joined!.memberId]: { x: 1, z: -2, ry: 0.5 }, [b.joined!.memberId]: { x: 3, z: 4, ry: 0 } });
    const sent = a.poses.length;
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(a.poses.length).toBe(sent); // nothing changed, nothing sent
  });

  it("shares a pose's feet height when it is sent and in range, and drops the whole pose when it is not", async () => {
    const a = await enter("Ada");
    const b = await enter("Bo", a.joined!.code);
    const seen = () => b.poses.at(-1)?.[a.joined!.memberId] as { x: number; y?: number } | undefined;
    a.socket.emit("pose", { x: 1, z: -2, ry: 0.5, y: 0.75 });
    await until(() => seen() !== undefined, "the pose");
    expect(seen()).toEqual({ x: 1, z: -2, ry: 0.5, y: 0.75 });
    // The limits themselves are allowed: below the bottom of the pool, and well above any jump.
    for (const y of [-3, 5, 0]) {
      a.socket.emit("pose", { x: 2, z: -2, ry: 0.5, y });
      await until(() => seen()?.x === 2 && seen()?.y === y, `the pose at height ${y}`);
    }
    // No height at all is a pose on the floor, which is what an older client sends.
    a.socket.emit("pose", { x: 3, z: -2, ry: 0.5 });
    await until(() => seen()?.x === 3, "the pose with no height");
    expect(seen()).toEqual({ x: 3, z: -2, ry: 0.5 });
    // A bad height drops the whole pose, its position included.
    const sent = b.poses.length;
    for (const y of [5.01, -3.01, "1", null, true, [1], {}]) a.socket.emit("pose", { x: 9, z: 9, ry: 0, y });
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(b.poses.length).toBe(sent);
    expect(seen()).toEqual({ x: 3, z: -2, ry: 0.5 });
  });
});

describe("tables", () => {
  it("seats four players and a host and turns a sixth person away", async () => {
    const { code, tableId, players, host } = await table(4, true);
    const extra = await enter("Extra", code);
    const sit = (payload: object) => send(extra, "table:sit", { tableId, role: "player", ...payload });
    expect(await sit({})).toMatchObject({ ok: false, error: "table-full" });
    expect(await sit({ seat: 2 })).toMatchObject({ ok: false, error: "seat-taken" });
    expect(await sit({ role: "host" })).toMatchObject({ ok: false, error: "host-taken" });
    expect(await sit({ tableId: "poker-1" })).toMatchObject({ ok: false, error: "no-such-table" });
    expect(await sit({ tableId: "toString" })).toMatchObject({ ok: false, error: "no-such-table" });
    expect(await sit({ role: "dealer" })).toMatchObject({ ok: false, error: "bad-request" });
    for (const seat of [4, -1, 1.5, "0", null]) expect(await sit({ seat })).toMatchObject({ ok: false, error: "bad-request" });
    for (const event of ["table:stand", "table:ready", "table:options", "table:start", "table:action", "table:reset"]) {
      expect(await send(extra, event, { ready: true })).toMatchObject({ ok: false, error: "not-at-table" });
    }
    expect(await send(players[0], "table:sit", { tableId: "bid-whist-2", role: "player" })).toMatchObject({ ok: false, error: "already-seated" });
    expect(await send(host!, "table:sit", { tableId: "tonk-1", role: "host" })).toMatchObject({ ok: false, error: "already-seated" });
    expect(await send(host!, "table:ready", { ready: true })).toMatchObject({ ok: false, error: "not-a-player" });

    await until(() => lastRoom(extra).members.length === 6);
    const summary = summaryOf(extra, tableId);
    expect(summary.status).toBe("lobby");
    expect(summary.seats.map((s) => [s.occupant, s.memberId, s.ready])).toEqual(players.map((p) => ["human", p.joined!.memberId, false]));
    expect(summary.host).toEqual({ memberId: host!.joined!.memberId, name: "Host", connected: true });
    expect(summary.managerId).toBe(host!.joined!.memberId);
    for (const [seat, player] of players.entries()) expect(lastTable(player)).toEqual({ tableId, game: "bid-whist", revision: 0, you: seat, view: null });
    expect(lastTable(host!)).toMatchObject({ you: null, view: null });
    expect(extra.tables).toEqual([]);
  });

  it("lets only the manager set house rules and start, and only when everyone is ready", async () => {
    const a = await enter("Ada");
    const code = a.joined!.code;
    const b = await enter("Bo", code);
    const tableId: TableId = "spades-1";
    expect(await send(a, "table:sit", { tableId, role: "player", seat: 2 })).toEqual({ ok: true, seat: 2 });
    expect(await send(b, "table:sit", { tableId, role: "player" })).toEqual({ ok: true, seat: 0 });
    [a.seat, b.seat] = [2, 0];
    await until(() => summaryOf(a, tableId).seats[0].occupant === "human");
    expect(summaryOf(a, tableId).managerId).toBe(a.joined!.memberId); // seated longest

    const rules = { preset: "jokers", target: 100, nil: true, bagPenalty: false };
    expect(await send(b, "table:options", { options: rules })).toMatchObject({ ok: false, error: "not-manager" });
    expect(await send(b, "table:start")).toMatchObject({ ok: false, error: "not-manager" });
    expect(await send(a, "table:options", { options: { ...rules, target: 7 } })).toMatchObject({ ok: false, error: "illegal" });
    expect(await send(a, "table:options", { options: "house" })).toMatchObject({ ok: false, error: "illegal" });
    expect(await send(a, "table:ready", { ready: "yes" })).toMatchObject({ ok: false, error: "bad-request" });
    expect(await send(a, "table:ready", { ready: true })).toEqual({ ok: true });
    expect(await send(b, "table:ready", { ready: true })).toEqual({ ok: true });
    expect(await send(a, "table:options", { options: { ...rules, sneaky: 1 } })).toEqual({ ok: true });
    await until(() => (summaryOf(b, tableId).options as any).preset === "jokers");
    expect(summaryOf(b, tableId).options).toEqual(rules);
    expect(summaryOf(b, tableId).seats.map((s) => s.ready)).toEqual([false, false, false, false]);

    expect(await send(a, "table:start")).toMatchObject({ ok: false, error: "not-ready" });
    expect(await send(a, "table:ready", { ready: true })).toEqual({ ok: true });
    expect(await send(a, "table:start")).toMatchObject({ ok: false, error: "not-ready" });
    expect(await send(a, "table:reset")).toMatchObject({ ok: false, error: "not-started" });
    expect(await send(a, "table:action", { actionId: "x", expectedRevision: 0, action: {} })).toMatchObject({ ok: false, error: "not-started" });
    expect(await send(b, "table:ready", { ready: true })).toEqual({ ok: true });
    expect(await send(a, "table:start")).toEqual({ ok: true });
    await settled([a, b], code, tableId);
    expect(lastTable(a).view.options).toEqual(rules);
    await until(() => summaryOf(b, tableId).status === "playing");
    expect(summaryOf(b, tableId).seats.map((s) => s.occupant)).toEqual(["human", "bot", "human", "bot"]);

    // Mid-match: no new players, no rule changes, no second start; a host may still arrive and go.
    const late = await enter("Late", code);
    expect(await send(late, "table:sit", { tableId, role: "player" })).toMatchObject({ ok: false, error: "in-play" });
    expect(await send(late, "table:sit", { tableId, role: "player", seat: 1 })).toMatchObject({ ok: false, error: "in-play" });
    expect(await send(a, "table:options", { options: rules })).toMatchObject({ ok: false, error: "in-play" });
    expect(await send(a, "table:start")).toMatchObject({ ok: false, error: "in-play" });
    expect(await send(a, "table:ready", { ready: false })).toMatchObject({ ok: false, error: "in-play" });
    const before = revision(code, tableId);
    expect(await send(late, "table:sit", { tableId, role: "host" })).toEqual({ ok: true, seat: null });
    late.seat = null;
    await until(() => lastTable(late)?.view);
    expect(lastTable(late)).toMatchObject({ you: null, revision: before });
    expect(lastTable(late).view.hand).toBeNull();
    expect(lastTable(late).view.legal).toBeNull();
    await until(() => summaryOf(a, tableId).managerId === late.joined!.memberId);
    expect(await send(late, "table:stand")).toEqual({ ok: true });
    expect(late.left).toEqual([{ tableId }]);
    await until(() => summaryOf(a, tableId).managerId === a.joined!.memberId);
    expect(revision(code, tableId)).toBe(before);
    expectHandsPrivate([a, b, late]);
  });

  it("clears the match when its last player leaves, keeping the lobby for a host", async () => {
    const t = await table(1, true, "tonk");
    await begin(t);
    const [player] = t.players;
    expect(await send(player, "table:stand")).toEqual({ ok: true });
    expect(player.left).toEqual([{ tableId: t.tableId }]);
    await until(() => lastTable(t.host!).view === null && summaryOf(t.host!, t.tableId).status === "lobby");
    expect(serverMatch(t.code, t.tableId)).toBeNull();
    expect(summaryOf(t.host!, t.tableId).seats.map((s) => s.occupant)).toEqual(["open", "open", "open", "open"]);
    expect(t.host!.left).toEqual([]);
    expect(await send(player, "table:sit", { tableId: t.tableId, role: "player", seat: 3 })).toEqual({ ok: true, seat: 3 });
    expect(await send(t.host!, "table:stand")).toEqual({ ok: true });
    expect(await send(player, "table:stand")).toEqual({ ok: true });
    await until(() => summaryOf(t.host!, t.tableId).status === "available");
    expect(lastRoom(player).members.map((m) => m.tableId)).toEqual([null, null]);
  });
});

describe("abandoning a match", () => {
  it("lets the manager clear a live match, which takes every other player off the table", async () => {
    const t = await table(2, true, "spades");
    const [a, b] = t.players;
    await begin(t);
    expect(await send(a, "table:reset")).toMatchObject({ ok: false, error: "not-manager" });
    expect(await send(t.host!, "table:stand")).toEqual({ ok: true });
    await until(() => summaryOf(a, t.tableId).managerId === a.joined!.memberId);
    expect(await send(a, "table:reset")).toEqual({ ok: true });
    await until(() => summaryOf(b, t.tableId).status === "lobby" && lastTable(a).view === null);
    expect(serverMatch(t.code, t.tableId)).toBeNull();
    expect(b.left).toEqual([{ tableId: t.tableId }]);
    expect(a.left).toEqual([]);
    expect(summaryOf(b, t.tableId).seats.map((s) => [s.occupant, s.ready])).toEqual([["human", false], ["open", false], ["open", false], ["open", false]]);
    // The player who was removed can sit again and a new match can start.
    expect(await send(b, "table:sit", { tableId: t.tableId, role: "player" })).toEqual({ ok: true, seat: 1 });
    await begin({ ...t, host: null, all: t.players });
  });
});

describe("actions", () => {
  it("lets the host deal the next hand and nothing else", async () => {
    await boot({ shuffle: seededShuffle(1) });
    const t = await table(1, true, "tonk");
    const { code, tableId, players, host, all } = t;
    await begin(t);
    await play({ ...t, game: "tonk" }, players, all, (view) => view.phase === "hand-over");
    expect(lastTable(host!).view.phase).toBe("hand-over");
    const before = revision(code, tableId);
    expect(await act(host!, { type: "pass" })).toMatchObject({ ok: false, error: "not-a-player" });
    // Seat 0 reusing the host's action id is a different action, not a repeat.
    const request = { actionId: "deal", expectedRevision: before, action: { type: "next-hand" } };
    expect(await send(host!, "table:action", request)).toMatchObject({ ok: true, revision: before + 1 });
    expect(await send(players[0], "table:action", request)).toMatchObject({ ok: false, error: "stale-revision" });
    await settled(all, code, tableId);
    expect(lastTable(players[0]).view.phase).not.toBe("hand-over");
  });

  it("applies a repeat once and refuses reused ids, stale revisions, out-of-turn, host and malformed actions", async () => {
    const t = await table(4, true);
    const { code, tableId, players, host, all } = t;
    await begin(t);
    const outsider = await enter("Out", code);
    const start = revision(code, tableId);
    const replies: unknown[] = [];
    const keep = <T>(reply: T): T => (replies.push(reply), reply);

    // Seat 1 opens. The same request sent twice lands once.
    const request = { actionId: "open", expectedRevision: start, action: GAMES["bid-whist"].chooseAction(lastTable(players[1]).view) };
    const [first, second] = await Promise.all([send(players[1], "table:action", request), send(players[1], "table:action", request)]);
    expect(keep(first)).toEqual({ ok: true, revision: start + 1 });
    expect(keep(second)).toEqual({ ok: true, revision: start + 1, duplicate: true });
    expect(revision(code, tableId)).toBe(start + 1);
    await settled(all, code, tableId);
    expect(lastTable(players[0]).view.auction).toHaveLength(1);

    const pass = { type: "bid", bid: null };
    const good = { actionId: "x", expectedRevision: start + 1, action: pass };
    const rejected = [
      [await send(players[1], "table:action", { ...request, action: { ...pass, again: 1 } }), "action-id-reused"],
      [await act(players[2], pass, start), "stale-revision"],
      [await act(players[0], pass), "illegal"],
      [await act(players[2], { type: "play", cardId: lastTable(players[2]).view.hand[0].id }), "illegal"],
      [await send(players[2], "table:action", { ...good, actionId: "" }), "bad-request"],
      [await send(players[2], "table:action", { ...good, expectedRevision: "1" }), "bad-request"],
      [await send(players[2], "table:action", { ...good, action: "pass" }), "bad-request"],
      [await send(players[2], "table:action", null), "bad-request"],
      [await act(players[2], { type: "bid", bid: null, pad: "x".repeat(3000) }), "bad-request"],
      [await act(host!, pass), "not-a-player"],
      [await send(outsider, "table:action", good), "not-at-table"],
    ] as const;
    for (const [reply, error] of rejected) expect(keep(reply)).toMatchObject({ ok: false, error });
    expect(revision(code, tableId)).toBe(start + 1);

    // Two seats act on the same revision at once: only the seat on turn gets through.
    const race = await Promise.all([act(players[3], pass), act(players[2], pass)]);
    race.forEach(keep);
    expect(race.map((r) => r.ok)).toEqual([false, true]);
    expect(revision(code, tableId)).toBe(start + 2);

    expect(cardIds(replies)).toEqual([]);
    await settled(all, code, tableId);
    expectHandsPrivate(all);
    expectRoomsPublic([...all, outsider]);
  });
});

describe("full games", () => {
  for (const game of GAME_IDS) {
    it(`${game}: four players and a host play to results, no hand is ever visible to another, then reset`, async () => {
      await boot({ shuffle: seededShuffle(1) });
      const t = await table(4, true, game);
      const { tableId, players, host, all } = t;
      await begin(t);
      for (const c of all) expect(lastTable(c)).toMatchObject({ tableId, game });
      await play({ ...t, game }, players, all);
      for (const c of all) expect(lastTable(c).view.phase).toBe("game-over");
      await until(() => all.every((c) => summaryOf(c, tableId).status === "results"));
      expectHandsPrivate(all);
      expectRoomsPublic(all);

      expect(await act(players[0], { type: "next-hand" })).toMatchObject({ ok: false, error: "illegal" });
      expect(await send(players[0], "table:reset")).toMatchObject({ ok: false, error: "not-manager" });
      expect(await send(host!, "table:reset")).toEqual({ ok: true });
      await until(() => all.every((c) => summaryOf(c, tableId).status === "lobby" && lastTable(c).view === null));
      expect(summaryOf(host!, tableId).seats.map((s) => [s.occupant, s.ready])).toEqual(Array(4).fill(["human", false]));
      // The creator saw every status the table went through, in order.
      const statuses = players[0].rooms.map((room) => room.tables.find((x) => x.id === tableId)!.status);
      expect(statuses.filter((status, i) => status !== statuses[i - 1])).toEqual(["available", "lobby", "playing", "results", "lobby"]);
    }, 120_000); // a whole game over real sockets, one round trip per move

    it(`${game}: one player and three bots play to results`, async () => {
      await boot({ shuffle: seededShuffle(1) });
      const t = await table(1, false, game);
      const [player] = t.players;
      expect(summaryOf(player, t.tableId).matchTime).toBeNull();
      await begin(t);
      expect(summaryOf(player, t.tableId).seats.map((s) => s.occupant)).toEqual(["human", "bot", "bot", "bot"]);
      expect(summaryOf(player, t.tableId).matchTime).toMatchObject({ running: true });
      // The turn clock is off by default: nobody is on it and nobody gets strikes.
      expect(lastTable(player)).toMatchObject({ clock: null, strikes: [0, 0, 0, 0] });
      await play({ ...t, game }, t.players, t.all);
      expect(lastTable(player).view.phase).toBe("game-over");
      await until(() => summaryOf(player, t.tableId).status === "results");
      // The match time stops at the final time and stays there in later room snapshots.
      const final = summaryOf(player, t.tableId).matchTime!;
      expect(final.running).toBe(false);
      expect(final.elapsedMs).toBeGreaterThan(0);
      await new Promise((resolve) => setTimeout(resolve, 20));
      await enter("Watcher", t.code);
      await until(() => lastRoom(player).members.length === 2);
      expect(summaryOf(player, t.tableId).matchTime).toEqual(final);
      expect(await send(player, "table:reset")).toEqual({ ok: true });
      await until(() => summaryOf(player, t.tableId).seats[1].occupant === "open");
      expect(summaryOf(player, t.tableId).matchTime).toBeNull();
    }, 120_000);
  }
});

describe("reconnecting", () => {
  it("gives a player who resumes within the hold the same seat, fresh snapshots and an unchanged match", async () => {
    await boot({ holdMs: 30_000 });
    const t = await table(4, true);
    const { code, tableId, players, all } = t;
    await begin(t);
    const dropped = players[1];
    const { memberId, token } = dropped.joined!;
    const before = lastTable(dropped);
    dropped.socket.close();
    await until(() => summaryOf(players[0], tableId).seats[1].connected === false);
    expect(summaryOf(players[0], tableId).seats[1]).toMatchObject({ occupant: "human", memberId });
    expect(lastRoom(players[0]).members.find((m) => m.id === memberId)).toMatchObject({ connected: false, tableId });

    const stranger = await client();
    expect(await send(stranger, "room:resume", { token: `${token}x` })).toMatchObject({ ok: false, error: "bad-token" });
    expect(await send(stranger, "room:resume", { token: 12 })).toMatchObject({ ok: false, error: "bad-token" });
    expect(await send(stranger, "room:resume", {})).toMatchObject({ ok: false, error: "bad-token" });
    // A connection that already speaks for one member cannot take over another.
    expect(await send(players[0], "room:resume", { token })).toMatchObject({ ok: false, error: "bad-request" });

    const back = await client();
    expect(await send(back, "room:resume", { token })).toEqual({ ok: true, code, memberId, token });
    back.seat = dropped.seat;
    await until(() => back.rooms.length > 0 && back.tables.length > 0);
    expect(lastTable(back)).toEqual(before);
    expect(lastRoom(back).you).toBe(memberId);
    await until(() => summaryOf(players[0], tableId).seats[1].connected === true);
    expect(revision(code, tableId)).toBe(before.revision);

    // The resumed connection plays on: seat 1 opens the auction.
    expect(await act(back, GAMES["bid-whist"].chooseAction(lastTable(back).view))).toMatchObject({ ok: true });
    await settled([...all.filter((c) => c !== dropped), back], code, tableId);
    expectHandsPrivate([...all, back]);
  });

  it("lets a second connection take over from the first", async () => {
    await boot({ holdMs: 30_000 });
    const t = await table(2);
    const [a, first] = t.players;
    const { memberId, token } = first.joined!;
    const second = await client();
    expect(await send(second, "room:resume", { token })).toMatchObject({ ok: true, memberId });
    await until(() => first.socket.disconnected && second.tables.length > 0);
    expect(lastTable(second)).toMatchObject({ tableId: t.tableId, you: 1 });
    // The first connection closing must not mark the member as gone.
    expect(await send(second, "table:ready", { ready: true })).toEqual({ ok: true });
    await until(() => summaryOf(a, t.tableId).seats[1].ready);
    expect(summaryOf(a, t.tableId).seats[1]).toMatchObject({ memberId, connected: true });
    expect(lastRoom(a).members).toHaveLength(2);
  });

  it("hands the seat to a bot when the hold expires, and the others finish the hand", async () => {
    const t = await table(4);
    const { code, tableId, players } = t;
    await begin(t);
    const gone = players[1]; // seat 1 is on turn
    gone.socket.close();
    const rest = players.filter((p) => p !== gone);
    await until(() => summaryOf(rest[0], tableId).seats[1].occupant === "bot", "the hold to expire");
    expect(lastRoom(rest[0]).members).toHaveLength(3);
    await settled(rest, code, tableId);
    expect(lastTable(rest[0]).view.auction.length).toBeGreaterThanOrEqual(1);
    await play({ ...t, game: "bid-whist" }, rest, rest, (view) => view.phase === "hand-over");
    expect(["hand-over", "game-over"]).toContain(lastTable(rest[0]).view.phase);
    expectHandsPrivate(players);

    const late = await client();
    expect(await send(late, "room:resume", { token: gone.joined!.token })).toMatchObject({ ok: false, error: "bad-token" });
  });

  it("opens a lobby seat when its player's hold expires", async () => {
    const t = await table(2);
    t.players[1].socket.close();
    await until(() => summaryOf(t.players[0], t.tableId).seats[1].occupant === "open", "the hold to expire");
    expect(lastRoom(t.players[0]).members).toHaveLength(1);
  });

  describe("a place nobody comes back to", () => {
    const tableId = "spades-1";
    /** Ann (seat 0, the manager) and Bea (seat 1) at a table on a long hold, with a clock the test moves; what each is sent is kept. */
    function lobby() {
      vi.useFakeTimers();
      const sent: { to: string; event: string; payload: any }[] = [];
      const rooms = new Rooms((to, event, payload) => sent.push({ to, event, payload }), { holdMs: 15 * 60_000, walkers: 0 });
      const { code, memberId: ann } = rooms.create("Ann");
      const { memberId: bea } = rooms.join(code, "Bea");
      for (const id of [ann, bea]) {
        rooms.connected(id);
        rooms.sit(id, { tableId, role: "player" });
        rooms.ready(id, true);
      }
      const at = rooms.rooms.get(code)!.tables.find((t) => t.id === tableId)!;
      const names = () => at.seats.map((seat) => seat?.member.name ?? null);
      return { rooms, sent, code, ann, bea, at, names };
    }

    it("opens before a match after 20 seconds, so somebody else can sit there", () => {
      const { rooms, sent, code, ann, bea, names } = lobby();
      try {
        rooms.disconnected(ann);
        vi.advanceTimersByTime(19_900);
        expect(names()).toEqual(["Ann", "Bea", null, null]);
        // Ann manages the table, so until then Bea cannot start either.
        expect(() => rooms.start(bea)).toThrow("Only the table's manager");
        const { memberId: cy } = rooms.join(code, "Cy");
        rooms.connected(cy);
        expect(() => rooms.sit(cy, { tableId, role: "player", seat: 0 })).toThrow("That seat is taken");
        vi.advanceTimersByTime(200);
        expect(names()).toEqual([null, "Bea", null, null]);
        expect(sent.filter(({ to, event }) => to === bea && event === "room").at(-1)!.payload.tables.find((t: { id: string }) => t.id === tableId).managerId).toBe(bea);
        expect(rooms.sit(cy, { tableId, role: "player", seat: 0 })).toEqual({ seat: 0 });
        // Ann is still in the room, and is told once why she is standing.
        const told = () => sent.filter(({ to, event }) => to === ann && event === "table:left");
        expect(told()).toEqual([]);
        rooms.connected(ann);
        rooms.connected(ann);
        expect(told().map(({ payload }) => payload)).toEqual([{ tableId, reason: expect.stringContaining("You lost connection") }]);
      } finally {
        rooms.close();
      }
    });

    it("is kept for somebody back in time, and for somebody who is alone in the room", () => {
      const { rooms, ann, bea, names } = lobby();
      try {
        rooms.disconnected(ann);
        vi.advanceTimersByTime(15_000);
        rooms.connected(ann);
        rooms.disconnected(ann);
        vi.advanceTimersByTime(15_000);
        expect(names()).toEqual(["Ann", "Bea", null, null]);
        rooms.connected(ann);
        rooms.leave(bea);
        rooms.disconnected(ann);
        vi.advanceTimersByTime(60_000);
        expect(names()).toEqual(["Ann", null, null, null]);
      } finally {
        rooms.close();
      }
    });

    it("is kept through a match; after it only the manager's opens, so somebody can start a new game", () => {
      const { rooms, ann, bea, at, names } = lobby();
      try {
        rooms.start(ann);
        rooms.disconnected(ann);
        vi.advanceTimersByTime(60_000);
        expect(names()).toEqual(["Ann", "Bea", null, null]);
        at.match!.state!.phase = "game-over";
        rooms.connected(ann);
        rooms.disconnected(bea);
        vi.advanceTimersByTime(60_000);
        expect(names()).toEqual(["Ann", "Bea", null, null]);
        rooms.connected(bea);
        rooms.disconnected(ann);
        vi.advanceTimersByTime(21_000);
        expect(names()).toEqual([null, "Bea", null, null]);
        rooms.reset(bea);
        expect(at.match).toBeNull();
      } finally {
        rooms.close();
      }
    });

    it("opens for one absent manager after another, the host first, until the table is free", () => {
      const { rooms, code, ann, bea, at, names } = lobby();
      try {
        const [host, watcher] = ["Host", "Watcher"].map((name) => rooms.join(code, name).memberId);
        for (const id of [host, watcher]) rooms.connected(id);
        rooms.sit(host, { tableId, role: "host" });
        rooms.start(host);
        at.match!.state!.phase = "game-over";
        for (const id of [ann, bea, host]) rooms.disconnected(id);
        vi.advanceTimersByTime(19_900);
        expect([at.host?.name, ...names()]).toEqual(["Host", "Ann", "Bea", null, null]);
        vi.advanceTimersByTime(1000);
        expect([at.host, at.match, ...names()]).toEqual([null, null, null, null, null, null]);
        expect(rooms.sit(watcher, { tableId, role: "player" })).toEqual({ seat: 0 });
      } finally {
        rooms.close();
      }
    });
  });
});

describe("turn clock", () => {
  const REMOVED = "Time ran out on 3 of your turns, so a bot took your seat.";
  const BENCHED = "You ran out of time on too many turns. You can take a seat again in";

  it("strikes a present person whose time runs out, spares one on the seat hold once a match, and gives the seat to a bot at three", async () => {
    await boot({ turnMs: 300, holdMs: 30_000 });
    const t = await table(2, true, "spades");
    const { code, tableId } = t;
    const [a, b] = t.players;
    const host = t.host!;
    expect(lastTable(b)).not.toHaveProperty("clock");
    for (const player of t.players) expect(await send(player, "table:ready", { ready: true })).toEqual({ ok: true });
    // Seat 0 (the dealer, who bids last) drops before the deal, so every one of its timeouts falls on the hold.
    a.socket.close();
    await until(() => summaryOf(b, tableId).seats[0].connected === false, "seat 0 to drop");
    expect(await send(host, "table:start")).toEqual({ ok: true });
    await settled([b, host], code, tableId);
    const first = lastTable(host);
    expect(first.strikes).toEqual([0, 0, 0, 0]);
    expect(first.clock).toMatchObject({ seat: first.view.turn, totalMs: 300 });
    expect(first.clock!.remainingMs).toBeGreaterThan(0);
    // A tenth of the turn (at most 1 s) is kept back from the time shown, so a press made in time on screen arrives in time.
    expect(first.clock!.remainingMs).toBeLessThanOrEqual(270);

    // Seat 1 is present and never acts: its bid and its first two cards run out of time. Seat 0, spared once, needs a fourth timeout, a trick later.
    await until(() => b.left.length === 1, "three timeouts");
    expect(b.left).toEqual([{ tableId, reason: REMOVED }]);
    // The room snapshot follows the table snapshot that cleared the seat, on the same connection.
    await until(() => summaryOf(host, tableId).seats[1].occupant === "bot", "the seat to pass to a bot");
    // Each strike arrived in its own snapshot; the third took the seat, and the bot that has it carries none.
    const strikes = host.tables.flatMap((snap) => (snap.strikes ? [snap.strikes] : []));
    const seat1 = strikes.map((s) => s[1]);
    expect(seat1.filter((n, i) => n !== seat1[i - 1])).toEqual([0, 1, 2, 0]);
    expect(summaryOf(host, tableId).seats.map((s) => [s.occupant, s.connected])).toEqual([
      ["human", false],
      ["bot", false],
      ["bot", false],
      ["bot", false],
    ]);
    expect(lastRoom(b).members.find((m) => m.id === b.joined!.memberId)!.tableId).toBeNull();
    // Seat 0's first timeout on the hold (its bid) was spared; the next, its first card, counted.
    await until(() => host.tables.some((snap) => snap.strikes?.[0] === 1), "seat 0's first strike");
    expect(host.tables.find((snap) => snap.strikes?.[0] === 1)!.view.handCounts[0]).toBe(12);
    // One removal is not a bench.
    expect(await send(b, "table:sit", { tableId: "tonk-1", role: "player" })).toEqual({ ok: true, seat: 0 });
  });

  it("benches a person removed twice in a room from every seat and host place until the bench ends", async () => {
    await boot({ turnMs: 50, benchMs: 1000 });
    const a = await enter("Ada");
    const removed = async (tableId: TableId, count: number) => {
      expect(await send(a, "table:sit", { tableId, role: "player" })).toEqual({ ok: true, seat: 0 });
      expect(await send(a, "table:ready", { ready: true })).toEqual({ ok: true });
      expect(await send(a, "table:start")).toEqual({ ok: true });
      await until(() => a.left.length === count, "three timeouts");
    };
    await removed("spades-1", 1);
    expect(a.left[0]).toEqual({ tableId: "spades-1", reason: REMOVED });
    // The only person at that table is gone, so its match ended with them.
    await until(() => summaryOf(a, "spades-1").status === "available");
    await removed("bid-whist-2", 2);
    expect(a.left[1]).toEqual({ tableId: "bid-whist-2", reason: `${REMOVED} You can take a seat again in 0 minutes 1 second.` });
    for (const role of ["player", "host"]) {
      expect(await send(a, "table:sit", { tableId: "tonk-1", role })).toEqual({
        ok: false,
        error: "benched",
        message: `${BENCHED} 0 minutes 1 second.`,
      });
    }
    // Still in the room, free to walk about and watch.
    expect(lastRoom(a).members).toEqual([expect.objectContaining({ id: a.joined!.memberId, connected: true, tableId: null })]);
    await new Promise((resolve) => setTimeout(resolve, 1000));
    expect(await send(a, "table:sit", { tableId: "tonk-1", role: "host" })).toEqual({ ok: true, seat: null });
  });

  it("benches for ten minutes by default and gives the time left to the second", () => {
    vi.useFakeTimers();
    const left: unknown[] = [];
    const rooms = new Rooms((_id, event, payload) => event === "table:left" && left.push(payload), { turnMs: 1000 });
    try {
      const { memberId } = rooms.create("Ada");
      rooms.connected(memberId);
      for (const tableId of ["spades-1", "spades-2"] as const) {
        rooms.sit(memberId, { tableId, role: "player" });
        rooms.ready(memberId, true);
        rooms.start(memberId);
        vi.advanceTimersByTime(2999);
        expect(left).toHaveLength(tableId === "spades-1" ? 0 : 1);
        vi.advanceTimersByTime(1);
      }
      expect(left).toEqual([
        { tableId: "spades-1", reason: REMOVED },
        { tableId: "spades-2", reason: `${REMOVED} You can take a seat again in 10 minutes 0 seconds.` },
      ]);
      const sit = () => rooms.sit(memberId, { tableId: "bid-whist-1", role: "player" });
      expect(sit).toThrow(`${BENCHED} 10 minutes 0 seconds.`);
      vi.advanceTimersByTime(10 * 60_000 - 61_500);
      expect(sit).toThrow(`${BENCHED} 1 minute 2 seconds.`);
      vi.advanceTimersByTime(61_499);
      expect(sit).toThrow(`${BENCHED} 0 minutes 1 second.`);
      vi.advanceTimersByTime(1);
      expect(sit()).toEqual({ seat: 0 });
    } finally {
      rooms.close();
    }
  });

  it("spares a person away at the deadline once a match, so a drop or a reload before every deadline still earns strikes", () => {
    vi.useFakeTimers();
    const tables: unknown[] = [];
    const rooms = new Rooms((_id, event, payload) => event === "table" && tables.push(payload), { turnMs: 1000 });
    const strikes = () => (tables.at(-1) as TableSnapshot).strikes![0];
    try {
      const { memberId } = rooms.create("Ada");
      rooms.connected(memberId);
      rooms.sit(memberId, { tableId: "spades-1", role: "player" });
      rooms.ready(memberId, true);
      rooms.start(memberId);
      // Dropped early in the turn and back just 100 ms before the deadline: away for it, so spared.
      vi.advanceTimersByTime(100);
      rooms.disconnected(memberId);
      vi.advanceTimersByTime(800);
      rooms.connected(memberId);
      vi.advanceTimersByTime(200);
      expect(strikes()).toBe(0);
      // Offline at each later deadline (a reload, say) and back after it: the spare is used, so these count.
      for (const expected of [1, 2]) {
        vi.advanceTimersByTime(800);
        rooms.disconnected(memberId);
        vi.advanceTimersByTime(200);
        rooms.connected(memberId);
        expect(strikes()).toBe(expected);
      }
    } finally {
      rooms.close();
    }
  });

  it("starts a new match on the same table with no strikes", () => {
    vi.useFakeTimers();
    const left: unknown[] = [];
    const rooms = new Rooms((_id, event, payload) => event === "table:left" && left.push(payload), { turnMs: 1000 });
    try {
      const { memberId } = rooms.create("Ada");
      rooms.connected(memberId);
      rooms.sit(memberId, { tableId: "spades-1", role: "player" });
      rooms.ready(memberId, true);
      rooms.start(memberId);
      vi.advanceTimersByTime(2500); // two strikes
      rooms.reset(memberId); // abandons the live match; Ada, its manager, stays seated
      rooms.ready(memberId, true);
      rooms.start(memberId);
      vi.advanceTimersByTime(2999); // two more timeouts would remove her if the strikes carried over
      expect(left).toEqual([]);
    } finally {
      rooms.close();
    }
  });
});

describe("static files", () => {
  const fetchPath = (path: string, method = "GET") =>
    new Promise<{ status: number; type: string | undefined; body: string }>((resolve, reject) => {
      const { port } = server.http.address() as AddressInfo;
      // http.get sends the path exactly as written; fetch would normalise ".." away.
      get({ port, path, method }, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode!, type: res.headers["content-type"], body }));
      }).on("error", reject);
    });

  it("serves the built client, falls back to index.html and refuses to leave its folder", async () => {
    const outer = mkdtempSync(join(tmpdir(), "room-static-"));
    const root = join(outer, "dist");
    mkdirSync(join(root, "assets"), { recursive: true });
    writeFileSync(join(outer, "secret.txt"), "SECRET");
    writeFileSync(join(root, "index.html"), "<!doctype html><title>home</title>");
    writeFileSync(join(root, "assets", "app.js"), "console.log(1)");
    await boot();
    server.http.on("request", serveStatic(root));

    expect(await fetchPath("/")).toMatchObject({ status: 200, type: "text/html; charset=utf-8", body: expect.stringContaining("home") });
    expect(await fetchPath("/assets/app.js?v=1")).toEqual({ status: 200, type: "text/javascript; charset=utf-8", body: "console.log(1)" });
    expect(await fetchPath("/some/client/route")).toMatchObject({ status: 200, body: expect.stringContaining("home") });
    expect(await fetchPath("/assets/app.js", "HEAD")).toMatchObject({ status: 200, body: "" });
    for (const path of ["/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/..%5csecret.txt", "/assets/../../secret.txt"]) {
      const reply = await fetchPath(path);
      expect(reply.body).not.toContain("SECRET");
      expect([200, 403]).toContain(reply.status);
    }
    expect((await fetchPath("/..%2fsecret.txt")).status).toBe(403);
    expect((await fetchPath("/%E0%A4%A")).status).toBe(400);
    expect((await fetchPath("/", "POST")).status).toBe(405);
    // Socket.IO still answers its own paths.
    const c = await enter("Ada");
    expect(c.joined!.code).toHaveLength(8);
  });

  it("marks the page, and only the page, of a server with one room", async () => {
    const root = mkdtempSync(join(tmpdir(), "room-static-"));
    const page = "<!doctype html><html><head><title>home</title></head></html>";
    writeFileSync(join(root, "index.html"), page);
    writeFileSync(join(root, "app.js"), "'<head>'");
    for (const oneRoom of [true, false]) {
      await boot();
      server.http.on("request", serveStatic(root, oneRoom));
      const marked = oneRoom ? page.replace("<head>", `<head><meta name="${ONE_ROOM_META}">`) : page;
      for (const path of ["/", "/index.html", "/some/client/route"]) expect(await fetchPath(path)).toEqual({ status: 200, type: "text/html; charset=utf-8", body: marked });
      expect(await fetchPath("/", "HEAD")).toMatchObject({ status: 200, body: "" });
      expect((await fetchPath("/app.js")).body).toBe("'<head>'");
      await server.io.close();
    }
  });
});

describe("one person, one player", () => {
  /** Ann and Bea in a running match, on a server with or without one room for everybody. */
  async function playing(oneRoom: boolean) {
    await boot({ oneRoom, holdMs: 30_000 });
    const t = await table(2);
    await begin(t);
    return { ...t, ann: t.players[0], bea: t.players[1] };
  }

  it("asks a second device whether it is the same person, then moves the player there with seat and hand", async () => {
    const { ann, bea, tableId } = await playing(true);
    const hand = lastTable(ann).view.hand;
    expect(hand.length).toBeGreaterThan(0);
    const headset = await client();
    for (const name of ["P0", " p0 "]) expect(await send(headset, "room:create", { name })).toMatchObject({ ok: false, error: "name-taken" });
    expect(await send(headset, "room:create", { name: "P0", mine: "yes" })).toMatchObject({ ok: false, error: "name-taken" });

    const moved = await send(headset, "room:create", { name: "P0", mine: true });
    tokens.push(moved.token);
    expect(moved).toMatchObject({ ok: true, memberId: ann.joined!.memberId });
    await until(() => headset.tables.length > 0 && ann.socket.disconnected);
    expect(lastTable(headset)).toMatchObject({ tableId, you: 0 });
    expect(lastTable(headset).view.hand).toEqual(hand);
    expect(lastRoom(headset).members.map((m) => [m.name, m.connected])).toEqual([["P0", true], ["P1", true]]);
    expect(lastRoom(bea).members).toHaveLength(2);

    // The first device wakes up later with its old token: it must not pull the player back.
    const phone = await client();
    expect(await send(phone, "room:resume", { token: ann.joined!.token })).toMatchObject({ ok: false, error: "bad-token" });
    expect(headset.socket.connected).toBe(true);
  });

  it("goes on as the same player in a new tab of the same browser, without asking and whatever the name", async () => {
    const { ann, code } = await playing(false);
    const tab = await client();
    const moved = await send(tab, "room:join", { code, name: "Annie", token: ann.joined!.token });
    tokens.push(moved.token);
    expect(moved).toMatchObject({ ok: true, memberId: ann.joined!.memberId });
    await until(() => tab.tables.length > 0 && ann.socket.disconnected);
    expect(lastRoom(tab).members.map((m) => m.name)).toEqual(["Annie", "P1"]);

    // Had that answer been lost, the browser would still know only the old token: good for joining again, not for resuming.
    const retry = await client();
    expect(await send(retry, "room:resume", { token: ann.joined!.token })).toMatchObject({ ok: false, error: "bad-token" });
    const again = await send(retry, "room:join", { code, name: "Annie", token: ann.joined!.token });
    tokens.push(again.token);
    expect(again).toMatchObject({ ok: true, memberId: ann.joined!.memberId });
  });

  it("never gives a player away by name in a room with a code, nor by a token to somebody using another player's name", async () => {
    const { ann, bea, code } = await playing(false);
    const stranger = await client();
    expect(await send(stranger, "room:join", { code, name: "P0", mine: true })).toMatchObject({ ok: false, error: "name-taken" });
    expect(await send(stranger, "room:join", { code, name: "P0", mine: true, token: bea.joined!.token })).toMatchObject({ ok: false, error: "name-taken" });
    expect([ann.socket.connected, bea.socket.connected]).toEqual([true, true]);
    // A token of another room says nothing here.
    const elsewhere = await enter("Cy");
    expect(await send(stranger, "room:join", { code, name: "Cy", token: elsewhere.joined!.token })).toMatchObject({ ok: true, code });
    expect(elsewhere.socket.connected).toBe(true);
  });
});

describe("the refusal log", () => {
  it("gives the time and the reason, never a name, a code or a foreign address, and is capped", async () => {
    const lines: string[] = [];
    await boot({ log: (line) => lines.push(line) });
    const c = await client();
    await send(c, "room:join", { code: "WXYZ2345", name: "Zelda" });
    await send(c, "room:create", { name: "Zelda".repeat(50) });
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z refused room:join: no-such-room, No room has that code$/);
    expect(lines[1]).toContain("refused room:create: bad-request");

    const { port } = server.http.address() as AddressInfo;
    const stranger = connect(`http://localhost:${port}`, { transports: ["websocket"], forceNew: true, reconnection: false, extraHeaders: { Origin: "https://elsewhere.example" } });
    await new Promise((resolve) => stranger.once("connect_error", resolve));
    stranger.close();
    expect(lines[2]).toContain("refused connection:");
    expect(lines.join()).not.toMatch(/Zelda|WXYZ|elsewhere/);

    for (let i = 0; i < 100; i += 1) await send(c, "table:stand");
    expect(lines).toHaveLength(61);
    expect(lines[60]).toContain("not logged");
  });
});

describe("a private game with one room", () => {
  it("tells each page which kind of server it is", async () => {
    for (const oneRoom of [true, undefined]) {
      await boot({ oneRoom });
      const { port } = server.http.address() as AddressInfo;
      const socket = connect(`http://localhost:${port}`, { transports: ["websocket"], forceNew: true, reconnection: false });
      expect(await new Promise((resolve) => socket.once("mode", resolve))).toEqual({ oneRoom: oneRoom === true });
      socket.close();
      await server.io.close();
    }
  });


  it("puts everybody who creates a room in the same one, without a code", async () => {
    await boot({ oneRoom: true });
    const [host, guest] = [await client(), await client()];
    const first = await send(host, "room:create", { name: "Host" });
    const second = await send(guest, "room:create", { name: "Guest" });
    expect(first.ok && second.ok).toBe(true);
    expect(second.code).toBe(first.code);
    expect(second.memberId).not.toBe(first.memberId);
  });

  it("is off unless asked for", async () => {
    await boot();
    const [a, b] = [await client(), await client()];
    expect((await send(a, "room:create", { name: "A" })).code).not.toBe((await send(b, "room:create", { name: "B" })).code);
  });
});
