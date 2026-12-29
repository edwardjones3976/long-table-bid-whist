/**
 * Socket.IO front for the room protocol in shared/protocol.ts. Binds each room
 * member to one live socket; the room and table rules live in rooms.ts.
 */
import { createReadStream, readFile, stat } from "node:fs";
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from "node:http";
import { extname, join, resolve, sep } from "node:path";
import { Server, type Socket } from "socket.io";
import type { Card } from "../shared/cards";
import { ONE_ROOM_META, type Joined } from "../shared/protocol";
import { RuleError } from "./games/game";
import { Refusal, Rooms } from "./rooms";

type Ack = (reply: unknown) => void;

export interface GameServerOptions {
  shuffle?: (deck: Card[]) => Card[];
  /** How long a dropped member keeps their place; defaults to SEAT_HOLD_MS. */
  holdMs?: number;
  /** Acknowledged events allowed per socket: a burst, refilled per second. */
  rateLimit?: { burst: number; perSecond: number };
  /** Milliseconds between bot moves; 0 (the default) plays them all at once. server/main.ts sets it for real play. */
  botDelayMs?: number;
  /** Milliseconds a finished trick stays before the next bot move; defaults to botDelayMs. */
  trickPauseMs?: number;
  /** Milliseconds a person has for each decision before a bot plays their turn and they get a strike; 0 (the default) turns the clock off. */
  turnMs?: number;
  /** How long a person removed for time twice in one room may not sit; defaults to BENCH_MS. */
  benchMs?: number;
  /** Walker bots per room, up to WALKERS (the default). The browser tests set 0, so none walks through their pictures. */
  walkers?: number;
  /** A private game: "Create a room" joins the room that is already there, so nobody needs a room code. */
  oneRoom?: boolean;
  /** Gets a line for each refused request or connection: the time and the reason, never a name, code, card or address. */
  log?: (line: string) => void;
}

export interface GameServer {
  http: HttpServer;
  io: Server;
  rooms: Rooms;
}

function allowedOrigins(): string[] {
  const fromEnv = (process.env.ALLOWED_ORIGINS ?? "").split(",").map((origin) => origin.trim()).filter(Boolean);
  const dev = process.env.NODE_ENV === "production" ? [] : ["http://localhost:5173", "https://localhost:5173"];
  return [...fromEnv, ...dev];
}

/** Refusals logged per minute, so a flood of them cannot fill the log. */
const LOG_LINES = 60;

/** `options` are for tests; none of them is reachable from any network message. */
export function createGameServer(options: GameServerOptions = {}): GameServer {
  const { burst, perSecond } = options.rateLimit ?? { burst: 60, perSecond: 20 };
  const origins = allowedOrigins();
  const http = createServer();

  let lines = 0;
  let minute = 0;
  /** `reason` is only ever text written in the server, nothing a visitor sent. */
  function logRefusal(what: string, reason: string): void {
    const now = Date.now();
    if (now - minute >= 60_000) [minute, lines] = [now, 0];
    lines += 1;
    if (lines <= LOG_LINES) options.log?.(`${new Date(now).toISOString()} refused ${what}: ${reason}`);
    else if (lines === LOG_LINES + 1) options.log?.(`${new Date(now).toISOString()} more refusals this minute are not logged`);
  }

  const io = new Server(http, {
    maxHttpBufferSize: 16 * 1024,
    cors: { origin: origins },
    // A silent drop (Wi-Fi lost, headset asleep) is noticed within 15 s, well inside one turn, so it is not struck as present.
    pingInterval: 10_000,
    pingTimeout: 5_000,
    // CORS headers do not stop a cross-site WebSocket, so the Origin is checked on every handshake.
    // Requests with no Origin header come from non-browser clients, which CORS never covered.
    allowRequest: (req, done) => {
      const origin = req.headers.origin;
      let same = false;
      try {
        same = origin !== undefined && new URL(origin).host === req.headers.host;
      } catch {
        // an unparseable Origin is refused
      }
      const allowed = origin === undefined || same || origins.includes(origin);
      if (!allowed) logRefusal("connection", "the page is not from an allowed address");
      done(null, allowed);
    },
  });

  /** memberId -> the one socket that speaks for that member. */
  const sockets = new Map<string, Socket>();
  const rooms = new Rooms((memberId, event, payload) => sockets.get(memberId)?.emit(event, payload), options);
  http.on("close", () => rooms.close());

  const no = (error: string, message: string) => ({ ok: false, error, message });

  io.on("connection", (socket) => {
    let tokens = burst;
    let refilled = Date.now();
    const me = (): string | undefined => socket.data.memberId;
    socket.emit("mode", { oneRoom: options.oneRoom === true });

    /** Runs a handler, always answers the ack, and never lets one socket crash the server. */
    function on(event: string, handler: (payload: any) => object | void): void {
      socket.on(event, (...args: unknown[]) => {
        // The ack is whatever function came last, even with no payload or extra arguments.
        const ack = args.filter((arg) => typeof arg === "function").at(-1);
        const reply = (ack as Ack | undefined) ?? (() => {});
        const payload = typeof args[0] === "object" && args[0] !== null ? args[0] : {};
        const now = Date.now();
        tokens = Math.min(burst, tokens + ((now - refilled) / 1000) * perSecond);
        refilled = now;
        if (tokens < 1) {
          logRefusal(event, "rate-limited, too many requests");
          return reply(no("rate-limited", "Too many requests; slow down"));
        }
        tokens -= 1;
        try {
          reply(handler(payload) ?? { ok: true });
        } catch (error) {
          if (error instanceof Refusal) {
            logRefusal(event, `${error.code}, ${error.message}`);
            return reply(no(error.code, error.message));
          }
          if (error instanceof RuleError) {
            // The rule's own words can tell what is in a hand, so they stay out of the log.
            logRefusal(event, "illegal");
            return reply(no("illegal", error.message));
          }
          console.error(`${event} failed:`, error instanceof Error ? error.message : "unknown error");
          reply(no("internal", "Server error"));
        }
      });
    }

    function bind(joined: Joined): object {
      const old = sockets.get(joined.memberId);
      if (old && old !== socket) {
        old.data.memberId = undefined;
        old.disconnect(true);
      }
      sockets.set(joined.memberId, socket);
      socket.data.memberId = joined.memberId;
      rooms.connected(joined.memberId);
      return { ok: true, ...joined };
    }

    function free(): void {
      if (me() !== undefined) throw new Refusal("bad-request", "Leave your current room first");
    }

    on("room:create", ({ name, look, token, mine }) => (free(), bind(rooms.create(name, look, options.oneRoom, { token, mine }))));
    on("room:join", ({ code, name, look, token, mine }) => (free(), bind(rooms.join(code, name, look, { token, mine }, options.oneRoom))));
    on("room:resume", ({ token }) => {
      const joined = rooms.resume(token);
      if (me() !== joined.memberId) free();
      return bind(joined);
    });
    on("room:leave", () => {
      const memberId = me();
      rooms.leave(memberId);
      sockets.delete(memberId!);
      socket.data.memberId = undefined;
    });
    on("table:sit", (payload) => ({ ok: true, ...rooms.sit(me(), payload) }));
    on("table:stand", () => rooms.stand(me()));
    on("table:ready", ({ ready }) => rooms.ready(me(), ready));
    on("table:options", ({ options: houseRules }) => rooms.options(me(), houseRules));
    on("table:start", () => rooms.start(me()));
    on("table:action", (request) => rooms.action(me(), request));
    on("table:reset", () => rooms.reset(me()));
    on("look", (payload) => rooms.look(me(), payload));
    on("gesture", ({ kind }) => rooms.gesture(me(), kind));
    on("toss", (payload) => rooms.toss(me(), payload));

    socket.on("pose", (payload: unknown) => {
      if (typeof payload === "object" && payload !== null) rooms.pose(me(), payload);
    });

    socket.on("disconnect", () => {
      const memberId = me();
      // A socket that was replaced by a resume no longer speaks for its member.
      if (memberId === undefined || sockets.get(memberId) !== socket) return;
      sockets.delete(memberId);
      rooms.disconnected(memberId);
    });
  });

  return { http, io, rooms };
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
};

/**
 * A request listener that serves the built client from `root`; anything that is
 * not a file there gets index.html so client-side routes load. Add it after
 * createGameServer: Socket.IO answers its own paths and this leaves them alone.
 */
export function serveStatic(root: string, oneRoom = false): (req: IncomingMessage, res: ServerResponse) => void {
  const base = resolve(root);
  return (req, res) => {
    if (req.url?.startsWith("/socket.io/")) return;
    const end = (status: number) => res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" }).end(`${status}`);
    if (req.method !== "GET" && req.method !== "HEAD") return void end(405);
    let file: string;
    try {
      file = resolve(base, `.${decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname)}`);
    } catch {
      return void end(400);
    }
    if (file.includes("\0") || (file !== base && !file.startsWith(base + sep))) return void end(403);
    stat(file, (error, stats) => {
      const target = !error && stats.isFile() ? file : join(base, "index.html");
      const headers = {
        "Content-Type": CONTENT_TYPES[extname(target).toLowerCase()] ?? "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        // The link tool reads this to know whether the other player needs a room code.
        ...(oneRoom && { "X-One-Room": "1" }),
      };
      if (oneRoom && extname(target).toLowerCase() === ".html") {
        return readFile(target, "utf8", (failed, page) =>
          failed ? end(404) : res.writeHead(200, headers).end(page.replace("<head>", `<head><meta name="${ONE_ROOM_META}">`)),
        );
      }
      const stream = createReadStream(target);
      stream.once("error", () => (res.headersSent ? res.destroy() : end(404)));
      stream.once("open", () => {
        res.writeHead(200, headers);
        if (req.method === "HEAD") {
          stream.destroy();
          res.end();
        } else {
          // pipe() does not close the file when the client aborts.
          res.once("close", () => stream.destroy());
          stream.pipe(res);
        }
      });
    });
  };
}
