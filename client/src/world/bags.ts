/**
 * Lawn toss, as pure functions: where the boards and their holes are, how a thrown bag flies and where it comes to
 * rest, what a throw scores, and the rally two of the party's guests keep up. Everyone sees the same rally: it is worked out
 * from the clock. A player's throw is worked out here too, and scored by rounds of TOSS_BAGS at the far board, so everyone
 * in the room sees one flight and one score from the same few numbers (the "toss" event). Toss.tsx draws the bags and
 * lets a player throw.
 */
import { MAX_TOSS_SPEED, TOSS_BAGS } from "../../../shared/protocol";
import { ACT_MS, bearing, RELEASE_MS, wrap, type Act } from "../avatar/motion";
import { obstacles } from "./layout";
import { rng } from "./plan";

export interface Point {
  x: number;
  y: number;
  z: number;
}

export interface Board {
  x: number;
  z: number;
  /** +1 when the raised end is toward +z, -1 toward -z: always the end away from the other board. */
  dir: 1 | -1;
  hole: { x: number; z: number };
}

/** The near board (by the patio) and the far one. */
export const BOARDS: readonly [Board, Board] = (["toss-board-near", "toss-board-far"] as const).map((id, i) => {
  const { x0, x1, z0, z1 } = obstacles.find((o) => o.id === id)!.rect;
  const [x, z, dir] = [(x0 + x1) / 2, (z0 + z1) / 2, i ? -1 : 1] as const;
  // world/plan.ts draws the hole a third of a metre up the board from its middle.
  return { x, z, dir, hole: { x, z: z + dir * 0.33 } };
}) as unknown as [Board, Board];

const HALF_W = 0.4;
const HALF_D = 0.6;
/** Half a bag's thickness. */
export const BAG_HALF = 0.03;
const HOLE_R = 0.14;
const GRAVITY = 9.8;
/** How far a bag slides on along a board after it lands, m. */
const SLIDE_M = 0.22;

/** The board's top at z, and past its ends the ground: it slopes up 0.2 rad toward its raised end. */
const boardTop = (board: Board, z: number): number => 0.16 + Math.tan(0.2) * board.dir * (z - board.z);
const overBoard = (board: Board, x: number, z: number): boolean => Math.abs(x - board.x) <= HALF_W && Math.abs(z - board.z) <= HALF_D;

export type Landing = "hole" | "board" | "grass";
/** What a landing is worth. */
export const POINTS: Record<Landing, number> = { hole: 3, board: 1, grass: 0 };

export interface Throw {
  from: Point;
  /** m/s as it leaves the hand. */
  v: Point;
}

/** The throw that carries a bag from `from` to `to` in `seconds`. */
export function throwTo(from: Point, to: Point, seconds: number): Throw {
  return { from, v: { x: (to.x - from.x) / seconds, y: (to.y - from.y) / seconds + (GRAVITY * seconds) / 2, z: (to.z - from.z) / seconds } };
}

const flying = ({ from, v }: Throw, t: number): Point => ({ x: from.x + v.x * t, y: from.y + v.y * t - (GRAVITY / 2) * t * t, z: from.z + v.z * t });

export interface Down {
  t: number;
  at: Point;
  on: Landing;
  board: Board | null;
}

// Asked for every bag on every frame, and always the same for one throw.
const downs = new WeakMap<Throw, Down>();

/** When a throw comes down, where, and on what. */
export function landing(thrown: Throw): Down {
  let down = downs.get(thrown);
  if (!down) downs.set(thrown, (down = comesDown(thrown)));
  return down;
}

function comesDown(thrown: Throw): Down {
  const { from, v } = thrown;
  const downTo = (y: number) => (v.y + Math.sqrt(Math.max(0, v.y * v.y + 2 * GRAVITY * (from.y - y)))) / GRAVITY;
  for (const board of BOARDS) {
    // The slope is gentle: the height under where it comes down, looked up twice, is within a millimetre or two.
    let t = downTo(0.16);
    for (let i = 0; i < 2; i += 1) t = downTo(boardTop(board, from.z + v.z * t) + BAG_HALF);
    const at = flying(thrown, t);
    if (!overBoard(board, at.x, at.z)) continue;
    // It slides on the way it was going; over the hole on the way, it drops in.
    const size = Math.hypot(v.x, v.z) || 1;
    for (let s = 0; s <= SLIDE_M; s += 0.02) {
      const [x, z] = [at.x + (v.x / size) * s, at.z + (v.z / size) * s];
      if (Math.hypot(x - board.hole.x, z - board.hole.z) < HOLE_R) return { t, at, on: "hole", board };
    }
    return { t, at, on: "board", board };
  }
  const t = downTo(BAG_HALF);
  return { t, at: flying(thrown, t), on: "grass", board: null };
}

/** How long the slide along the board, or the drop into the hole, takes after landing, s. */
const SETTLE_S = 0.35;

/** Where a thrown bag is `t` seconds after it left the hand: in the air, sliding, then at rest. */
export function bagAt(thrown: Throw, t: number, down = landing(thrown)): Point {
  if (t < down.t) return flying(thrown, t);
  const k = Math.min(1, (t - down.t) / SETTLE_S);
  const ease = k * (2 - k);
  const { at, board } = down;
  if (!board) return { ...at, x: at.x + thrown.v.x * 0.03 * ease, z: at.z + thrown.v.z * 0.03 * ease };
  if (down.on === "hole") {
    // To the hole, then down through it to the grass under the board.
    const over = Math.min(1, ease * 1.6);
    const drop = Math.max(0, (k - 0.6) / 0.4);
    const [x, z] = [at.x + (board.hole.x - at.x) * over, at.z + (board.hole.z - at.z) * over];
    return { x, y: boardTop(board, z) + BAG_HALF - drop * (boardTop(board, z) - 0.01), z };
  }
  const size = Math.hypot(thrown.v.x, thrown.v.z) || 1;
  const [x, z] = [at.x + (thrown.v.x / size) * SLIDE_M * ease, at.z + (thrown.v.z / size) * SLIDE_M * ease];
  return { x, y: (overBoard(board, x, z) ? boardTop(board, z) : 0) + BAG_HALF, z };
}

// ---- the guests' rally ----

/** Where each of the two guests stands, beside their own board, and faces: the other board. */
export const THROWERS = [
  { x: 13.1, z: -30.5, face: [12, -39] },
  { x: 10.9, z: -39.5, face: [12, -31] },
] as const;
export const RALLY_BAGS = 4;
const THROW_S = 2.6;
const REST_S = 3.4;
const TURN_S = RALLY_BAGS * THROW_S + REST_S;
/** Seconds a guest's throw is in the air. */
const FLIGHT_S = 1.05;

/** Which guest is throwing now (0 near, 1 far), the turn's number, and the seconds into it. */
function turnAt(now: number): { n: number; side: 0 | 1; into: number } {
  const s = now / 1000;
  const n = Math.floor(s / TURN_S);
  return { n, side: (n % 2) as 0 | 1, into: s - n * TURN_S };
}

/** Bag `i` of turn `n`: seeded, so every device throws it the same. */
function rallyThrow(n: number, side: 0 | 1, i: number): Throw {
  const random = rng(n * 31 + i * 7 + 5);
  const [luck, a, b] = [random(), random() - 0.5, random() - 0.5];
  const { hole, x, z, dir } = BOARDS[side ? 0 : 1];
  const to =
    luck < 0.35
      ? { x: hole.x + a * 0.1, y: 0.2, z: hole.z - dir * 0.12 + b * 0.06 }
      : luck < 0.75
        ? { x: x + a * 0.6, y: 0.2, z: z - dir * 0.25 + b * 0.4 }
        : { x: x + (a > 0 ? 0.65 : -0.65) + a * 0.4, y: BAG_HALF, z: z - dir * 0.3 + b };
  return throwTo(handAt(side, RELEASE_MS), to, FLIGHT_S);
}

/** The turn's four throws, kept while it lasts. */
let turnThrows: { n: number; throws: readonly Throw[] } = { n: -1, throws: [] };
function throwsOf(n: number, side: 0 | 1): readonly Throw[] {
  if (turnThrows.n !== n) turnThrows = { n, throws: Array.from({ length: RALLY_BAGS }, (_, i) => rallyThrow(n, side, i)) };
  return turnThrows.throws;
}

/** How long a guest takes to bring a bag up from the pile into the swinging hand, ms. */
const PICK_MS = 250;
/** Where the right hand is through a guest's toss (avatar/motion.ts), as [ms, height, forward]; it stays HAND_RIGHT to the right. */
const SWING: readonly (readonly [ms: number, height: number, forward: number])[] = [
  [0, 0.73, 0.02],
  [200, 0.82, -0.25],
  [350, 0.98, -0.38],
  [450, 0.79, -0.2],
  [500, 0.72, 0.05],
  [550, 0.8, 0.32],
  [RELEASE_MS, 0.99, 0.5],
];
const HAND_RIGHT = 0.22;

/** The throwing hand of the guest at `side`, `ms` into a toss. */
export function handAt(side: 0 | 1, ms: number): Point {
  let i = 1;
  while (i < SWING.length - 1 && ms > SWING[i][0]) i += 1;
  const [a, b] = [SWING[i - 1], SWING[i]];
  const k = Math.min(1, Math.max(0, (ms - a[0]) / (b[0] - a[0])));
  const forward = a[2] + (b[2] - a[2]) * k;
  const { x, z, face } = THROWERS[side];
  const ry = bearing(x, z, face[0], face[1]);
  // Forward is (-sin ry, -cos ry) and right is (cos ry, -sin ry) (world/layout.ts).
  return { x: x - Math.sin(ry) * forward + Math.cos(ry) * HAND_RIGHT, y: a[1] + (b[1] - a[1]) * k, z: z - Math.cos(ry) * forward - Math.sin(ry) * HAND_RIGHT };
}

/** The pile a thrower's bags wait in, by their feet. */
const pileAt = (side: 0 | 1, i: number): Point => ({ x: THROWERS[side].x + (side ? -0.45 : 0.45), y: BAG_HALF + Math.floor(i / 2) * BAG_HALF * 2, z: THROWERS[side].z + (i % 2 ? 0.1 : -0.1) });

/** What the guest at `side` is doing in the rally at a Date.now() time: throwing, cheering a bag in the hole, or watching. */
export function rallyAct(side: 0 | 1, now: number): { kind: Act; ms: number } | null {
  const turn = turnAt(now);
  const i = Math.floor(turn.into / THROW_S);
  if (i < RALLY_BAGS) {
    const ms = (turn.into - i * THROW_S) * 1000;
    return turn.side === side && ms < ACT_MS.toss ? { kind: "toss", ms } : null;
  }
  const ms = (turn.into - RALLY_BAGS * THROW_S) * 1000;
  const scored = throwsOf(turn.n, turn.side).some((thrown) => landing(thrown).on === "hole");
  const kind: Act = turn.side === side ? (scored ? "boston" : "shrug") : "clap";
  return ms < ACT_MS[kind] ? { kind, ms } : null;
}

/** Where bag `i` of the rally is at a Date.now() time. */
export function rallyBag(i: number, now: number): Point {
  const { n, side, into } = turnAt(now);
  const ms = (into - i * THROW_S) * 1000;
  if (ms < RELEASE_MS) {
    // Up from the pile into the hand, and round with its swing to where it lets go.
    const pile = pileAt(side, i);
    if (ms <= 0) return pile;
    const hand = handAt(side, ms);
    const k = Math.min(1, ms / PICK_MS);
    return { x: pile.x + (hand.x - pile.x) * k, y: pile.y + (hand.y - pile.y) * k, z: pile.z + (hand.z - pile.z) * k };
  }
  const rest = bagAt(throwsOf(n, side)[i], (ms - RELEASE_MS) / 1000);
  // At the end of the turn the other guest gathers the bags in, one after another, for their own turn.
  const k = Math.min(1, Math.max(0, (into - (TURN_S - 1.6) - i * 0.25) / 0.6));
  if (k === 0) return rest;
  const next = pileAt(side ? 0 : 1, i);
  return { x: rest.x + (next.x - rest.x) * k, y: rest.y + (next.y - rest.y) * k + 1.6 * k * (1 - k), z: rest.z + (next.z - rest.z) * k };
}

// ---- the players' game ----

/** The stand a player's bags wait on, left of the near board, and the line on the grass they are thrown from behind. */
export const STAND = { x: 10.2, y: 0.62, z: -30.9 };
export const LINE_Z = -31.7;
/** Bags are taken, and a taken one is kept, no further than this from the stand. */
export const REACH_M = 3;
/** Whether a player at (x, z) may take a bag and throw it. */
export const inLane = (x: number, z: number): boolean => z > LINE_Z && Math.hypot(x - STAND.x, z - STAND.z) <= REACH_M;

const TARGET = BOARDS[1];
/** Where a throw is helped toward: just short of the hole, so the bag slides into it. */
const AIM: Point = { x: TARGET.hole.x, y: 0.2, z: TARGET.hole.z + 0.12 };

const capped = ({ x, y, z }: Point): Point => {
  const k = Math.min(1, (MAX_TOSS_SPEED * 0.999) / (Math.hypot(x, y, z) || 1));
  return { x: x * k, y: y * k, z: z * k };
};

/** A hand slower than this, m/s, has only let the bag go: it drops. */
const DROP_SPEED = 1.2;
/** A tracked hand with no weight in it swings at about half the speed of a real throw. */
const HAND_GAIN = 1.9;
/**
 * The share of its error a swing straight at the board is let off, down to none at HELP_WITHIN radians off to the side.
 * With this much a relaxed 3.5 m/s swing reaches, and so does one at 5 m/s or one five degrees off line.
 * shortcut: set by calculation from an assumed swing of 3.5 to 5 m/s, to be tuned once hand speeds are measured in a headset.
 */
const HELP = 0.8;
const HELP_WITHIN = 0.7;

/** The throw a VR hand makes when it lets go moving at `hand` m/s; null when it only dropped the bag. */
export function swung(from: Point, hand: Point): Throw | null {
  if (Math.hypot(hand.x, hand.y, hand.z) < DROP_SPEED) return null;
  const v = { x: hand.x * HAND_GAIN, y: hand.y * HAND_GAIN, z: hand.z * HAND_GAIN };
  const best = throwTo(from, AIM, FLIGHT_S).v;
  const off = Math.abs(wrap(Math.atan2(v.x, v.z) - Math.atan2(best.x, best.z)));
  const help = HELP * Math.max(0, 1 - off / HELP_WITHIN);
  return { from, v: capped({ x: v.x + (best.x - v.x) * help, y: v.y + (best.y - v.y) * help, z: v.z + (best.z - v.z) * help }) };
}

/** How long the button is held for a throw at full power, ms. */
export const CHARGE_MS = 1800;
const LOB_MIN = 4;
const LOB_MAX = 10;
/** How far above the look a bag is lobbed, radians: looking level at the board gives an arc of about 45 degrees. */
const LOFT = 0.95;

/** The spot looked at from `eye` along `look`, `short` metres nearer than the middle of the board is. */
function ahead(eye: Point, look: Point, short = 0): { x: number; z: number } {
  const far = Math.hypot(TARGET.x - eye.x, TARGET.z - eye.z) - short;
  const flat = Math.hypot(look.x, look.z) || 1;
  return { x: eye.x + (look.x / flat) * far, z: eye.z + (look.z / flat) * far };
}

/** A tap's throw: from anywhere in the lane it comes down on the front of the board when that is where the player faces, short of the hole. */
export const tapped = (from: Point, eye: Point, look: Point): Throw => throwTo(from, { ...ahead(eye, look, 0.35), y: 0.12 }, FLIGHT_S);

/** The throw of `power` (0 to 1) a player makes who looks from `eye` along `look` (a unit vector). */
export function lobbed(from: Point, eye: Point, look: Point, power: number): Throw {
  // The bag starts beside the eye: it is sent at what is looked at as far away as the board is, not along a line next to that.
  const to = ahead(eye, look);
  const [dx, dz] = [to.x - from.x, to.z - from.z];
  const across = Math.hypot(dx, dz) || 1;
  const up = Math.min(1.2, Math.max(0.35, Math.asin(Math.max(-1, Math.min(1, look.y))) + LOFT));
  const speed = LOB_MIN + (LOB_MAX - LOB_MIN) * Math.min(1, Math.max(0, power));
  return { from, v: { x: (dx / across) * Math.cos(up) * speed, y: Math.sin(up) * speed, z: (dz / across) * Math.cos(up) * speed } };
}

/** What a player's throw at the far board came to: its points, the words for the sign, and whether it only just missed the hole. */
export function result(thrown: Throw): { points: number; words: string; close: boolean } {
  const { on, board } = landing(thrown);
  if (board === BOARDS[0]) return { points: 0, words: "On the near board. The far one counts", close: false };
  if (on === "hole") return { points: POINTS.hole, words: `In the hole! +${POINTS.hole}`, close: false };
  const rest = bagAt(thrown, Infinity);
  const close = Math.hypot(rest.x - TARGET.hole.x, rest.z - TARGET.hole.z) < 0.4;
  if (on === "board") return { points: POINTS.board, words: `${close ? "So close! On" : "On"} the board. +${POINTS.board}`, close };
  const miss = rest.z > TARGET.z + HALF_D ? "Short of the board" : rest.z < TARGET.z - HALF_D ? "Past the board" : "Wide of the board";
  return { points: POINTS.grass, words: `${miss}. +${POINTS.grass}`, close };
}

/** A throw in someone's round: which of the four bags, and the Date.now() time it left the hand. */
export interface RoundThrow extends Throw {
  bag: number;
  at: number;
}

/** When a throw has come to rest, a Date.now() time. */
export const restsAt = (thrown: RoundThrow): number => thrown.at + (landing(thrown).t + SETTLE_S) * 1000;
/** How long a finished round's bags lie before they are back on the stand, ms. */
const PAUSE_MS = 2500;

/** One player's round so far, from their throws in order: the points of the bags at rest, and the next bag (null while the last round's bags lie). */
export function roundAt(throws: readonly RoundThrow[], clock: number): { points: number; next: number | null; over: boolean } {
  // A device's clock can be set back: a throw from well after "now" is long over.
  const since = (thrown: RoundThrow): number => (thrown.at > clock + 1000 ? Infinity : clock) - restsAt(thrown);
  const points = throws.reduce((sum, thrown) => sum + (since(thrown) >= 0 ? result(thrown).points : 0), 0);
  const last = throws.at(-1);
  if (!last) return { points, next: 0, over: false };
  if (last.bag < TOSS_BAGS - 1) return { points, next: last.bag + 1, over: false };
  const rested = since(last);
  return { points, next: rested >= PAUSE_MS ? 0 : null, over: rested >= 0 };
}
