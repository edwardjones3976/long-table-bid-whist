// @vitest-environment node
import type { AddressInfo } from "node:net";
import { io as connect, type Socket } from "socket.io-client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createGameServer, type GameServer } from "../../server/index";
import { MAX_TOSS_SPEED, TOSS_BAGS, type Toss } from "../../shared/protocol";

interface Client {
  socket: Socket;
  id: string;
  code: string;
  tosses: (Toss & { memberId: string })[];
}

let server: GameServer;
let clients: Client[] = [];
const send = (c: Pick<Client, "socket">, event: string, payload: unknown = {}): Promise<any> => c.socket.emitWithAck(event, payload);

async function enter(name: string, code?: string): Promise<Client> {
  const { port } = server.http.address() as AddressInfo;
  const socket = connect(`http://localhost:${port}`, { transports: ["websocket"], forceNew: true, reconnection: false });
  const made: Client = { socket, id: "", code: "", tosses: [] };
  clients.push(made);
  socket.on("toss", (toss) => made.tosses.push(toss));
  if (name) {
    const reply = await send(made, code ? "room:join" : "room:create", { name, code });
    Object.assign(made, { id: reply.memberId, code: reply.code });
  }
  return made;
}

beforeEach(async () => {
  // Tests act far faster than the per-socket limit allows a person; the throw limit still applies.
  server = createGameServer({ rateLimit: { burst: 1e9, perSecond: 1e9 } });
  await new Promise<void>((resolve) => server.http.listen(0, resolve));
});
afterEach(async () => {
  vi.useRealTimers();
  clients.forEach((c) => c.socket.close());
  clients = [];
  await server.io.close();
});

const good: Toss = { round: 1_700_000_000_000, bag: 0, from: { x: 11.1, y: 1, z: -31 }, v: { x: 0.8, y: 5, z: -7.9 } };

it("shows a throw to everyone else in the room as only its checked numbers, never to the sender or another room", async () => {
  const a = await enter("Ana");
  const b = await enter("Bo", a.code);
  const elsewhere = await enter("Di");
  expect(await send(a, "toss", { ...good, from: { ...good.from, w: 1 }, memberId: b.id, note: "hello" })).toEqual({ ok: true });
  // Answered after the throw was passed on, so by now it has arrived wherever it was going.
  for (const c of [b, elsewhere, a]) await send(c, "look", {});
  expect(b.tosses).toEqual([{ memberId: a.id, ...good }]);
  expect(a.tosses).toEqual([]);
  expect(elsewhere.tosses).toEqual([]);
});

it("refuses numbers no throw has, and people outside a room", async () => {
  const a = await enter("Ana");
  const b = await enter("Bo", a.code);
  const bad: unknown[] = [
    {},
    null,
    { ...good, round: undefined },
    { ...good, round: -1 },
    { ...good, round: 0.5 },
    { ...good, round: 1e300 },
    { ...good, round: "1" },
    { ...good, bag: -1 },
    { ...good, bag: TOSS_BAGS },
    { ...good, bag: 0.5 },
    { ...good, bag: "0" },
    { ...good, from: null },
    { ...good, from: [11, 1, -31] },
    { ...good, from: { ...good.from, x: "11" } },
    // JSON has no NaN or Infinity: they arrive as null.
    { ...good, from: { ...good.from, y: NaN } },
    { ...good, v: { ...good.v, y: Infinity } },
    { ...good, v: { x: 1, y: 1 } },
    { ...good, from: { ...good.from, x: 25 } },
    { ...good, from: { ...good.from, y: 3.5 } },
    { ...good, from: { ...good.from, y: -0.1 } },
    { ...good, from: { ...good.from, z: -10 } },
    { ...good, v: { x: 0, y: MAX_TOSS_SPEED + 0.1, z: 0 } },
    { ...good, v: { x: 1e308, y: 1e308, z: 0 } },
  ];
  for (const payload of bad) expect(await send(a, "toss", payload), JSON.stringify(payload)).toMatchObject({ ok: false, error: "bad-request" });
  // None of them counted against the limit.
  expect(await send(a, "toss", good)).toEqual({ ok: true });
  await send(b, "look", {});
  expect(b.tosses).toHaveLength(1);
  expect(await send(await enter(""), "toss", good)).toMatchObject({ ok: false, error: "not-in-room" });
});

it("lets through six throws in four seconds, each player on their own count", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const a = await enter("Ana");
  const b = await enter("Bo", a.code);
  for (let i = 0; i < 6; i += 1) expect(await send(a, "toss", { ...good, bag: i % TOSS_BAGS })).toEqual({ ok: true });
  expect(await send(a, "toss", good)).toMatchObject({ ok: false, error: "rate-limited" });
  expect(await send(b, "toss", good)).toEqual({ ok: true });
  vi.setSystemTime(Date.now() + 4_000);
  expect(await send(a, "toss", good)).toEqual({ ok: true });
  await send(b, "look", {});
  expect(b.tosses).toHaveLength(7);
});
