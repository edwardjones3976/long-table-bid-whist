/**
 * The end of a game, for everyone at its table: a fanfare and a buzz in both hands the moment it ends, who won in
 * large words over the table for as long as the result stands, and confetti over the winners' own places and the table. Nobody who
 * sits down at a finished game gets the fanfare, and "Reduce motion" leaves the confetti out: the words, the gold
 * plates (AtTable.tsx) and the sound still tell it. Drawn in my seat's frame, like the rest of the table.
 */
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Color, DoubleSide, Object3D, type InstancedMesh } from "three";
import type { Seat } from "../../../shared/protocol";
import { buzz, cue } from "../controls/feedback";
import { useLocal } from "../state/local";
import { xrStore } from "../state/xr";
import { TABLE_HEIGHT } from "../world/layout";
import { toward, type Frame } from "./direct";
import { wrap } from "./helpers";
import { INERT, Label } from "./Tables";

/** Gold words on the table's dark plates; a winner's plate is the other way round. */
export const GOLD = "#ffd24a";
const COLOURS = [GOLD, "#ffffff", "#8fd0ff", "#ff9a6b", "#7be0a3"];
const BITS = 240;
/** Seconds from the end of the game until the last piece has landed. */
const PARTY_S = 7.5;
const FALL_FROM = 2.5;
const dummy = new Object3D();

function Confetti({ spots }: { spots: [x: number, z: number][] }) {
  const mesh = useRef<InstancedMesh>(null);
  const begun = useRef<number | null>(null);
  const bits = useMemo(
    () =>
      Array.from({ length: BITS }, (_, i) => {
        const [x, z] = spots[i % spots.length];
        const [angle, out] = [Math.random() * 2 * Math.PI, 0.5 * Math.sqrt(Math.random())];
        return { x: x + Math.cos(angle) * out, z: z + Math.sin(angle) * out, wait: 2 * Math.random(), speed: 0.6 + 0.4 * Math.random(), turn: angle };
      }),
    [],
  );
  useLayoutEffect(() => bits.forEach((_, i) => mesh.current!.setColorAt(i, new Color(COLOURS[i % COLOURS.length]))), [bits]);
  useFrame(({ clock }) => {
    if (!mesh.current) return;
    const t = clock.elapsedTime - (begun.current ??= clock.elapsedTime);
    bits.forEach((bit, i) => {
      const y = FALL_FROM - (t - bit.wait) * bit.speed;
      dummy.position.set(bit.x + 0.05 * Math.sin(2 * t + bit.turn), y, bit.z);
      dummy.rotation.set(3 * t + bit.turn, bit.turn, 2 * t);
      dummy.scale.setScalar(t > bit.wait && y > 0 ? 0.04 : 0);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={mesh} name="confetti" args={[undefined, undefined, BITS]} frustumCulled={false} {...INERT}>
      <planeGeometry />
      <meshBasicMaterial side={DoubleSide} />
    </instancedMesh>
  );
}

export function GameOver({ phase, headline, winners, frame, uiScale }: { phase: string | null; headline: string | null; winners: readonly Seat[]; frame: Frame; uiScale: number }) {
  const still = useLocal((state) => state.comfort.reducedMotion);
  const [party, setParty] = useState(false);
  const before = useRef(phase);
  useEffect(() => {
    const ended = phase === "game-over" && before.current !== null && before.current !== phase;
    before.current = phase;
    if (!ended) return;
    cue("over");
    for (const { inputSource } of xrStore.getState().inputSourceStates) buzz("over", inputSource);
    setParty(true);
    const done = setTimeout(() => setParty(false), PARTY_S * 1000);
    return () => {
      clearTimeout(done);
      setParty(false);
    };
  }, [phase]);
  if (!headline) return null;
  // Larger text does not make it taller: it would cover the face opposite.
  const size = Math.min(1, uiScale);
  return (
    <>
      {/* Between the last trick and the plate opposite below, and the face opposite above, where a seated player already looks, in a headset or on a screen. */}
      <Label lines={["GAME OVER", ...wrap(headline, 34)]} box={[0.95 * size, 0.17 * size]} options={{ color: GOLD, fontPx: 96 }} position={[0, TABLE_HEIGHT + 0.26 + 0.085 * size, -frame.reach]} inert />
      {party && !still && winners.length > 0 && <Confetti spots={[...winners.map((seat) => toward(frame, seat, 0.8)), [0, -frame.reach]]} />}
    </>
  );
}
