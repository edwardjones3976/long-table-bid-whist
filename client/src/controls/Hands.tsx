/**
 * What the player sees of their own hands in VR. The library's controller and
 * hand models are downloads, so they are off (state/xr.ts); these are shapes
 * made in code (handShape.ts) in the same tracked spaces, in the player's own skin
 * tone (state/look.ts). Render inside <XROrigin>.
 *
 *   <Hands/>             a hand for each controller, its fingers along that controller's ray, open when free and a
 *                        fist while it has hold of something on the table (tableui/carry.ts); and for each tracked
 *                        hand one that moves joint for joint as the real one does. A holding hand is seen through,
 *                        so it never hides the card it holds. A shirt cuff covers where each arm ends.
 *   closedHands          whether each tracked hand is a fist this frame (fist.ts), for moving about without controllers
 *   <ControllerHints/>   the few prompts that matter right now, floating over the left hand (words: hints.ts)
 *   aimSpace.left/right  each controller's pointing ray, or a tracked hand's wrist, as an Object3D (looks down its -z),
 *                        for the teleport arc
 *   handSpace.left/right where each hand is: a controller's grip or a tracked hand's wrist, for the pose the room is
 *                        sent (avatar/pose.ts). Each is a child of the XR origin; trust it only while it is visible
 *                        (tracked) and still has a parent (a hand that went away leaves its last one behind).
 */
import { useFrame } from "@react-three/fiber";
import { useXRInputSourceState, useXRSpace, XRSpace } from "@react-three/xr";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Bone, LatheGeometry, Matrix4, MeshLambertMaterial, Skeleton, SkinnedMesh, Vector2, type Object3D } from "three";
import { hexOf } from "../../../shared/avatar";
import { useLocal } from "../state/local";
import { useMyLook } from "../state/look";
import { carries } from "../tableui/carry";
import { makeTextTexture, textAspect } from "../ui/text";
import { sitSpotAt } from "../world/chairs";
import { isFist } from "./fist";
import { handGeometry, handSkin } from "./handShape";
import { hintLines } from "./hints";

export const aimSpace: { left: Object3D | null; right: Object3D | null } = { left: null, right: null };
export const handSpace: { left: Object3D | null; right: Object3D | null } = { left: null, right: null };
const holdSpace = (hand: "left" | "right") => (space: Object3D | null) => void (space && (handSpace[hand] = space));

export const closedHands = { left: false, right: false };

export const noRaycast = (): void => {};

/** A little wider than the arm it covers, closed behind; it lies along z from 0. */
const cuffGeometry = new LatheGeometry([[0.8, 0], [1.03, 0], [1.08, 0.006], [1.04, 0.05], [0.9, 0.056], [0, 0.056]].map(([r, z]) => new Vector2(r, z)), 28).rotateX(Math.PI / 2).scale(0.034, 0.0225, 1);
/** From the wrist joint to where the cuff begins. */
const CUFF_BACK = 0.022;
/** A grip space lies along the handle, 45 degrees above where the controller points; this turns the fingers onto its ray. */
const ALONG_RAY = -Math.PI / 4;

/** My skin tone; seen through while that hand holds something. The key makes a new material: three.js does not turn a solid one see-through. */
function Skin({ holding }: { holding: boolean }) {
  const color = hexOf("skin", useMyLook().skin);
  return holding ? <meshLambertMaterial key="holding" color={color} transparent opacity={0.4} depthWrite={false} vertexColors /> : <meshLambertMaterial key="free" color={color} vertexColors />;
}

function Cuff(at: { position: [number, number, number]; rotation?: [number, number, number] }) {
  const color = hexOf("topColor", useMyLook().topColor);
  return (
    <mesh geometry={cuffGeometry} raycast={noRaycast} {...at}>
      <meshLambertMaterial color={color} />
    </mesh>
  );
}

/** Whether that hand has hold of something on the table right now. */
function useHolding(hand: "left" | "right"): boolean {
  return useSyncExternalStore(carries.subscribe, () => carries.inHand(hand) !== undefined);
}

function Controller({ hand }: { hand: "left" | "right" }) {
  const state = useXRInputSourceState("controller", hand);
  const holding = useHolding(hand);
  if (!state) return null;
  const { targetRaySpace, gripSpace } = state.inputSource;
  return (
    <>
      <XRSpace
        space={targetRaySpace}
        ref={(space: Object3D | null) => {
          aimSpace[hand] = space;
        }}
      />
      {gripSpace && (
        <XRSpace space={gripSpace} ref={holdSpace(hand)}>
          {/* Open or a fist: a holding hand is told from a free one by shape, not colour. */}
          <mesh name={`hand-${hand}`} geometry={handGeometry(holding ? "closed" : "open")} rotation={[ALONG_RAY, 0, 0]} scale={[hand === "left" ? -1 : 1, 1, 1]} raycast={noRaycast}>
            <Skin holding={holding} />
            {/* The arm of handShape.ts, laid as a controller holds it. */}
            <Cuff position={[0.008, 0, 0.052 + CUFF_BACK]} rotation={[0, 0, Math.PI / 2]} />
          </mesh>
        </XRSpace>
      )}
    </>
  );
}

/** The library places its tracked spaces at this priority: before the rig moves (Player.tsx) and before anything is drawn. */
const TRACK_PRIORITY = -100;

function makeTracked(hand: "left" | "right") {
  const { geometry, joints } = handSkin(hand);
  const bones = joints.map(() => Object.assign(new Bone(), { matrixAutoUpdate: false }));
  const mesh = new SkinnedMesh(geometry, new MeshLambertMaterial());
  mesh.name = `hand-${hand}`;
  mesh.add(...bones);
  mesh.bind(new Skeleton(bones, joints.map((joint) => joint.clone().invert())), new Matrix4());
  // Its bounds are those of the pose it was made in.
  mesh.frustumCulled = false;
  mesh.raycast = noRaycast;
  mesh.visible = false;
  return { mesh, bones, poses: new Float32Array(16 * joints.length) };
}

function TrackedHand({ hand }: { hand: "left" | "right" }) {
  const joints = useXRInputSourceState("hand", hand)?.inputSource.hand;
  return joints ? <JointedHand hand={hand} joints={joints} /> : null;
}

function JointedHand({ hand, joints }: { hand: "left" | "right"; joints: XRHand }) {
  const holding = useHolding(hand);
  const space = useXRSpace();
  const wrist = joints.get("wrist");
  const { mesh, bones, poses } = useMemo(() => makeTracked(hand), [hand]);
  useEffect(
    () => () => {
      closedHands[hand] = false;
      mesh.skeleton.dispose();
    },
    [hand, mesh],
  );
  useFrame((_state, _delta, frame?: XRFrame) => {
    // All 25 at once, and none of them while the headset has lost sight of the hand.
    mesh.visible = space !== undefined && frame?.fillPoses?.(joints.values(), space, poses) === true;
    closedHands[hand] = mesh.visible && isFist(poses, closedHands[hand]);
    if (mesh.visible) bones.forEach((bone, i) => bone.matrix.fromArray(poses, i * 16));
  }, TRACK_PRIORITY);
  return (
    <>
      <primitive object={mesh}>
        <Skin holding={holding} />
      </primitive>
      {wrist && (
        <XRSpace
          space={wrist}
          ref={(at: Object3D | null) => {
            holdSpace(hand)(at);
            aimSpace[hand] = at;
          }}
        >
          <Cuff position={[0, -0.004, CUFF_BACK]} />
        </XRSpace>
      )}
    </>
  );
}

export function Hands() {
  return (
    <>
      <Controller hand="left" />
      <Controller hand="right" />
      <TrackedHand hand="left" />
      <TrackedHand hand="right" />
    </>
  );
}

export function ControllerHints() {
  const controller = useXRInputSourceState("controller", "left");
  const tracked = useXRInputSourceState("hand", "left");
  const locomotion = useLocal((state) => state.comfort.locomotion);
  const dominant = useLocal((state) => state.comfort.dominantHand);
  const jump = useLocal((state) => state.comfort.jump);
  const uiScale = useLocal((state) => state.comfort.uiScale);
  const seated = useLocal((state) => state.seated !== null);
  const chair = useLocal((state) => state.seated !== null && sitSpotAt(state.seated) !== null);
  // Out of the way while this hand carries: the panel must never cover the card it is placing.
  const holding = useHolding("left");

  // Hands have no sticks or buttons: a pinch and a fist do it all.
  const hasController = controller !== undefined;

  const [texture, lines] = useMemo(() => {
    const words = hintLines({ controller: hasController, seated, chair, dominant, locomotion, jump });
    return [makeTextTexture(words, { fontPx: 44, align: "left" }), words.length] as const;
  }, [locomotion, dominant, seated, chair, jump, hasController]);

  const space = controller
    ? (controller.inputSource.gripSpace ?? controller.inputSource.targetRaySpace)
    : tracked?.inputSource.hand.get("wrist");
  if (!space || holding) return null;
  // Every line the same easy size, however many there are.
  const height = (0.018 * lines + 0.012) * uiScale;
  return (
    <XRSpace space={space}>
      {/* Above the hand, leaning back so it faces the eyes when the hand is held up. */}
      <mesh position={[0, 0.07 + height / 2, -0.03]} rotation={[-0.7, 0, 0]} scale={[textAspect(texture) * height, height, 1]} raycast={noRaycast}>
        <planeGeometry />
        <meshBasicMaterial map={texture} />
      </mesh>
    </XRSpace>
  );
}
