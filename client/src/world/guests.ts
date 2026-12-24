/**
 * The backyard party's guests, as plain data: who they are, what they wear, and where each one is and what they are
 * doing at any moment. Cooks work the grills, families eat at the picnic table, dancers dance to the DJ, two friends toss
 * bags, two swim, two race on the lawn, and the rest stroll, stop and talk.
 *
 * Everything is worked out from the clock, so every device shows the same party and nothing is sent. Every route comes
 * round again in CYCLE_S or a whole share of it, so the whole party repeats exactly; tests/client/party.test.ts walks one
 * full round on open floor and checks that no two guests ever meet in the same place.
 */
import { cleanLook, type Look } from "../../../shared/avatar";
import type { Pose } from "../../../shared/protocol";
import { ACT_MS, bearing, wrap, type Act, type Doing } from "../avatar/motion";
import { sitSpot } from "./chairs";
import { rallyAct, THROWERS } from "./bags";

/** A pose worked out here rather than sent, and what the figure is busy with there. */
export interface Placed extends Pose {
  doing?: Doing;
  act?: { kind: Act; ms: number } | null;
}

/** A point on a guest's route; with `stay`, they stop there, facing `face`. */
export interface Stop {
  x: number;
  z: number;
  /** This stop's share of the time the walking leaves over. */
  stay?: number;
  face?: readonly [x: number, z: number];
  doing?: Doing;
}

export interface Guest {
  id: string;
  look: Look;
  /** One stop: they stay there. More: walked in order, and round again. */
  route: readonly Stop[];
  /** Times round the route in one CYCLE_S. */
  laps?: number;
  /** m/s between stops; a route without stops is walked at whatever pace fills its lap. */
  pace?: number;
  /** Seconds ahead of the clock, to spread out guests who share a route. */
  start?: number;
  /** Feet height, for a swimmer. */
  y?: number;
  /** Which end of the bag toss they throw from. */
  throws?: 0 | 1;
}

export const CYCLE_S = 72;
/** A calm walk, m/s. */
const PACE = 1.15;
/** Seconds either side of a corner spent turning. */
const TURN_S = 0.35;

// ---- what they wear ----

/** Anything a guest's own list leaves out. */
const PLAIN: Partial<Look> = {
  eyes: "almond",
  eyeColor: "dark-brown",
  brows: "soft-arch",
  browColor: "black",
  nose: "rounded",
  mouth: "medium",
  marks: [],
  facialHair: "none",
  hairColor: "black",
  headwear: "none",
  onePiece: "none",
  shoes: "sneakers",
  shoeColor: "white",
  accessories: [],
  build: "medium",
  height: "middle",
};
const dress = (worn: Partial<Look>): Look => cleanLook({ ...PLAIN, ...worn });

// ---- where they go ----

const at = (x: number, z: number, face: readonly [number, number], doing: Doing, stay = 1): Stop => ({ x, z, face, doing, stay });
const by = (x: number, z: number): Stop => ({ x, z });
const sat = (id: string, doing: Doing): readonly Stop[] => {
  const { x, z, ry } = sitSpot(id);
  return [at(x, z, [x - Math.sin(ry), z - Math.cos(ry)], doing)];
};
/** Points round an ellipse, for routes with no corners. */
const ring = (x: number, z: number, rx: number, rz: number, n = 16): Stop[] =>
  Array.from({ length: n }, (_, i) => by(x + rx * Math.cos((i / n) * Math.PI * 2), z + rz * Math.sin((i / n) * Math.PI * 2)));

/** Round the pool, on the open deck. */
const POOLSIDE: readonly Stop[] = [by(-2.5, -27.5), by(-2.5, -40.9), by(-21.6, -40.9), by(-23, -39.2), by(-23, -28.6), by(-21.9, -27.5)];
/** Down the lawn, round the far line and back, then a breather at the start. */
const race = (x: number): readonly Stop[] => [at(x, -30, [x + 1.6, -30.2], "chat"), by(x, -40), by(x + 0.55, -40)];
/** The water holds a swimmer with the feet this far down (controls/motion.ts floats a player at the same level). */
const AFLOAT = -1.48;

export const GUESTS: readonly Guest[] = [
  // The cooks: one at each grill, one of them carrying what is done to the prep table.
  {
    id: "cook-near",
    look: dress({ skin: "12w", build: "round", height: "tall", hair: "bald", browColor: "salt-pepper", facialHair: "full-beard", nose: "broad", mouth: "full", marks: ["laugh-lines"], top: "tee", topColor: "crimson", topTrim: "gold", bottom: "shorts", bottomColor: "charcoal", accessories: ["cap", "watch"] }),
    route: [at(-20.2, -22.5, [-20.2, -24], "grill", 3), at(-17.4, -22.6, [-17.4, -24], "grill", 1)],
    laps: 2,
  },
  {
    id: "cook-far",
    look: dress({ skin: "10n", height: "tallest", hair: "fade-high", facialHair: "goatee", nose: "broad", mouth: "full", top: "patterned", topColor: "olive", topTrim: "gold", bottom: "chinos", bottomColor: "tan", shoes: "loafers", shoeColor: "chocolate" }),
    route: [at(-20.2, -25.4, [-20.2, -27], "grill", 3), at(-17.7, -25.2, [-14, -24.6], "chat", 1)],
    laps: 2,
  },
  // Four at the picnic table, two spots left for players.
  {
    id: "picnic-1",
    look: dress({ skin: "13c", build: "round", hair: "silk-press", hairColor: "grey", mouth: "full", headwear: "crown-hat", headwearColor: "plum", onePiece: "dress", topColor: "plum", topTrim: "gold", bottomColor: "plum", shoes: "heels", shoeColor: "gold", lipColor: "plum", accessories: ["drops"] }),
    route: sat("picnic-0-0", "eat"),
  },
  {
    id: "picnic-2",
    look: dress({ skin: "11w", hair: "locs-long", hairColor: "dark-brown", mouth: "full", top: "blouse", topColor: "gold", topTrim: "forest", bottom: "wide-leg", bottomColor: "forest", shoes: "sandals", shoeColor: "tan", accessories: ["hoops", "bracelets"] }),
    route: sat("picnic-0-2", "eat"),
  },
  {
    id: "picnic-3",
    look: dress({ skin: "2n", eyeColor: "blue", brows: "straight", browColor: "dark-blond", nose: "straight", hair: "long-straight", hairColor: "blond", top: "tee", topColor: "sky", topTrim: "white", bottom: "jeans", bottomColor: "denim" }),
    route: sat("picnic-1-0", "eat"),
  },
  {
    id: "picnic-4",
    look: dress({ skin: "5w", eyes: "monolid", brows: "straight", nose: "button", hair: "bun", top: "button-up", topColor: "white", topTrim: "navy", bottom: "chinos", bottomColor: "navy", accessories: ["glasses-round"] }),
    route: sat("picnic-1-1", "chat"),
  },
  // Two deep in talk on the sofa.
  {
    id: "sofa-1",
    look: dress({ skin: "9c", hair: "afro-l", mouth: "full", onePiece: "jumpsuit", topColor: "copper", topTrim: "gold", shoes: "heels", shoeColor: "gold", accessories: ["hoops", "necklace"], lipColor: "berry" }),
    route: sat("yard-sofa-0-0", "chat"),
  },
  {
    id: "sofa-2",
    look: dress({ skin: "6w", brows: "thick", nose: "straight", facialHair: "full-beard", headwear: "turban", headwearColor: "royal", top: "button-up", topColor: "silver", topTrim: "royal", bottom: "chinos", bottomColor: "charcoal", shoes: "loafers", shoeColor: "black" }),
    route: sat("yard-sofa-0-1", "chat"),
  },
  // The dance floor, and the DJ behind the booth.
  {
    id: "dance-1",
    look: dress({ skin: "14n", hair: "box-braids", mouth: "full", top: "jersey", topColor: "royal", topTrim: "white", bottom: "shorts", bottomColor: "white", shoes: "high-tops", shoeColor: "crimson", accessories: ["hoops"] }),
    route: [at(11.9, -25.4, [14, -25], "dance")],
  },
  {
    id: "dance-2",
    look: dress({ skin: "4w", build: "slender", hair: "mohawk", nose: "straight", top: "vest", topColor: "teal", topTrim: "gold", bottom: "jeans", bottomColor: "black", shoes: "boots", shoeColor: "black" }),
    route: [at(13.4, -23.9, [13.6, -25.5], "dance")],
  },
  {
    id: "dance-3",
    look: dress({ skin: "1c", height: "short", eyes: "round", eyeColor: "green", browColor: "auburn", nose: "narrow", marks: ["freckles"], hair: "curly-bob", hairColor: "auburn", top: "blouse", topColor: "emerald", topTrim: "white", bottom: "midi", bottomColor: "cream", shoes: "sandals", shoeColor: "tan" }),
    route: [at(13.9, -26.3, [13.6, -24.5], "dance")],
  },
  {
    id: "dance-4",
    look: dress({ skin: "7w", eyes: "upturned", hair: "long-straight", onePiece: "dress", topColor: "rose", topTrim: "gold", shoes: "heels", shoeColor: "gold", accessories: ["drops"], lipColor: "red" }),
    route: [at(15.3, -25, [13.5, -25.2], "dance")],
  },
  {
    id: "dj",
    look: dress({ skin: "13w", hair: "locs-short", facialHair: "short-beard", nose: "broad", mouth: "full", top: "hoodie", topColor: "black", topTrim: "gold", bottom: "track", bottomColor: "black", shoes: "high-tops", shoeColor: "gold", accessories: ["glasses-square", "necklace"] }),
    route: [at(20.6, -20.45, [19, -25], "dj")],
  },
  // The bag toss.
  {
    id: "toss-near",
    look: dress({ skin: "6n", height: "tall", hair: "buzz", facialHair: "mustache", top: "polo", topColor: "brick", topTrim: "cream", bottom: "shorts", bottomColor: "tan", accessories: ["bucket"] }),
    route: [{ x: THROWERS[0].x, z: THROWERS[0].z, face: THROWERS[0].face, stay: 1 }],
    throws: 0,
  },
  {
    id: "toss-far",
    look: dress({ skin: "3n", build: "broad", eyeColor: "hazel", browColor: "light-brown", nose: "straight", hair: "pixie", hairColor: "light-brown", top: "tee", topColor: "sage", topTrim: "white", bottom: "shorts", bottomColor: "navy", accessories: ["glasses-rect"] }),
    route: [{ x: THROWERS[1].x, z: THROWERS[1].z, face: THROWERS[1].face, stay: 1 }],
    throws: 1,
  },
  // Two in the pool, each keeping to their own half.
  {
    id: "swim-1",
    look: dress({ skin: "12n", hair: "twist-out", mouth: "full", top: "vest", topColor: "teal", topTrim: "gold", bottom: "shorts", bottomColor: "teal", shoes: "sandals", shoeColor: "black" }),
    route: ring(-9.5, -33.4, 4, 1.4),
    laps: 5,
    y: AFLOAT,
  },
  {
    id: "swim-2",
    look: dress({ skin: "3w", eyeColor: "blue", browColor: "dark-blond", nose: "straight", hair: "buzz", hairColor: "dark-blond", top: "tee", topColor: "navy", topTrim: "white", bottom: "shorts", bottomColor: "crimson", shoes: "sandals", shoeColor: "black" }),
    route: ring(-9.5, -37.6, 4, 1.4),
    laps: 5,
    start: 6,
    y: AFLOAT,
  },
  // Two racing down the lawn and back, neck and neck.
  {
    id: "race-1",
    look: dress({ skin: "9n", build: "slender", height: "shortest", hair: "cornrows", mouth: "full", top: "jersey", topColor: "gold", topTrim: "black", bottom: "shorts", bottomColor: "black", shoes: "high-tops", shoeColor: "white" }),
    route: race(3),
    laps: 6,
    pace: 3.1,
  },
  {
    id: "race-2",
    look: dress({ skin: "8n", build: "slender", height: "short", hair: "ponytail", top: "tee", topColor: "crimson", topTrim: "white", bottom: "track", bottomColor: "navy" }),
    route: race(4.7),
    laps: 6,
    pace: 3.02,
  },
  // Strollers: from the sofa to the picnic table; the dance floor to the DJ; two round the pool; and one from the
  // grills through the whole party and back.
  {
    id: "stroll-1",
    look: dress({ skin: "14w", hair: "afro-s", hairColor: "grey", browColor: "grey", mouth: "full", marks: ["laugh-lines"], top: "cardigan", topColor: "wine", topTrim: "cream", bottom: "chinos", bottomColor: "charcoal", shoes: "loafers", shoeColor: "chocolate", accessories: ["glasses-wire", "watch"] }),
    route: [at(-5.7, -23, [-4.2, -24.4], "chat", 2), by(-8.4, -22.6), at(-9.9, -24.5, [-12, -24.5], "chat", 2), by(-8.4, -26.6), by(0.2, -26.6), by(0.2, -21.4), by(-5.4, -21)],
  },
  {
    id: "stroll-2",
    look: dress({ skin: "5c", hair: "bun", headwear: "hijab", headwearColor: "sky", top: "cardigan", topColor: "cream", topTrim: "sky", bottom: "maxi", bottomColor: "denim", accessories: ["bracelets"] }),
    route: [at(9.1, -24.6, [13.5, -25], "dance", 2), by(9.1, -21.6), by(17.1, -21.6), by(17.3, -24.2), at(20.4, -23.6, [20.6, -20.5], "chat", 1), by(17.6, -24.5), by(17.1, -27.4), by(9.3, -27.4)],
  },
  {
    id: "pool-1",
    look: dress({ skin: "12c", height: "tall", hair: "waves", facialHair: "circle", mouth: "full", top: "button-up", topColor: "white", topTrim: "forest", bottom: "chinos", bottomColor: "forest", shoes: "loafers", shoeColor: "camel", accessories: ["watch"] }),
    route: POOLSIDE,
  },
  {
    id: "pool-2",
    look: dress({ skin: "6c", height: "short", hair: "long-straight", hairColor: "dark-brown", onePiece: "dress", topColor: "teal", topTrim: "gold", shoes: "sandals", shoeColor: "gold", accessories: ["studs"] }),
    route: POOLSIDE,
    start: 1.2,
  },
  {
    id: "host",
    look: dress({ skin: "13n", hair: "afro-m", mouth: "full", headwear: "headwrap", headwearColor: "gold", onePiece: "dress", topColor: "emerald", topTrim: "gold", shoes: "sandals", shoeColor: "gold", accessories: ["hoops", "necklace"], lipColor: "berry" }),
    route: [at(-18.6, -21, [-20.2, -22.5], "chat"), at(-12.5, -22.5, [-12.5, -24], "chat"), by(-6.6, -20.4), by(8, -20.4), at(7.6, -26.2, [13.5, -25], "dance"), by(7.9, -20.9), by(-6.6, -19.8)],
  },
];

// ---- where they are ----

interface Leg {
  from: number;
  to: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  ry: number;
  doing?: Doing;
}

/** A route as timed legs: each stop's stay, then the walk to the next. */
export function legsOf(guest: Guest): { legs: Leg[]; period: number; pace: number } {
  const { route } = guest;
  const period = CYCLE_S / (guest.laps ?? 1);
  const [first] = route;
  if (route.length === 1) {
    const ry = first.face ? bearing(first.x, first.z, ...first.face) : 0;
    return { legs: [{ from: 0, to: period, ax: first.x, az: first.z, bx: first.x, bz: first.z, ry, doing: first.doing }], period, pace: 0 };
  }
  const next = (i: number) => route[(i + 1) % route.length];
  const total = route.reduce((sum, { x, z }, i) => sum + Math.hypot(next(i).x - x, next(i).z - z), 0);
  const shares = route.reduce((sum, stop) => sum + (stop.stay ?? 0), 0);
  const pace = shares ? (guest.pace ?? PACE) : total / period;
  const spare = period - total / pace;
  const legs: Leg[] = [];
  let t = 0;
  route.forEach((stop, i) => {
    const { x, z } = stop;
    const to = next(i);
    if (stop.stay) {
      const stays = (spare * stop.stay) / shares;
      legs.push({ from: t, to: t + stays, ax: x, az: z, bx: x, bz: z, ry: bearing(x, z, ...(stop.face ?? [to.x, to.z])), doing: stop.doing });
      t += stays;
    }
    const walks = Math.hypot(to.x - x, to.z - z) / pace;
    legs.push({ from: t, to: t + walks, ax: x, az: z, bx: to.x, bz: to.z, ry: bearing(x, z, to.x, to.z) });
    t += walks;
  });
  return { legs, period, pace };
}

const compiled = new Map(GUESTS.map((guest) => [guest.id, legsOf(guest)]));

/** The last player's throw worth a reaction from the two at the bag toss: in the hole, or only just not. */
let watched: { sunk: boolean; at: number } | null = null;
/** Has the two at the bag toss react to a player's throw that came to rest `at` a Date.now() time: a cheer and applause, or a gasp each. */
export function reactToToss(sunk: boolean, at: number): void {
  watched = { sunk, at };
}

/** What a guest at the bag toss is doing: their own throw always, else a reaction to a player's, else the rest of the rally. */
function tossAct(side: 0 | 1, now: number): Placed["act"] {
  const own = rallyAct(side, now);
  if (!watched || own?.kind === "toss") return own;
  const kind: Act = !watched.sunk ? "gasp" : side ? "clap" : "boston";
  const ms = now - watched.at;
  return ms >= 0 && ms < ACT_MS[kind] ? { kind, ms } : own;
}

/** Where a guest is at a Date.now() time, which way they face and what they are doing. */
export function guestAt(guest: Guest, now: number): Placed {
  const { legs, period } = compiled.get(guest.id) ?? legsOf(guest);
  const act = guest.throws === undefined ? null : tossAct(guest.throws, now);
  if (legs.length === 1) {
    const [{ ax, az, ry, doing }] = legs;
    return { x: ax, z: az, ry, doing, act };
  }
  const s = now / 1000 + (guest.start ?? 0);
  const t = s - Math.floor(s / period) * period;
  let i = 0;
  while (i < legs.length - 1 && t >= legs[i].to) i += 1;
  const leg = legs[i];
  const k = Math.min(1, (t - leg.from) / (leg.to - leg.from));
  // Round each corner over TURN_S either side of it, or less where a leg is short.
  const turn = (a: Leg, b: Leg, since: number): number => {
    const half = Math.min(TURN_S, (a.to - a.from) / 2, (b.to - b.from) / 2);
    return a.ry + wrap(b.ry - a.ry) * Math.min(1, Math.max(0, (since + half) / (2 * half)));
  };
  const before = legs[(i + legs.length - 1) % legs.length];
  const after = legs[(i + 1) % legs.length];
  const ry = k < 0.5 ? turn(before, leg, t - leg.from) : turn(leg, after, t - leg.to);
  return { x: leg.ax + (leg.bx - leg.ax) * k, z: leg.az + (leg.bz - leg.az) * k, ry, y: guest.y ?? 0, doing: leg.doing, act };
}
