/**
 * Moving for the fun of it: swimming in strokes (client/src/controls/motion.ts) and the race on the lawn
 * (client/src/controls/lap.ts, drawn by world/Race.tsx).
 */
import { describe, expect, it } from "vitest";
import { LANE, lapSign, lapStep, makeLap, STAND_S, type Lap } from "../../client/src/controls/lap";
import { CRAWL_TIME, DESK_GAIT, makeBody, moveBody, PULL_MAX, PULL_MIN, pullOf, STROKE_TIME, SWIM_MAX, VR_GAIT, WATER_SPEED, type Body, type BodyInput } from "../../client/src/controls/motion";
import { ground, STEP_UP } from "../../client/src/world/ground";
import { PLAYER_RADIUS, pool } from "../../client/src/world/layout";
import { guestAt, GUESTS, CYCLE_S } from "../../client/src/world/guests";
import { RIVALS, SIGN, SIGNS } from "../../client/src/world/Race";

const DT = 1 / 72;
const EAST = -Math.PI / 2;
const still: BodyInput = { forward: 0, strafe: 0, ry: EAST, run: false, jump: false, mayJump: true };

/** Floating still in the middle of the deep end. */
function afloat(x = -14, z = -35.5): Body {
  const body = makeBody(x, z, -1.47);
  return Object.assign(body, { grounded: false, floating: true, wet: true });
}

/** Swims for `seconds`, returning the speed over the water frame by frame and the cues. */
function swim(body: Body, input: Partial<BodyInput>, seconds: number): { speeds: number[]; cues: string[] } {
  const speeds: number[] = [];
  const cues: string[] = [];
  for (let t = 0; t < seconds - 1e-9; t += DT) {
    const { x, z } = body;
    const cue = moveBody(body, { ...still, ...input }, DT, ground, DESK_GAIT);
    if (cue) cues.push(cue);
    speeds.push(Math.hypot(body.x - x, body.z - z) / DT);
  }
  return { speeds, cues };
}

describe("swimming with the hands", () => {
  it("counts only a pull back toward the feet, whichever way the head faces", () => {
    for (const ry of [0, EAST, 2.5]) {
      const [bx, bz] = [Math.sin(ry), Math.cos(ry)];
      const paddle = { x: 0, z: 0, seen: false };
      const at = (metres: number, aside = 0) => ({ x: bx * metres + bz * aside, z: bz * metres - bx * aside });
      expect(pullOf(paddle, at(-0.5), ry, DT)).toBe(0);
      expect(pullOf(paddle, at(-0.5 + 1.5 * DT), ry, DT)).toBeCloseTo(1.5 - PULL_MIN);
      // Reaching forward again, drifting and sweeping sideways push nothing.
      expect(pullOf(paddle, at(-0.5), ry, DT)).toBe(0);
      expect(pullOf(paddle, at(-0.5 + 0.2 * DT), ry, DT)).toBe(0);
      expect(pullOf(paddle, at(-0.5 + 0.2 * DT, 2 * DT), ry, DT)).toBe(0);
    }
  });

  it("caps a flailing hand, and ignores one whose tracking jumped or that was out of the water", () => {
    const paddle = { x: 0, z: 0, seen: true };
    expect(pullOf(paddle, { x: 0, z: 6 * DT }, 0, DT)).toBeCloseTo(PULL_MAX - PULL_MIN);
    expect(pullOf(paddle, { x: 0, z: 0.8 }, 0, DT)).toBe(0);
    expect(pullOf(paddle, null, 0, DT)).toBe(0);
    expect(pullOf(paddle, { x: 0, z: 0.83 }, 0, DT)).toBe(0);
  });

  it("speeds up on the pull, the way the head faces, then glides and slows to a stop", () => {
    const body = afloat();
    const stroke = swim(body, { pull: 2 }, 0.5);
    const fast = stroke.speeds[stroke.speeds.length - 1];
    expect(fast).toBeGreaterThan(0.7);
    expect(body.x).toBeGreaterThan(-14);
    expect(body.z).toBeCloseTo(-35.5);
    const { speeds } = swim(body, {}, 1.5);
    expect(speeds[0]).toBeGreaterThan(fast * 0.9);
    for (let i = 1; i < speeds.length; i++) expect(speeds[i]).toBeLessThan(speeds[i - 1] + 1e-9);
    expect(speeds[speeds.length - 1]).toBeLessThan(fast * 0.3);
  });

  it("never goes faster than the cap, stick and both arms together", () => {
    const { speeds } = swim(afloat(-14.5), { pull: 2 * PULL_MAX, forward: 1, run: true, strokes: true }, 2.5);
    expect(Math.max(...speeds)).toBeLessThanOrEqual(SWIM_MAX + 1e-6);
    expect(Math.max(...speeds)).toBeGreaterThan(SWIM_MAX * 0.95);
  });

  it("does not push a swimmer through the pool wall, nor save up speed against it", () => {
    const body = afloat(-6);
    swim(body, { pull: 2 * PULL_MAX }, 4);
    expect(body.x).toBeLessThanOrEqual(pool.deep.x1 - PLAYER_RADIUS + 1e-6);
    expect(body.x).toBeGreaterThan(pool.deep.x1 - PLAYER_RADIUS - 0.02);
    expect(body.floating).toBe(true);
    expect(body.glideX).toBe(0);
  });

  it("ends the glide where the feet touch the shallow end, and does nothing on land", () => {
    const body = afloat(-14.2);
    swim(body, { ry: -EAST, pull: 3 }, 2);
    expect(body.grounded).toBe(true);
    expect([body.glideX, body.glideZ]).toEqual([0, 0]);
    const walker = makeBody(1.4, -35);
    expect(Math.max(...swim(walker, { pull: 3 }, 1).speeds)).toBe(0);
  });
});

describe("swimming with keys or a gamepad", () => {
  it("goes in strokes, faster than the plain float, and glides on when the key is let go", () => {
    const body = afloat(-14.5);
    const { speeds, cues } = swim(body, { forward: 1, strokes: true }, STROKE_TIME * 3);
    const plain = DESK_GAIT.walk * WATER_SPEED;
    const later = speeds.slice(Math.round(STROKE_TIME / DT), Math.round((STROKE_TIME * 3) / DT) - 1);
    expect(Math.min(...later)).toBeGreaterThan(plain);
    expect(Math.max(...later) - Math.min(...later)).toBeGreaterThan(0.3);
    expect(cues).toEqual([]);
    const { speeds: glide } = swim(body, {}, 0.3);
    expect(glide[glide.length - 1]).toBeGreaterThan(0.2);
  });

  it("crawls faster with run, heard once a stroke; tapping the key gives no extra strokes", () => {
    const easy = afloat(-14.5);
    swim(easy, { forward: 1, strokes: true }, 3);
    const crawl = afloat(-14.5);
    const { cues } = swim(crawl, { forward: 1, run: true, strokes: true }, 3);
    expect(crawl.x - easy.x).toBeGreaterThan(1.5);
    expect(cues.length).toBeGreaterThanOrEqual(3);
    expect(cues.length).toBeLessThanOrEqual(Math.ceil(3 / CRAWL_TIME) + 1);
    const tapped = afloat(-14.5);
    for (let t = 0; t < 3; t += 4 * DT) {
      swim(tapped, { forward: 1, strokes: true }, 2 * DT);
      swim(tapped, {}, 2 * DT);
    }
    expect(tapped.x).toBeLessThan(easy.x);
  });

  it("swims at the plain even speed without strokes, as a headset's stick does", () => {
    const { speeds } = swim(afloat(), { forward: 1 }, 1);
    expect(speeds[speeds.length - 1]).toBeCloseTo(DESK_GAIT.walk * WATER_SPEED);
  });
});

describe("the race on the lawn", () => {
  /** Moves from where the runner is to z at `speed`, and returns what happened. */
  function run(lap: Lap, clock: { t: number; x: number; z: number }, z: number, speed: number, x = clock.x): string[] {
    const events: string[] = [];
    const steps = Math.max(1, Math.ceil(Math.hypot(z - clock.z, x - clock.x) / speed / DT));
    const [x0, z0] = [clock.x, clock.z];
    for (let i = 1; i <= steps; i++) {
      clock.t += DT;
      clock.x = x0 + ((x - x0) * i) / steps;
      clock.z = z0 + ((z - z0) * i) / steps;
      const event = lapStep(lap, clock.x, clock.z, clock.t);
      if (event) events.push(event);
    }
    return events;
  }
  function wait(lap: Lap, clock: { t: number; x: number; z: number }, seconds: number): string[] {
    const events: string[] = [];
    for (const end = clock.t + seconds; clock.t < end; ) {
      clock.t += DT;
      const event = lapStep(lap, clock.x, clock.z, clock.t);
      if (event) events.push(event);
    }
    return events;
  }
  const BOXED = LANE.start + 0.3;

  it("arms after a second on the line, times the run to the far line and back, and keeps the best", () => {
    const lap = makeLap();
    const clock = { t: 10, x: LANE.x, z: -27 };
    expect(run(lap, clock, BOXED, 2)).toEqual([]);
    expect(wait(lap, clock, STAND_S + 0.1)).toEqual(["ready"]);
    // Waiting on the line costs nothing: the clock starts as it is left.
    expect(wait(lap, clock, 5)).toEqual([]);
    expect(run(lap, clock, LANE.far - 0.1, 4)).toEqual(["go", "turn"]);
    expect(run(lap, clock, BOXED, 4)).toEqual(["finish"]);
    expect(lap.last).toBeCloseTo(20.2 / 4, 1);
    const best = lap.best;
    expect(wait(lap, clock, 1.1)).toEqual(["ready"]);
    run(lap, clock, LANE.far - 0.1, 2);
    expect(run(lap, clock, BOXED, 2)).toEqual(["finish"]);
    expect(lap.last).toBeGreaterThan(9);
    expect(lap.best).toBe(best);
  });

  it("does not start for someone who strolls across the line, quickly or slowly", () => {
    for (const speed of [0.4, 1.1, 4]) {
      const lap = makeLap();
      const clock = { t: 0, x: LANE.x, z: -28 };
      expect(run(lap, clock, -34, speed)).toEqual([]);
      expect(run(lap, clock, BOXED, speed)).toEqual([]);
      expect(run(lap, clock, BOXED, speed, LANE.x - 3)).toEqual([]);
    }
  });

  it("gives up for one who turns back early, wanders off, leaves the line another way or teleports", () => {
    const start = () => {
      const lap = makeLap();
      const clock = { t: 0, x: LANE.x, z: BOXED };
      wait(lap, clock, 1.2);
      expect(lap.phase).toBe("ready");
      return [lap, clock] as const;
    };
    let [lap, clock] = start();
    expect(run(lap, clock, -28, 2)).toEqual(["off"]);
    [lap, clock] = start();
    run(lap, clock, -35, 4);
    expect(run(lap, clock, BOXED, 4)).toEqual(["off"]);
    [lap, clock] = start();
    run(lap, clock, -35, 4);
    expect(run(lap, clock, -35, 4, LANE.x - 3)).toEqual(["off"]);
    [lap, clock] = start();
    run(lap, clock, -35, 4);
    clock.z = LANE.far;
    expect(wait(lap, clock, 0.1)).toEqual(["off"]);
    expect(lap.last).toBeNull();
  });

  it("says the time, the best and how it compares with the two guests, who take what their own route takes", () => {
    expect(RIVALS).toHaveLength(2);
    for (const time of RIVALS) expect(time).toBeGreaterThan(4);
    // A headset runs slower than the desktop: a clean run there can still win.
    expect((2 * (LANE.start - LANE.far)) / VR_GAIT.run).toBeLessThan(Math.min(...RIVALS));
    const words = (last: number, best: number) => lapSign({ ...makeLap(), last, best }, [5.71, 6.05]).join(" | ");
    expect(words(5.2, 5.2)).toBe("Lawn race: stand on the start line | You ran 5.20 s, your best | The two racers: 5.71 s and 6.05 s. You are 1st");
    expect(words(8, 5.8)).toContain("You ran 8.00 s. Your best: 5.80 s | The two racers: 5.71 s and 6.05 s. You are 2nd");
    expect(words(7, 7)).toContain("You are 3rd");
    expect(lapSign({ ...makeLap(), phase: "ready" }, RIVALS)[0]).toMatch(/^Ready/);
  });

  it("shows the whole front sign to a runner who looks down the lane from anywhere in the start box, clear of the lane", () => {
    const [front] = SIGNS;
    expect(front.x + SIGN[0] / 2).toBeLessThan(LANE.x - LANE.half);
    for (const x of [LANE.x - LANE.half, LANE.x + LANE.half]) {
      for (const z of [LANE.start, LANE.start + LANE.box]) {
        for (const edge of [front.x - SIGN[0] / 2, front.x + SIGN[0] / 2]) expect(Math.atan2(Math.abs(edge - x), z - front.z)).toBeLessThan(Math.PI / 4);
      }
    }
  });

  it("has a lane of open floor that no guest ever crosses", () => {
    for (let z = LANE.far - 0.3; z <= LANE.start + LANE.box; z += 0.05) {
      for (const x of [LANE.x - LANE.half, LANE.x, LANE.x + LANE.half]) expect(ground.blocked(x, z, STEP_UP), `${x} ${z}`).toBe(false);
    }
    for (let ms = 0; ms < CYCLE_S * 1000; ms += 100) {
      for (const guest of GUESTS) {
        const { x, z } = guestAt(guest, ms);
        const near = z > LANE.far - 0.6 && z < LANE.start + LANE.box + 0.6 && Math.abs(x - LANE.x) < LANE.half + 0.6;
        expect(near, `${guest.id} at ${ms}`).toBe(false);
      }
    }
  });
});
