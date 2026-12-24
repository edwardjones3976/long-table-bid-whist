/**
 * The backyard's two grills at work: food that browns on the grate, flames licking over the coals, and smoke. The grills
 * themselves (fire box, coals, grate, open lid) are drawn from world/plan.ts.
 *
 *   <Grills />      (no props; inside the R3F <Canvas>, beside <World />)
 *   cooking(...)    what one piece of food is doing at a moment
 *
 * All of it is worked out from the clock and from when each cook (world/guests.ts) stands at their grill, so everybody sees
 * the same piece turn over. A cook has PIECES.length pieces on: each time at the grill they take them in order, one to a
 * flick of the spatula. One time round they turn each over; the next they lift it off, done, and lay a fresh one down.
 * The ribs and corn, out of the spatula's reach at the end of the grate, only keep warm.
 *
 * Four draw calls for both grills. Reduce motion: steady flames, smoke that hangs still, and food that browns without hopping.
 */
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import {
  AdditiveBlending,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  Sphere,
  SphereGeometry,
  Vector3,
  type Group,
} from "three";
import { seedOf } from "../avatar/motion";
import { noRaycast } from "../controls/Hands";
import { local, useLocal } from "../state/local";
import { canvasTexture } from "../ui/text";
import { GUESTS, legsOf } from "./guests";
import { obstacles } from "./layout";
import { grateTop, GRATE, rng } from "./plan";

// ---- when the food is turned ----

/** Seconds between a cook's flicks, and how long one takes: the "grill" pose in avatar/motion.ts. */
const FLICK_S = 2.6;
const TURN_S = FLICK_S / 4;
/** A cook is settled at the grill this long after the walk ends. */
const SETTLE_S = 0.5;
/** How high a piece hops off the grate as it turns, m. */
const HOP = 0.16;
/** How done the side in view is when a piece is first turned; it starts raw. */
const TURNED = 0.65;

export interface Fire {
  /** The middle of the grate, on top. */
  x: number;
  y: number;
  z: number;
  /** The cook comes back every `period` seconds, and is there from `from` to `to` in each. */
  period: number;
  from: number;
  to: number;
  /** The cook's own place in the flick's rhythm. */
  own: number;
  /** One grill is a round behind the other, so there is always something raw and something nearly done. */
  behind: 0 | 1;
}

export const FIRES: readonly Fire[] = ([["grill", "cook-near", 0], ["grill-far", "cook-far", 1]] as const).map(([id, cookId, behind]) => {
  const grill = obstacles.find((o) => o.id === id)!;
  const { x0, x1, z0, z1 } = grill.rect;
  const { legs, period } = legsOf(GUESTS.find((guest) => guest.id === cookId)!);
  const { from, to } = legs.find((leg) => leg.doing === "grill")!;
  return { x: (x0 + x1) / 2 + GRATE.dx, y: grateTop(grill), z: (z0 + z1) / 2 + GRATE.dz, period, from, to, own: (seedOf(`guest-${cookId}`) / 4294967296) * Math.PI * 2, behind };
});

/** When the cook gets to piece `i` on their `round`th time at the grill, in clock seconds. */
export const turnAt = (fire: Fire, round: number, i: number): number => (Math.ceil((round * fire.period + fire.from + SETTLE_S) / FLICK_S + fire.own) + i - fire.own) * FLICK_S;

export interface Cooked {
  /** How done the side in view is, 0 raw to 1. */
  heat: number;
  /** How far over it is, radians: it rolls sideways. */
  turn: number;
  /** Height off the grate, m. */
  lift: number;
  /** 1, but for a piece being taken off or laid down. */
  size: number;
  /** Seconds since the cook last touched it. */
  since: number;
}

/** What piece `i` on a grill is doing at `s` clock seconds, written into `out`. */
export function cooking(fire: Fire, i: number, s: number, still: boolean, out: Cooked): Cooked {
  let round = Math.floor((s - fire.from) / fire.period);
  if (s < turnAt(fire, round, i)) round -= 1;
  out.since = s - turnAt(fire, round, i);
  const p = still ? 1 : Math.min(1, out.since / TURN_S);
  const browned = (1 - TURNED) * Math.min(1, out.since / fire.period);
  const fresh = (round + fire.behind) % 2 === 0;
  // Halfway through, the side in view changes: to the cooked side, or to the fresh piece.
  const before = p < 0.5;
  out.heat = fresh ? (before ? 1 : browned) : before ? 1 - TURNED : TURNED + browned;
  out.turn = fresh ? (before ? Math.PI : 0) : Math.PI * p;
  out.lift = HOP * (p === 1 ? 0 : Math.sin(Math.PI * p));
  out.size = fresh ? Math.abs(1 - 2 * p) : 1;
  return out;
}

// ---- the food ----

/** One solid of a piece of food, placed from the piece's middle. */
interface Bit {
  ball: boolean;
  at: Matrix4;
  raw: Color;
  done: Color;
}
interface Piece {
  x: number;
  z: number;
  /** Its middle above the grate. */
  y: number;
  bits: Bit[];
}

const bit = (ball: boolean, x: number, y: number, z: number, sx: number, sy: number, sz: number, raw: string, done = raw, rx = 0, rz = 0): Bit => ({
  ball,
  at: new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, 0, rz)), new Vector3(sx, sy, sz)),
  raw: new Color(raw),
  done: new Color(done),
});
/** Lying down, pointing away from the cook. */
const AWAY = [Math.PI / 2, 0] as const;

const burger = (x: number, z: number): Piece => ({ x, z, y: 0.014, bits: [bit(false, 0, 0, 0, 0.112, 0.028, 0.112, "#c9675c", "#4a2a1c")] });
const dog = (x: number, z: number): Piece => ({
  x,
  z,
  y: 0.016,
  bits: [bit(false, 0, 0, 0, 0.032, 0.13, 0.032, "#dc8a74", "#8a3a22", ...AWAY), ...[-0.065, 0.065].map((end) => bit(true, 0, 0, end, 0.032, 0.032, 0.032, "#dc8a74", "#8a3a22"))],
});
const VEG = [["#d8473a", "#9c2f20"], ["#8fb552", "#5f7434"], ["#f0ead8", "#c9a66a"], ["#eab63c", "#b67a1e"]] as const;
const skewer = (x: number, z: number, first: number): Piece => ({
  x,
  z,
  y: 0.025,
  bits: [
    bit(false, 0, 0, 0, 0.007, 0.34, 0.007, "#c8a878", "#a07a4c", ...AWAY),
    ...Array.from({ length: 6 }, (_, i) => {
      const [raw, done] = VEG[(i + first) % VEG.length];
      const along = (i - 2.5) * 0.045;
      return i % 2 ? bit(false, 0, 0, along, 0.05, 0.028, 0.046, raw, done, ...AWAY) : bit(true, 0, 0, along, 0.05, 0.05, 0.046, raw, done);
    }),
  ],
});
const corn = (): Bit[] =>
  [-0.07, 0, 0.07].flatMap((x) => [
    bit(false, x, 0, 0.01, 0.046, 0.14, 0.046, "#d99a24", undefined, ...AWAY),
    bit(true, x, 0, -0.06, 0.044, 0.044, 0.06, "#d99a24"),
    bit(true, x, 0, 0.095, 0.034, 0.03, 0.07, "#7c8a45"),
  ]);
/** A rack: bones side by side, the meat over them. */
const ribs = (): Bit[] =>
  Array.from({ length: 7 }, (_, i) => (i - 3) * 0.044).flatMap((x) => [
    bit(true, x, 0, 0, 0.058, 0.044, 0.19, "#5e2416"),
    bit(false, x, 0, 0, 0.014, 0.215, 0.014, "#d8c6a4", undefined, ...AWAY),
  ]);

/**
 * What the cook turns, in the order they take it: behind and to the right of where the spatula rests, which is as far as
 * their flick carries it. The cook stands on the +z side.
 */
export const PIECES: readonly Piece[] = [
  burger(0.06, -0.12),
  burger(0.185, -0.12),
  burger(0.31, -0.12),
  burger(0.435, -0.12),
  skewer(0.38, 0.115, 0),
  skewer(0.45, 0.115, 2),
  dog(0.515, 0.1),
  dog(0.565, 0.1),
];
/** Done already, and keeping warm. */
export const KEPT: readonly Piece[] = [
  { x: -0.33, z: -0.14, y: 0.022, bits: ribs() },
  { x: -0.33, z: 0.11, y: 0.023, bits: corn() },
];
const FOOD = [...PIECES, ...KEPT];
const DONE: Cooked = { heat: 1, turn: 0, lift: 0, size: 1, since: Infinity };

// ---- drawing ----

/** Beyond this many metres nothing here is drawn: walls or a long view of the house are in between. */
const SEEN_M = 34;
const LICKS = 9;
const PUFFS = 12;
/** Seconds a puff takes to rise and fade, and how far it goes up, m. */
const PUFF_S = 5;
const RISE_M = 2.4;
const MIDDLE = new Vector3((FIRES[0].x + FIRES[1].x) / 2, 1.5, (FIRES[0].z + FIRES[1].z) / 2);

const eye = new Vector3();
const at = new Vector3();
const scale = new Vector3();
const turned = new Quaternion();
const facing = new Quaternion();
const upright = new Quaternion();
const Z = new Vector3(0, 0, 1);
const piece = new Matrix4();
const matrix = new Matrix4();
const color = new Color();
const cooked: Cooked = { heat: 0, turn: 0, lift: 0, size: 1, since: 0 };

/** A soft round spot, white fading to nothing. */
function puffTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d")!;
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.5, "rgba(255,255,255,0.45)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 64, 64);
  return canvasTexture(canvas);
}

function build() {
  const bits = FOOD.flatMap((each) => each.bits);
  const balls = bits.filter((each) => each.ball).length;
  const lit = new MeshLambertMaterial();
  const ball = new InstancedMesh(new SphereGeometry(0.5, 10, 8), lit, balls * FIRES.length);
  const cyl = new InstancedMesh(new CylinderGeometry(0.5, 0.5, 1, 12), lit, (bits.length - balls) * FIRES.length);
  const flames = new InstancedMesh(new ConeGeometry(0.5, 1, 7).translate(0, 0.5, 0), new MeshBasicMaterial({ transparent: true, opacity: 0.6, blending: AdditiveBlending, depthWrite: false, toneMapped: false }), LICKS * FIRES.length);
  // Each puff's colour carries its own alpha, which an instance colour cannot.
  const shades = new InstancedBufferAttribute(new Float32Array(PUFFS * FIRES.length * 4).fill(1), 4);
  const map = puffTexture();
  const smoke = new InstancedMesh(new PlaneGeometry().setAttribute("color", shades), new MeshBasicMaterial({ map, transparent: true, vertexColors: true, depthWrite: false }), PUFFS * FIRES.length);

  const random = rng(41);
  const licks = Array.from({ length: LICKS * FIRES.length }, (_, i) => {
    flames.setColorAt(i, color.set(["#ff6a1c", "#ffa02e", "#ff4a12"][i % 3]));
    return { x: ((i % LICKS) - (LICKS - 1) / 2) * 0.125, z: (random() - 0.5) * 0.42, high: 0.13 + random() * 0.1, beat: 5 + random() * 5, off: random() * 6 };
  });
  const meshes = [ball, cyl, flames, smoke];
  for (const mesh of meshes) {
    mesh.raycast = noRaycast;
    // Set once round both grills and their smoke: measured from the first frame it would miss what rises later.
    mesh.boundingSphere = new Sphere(MIDDLE.clone(), 3.6);
  }
  const dispose = () => {
    for (const mesh of meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
    for (const material of [lit, flames.material, smoke.material]) material.dispose();
    map.dispose();
  };
  return { ball, cyl, flames, smoke, shades, licks, meshes, dispose, tick: -1 };
}
type Built = ReturnType<typeof build>;

function drawFood(built: Built, s: number, still: boolean): void {
  // Browning is slow: a piece at rest is drawn again once a second.
  const tick = Math.floor(s);
  const all = tick !== built.tick;
  built.tick = tick;
  let [balls, cyls, touched] = [0, 0, false];
  for (const fire of FIRES) {
    for (let i = 0; i < FOOD.length; i += 1) {
      const { x, y, z, bits } = FOOD[i];
      if (i < PIECES.length) cooking(fire, i, s, still, cooked);
      else Object.assign(cooked, DONE);
      const moves = all || cooked.since < TURN_S + 0.2;
      touched ||= moves;
      if (moves) piece.compose(at.set(fire.x + x, fire.y + y + cooked.lift, fire.z + z), turned.setFromAxisAngle(Z, cooked.turn), scale.setScalar(cooked.size));
      for (const each of bits) {
        const mesh = each.ball ? built.ball : built.cyl;
        const n = each.ball ? balls++ : cyls++;
        if (!moves) continue;
        mesh.setMatrixAt(n, matrix.multiplyMatrices(piece, each.at));
        mesh.setColorAt(n, color.lerpColors(each.raw, each.done, cooked.heat));
      }
    }
  }
  if (!touched) return;
  for (const mesh of [built.ball, built.cyl]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }
}

function drawFire(built: Built, s: number, still: boolean): void {
  const { flames, smoke, shades, licks } = built;
  licks.forEach(({ x, z, high, beat, off }, i) => {
    const fire = FIRES[Math.floor(i / LICKS)];
    const flicker = still ? 0.75 : 0.65 + 0.25 * Math.sin(s * beat + off) + 0.1 * Math.sin(s * beat * 2.7 + off * 3);
    flames.setMatrixAt(i, matrix.compose(at.set(fire.x + x, fire.y - 0.08, fire.z + z), upright, scale.set(0.055 + 0.02 * flicker, high * flicker, 0.055 + 0.02 * flicker)));
  });
  flames.instanceMatrix.needsUpdate = true;
  for (let i = 0; i < smoke.count; i += 1) {
    const fire = FIRES[Math.floor(i / PUFFS)];
    const n = i % PUFFS;
    const turns = (still ? 0 : s / PUFF_S) + n / PUFFS;
    const k = turns - Math.floor(turns);
    // It leans away from the cook and the party, toward the fence, wandering a little as it goes.
    at.set(fire.x + ((n * 0.37) % 1) * 0.7 - 0.35 - 0.7 * k * k + 0.08 * Math.sin(k * 5 + n), fire.y + 0.05 + RISE_M * k, fire.z - 0.05 - 0.35 * k);
    smoke.setMatrixAt(i, matrix.compose(at, facing, scale.setScalar(0.22 + 0.75 * k)));
    shades.setW(i, 0.5 * Math.min(1, k * 6) * (1 - k) ** 1.4);
  }
  smoke.instanceMatrix.needsUpdate = true;
  shades.needsUpdate = true;
}

// ---- the sizzle ----

/** Heard within this many metres of a grill. */
const HEARD_M = 4;
const SIZZLE = 0.035;

/** Two seconds of crackle to loop: hiss, with sharper spits scattered through it. */
function crackle(context: AudioContext): AudioBuffer {
  const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
  const samples = buffer.getChannelData(0);
  let spit = 0;
  for (let i = 0; i < samples.length; i += 1) {
    if (Math.random() < 14 / context.sampleRate) spit = 0.5 + Math.random();
    spit *= 0.9985;
    samples[i] = (Math.random() * 2 - 1) * (0.35 + spit);
  }
  return buffer;
}

/** A quiet sizzle beside a grill, louder the closer. Follows the sounds switch; a page in the background is silent. */
function useSizzle(): void {
  useEffect(() => {
    if (typeof AudioContext === "undefined") return;
    let context: AudioContext | null = null;
    let level: GainNode | null = null;
    const timer = setInterval(() => {
      const { comfort, playerPose, xrActive } = local.getState();
      const away = playerPose ? Math.min(...FIRES.map((fire) => Math.hypot(playerPose.x - fire.x, playerPose.z - fire.z))) : Infinity;
      const loud = comfort.sounds && (xrActive || !document.hidden) ? Math.max(0, 1 - away / HEARD_M) * SIZZLE : 0;
      if (!loud) {
        if (level) level.gain.value = 0;
        if (context?.state === "running") void context.suspend();
        return;
      }
      // Browsers only allow sound after the person has touched the page.
      if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
      if (!context) {
        context = new AudioContext();
        level = context.createGain();
        level.gain.value = 0;
        const source = context.createBufferSource();
        source.buffer = crackle(context);
        source.loop = true;
        const hiss = context.createBiquadFilter();
        hiss.type = "highpass";
        hiss.frequency.value = 3200;
        source.connect(hiss).connect(level).connect(context.destination);
        source.start();
      }
      if (context.state === "suspended") void context.resume().catch(() => {});
      level!.gain.setTargetAtTime(loud, context.currentTime, 0.15);
    }, 200);
    return () => {
      clearInterval(timer);
      void context?.close();
    };
  }, []);
}

export function Grills() {
  const group = useRef<Group>(null);
  const built = useMemo(build, []);
  useEffect(() => built.dispose, [built]);
  // The smoke is unlit, so by night it is drawn darker.
  const night = useLocal((state) => state.theme) === "newyear";
  useEffect(() => void built.smoke.material.color.set(night ? "#6d7284" : "#e4e4e2"), [built, night]);
  useSizzle();
  useFrame(({ camera }) => {
    if (!group.current) return;
    group.current.visible = camera.getWorldPosition(eye).distanceTo(MIDDLE) < SEEN_M;
    if (!group.current.visible) return;
    camera.getWorldQuaternion(facing);
    const s = Date.now() / 1000;
    const still = local.getState().comfort.reducedMotion;
    drawFood(built, s, still);
    drawFire(built, s, still);
  });
  return (
    <group ref={group} name="grills">
      {built.meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </group>
  );
}
