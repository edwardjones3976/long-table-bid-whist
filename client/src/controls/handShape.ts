/**
 * My own hand in VR, as one shape made in code: a palm, four fingers of three bones each and a thumb.
 *
 *   handGeometry("open")    relaxed, the fingers a little curled: a free hand
 *   handGeometry("closed")  a fist with the thumb across it: a hand that holds something
 *
 * It is a right hand of life size in metres, its fingers along -Z, its thumb up (+Y) and its back to +X; mirror it in x
 * for a left one.
 */
import { CapsuleGeometry, LatheGeometry, Matrix4, Quaternion, Vector2, Vector3, type BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Grasp = "open" | "closed";

/** Each finger from the index down: its height on the palm, how far it splays up, its length and its thickness. */
const FINGERS = [
  [0.031, 0.07, 0.072, 0.0094],
  [0.0105, 0.02, 0.08, 0.0098],
  [-0.0105, -0.03, 0.074, 0.0094],
  [-0.03, -0.09, 0.059, 0.0082],
] as const;
/** The share of a finger each of its bones takes, knuckle first. */
const BONES = [0.45, 0.31, 0.24] as const;
/** How far each of those bones turns in from the one before, in radians. */
const CURL: Record<Grasp, readonly number[]> = { open: [0.2, 0.3, 0.2], closed: [1.25, 1.4, 0.8] };
/** The way the thumb's two bones point, from its root. */
const THUMB: Record<Grasp, readonly Vector3[]> = {
  open: [new Vector3(-0.35, 0.62, -0.7), new Vector3(-0.2, 0.4, -0.9)],
  closed: [new Vector3(-0.62, 0.45, -0.64), new Vector3(-0.5, -0.5, -0.7)],
};
const DOWN = new Vector3(0, -1, 0);
/** Half the palm's height and its length to the wrist, as a [half height, z] outline from the knuckles back. */
const PALM = [
  [0, -0.052],
  [0.031, -0.05],
  [0.041, -0.04],
  [0.042, -0.01],
  [0.036, 0.028],
  [0.027, 0.05],
  [0.024, 0.066],
  [0, 0.07],
] as const;

/** A rounded bone hanging down -Y from where `at` puts its joint. */
const bone = (at: Matrix4, radius: number, length: number): BufferGeometry => new CapsuleGeometry(radius, length, 3, 8).translate(0, -length / 2, 0).applyMatrix4(at);

function build(grasp: Grasp): BufferGeometry {
  const parts: BufferGeometry[] = [
    // Turned round its length, then flattened: a palm is about a third as thick as it is broad.
    new LatheGeometry(PALM.map(([half, z]) => new Vector2(half, z)), 14).applyMatrix4(new Matrix4().makeRotationX(Math.PI / 2).premultiply(new Matrix4().makeScale(0.36, 1, 1))),
  ];
  for (const [height, splay, length, radius] of FINGERS) {
    const joint = new Matrix4().makeTranslation(0.001, height, -0.043).multiply(new Matrix4().makeRotationX(Math.PI / 2 + splay));
    BONES.forEach((share, i) => {
      joint.multiply(new Matrix4().makeRotationZ(-CURL[grasp][i]));
      parts.push(bone(joint, radius * (1 - 0.08 * i), length * share));
      joint.multiply(new Matrix4().makeTranslation(0, -length * share, 0));
    });
  }
  const root = new Vector3(-0.004, 0.02, 0.026);
  THUMB[grasp].forEach((way, i) => {
    const toward = way.clone().normalize();
    const [radius, length] = i ? [0.0105, 0.03] : [0.013, 0.042];
    parts.push(bone(new Matrix4().compose(root, new Quaternion().setFromUnitVectors(DOWN, toward), new Vector3(1, 1, 1)), radius, length));
    root.addScaledVector(toward, length);
  });
  return mergeGeometries(parts)!;
}

const made: Partial<Record<Grasp, BufferGeometry>> = {};
/** Built once for each grasp and shared by both hands. */
export const handGeometry = (grasp: Grasp): BufferGeometry => (made[grasp] ??= build(grasp));
