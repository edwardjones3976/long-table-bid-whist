/**
 * My own hands in VR, as one smooth skin over 25 joints, made in code.
 *
 *   handSkin(hand)          a tracked hand: the shape, and where each joint sits inside it, for a skinned mesh whose bones
 *                           follow the joints the headset sees (Hands.tsx). JOINTS names them in the headset's own order.
 *   handGeometry("open")    the same skin, set in a pose, for a hand on a controller: relaxed, the fingers a little curled
 *   handGeometry("closed")  a fist with the thumb across it: a hand that holds something
 *
 * All are life size in metres. A tracked hand lies as WebXR wants it: fingers along -Z, its back up (+Y). A controller's
 * hand is a right one with its thumb up (+Y) and its back to +X; mirror it in x for a left one. The colours at the points
 * are shares of the skin tone: a lighter palm and nails, darker folds.
 */
import { BufferAttribute, BufferGeometry, Color, Matrix3, Matrix4, MeshBasicMaterial, SphereGeometry, Vector3 } from "three";
import { MarchingCubes } from "three/examples/jsm/objects/MarchingCubes.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Grasp = "open" | "closed";
type Point = readonly [number, number, number];

const FINGER_BONES = ["metacarpal", "phalanx-proximal", "phalanx-intermediate", "phalanx-distal", "tip"] as const;
export const FINGERS = ["index-finger", "middle-finger", "ring-finger", "pinky-finger"] as const;
/** Every joint of a WebXR hand, in the order the headset lists them. */
export const JOINTS = [
  "wrist",
  ...["metacarpal", "phalanx-proximal", "phalanx-distal", "tip"].map((part) => `thumb-${part}`),
  ...FINGERS.flatMap((finger) => FINGER_BONES.map((part) => `${finger}-${part}`)),
] as XRHandJoint[];

/** A left hand, from the index down: root and knuckle, how far the finger splays, its bones' lengths, and the radius at each joint. */
const FINGER: readonly { root: Point; knuckle: Point; splay: number; lengths: Point; radii: readonly number[] }[] = [
  { root: [0.018, -0.008, -0.034], knuckle: [0.0245, -0.007, -0.096], splay: -0.2, lengths: [0.0385, 0.0245, 0.0225], radii: [0.0101, 0.0087, 0.0078, 0.0064] },
  { root: [0.004, -0.007, -0.034], knuckle: [0.0025, -0.0045, -0.097], splay: -0.02, lengths: [0.0425, 0.0275, 0.0245], radii: [0.0103, 0.0089, 0.0079, 0.0066] },
  { root: [-0.01, -0.008, -0.034], knuckle: [-0.018, -0.0065, -0.091], splay: 0.17, lengths: [0.039, 0.0265, 0.024], radii: [0.0097, 0.0083, 0.0074, 0.0062] },
  { root: [-0.021, -0.011, -0.033], knuckle: [-0.0355, -0.012, -0.08], splay: 0.4, lengths: [0.0315, 0.02, 0.0205], radii: [0.0086, 0.0073, 0.0065, 0.0055] },
];
const THUMB = { root: [0.026, -0.017, -0.031] as Point, lengths: [0.034, 0.033, 0.0265] as Point, radii: [0.014, 0.0116, 0.0102, 0.0078] };
/** The way a thumb's nail faces while it is out to the side. */
const OUT: Point = [0.767, 0.332, 0.549];

interface Pose {
  /** How far each bone of a finger turns in from the one before. */
  fingers: Point;
  /** The share of its splay each finger keeps. */
  spread: number;
  /** For each bone of the thumb, the way it points and the way its back faces. */
  thumb: readonly (readonly [Point, Point])[];
}
/** The pose the skin is made in: nearly flat and spread, so no two fingers melt together. */
const MADE: Pose = { fingers: [0.1, 0.12, 0.08], spread: 1, thumb: [[[0.64, -0.32, -0.7], OUT], [[0.6, -0.35, -0.72], OUT], [[0.57, -0.36, -0.74], OUT]] };
const POSES: Record<Grasp, Pose> = {
  open: { fingers: [0.3, 0.42, 0.25], spread: 0.35, thumb: [[[0.6, -0.36, -0.72], OUT], [[0.46, -0.43, -0.77], OUT], [[0.26, -0.47, -0.84], OUT]] },
  closed: {
    fingers: [1.48, 1.72, 1],
    spread: 0.15,
    thumb: [[[0.3, -0.58, -0.76], [0.9, 0.3, 0.2]], [[-0.15, -0.62, -0.77], [0.8, -0.5, 0.3]], [[-0.97, -0.12, -0.2], [0, -0.95, -0.3]]],
  },
};

const turnX = (angle: number) => new Matrix4().makeRotationX(angle);
const along = (length: number) => new Matrix4().makeTranslation(0, 0, -length);
/** A frame at `at` that looks along `way` (-Z) with `back` up. */
function frame(at: Point, way: Vector3, back: Vector3): Matrix4 {
  const z = way.clone().normalize().negate();
  const x = new Vector3().crossVectors(back, z).normalize();
  return new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z).setPosition(...at);
}

/** Where every joint of a left hand is in a pose, in JOINTS order. */
function jointsOf({ fingers, spread, thumb }: Pose): Matrix4[] {
  const joints = [new Matrix4()];
  const from = new Vector3(...THUMB.root);
  thumb.forEach(([way, back], i) => {
    joints.push(frame(from.toArray(), new Vector3(...way), new Vector3(...back)));
    from.addScaledVector(new Vector3(...way).normalize(), THUMB.lengths[i]);
  });
  joints.push(joints[3].clone().setPosition(from));
  for (const { root: at, knuckle, splay, lengths } of FINGER) {
    joints.push(frame(at, new Vector3(...knuckle).sub(new Vector3(...at)), new Vector3(0, 1, 0)));
    const joint = new Matrix4().makeRotationY(splay * spread).setPosition(...knuckle);
    fingers.forEach((curl, i) => {
      joint.multiply(turnX(-curl));
      joints.push(joint.clone());
      joint.multiply(along(lengths[i]));
    });
    joints.push(joint);
  }
  return joints;
}

/** A tapered, round-ended rod from `a` to `b`; `joint` is the one that carries it. */
interface Rod {
  a: Vector3;
  b: Vector3;
  from: number;
  to: number;
  joint: number;
}
/** How far (x, y, z) is outside the rod; negative inside. */
function outside({ a, b, from, to }: Rod, x: number, y: number, z: number): number {
  const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
  const [px, py, pz] = [x - a.x, y - a.y, z - a.z];
  const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (from + (to - from) * t);
}
/** The nearer of two distances, melted together where they are within `soft` of each other. */
function melt(p: number, q: number, soft: number): number {
  const near = Math.max(soft - Math.abs(p - q), 0) / soft;
  return Math.min(p, q) - (near * near * soft) / 4;
}

const TIP_OF = [4, 9, 14, 19, 24];
const NAIL = new Color(1.75, 1.5, 1.42);
const PALM = new Color(1.5, 1.38, 1.3);
const GRID = 50;
/** The box the skin is made in: its middle and half its size. */
const [MIDDLE, HALF] = [new Vector3(0.012, -0.014, -0.082), new Vector3(0.092, 0.046, 0.13)];

const spot = (i: number, j: number, k: number): [number, number, number] => [
  MIDDLE.x + HALF.x * ((2 * i) / GRID - 1),
  MIDDLE.y + HALF.y * ((2 * j) / GRID - 1),
  MIDDLE.z + HALF.z * ((2 * k) / GRID - 1),
];

interface Skinned {
  geometry: BufferGeometry;
  /** Where each joint is while the skin has its made shape. */
  joints: Matrix4[];
}

function makeLeft(): Skinned {
  const joints = jointsOf(MADE);
  const at = joints.map((joint) => new Vector3().setFromMatrixPosition(joint));
  const point = (...p: Point) => new Vector3(...p);
  const digits: Rod[][] = TIP_OF.map((tip, digit) => {
    const radii = digit ? FINGER[digit - 1].radii : THUMB.radii;
    return radii.slice(1).map((to, i) => {
      const joint = tip - 3 + i;
      // The headset's tip is on the skin, so the last rod ends short of it.
      const b = i === 2 ? at[tip].clone().lerp(at[tip - 1], 0.8 * to / at[tip].distanceTo(at[tip - 1])) : at[joint + 1];
      return { a: at[joint], b, from: radii[i], to, joint };
    });
  });
  // The palm: a rod to each knuckle, the two pads at its heel, the one under the knuckles, and the wrist.
  const palm: Rod[] = [
    ...FINGER.map(({ radii }, i) => ({ a: at[5 + 5 * i], b: at[6 + 5 * i], from: 0.0125, to: radii[0] + 0.0004, joint: 5 + 5 * i })),
    { a: point(0.016, -0.018, -0.022), b: at[2], from: 0.0145, to: 0.0112, joint: 1 },
    { a: point(-0.018, -0.0165, -0.022), b: point(-0.0315, -0.0185, -0.062), from: 0.0135, to: 0.0108, joint: 20 },
    { a: point(0.021, -0.0115, -0.081), b: point(-0.03, -0.0165, -0.069), from: 0.0095, to: 0.0088, joint: 10 },
    { a: point(0.0115, -0.004, 0.06), b: point(0.0115, -0.007, -0.012), from: 0.0195, to: 0.0165, joint: 0 },
    { a: point(-0.0115, -0.004, 0.06), b: point(-0.0115, -0.007, -0.012), from: 0.0195, to: 0.0165, joint: 0 },
  ];

  /** How far a point is outside the whole hand; negative inside. */
  const away = (x: number, y: number, z: number): number => {
    const body = palm.reduce((d, rod) => melt(d, outside(rod, x, y, z), 0.012), 1);
    const finger = Math.min(...digits.map((rods) => rods.reduce((d, rod) => melt(d, outside(rod, x, y, z), 0.003), 1)));
    return melt(body, finger, 0.009);
  };
  const cubes = new MarchingCubes(GRID, new MeshBasicMaterial(), false, false, 16000);
  cubes.isolation = 0;
  cubes.field.fill(-1);
  const step = HALF.x * (2 / GRID);
  for (let k = 0; k < GRID; k += 1) {
    for (let j = 0; j < GRID; j += 1) {
      for (let i = 0; i < GRID; ) {
        const gap = away(...spot(i, j, k));
        cubes.field[(k * GRID + j) * GRID + i] = -gap;
        // Nothing is nearer than the gap (less what melting adds), so the empty cells up to there keep their -1.
        i += Math.max(1, Math.floor((gap - 0.012) / step));
      }
    }
  }
  cubes.update();
  const raw = new BufferGeometry().setAttribute("position", new BufferAttribute(cubes.positionArray.slice(0, cubes.count * 3), 3));
  cubes.geometry.dispose();
  const skin = mergeVertices(raw.scale(HALF.x, HALF.y, HALF.z).translate(MIDDLE.x, MIDDLE.y, MIDDLE.z), 1e-6);

  const position = skin.getAttribute("position");
  const count = position.count;
  const normals = new Float32Array(count * 3);
  const [indices, weights, colours] = [new Uint16Array(count * 4), new Float32Array(count * 4), new Float32Array(count * 3)];
  const rods = [...digits.flat(), ...palm];
  const [p, n, back, column, colour] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Color()];
  for (let v = 0; v < count; v += 1) {
    p.fromBufferAttribute(position, v);
    // The way out of the hand is the way the distance grows; one step along it takes the point from the grid's edge onto the true surface.
    const gap = away(p.x, p.y, p.z);
    n.set(away(p.x + 1e-4, p.y, p.z) - gap, away(p.x, p.y + 1e-4, p.z) - gap, away(p.x, p.y, p.z + 1e-4) - gap).normalize();
    if (Math.abs(gap) < 0.004) p.addScaledVector(n, -gap);
    position.setXYZ(v, p.x, p.y, p.z);
    n.toArray(normals, v * 3);
    // Each joint pulls the skin nearest its own rod, fading out over 9 mm so a bend stays round.
    const pull = new Map<number, number>();
    const gaps = rods.map((rod) => outside(rod, p.x, p.y, p.z));
    const nearest = Math.min(...gaps);
    rods.forEach(({ joint }, i) => {
      const share = Math.max(0, 1 - (gaps[i] - nearest) / 0.009) ** 2;
      if (share > (pull.get(joint) ?? 0)) pull.set(joint, share);
    });
    const best = [...pull].sort((one, other) => other[1] - one[1]).slice(0, 4);
    const total = best.reduce((sum, [, share]) => sum + share, 0);
    back.set(0, 0, 0);
    best.forEach(([joint, share], i) => {
      indices[v * 4 + i] = joint;
      weights[v * 4 + i] = share / total;
      // The thumb's root is part of the palm, so it takes the wrist's back; mixing the backs leaves no edge between bones.
      back.addScaledVector(column.setFromMatrixColumn(joints[joint === 1 ? 0 : joint], 1), share);
    });
    // Lighter where it faces the palm's way; the folds of the fingers a little darker.
    const inside = -n.dot(back.normalize());
    colour.setRGB(1, 1, 1).lerp(PALM, Math.min(1, Math.max(0, (inside - 0.05) / 0.6)));
    const fold = Math.min(...digits.flatMap((digit, d) => digit.slice(d ? 0 : 1).map((rod) => p.distanceTo(rod.a) - rod.from)));
    colour.multiplyScalar(1 - 0.3 * Math.max(0, 1 - Math.abs(fold) / 0.0025));
    colour.toArray(colours, v * 3);
  }
  skin.setAttribute("normal", new BufferAttribute(normals, 3));
  skin.setAttribute("skinIndex", new BufferAttribute(indices, 4));
  skin.setAttribute("skinWeight", new BufferAttribute(weights, 4));
  skin.setAttribute("color", new BufferAttribute(colours, 3));

  const nails = digits.map((digit) => {
    const { joint, to, from } = digit[2];
    const wide = (from + 2 * to) / 3;
    const nail = new SphereGeometry(1, 10, 8).scale(wide * 0.74, wide * 0.3, wide * 1.02);
    nail.deleteAttribute("uv");
    const length = at[joint].distanceTo(at[joint + 1]);
    nail.applyMatrix4(new Matrix4().makeTranslation(0, wide * 0.8, -length + wide * 1.05).premultiply(joints[joint]));
    const points = nail.getAttribute("position").count;
    nail.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(points * 4).map((_, i) => (i % 4 ? 0 : joint)), 4));
    nail.setAttribute("skinWeight", new BufferAttribute(new Float32Array(points * 4).map((_, i) => (i % 4 ? 0 : 1)), 4));
    nail.setAttribute("color", new BufferAttribute(new Float32Array(points * 3).map((_, i) => NAIL.toArray()[i % 3]), 3));
    return nail;
  });
  return { geometry: mergeGeometries([skin, ...nails])!, joints };
}

/** The same shape moved by `matrix`, its triangles turned round again if that mirrored it. */
function moved(geometry: BufferGeometry, matrix: Matrix4): BufferGeometry {
  const out = geometry.clone().applyMatrix4(matrix);
  if (matrix.determinant() < 0) {
    const corners = out.index!.array;
    for (let i = 0; i < corners.length; i += 3) [corners[i], corners[i + 1]] = [corners[i + 1], corners[i]];
  }
  return out;
}

const skins: Partial<Record<"left" | "right", Skinned>> = {};
/** Built once for each hand: the right one is the left in a mirror. */
export function handSkin(hand: "left" | "right"): Skinned {
  if (hand === "left") return (skins.left ??= makeLeft());
  if (skins.right) return skins.right;
  const mirror = new Matrix4().makeScale(-1, 1, 1);
  const { geometry, joints } = handSkin("left");
  return (skins.right = { geometry: moved(geometry, mirror), joints: joints.map((joint) => joint.clone().premultiply(mirror).multiply(mirror)) });
}

/** The left skin set in a pose for good, then laid as a controller holds it. */
function build(grasp: Grasp): BufferGeometry {
  const { geometry, joints } = handSkin("left");
  const bones = jointsOf(POSES[grasp]).map((joint, i) => joint.multiply(joints[i].clone().invert()));
  const out = geometry.clone();
  const [position, normal, index, weight] = ["position", "normal", "skinIndex", "skinWeight"].map((name) => out.getAttribute(name));
  const [p, n, blend, turn] = [new Vector3(), new Vector3(), new Matrix4(), new Matrix3()];
  for (let v = 0; v < position.count; v += 1) {
    blend.elements.fill(0);
    for (let i = 0; i < 4; i += 1) {
      const share = weight.getComponent(v, i);
      bones[index.getComponent(v, i)].elements.forEach((value, e) => void (blend.elements[e] += value * share));
    }
    position.setXYZ(v, ...p.fromBufferAttribute(position, v).applyMatrix4(blend).toArray());
    normal.setXYZ(v, ...n.fromBufferAttribute(normal, v).applyMatrix3(turn.setFromMatrix4(blend)).normalize().toArray());
  }
  out.deleteAttribute("skinIndex");
  out.deleteAttribute("skinWeight");
  // Swapping x and y stands the hand on its little finger, and makes the left one a right one; the grip is in the palm.
  return moved(out, new Matrix4().set(0, 1, 0, 0.012, 1, 0, 0, 0, 0, 0, 1, 0.052, 0, 0, 0, 1));
}

const made: Partial<Record<Grasp, BufferGeometry>> = {};
/** Built once for each grasp and shared by both hands. */
export const handGeometry = (grasp: Grasp): BufferGeometry => (made[grasp] ??= build(grasp));
