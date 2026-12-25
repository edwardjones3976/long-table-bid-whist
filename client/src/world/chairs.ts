/**
 * Every seat in the mansion that is not at a card table: the gallery chairs and benches, the lounge sofas and
 * pouffes, the kitchen stools, and the yard's sofas, picnic benches and pool loungers. A player sits on one by its pin
 * (world/Seats.tsx), and the party's guests sit on some (world/guests.ts).
 *
 * Nothing is sent to say who sits: a seat is solid, so nobody can walk to the middle of one, and a body whose feet are on
 * the floor exactly there is sitting on it (sitSpotAt). tests/client/party.test.ts checks each spot against the drawn furniture.
 */
import type { Pose, Poses } from "../../../shared/protocol";
import { bearing } from "../avatar/motion";
import { EYE_HEIGHT_SEATED, rooms, SEAT_HEIGHT } from "./layout";

export interface SitSpot {
  id: string;
  x: number;
  z: number;
  /** The way a sitter faces, as Pose.ry. */
  ry: number;
  /** The top of the seat, m. */
  height: number;
}

type Point = readonly [x: number, z: number];

/** A seat whose middle is at a point. On one that is solid down to the floor a sitter is `forward` of that, near its front edge, so the shins hang in front of it. */
const spot = (id: string, [x, z]: Point, face: Point, height = SEAT_HEIGHT, forward = 0): SitSpot => {
  const ry = bearing(x, z, ...face);
  return { id, x: x - Math.sin(ry) * forward, z: z - Math.cos(ry) * forward, ry, height };
};
/** How far forward on a bench 0.5 m deep, and on a pouffe. */
const BENCH = 0.12;
const POUFFE = 0.15;

const across = [-1, 0, 1] as const;

export const SIT_SPOTS: readonly SitSpot[] = [
  // Foyer bench, and the bench under each gallery artwork.
  ...[-6.1, -4.9].map((x, i) => spot(`foyer-${i}`, [x, 10.55], [x, 14], SEAT_HEIGHT, BENCH)),
  ...[-7.23, 7.23].flatMap((x, w) => [0.4, 1.6].map((z, i) => spot(`gallery-bench-${w}-${i}`, [x, z], [0, z], SEAT_HEIGHT, BENCH))),
  // The two window clusters at the back of the gallery: chairs east and west of a low table, pouffes north and south.
  ...[-5, 5].flatMap((x, w) =>
    ([[-1.1, 0], [1.1, 0], [0, 1.1], [0, -1.1]] as const).map(([dx, dz], i) => spot(`gallery-${w}-${i}`, [x + dx, -14.5 + dz], [x, -14.5], SEAT_HEIGHT, dx ? 0.09 : POUFFE)),
  ),
  // Kitchen: the stools along the potluck counter and the pouffes round the family table.
  ...Array.from({ length: 7 }, (_, i) => spot(`stool-${i}`, [12 + (i * 8) / 6, -8.35], [12 + (i * 8) / 6, -9.4], 0.71)),
  ...Array.from({ length: 5 }, (_, i) => (i * Math.PI * 2) / 5).map((a, i) => spot(`family-${i}`, [19.5 + Math.sin(a) * 1.25, -4.5 + Math.cos(a) * 1.25], [19.5, -4.5], SEAT_HEIGHT, POUFFE)),
  // Each card lounge: a sofa on the outer wall and two pouffes facing it over a low table.
  ...rooms
    .filter((room) => room.kind === "lounge")
    .flatMap(({ id, rect }) => {
      const dir = rect.x0 < 0 ? 1 : -1;
      const wall = dir > 0 ? rect.x0 : rect.x1;
      const z = (rect.z0 + rect.z1) / 2;
      return [
        ...across.map((n) => spot(`${id}-sofa-${n + 1}`, [wall + dir * 1.05, z + n], [wall + dir * 5, z + n], 0.42)),
        ...[-0.9, 0.9].map((dz, i) => spot(`${id}-pouffe-${i}`, [wall + dir * 2.6, z + dz], [wall + dir * 1.9, z], SEAT_HEIGHT, POUFFE)),
      ];
    }),
  // The yard: two sofas with their pouffes, the picnic benches, and the loungers facing the pool.
  ...[-3.5, 3.5].flatMap((x, w) => [
    ...across.map((n) => spot(`yard-sofa-${w}-${n + 1}`, [x + n * 0.9, -24.15], [x + n * 0.9, -20], 0.42)),
    ...[-1, 1].map((dx, i) => spot(`yard-pouffe-${w}-${i}`, [x + dx, -22], [x, -23], SEAT_HEIGHT, POUFFE)),
  ]),
  ...[0.7, -0.7].flatMap((dz, side) => across.map((n) => spot(`picnic-${side}-${n + 1}`, [-12.5 + n * 0.75, -24.5 + dz], [-12.5 + n * 0.75, -24.5]))),
  ...[-18, -15, -9, -6].map((x, i) => spot(`lounger-${i}`, [x, -29.2], [x, -35], 0.28)),
];

export const sitSpot = (id: string): SitSpot => SIT_SPOTS.find((each) => each.id === id)!;

/** The seat a body at this pose is sitting on, or null: its feet on the floor and its middle where a sitter's is. */
export function sitSpotAt(pose: Pick<Pose, "x" | "y" | "z">): SitSpot | null {
  if (Math.abs(pose.y ?? 0) > 0.05) return null;
  for (const each of SIT_SPOTS) if (Math.abs(each.x - pose.x) < 0.02 && Math.abs(each.z - pose.z) < 0.02) return each;
  return null;
}

/** How high a sitter's eyes are on this seat: at a card table (null) as ever, on a stool higher, on a lounger lower. */
export const seatEye = (seat: SitSpot | null): number => EYE_HEIGHT_SEATED + (seat ? seat.height - SEAT_HEIGHT : 0);

/** A seat's pin shows from this near, and no more than this many at once: the nearest. */
export const PIN_RANGE = 5;
export const PIN_MAX = 12;

/** The free seats to show pins over for someone standing at `from`, nearest first. `hidden` says which are out of sight, behind a wall. */
export function freeSeats(from: { x: number; z: number }, taken: { has(id: string): boolean }, hidden: (seat: SitSpot) => boolean): SitSpot[] {
  const away = (seat: SitSpot): number => Math.hypot(seat.x - from.x, seat.z - from.z);
  return SIT_SPOTS.filter((seat) => away(seat) <= PIN_RANGE && !taken.has(seat.id) && !hidden(seat))
    .sort((a, b) => away(a) - away(b))
    .slice(0, PIN_MAX);
}

/**
 * Notes that a pointer is now on this seat's pin (null: on none), in a map from pointer to seat that keeps the newest last. True
 * when that is a change: each hand has its own entry, because both rays report every frame.
 */
export function pointAt(on: Map<number, string>, pointer: number, seat: string | null): boolean {
  if ((on.get(pointer) ?? null) === seat) return false;
  on.delete(pointer);
  if (seat !== null) on.set(pointer, seat);
  return true;
}

/** Which members sit on each seat, by seat id, leaving out `me` (the server sends me my own pose too). */
export function sitters(poses: Poses, me: string | null): Map<string, string[]> {
  const seats = new Map<string, string[]>();
  for (const [id, pose] of Object.entries(poses)) {
    const seat = id === me ? null : sitSpotAt(pose);
    if (seat) seats.set(seat.id, [...(seats.get(seat.id) ?? []), id]);
  }
  return seats;
}

/** Two who pick one seat at the same moment both sit down; then all but the one whose id sorts first stand up again. */
export const givesWay = (me: string, others: readonly string[] = []): boolean => others.some((other) => other < me);
