/**
 * What the player sees of their own hands in VR. The library's controller and
 * hand models are downloads, so they are off (state/xr.ts); these are shapes
 * made in code (handShape.ts) in the same tracked spaces, in the player's own skin
 * tone (state/look.ts). Render inside <XROrigin>.
 *
 *   <Hands/>             a hand for each controller, its fingers along that controller's ray; two beads for each
 *                        tracked hand. Each hand changes shape while it has hold of something on the table
 *                        (tableui/carry.ts), so the two hands show their own state: open when free, a fist when
 *                        holding; a tracked hand's fingertip bead swells. A holding hand is also seen through, so
 *                        it never hides the card it holds.
 *   <ControllerHints/>   the few prompts that matter right now, floating over the left hand (words: hints.ts)
 *   aimSpace.left/right  each controller's pointing ray as an Object3D (looks down its -z), for the teleport arc
 *   handSpace.left/right where each hand is: a controller's grip or a tracked hand's wrist, for the pose the room is
 *                        sent (avatar/pose.ts). Each is a child of the XR origin; trust it only while it is visible
 *                        (tracked) and still has a parent (a hand that went away leaves its last one behind).
 */
import { useXRInputSourceState, XRSpace } from "@react-three/xr";
import { useMemo, useSyncExternalStore } from "react";
import { SphereGeometry, type Object3D } from "three";
import { hexOf } from "../../../shared/avatar";
import { useLocal } from "../state/local";
import { useMyLook } from "../state/look";
import { carries } from "../tableui/carry";
import { makeTextTexture, textAspect } from "../ui/text";
import { sitSpotAt } from "../world/chairs";
import { handGeometry } from "./handShape";
import { hintLines } from "./hints";

export const aimSpace: { left: Object3D | null; right: Object3D | null } = { left: null, right: null };
export const handSpace: { left: Object3D | null; right: Object3D | null } = { left: null, right: null };
const holdSpace = (hand: "left" | "right") => (space: Object3D | null) => void (space && (handSpace[hand] = space));

export const noRaycast = (): void => {};

const beadGeometry = new SphereGeometry(0.012, 10, 8);
/** A grip space lies along the handle, 45 degrees above where the controller points; this turns the fingers onto its ray. */
const ALONG_RAY = -Math.PI / 4;

/** My skin tone; seen through while that hand holds something. The key makes a new material: three.js does not turn a solid one see-through. */
function Skin({ holding }: { holding: boolean }) {
  const color = hexOf("skin", useMyLook().skin);
  return holding ? <meshLambertMaterial key="holding" color={color} transparent opacity={0.4} depthWrite={false} /> : <meshLambertMaterial key="free" color={color} />;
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
          </mesh>
        </XRSpace>
      )}
    </>
  );
}

function TrackedHand({ hand }: { hand: "left" | "right" }) {
  const joints = useXRInputSourceState("hand", hand)?.inputSource.hand;
  const holding = useHolding(hand);
  const wrist = joints?.get("wrist");
  const tip = joints?.get("index-finger-tip");
  return (
    <>
      {wrist && (
        <XRSpace space={wrist} ref={holdSpace(hand)}>
          <mesh geometry={beadGeometry} scale={2} raycast={noRaycast}>
            <Skin holding={false} />
          </mesh>
        </XRSpace>
      )}
      {tip && (
        <XRSpace space={tip}>
          <mesh geometry={beadGeometry} scale={holding ? 2.2 : 1} raycast={noRaycast}>
            <Skin holding={holding} />
          </mesh>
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

  // Hands have no sticks or buttons: only what a pinch can do is listed.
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
