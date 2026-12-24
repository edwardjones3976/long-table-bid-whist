/**
 * The race down the lawn and back, as a pure state machine: standing still on the start line for a moment arms it, stepping off it
 * down the lane starts the clock, and the far line and then the start line stop it. world/Race.tsx draws the lane, feeds this
 * the player's place every frame and puts lapSign() on the boards. The lane lies beside the two guests who race
 * (world/guests.ts) and is as long as their run, half a metre nearer the house to leave room to turn before the planter by the hedge.
 */

/** The lane runs north from `start` to `far`, `half` either side of `x`. Its start box, `box` deep, lies behind the start line. */
export const LANE = { x: 1.6, half: 0.6, start: -29.5, far: -39.5, box: 0.7 } as const;
/** Seconds of standing in the box, within STILL_M of one spot, that arm the race: someone who strolls across does not stop that long. */
export const STAND_S = 1;
const STILL_M = 0.25;
/** A runner this far off the middle of the lane has left the race, and so has one who takes longer than this. */
const STRAY_M = 1.3;
const LIMIT_S = 60;
/** Farther than anyone runs in a frame: a teleport, which does not count as running. */
const LEAP_M = 1.5;

export interface Lap {
  phase: "idle" | "ready" | "out" | "back";
  /** When the runner stopped at (x, z), or while running when the clock started, in seconds. */
  at: number;
  x: number;
  z: number;
  /** Where the runner was last frame. */
  lastX: number;
  lastZ: number;
  /** The last time run and the best one this visit, in seconds. */
  last: number | null;
  best: number | null;
}

export const makeLap = (): Lap => ({ phase: "idle", at: 0, x: Infinity, z: Infinity, lastX: Infinity, lastZ: Infinity, last: null, best: null });

/** One frame of the race; `lap` is updated in place. Returns what just happened: armed, off the line, at the far line, home, or given up. */
export function lapStep(lap: Lap, x: number, z: number, now: number): "ready" | "go" | "turn" | "finish" | "off" | null {
  const leapt = Math.hypot(x - lap.lastX, z - lap.lastZ) > LEAP_M;
  lap.lastX = x;
  lap.lastZ = z;
  const aside = Math.abs(x - LANE.x);
  const boxed = aside <= LANE.half && z >= LANE.start && z <= LANE.start + LANE.box;
  if (lap.phase === "idle") {
    if (!boxed || Math.hypot(x - lap.x, z - lap.z) > STILL_M) {
      lap.x = x;
      lap.z = z;
      lap.at = now;
    } else if (now - lap.at >= STAND_S) {
      lap.phase = "ready";
      return "ready";
    }
    return null;
  }
  if (lap.phase === "ready") {
    if (boxed) return null;
    const off = !leapt && aside <= LANE.half && z < LANE.start;
    lap.phase = off ? "out" : "idle";
    lap.at = now;
    return off ? "go" : "off";
  }
  // Back over the start line without having been to the far one is giving up, too.
  if (leapt || aside > STRAY_M || now - lap.at > LIMIT_S || (lap.phase === "out" && z > LANE.start + 0.1)) {
    lap.phase = "idle";
    lap.at = now;
    return "off";
  }
  if (lap.phase === "out" && z <= LANE.far) {
    lap.phase = "back";
    return "turn";
  }
  if (lap.phase === "back" && z >= LANE.start) {
    lap.last = now - lap.at;
    lap.best = Math.min(lap.last, lap.best ?? Infinity);
    lap.phase = "idle";
    lap.at = now;
    return "finish";
  }
  return null;
}

const seconds = (time: number): string => `${time.toFixed(2)} s`;
const PLACES = ["1st", "2nd", "3rd"];

/** The sign's three lines. `rivals` are the guests' own times for the same run. */
export function lapSign({ phase, last, best }: Lap, rivals: readonly number[]): string[] {
  const first =
    phase === "ready" ? "Ready: run to the far line and back" : phase === "out" ? "Go! Touch the far line" : phase === "back" ? "Now back to the start" : "Lawn race: stand on the start line";
  const mine = last === null || best === null ? "Your best: no time yet" : last === best ? `You ran ${seconds(last)}, your best` : `You ran ${seconds(last)}. Your best: ${seconds(best)}`;
  const theirs = `The two racers: ${rivals.map(seconds).join(" and ")}`;
  return [first, mine, best === null ? theirs : `${theirs}. You are ${PLACES[rivals.filter((time) => time < best).length]}`];
}
