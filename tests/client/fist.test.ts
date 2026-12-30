/** Moving with bare hands (client/src/controls/fist.ts): when a hand is a fist, and what pushing it does. */
import { describe, expect, it } from "vitest";
import { fistStep, isFist, makeFist } from "../../client/src/controls/fist";
import { runLatch, stickAim } from "../../client/src/controls/motion";

const DT = 1 / 90;
const hold = (fist: ReturnType<typeof makeFist>, hand: { x: number; y: number; z: number }, seconds: number, ry = 0): void => {
  for (let t = 0; t < seconds; t += DT) fistStep(fist, true, hand, ry, DT);
};
const start = { x: 0.2, y: 1, z: -0.3 };
/** A fist that has settled at `start`. */
const settled = () => {
  const fist = makeFist();
  hold(fist, start, 0.3);
  return fist;
};

/** A hand whose knuckles are 0.09 m from the wrist and whose fingertips are at these distances. */
const hand = (tips: number[]): Float32Array => {
  const poses = new Float32Array(16 * 25);
  [6, 11, 16, 21].forEach((joint) => (poses[joint * 16 + 14] = -0.09));
  [9, 14, 19, 24].forEach((joint, i) => (poses[joint * 16 + 14] = -tips[i]));
  return poses;
};

describe("a bare fist", () => {
  it("is all four fingers curled in: an open hand, a pinch and a pointing finger are not", () => {
    expect(isFist(hand([0.08, 0.08, 0.08, 0.08]), false)).toBe(true);
    expect(isFist(hand([0.17, 0.18, 0.17, 0.15]), false)).toBe(false);
    expect(isFist(hand([0.13, 0.08, 0.08, 0.08]), false)).toBe(false);
    // Half curled: enough to stay closed, not to close.
    expect(isFist(hand([0.11, 0.11, 0.11, 0.11]), false)).toBe(false);
    expect(isFist(hand([0.11, 0.11, 0.11, 0.11]), true)).toBe(true);
  });

  it("steers only once it has been closed a moment, from where it closed, and stops when it opens", () => {
    const fist = makeFist();
    fistStep(fist, true, start, 0, DT);
    expect(fist.on).toBe(false);
    hold(fist, start, 0.3);
    expect(fist).toMatchObject({ on: true, x: 0, y: 0, far: false, lift: false });
    fistStep(fist, true, { ...start, z: start.z - 0.12 }, 0, DT);
    expect(fist.y).toBeCloseTo(-1);
    expect(fist.x).toBeCloseTo(0);
    fistStep(fist, false, { ...start, z: start.z - 0.12 }, 0, DT);
    expect(fist).toMatchObject({ held: 0, on: false, x: 0, y: 0 });
  });

  it("pushes the way it moves as the head sees it", () => {
    const fist = settled();
    // Facing left (-x): a push to -x is forward, and a push to -z is to the right.
    fistStep(fist, true, { ...start, x: start.x - 0.12 }, Math.PI / 2, DT);
    expect(fist.y).toBeCloseTo(-1);
    fistStep(fist, true, { ...start, z: start.z - 0.12 }, Math.PI / 2, DT);
    expect(fist.x).toBeCloseTo(1);
  });

  it("ignores a small tremble, runs when pushed right out, and slows as soon as it is pulled back", () => {
    const fist = settled();
    fistStep(fist, true, { ...start, z: start.z - 0.015 }, 0, DT);
    expect(fist.y).toBeCloseTo(0);
    fistStep(fist, true, { ...start, z: start.z - 0.6 }, 0, DT);
    expect(fist.far).toBe(true);
    expect(runLatch(false, fist.far, fist.y !== 0)).toBe(true);
    expect(stickAim(false, fist.x, fist.y)).toBe(true);
    // The centre came along, so a quarter of a metre back is rest.
    fistStep(fist, true, { ...start, z: start.z - 0.35 }, 0, DT);
    expect(fist.y).toBeCloseTo(0);
  });

  it("jumps on a quick lift, not on an arm that drifts up", () => {
    const quick = settled();
    fistStep(quick, true, { ...start, y: start.y + 0.16 }, 0, DT);
    expect(quick.lift).toBe(true);
    const slow = settled();
    for (let y = 0; y < 0.4; y += 0.2 * DT) {
      fistStep(slow, true, { ...start, y: start.y + y }, 0, DT);
      expect(slow.lift).toBe(false);
    }
  });
});
