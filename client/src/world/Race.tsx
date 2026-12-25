/**
 * The lawn race: a third lane beside the two guests who race there (world/guests.ts). It has a start box, a far line, and a
 * sign that is read both from the start line and on the way back. The rules and the words are in controls/lap.ts.
 */
import { useFrame } from "@react-three/fiber";
import { useLayoutEffect, useRef, useState } from "react";
import { BoxGeometry, Matrix4, MeshLambertMaterial, type InstancedMesh } from "three";
import { cue } from "../controls/feedback";
import { noRaycast } from "../controls/Hands";
import { desk } from "../controls/input";
import { LANE, lapSign, lapStep, makeLap } from "../controls/lap";
import { Label } from "../tableui/Tables";
import { GUESTS, legsOf } from "./guests";

/** What each racing guest takes from the start line to the far one and back: the part of their round they are not resting. */
export const RIVALS: readonly number[] = GUESTS.filter((guest) => guest.id.startsWith("race-")).map((guest) =>
  legsOf(guest).legs.reduce((sum, leg) => sum + (leg.doing ? 0 : leg.to - leg.from), 0),
);

const { x, half, start, far, box } = LANE;
const PAINT = 0.1;
const TOP = 0.012;
/** Width and height of a sign. */
export const SIGN = [1.1, 0.3] as const;
/** Beside the lane, each facing the runner who comes toward it: one far enough ahead to be in view of who looks down the lane from the start box, and one behind the box. */
export const SIGNS = [
  { x: x - half - 0.6, z: start - 2.5, ry: 0 },
  { x: x - half - 0.6, z: start + box + 0.9, ry: Math.PI },
] as const;
const SIGN_Y = 1.3;

/** Every painted line and the two sign posts: where the middle is, and the size. */
const MARKS: readonly (readonly [x: number, y: number, z: number, w: number, h: number, d: number])[] = [
  [x, TOP / 2, start + PAINT / 2, half * 2, TOP, PAINT],
  [x, TOP / 2, start + box, half * 2, TOP, PAINT],
  [x, TOP / 2, far - PAINT / 2, half * 2, TOP, PAINT],
  ...[-half, half].map((side) => [x + side, TOP / 2, (start + box + far) / 2, PAINT / 2, TOP, start + box - far] as const),
  ...SIGNS.map((sign) => [sign.x, SIGN_Y / 2, sign.z - Math.cos(sign.ry) * 0.03, 0.05, SIGN_Y, 0.05] as const),
];
const BOX = new BoxGeometry(1, 1, 1);
const WHITE = new MeshLambertMaterial({ color: "#f4f1e8" });

const CUES = { ready: "grab", go: "tick", turn: "place", finish: "over" } as const;

export function Race() {
  const marks = useRef<InstancedMesh>(null);
  const lap = useRef(makeLap());
  const [lines, setLines] = useState(() => lapSign(lap.current, RIVALS));

  useLayoutEffect(() => {
    const at = new Matrix4();
    MARKS.forEach(([px, py, pz, w, h, d], i) => marks.current!.setMatrixAt(i, at.makeScale(w, h, d).setPosition(px, py, pz)));
    marks.current!.instanceMatrix.needsUpdate = true;
    marks.current!.computeBoundingSphere();
  }, []);

  useFrame(({ clock }) => {
    if (!desk.pose) return;
    const event = lapStep(lap.current, desk.pose.x, desk.pose.z, clock.elapsedTime);
    if (!event) return;
    setLines(lapSign(lap.current, RIVALS));
    if (event !== "off") cue(CUES[event]);
  });

  return (
    <>
      <instancedMesh ref={marks} args={[BOX, WHITE, MARKS.length]} raycast={noRaycast} />
      {SIGNS.map((sign) => (
        <Label key={sign.ry} lines={lines} box={[...SIGN]} position={[sign.x, SIGN_Y, sign.z]} rotation={[0, sign.ry, 0]} inert />
      ))}
    </>
  );
}
