/**
 * Moving with bare hands: a closed fist is a thumbstick. It is centred where the hand closed, and pushing the fist
 * from there pushes the stick (Player.tsx then treats it as any other). Pure, so it can be tested without a headset.
 *
 * Quest also reports small slides and taps of the thumb along the index finger, as buttons of the hand (THUMB).
 */
export interface Fist {
  /** Seconds the hand has been closed; 0 while it is open. */
  held: number;
  /** Closed for long enough to steer. */
  on: boolean;
  /** Where the stick is centred, in the space the hands are tracked in. */
  at: { x: number; y: number; z: number };
  /** The push, as a stick reports it: x to the right, y towards the player, each -1 to 1. */
  x: number;
  y: number;
  /** Pushed right out: a stick's click, which starts a run. */
  far: boolean;
  /** Raised quickly: a jump. */
  lift: boolean;
}

export const makeFist = (): Fist => ({ held: 0, on: false, at: { x: 0, y: 0, z: 0 }, x: 0, y: 0, far: false, lift: false });
/** One for each hand. While `held` is above 0 that hand steers, and presses nothing (state/xr.ts). */
export const fists = { left: makeFist(), right: makeFist() };

/** The buttons of a tracked hand that Quest gives to the thumb. */
export const THUMB = { left: 5, right: 6, forward: 7, back: 8, tap: 9 } as const;

/** A hand on its way through a fist to something else does not steer. */
const SETTLE = 0.15;
/** Metres of push: none is felt below SLACK, the stick is right over at FULL, and beyond RUN it counts as clicked. */
const SLACK = 0.02;
export const FULL = 0.12;
const RUN = 0.2;
/** The centre is never further behind the hand than this, so pulling back always slows down soon. */
const REACH = 0.25;
/** Metres of a lift, and how fast (per second) the centre follows the height: an arm that drifts up never jumps. */
const LIFT = 0.12;
const LEVEL = 2;

/** Rows of the joint poses (WebXR's order, 16 numbers each): the wrist is row 0. */
const FINGERTIPS = [9, 14, 19, 24];
const KNUCKLES = [6, 11, 16, 21];
/** How far a fingertip is from the wrist, in knuckle distances. Closing needs more curl than staying closed. */
const CLOSES = 1.15;
const OPENS = 1.35;

/** Whether all four fingers are curled in. A pinch is not a fist: its index finger reaches out to the thumb. */
export function isFist(poses: ArrayLike<number>, was: boolean): boolean {
  const reach = (joint: number): number => Math.hypot(...[12, 13, 14].map((i) => poses[joint * 16 + i] - poses[i]));
  return FINGERTIPS.every((tip, i) => reach(tip) < reach(KNUCKLES[i]) * (was ? OPENS : CLOSES));
}

/** One frame of a fist at `hand`, for a head that faces `ry` in the same space; `fist` is updated in place. */
export function fistStep(fist: Fist, closed: boolean, hand: { x: number; y: number; z: number }, ry: number, dt: number): Fist {
  fist.x = fist.y = 0;
  fist.far = fist.lift = false;
  fist.held = closed ? fist.held + dt : 0;
  if (fist.held < SETTLE) {
    fist.on = false;
    return fist;
  }
  const { at } = fist;
  if (!fist.on) {
    fist.on = true;
    at.x = hand.x;
    at.y = hand.y;
    at.z = hand.z;
  }
  let dx = hand.x - at.x;
  let dz = hand.z - at.z;
  const pushed = Math.hypot(dx, dz);
  if (pushed > REACH) {
    dx *= REACH / pushed;
    dz *= REACH / pushed;
    at.x = hand.x - dx;
    at.z = hand.z - dz;
  }
  at.y += (hand.y - at.y) * Math.min(1, dt * LEVEL);
  const size = pushed > SLACK ? Math.min(1, (pushed - SLACK) / (FULL - SLACK)) / Math.min(pushed, REACH) : 0;
  fist.x = (dx * Math.cos(ry) - dz * Math.sin(ry)) * size;
  fist.y = (dx * Math.sin(ry) + dz * Math.cos(ry)) * size;
  fist.far = pushed > RUN;
  fist.lift = hand.y - at.y > LIFT && hand.y - at.y > pushed;
  return fist;
}
