/**
 * The yard's bag toss: draws the guests' rally and lets anyone play at the far board (the flights, points and rounds are
 * bags.ts). Four bags in my own colour wait on a stand by the near board, and a sign by the lane keeps the score.
 *
 *   headset   squeeze or pull the trigger on the bags; the bag stays in that hand; swing and let go. One let go with the
 *             hand nearly still only drops, and goes back to the stand.
 *   mouse     click the bags, then hold the button for power (the bar beside the bag) and let go; it flies where the
 *             pointer is, or the centre ring while the mouse is captured. A finger does the same.
 *   a tap     (a short click or touch, F, Enter, gamepad A) throws just far enough for the board, from wherever I stand.
 *
 * Esc, gamepad B, VR B, sitting down or leaving the throwing spot puts a held bag back. While the mouse holds a bag, its
 * left button belongs to the bag: those presses are taken before the canvas or R3F sees them, so they neither capture the
 * mouse (controls/input.ts) nor press what lies behind. The right button, the keys and the captured look are left alone.
 *
 * net.toss sends a throw as its start and speed; every page works the same flight out. The two guests at the boards react.
 */
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackSide, BoxGeometry, Color, Euler, InstancedMesh, Matrix4, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Quaternion, Sphere, SphereGeometry, Vector3, type Group, type Mesh } from "three";
import { TOSS_BAGS, TOSS_FROM } from "../../../shared/protocol";
import { buzz, cue } from "../controls/feedback";
import { handSpace } from "../controls/Hands";
import { desk } from "../controls/input";
import { net, useStore, type Tossed } from "../net/store";
import { local } from "../state/local";
import { useMyLook } from "../state/look";
import { carries, pressOf, wasLetGo, type Press } from "../tableui/carry";
import { INERT, Label } from "../tableui/Tables";
import { plateColour } from "./Avatars";
import { BAG_HALF, bagAt, CHARGE_MS, inLane, landing, LINE_Z, lobbed, POINTS, RALLY_BAGS, rallyBag, restsAt, result, roundAt, STAND, swung, tapped, type Point, type Throw } from "./bags";
import { reactToToss } from "./guests";
import { Parts } from "./Parts";
import type { Part } from "./plan";

/** The middle of the lane; from further than FAR_M nothing here is drawn (the guests are not either). */
const LAWN = new Vector3(11.5, 1, -34);
const FAR_M = 34;
/** Bags drawn at once: the rally's, mine and eight other players'. */
const MOST_BAGS = RALLY_BAGS + TOSS_BAGS * 9;
const RALLY_COLOUR = "#b5654a";
/** Another player's score and bags stay up this long after their last throw. */
const PLAYING_MS = 90_000;
/** A press shorter than this is a tap. */
const TAP_MS = 200;
/** A dropped bag lies this long before it is back on the stand. */
const FALLEN_MS = 700;
/** The hand's speed is its average over this long, s. */
const TRAIL_S = 0.09;

const SIGN = { x: 9.7, y: 1.3, z: -35, ry: 0.27, w: 1.7, h: 0.74 };
const SIGN_TEXT = { width: 1080, fontPx: 44, padding: 24 };
const PLAYERS_SHOWN = 3;

const plank = (x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string, ry = 0): Part => ({ shape: "box", mat: "lit", x, y, z, sx, sy, sz, rx: 0, ry, rz: 0, color });
/** The stand, the line on the grass, and the sign's post and back. */
const PROPS: readonly Part[] = [
  plank(STAND.x, STAND.y - 0.02, STAND.z, 0.44, 0.04, 0.3, "#a27b54"),
  plank(STAND.x, (STAND.y - 0.04) / 2, STAND.z, 0.08, STAND.y - 0.04, 0.08, "#6f5239"),
  plank(STAND.x, 0.02, STAND.z, 0.32, 0.04, 0.24, "#6f5239"),
  plank(STAND.x + 0.15, 0.006, LINE_Z, 2.3, 0.012, 0.06, "#f1ece0"),
  plank(SIGN.x - 0.04 * Math.sin(SIGN.ry), SIGN.y, SIGN.z - 0.04 * Math.cos(SIGN.ry), SIGN.w + 0.08, SIGN.h + 0.08, 0.05, "#6f5239", SIGN.ry),
  plank(SIGN.x - 0.04 * Math.sin(SIGN.ry), (SIGN.y - SIGN.h / 2) / 2, SIGN.z - 0.04 * Math.cos(SIGN.ry), 0.08, SIGN.y - SIGN.h / 2, 0.05, "#6f5239", SIGN.ry),
];

/** A square bag, thin at its edges. */
function bagGeometry(): BoxGeometry {
  const half = 0.085;
  const geometry = new BoxGeometry(half * 2, BAG_HALF * 2, half * 2, 4, 1, 4);
  const at = geometry.getAttribute("position");
  for (let i = 0; i < at.count; i += 1) at.setY(i, at.getY(i) * (1 - 0.55 * (Math.max(Math.abs(at.getX(i)), Math.abs(at.getZ(i))) / half) ** 3));
  geometry.computeVertexNormals();
  return geometry;
}
const BAG = bagGeometry();
const CLOTH = new MeshLambertMaterial();
const UNIT = new BoxGeometry(1, 1, 1);
const PLANE = new PlaneGeometry(1, 1);
const DOME = new SphereGeometry(0.2, 8, 6);
/** Pressed but never drawn. */
const UNSEEN = new MeshBasicMaterial({ visible: false });
const UNSEEN_INSIDE = new MeshBasicMaterial({ visible: false, side: BackSide });
// Over everything, like the centre ring; "transparent" only to be drawn after the water and the window glass.
const METER_BACK = new MeshBasicMaterial({ color: "#10131c", depthTest: false, transparent: true });
const METER_FILL = new MeshBasicMaterial({ color: "#ffd76a", depthTest: false, transparent: true });
const METER = { w: 0.2, h: 0.022 };
/** Where a bag held without a headset is, from the eyes: low on the right. */
const IN_VIEW = new Vector3(0.24, -0.2, -0.55);

/** The best finished round since the page was opened. */
let best = 0;

interface Capture {
  setPointerCapture(id: number): void;
  releasePointerCapture(id: number): void;
  hasPointerCapture(id: number): boolean;
}
interface Held {
  bag: number;
  press: Press;
  /** What holds the pointer of a VR hand. */
  capture: Capture | null;
}

const eye = new Vector3();
const place = new Vector3();
const look = new Vector3();
const turn = new Quaternion();
const euler = new Euler();
const matrix = new Matrix4();
const ONE = new Vector3(1, 1, 1);
const paint = new Color();

const points = (n: number): string => `${n} point${n === 1 ? "" : "s"}`;

export function Toss() {
  const get = useThree((state) => state.get);
  const canvas = useThree((state) => state.gl.domElement);
  // The rally is the party guests' (Bots.tsx draws them only in a room with walkers).
  const party = useStore((state) => (state.room?.walkers?.length ?? 0) > 0);
  const members = useStore((state) => state.room?.members);
  const myColour = plateColour(useMyLook(), false);
  const others = useMemo(() => new Map((members ?? []).map((member) => [member.id, { name: member.name, colour: plateColour(member.look, false) }])), [members]);
  const [lines, setLines] = useState<string[]>(["Bag toss"]);

  const root = useRef<Group>(null);
  const view = useRef<Group>(null);
  const meter = useRef<Group>(null);
  const fill = useRef<Mesh>(null);
  const bags = useMemo(() => {
    const mesh = new InstancedMesh(BAG, CLOTH, MOST_BAGS);
    for (let i = 0; i < MOST_BAGS; i += 1) mesh.setColorAt(i, paint.set(RALLY_COLOUR));
    // The whole lane and a wild throw past it: worked out from the bags it would be right for one frame only.
    mesh.boundingSphere = new Sphere(LAWN, 16);
    mesh.count = 0;
    mesh.name = "toss-bags";
    return mesh;
  }, []);
  useEffect(() => () => void bags.dispose(), [bags]);

  const s = useRef({
    held: null as Held | null,
    /** Where the held bag is drawn: a throw starts there. */
    at: { x: 0, y: 0, z: 0 } as Point,
    /** performance.now() when the mouse button or finger that is building power went down. */
    since: null as number | null,
    pointer: -1,
    /** The click that ends a throw is still to come, and is nobody else's. */
    swallow: false,
    fallen: null as { bag: number; thrown: Throw; at: number } | null,
    /** The last places of the throwing hand inside the rig, oldest first. */
    trail: Array.from({ length: 8 }, () => ({ x: 0, y: 0, z: 0, t: -Infinity })),
    source: undefined as unknown,
    landed: new WeakSet<Tossed>(),
    said: null as { memberId: string; words: string } | null,
    colours: Array.from({ length: MOST_BAGS }, () => RALLY_COLOUR),
    rounds: { from: null as readonly Tossed[] | null, by: new Map<string, Tossed[]>() },
    cancels: desk.cancelCount,
    signAt: 0,
    sign: "",
  }).current;

  /** Everyone's throws this round, by player. */
  const rounds = (): Map<string, Tossed[]> => {
    const { tosses } = net.getState();
    if (s.rounds.from !== tosses) {
      const by = new Map<string, Tossed[]>();
      for (const toss of tosses) by.set(toss.memberId, [...(by.get(toss.memberId) ?? []), toss]);
      s.rounds = { from: tosses, by };
    }
    return s.rounds.by;
  };
  const mine = (): readonly Tossed[] => rounds().get(net.getState().me ?? "") ?? [];

  const take = (press: Press, capture: Capture | null): void => {
    const { next } = roundAt(mine(), Date.now());
    get().camera.getWorldPosition(eye);
    if (s.held || next === null || !inLane(eye.x, eye.z) || local.getState().seated || (press.xr && press.hand === "none")) return cue("refuse", press.source);
    if (press.xr) {
      // Told to the table's own list too: that hand shows as a fist, and its other pointer lights nothing up.
      if (!carries.begin({ pointerId: press.pointerId, thing: "toss-bag", hand: press.hand, how: press.how, from: "yard", carrying: true, over: null, rig: { press, capture } })) return;
      capture?.setPointerCapture(press.pointerId);
      for (const spot of s.trail) spot.t = -Infinity;
    }
    s.held = { bag: next, press, capture };
    s.at = { x: STAND.x, y: STAND.y, z: STAND.z };
    s.since = s.fallen = null;
    s.source = press.source;
    cue("grab", press.source);
  };

  /** The hand is empty again. */
  const emptied = (): void => {
    const { held } = s;
    s.held = s.since = null;
    if (!held?.press.xr) return;
    const { pointerId } = held.press;
    carries.end(pointerId);
    if (held.capture?.hasPointerCapture(pointerId)) held.capture.releasePointerCapture(pointerId);
  };
  const send = (thrown: Throw): void => {
    const { bag, press } = s.held!;
    emptied();
    net.toss(bag, thrown.from, thrown.v);
    buzz("grab", press.source);
  };

  /** The hand lets go: a throw, or with no swing in it a bag that falls and is not counted. */
  const release = (): void => {
    const { held, trail } = s;
    const space = held && held.press.hand !== "none" ? handSpace[held.press.hand] : null;
    const now = trail[trail.length - 1];
    const then = trail.find((spot) => now.t - spot.t <= TRAIL_S) ?? now;
    const dt = now.t - then.t;
    place.set(0, 0, 0);
    // Measured inside the rig, so walking, turning or a teleport is not taken for a swing.
    if (dt > 0 && space?.parent) place.set(now.x - then.x, now.y - then.y, now.z - then.z).divideScalar(dt).applyQuaternion(space.parent.getWorldQuaternion(turn));
    const hand = { x: place.x, y: place.y, z: place.z };
    // A hand below the grass or high overhead still throws from where a bag can be (TOSS_FROM).
    const from = { ...s.at, y: Math.min(TOSS_FROM.y1, Math.max(BAG_HALF, s.at.y)) };
    const thrown = swung(from, hand);
    if (thrown) return send(thrown);
    s.fallen = { bag: held!.bag, thrown: { from, v: hand }, at: Date.now() };
    emptied();
  };

  /** Throws from the desktop view, through a point of the screen (-1 to 1 both ways); a `power` of null is a tap. */
  const lob = (power: number | null, x = 0, y = 0): void => {
    if (!s.held) return;
    const { camera } = get();
    camera.getWorldPosition(eye);
    look.set(x, y, 0.5).unproject(camera).sub(eye).normalize();
    const from = { ...s.at };
    send(power === null ? tapped(from, eye, look) : lobbed(from, eye, look, power));
  };

  const latest = useRef({ lob, emptied });
  latest.current = { lob, emptied };
  useEffect(() => {
    const stop = new AbortController();
    // On the window and before anything else: see the notes at the top.
    const options = { signal: stop.signal, capture: true };
    const down = (event: MouseEvent, pointer: number): void => {
      if (!s.held || s.held.press.xr || event.target !== canvas || event.button !== 0) return;
      event.stopPropagation();
      if (s.since !== null) return;
      s.since = performance.now();
      s.pointer = pointer;
    };
    const up = (event: MouseEvent): void => {
      if (s.since === null) return;
      event.stopPropagation();
      s.swallow = true;
      const ms = performance.now() - s.since;
      const box = canvas.getBoundingClientRect();
      const at = desk.locked ? [0, 0] : [((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2];
      latest.current.lob(ms < TAP_MS ? null : ms / CHARGE_MS, at[0], at[1]);
    };
    addEventListener("pointerdown", (event) => ((s.swallow = false), down(event, event.pointerId)), options);
    addEventListener("pointerup", (event) => void (event.pointerId === s.pointer && up(event)), options);
    // While the right button is down too, a mouse has no pointer event for its left one: only these tell of it.
    addEventListener("mousedown", (event) => down(event, -1), options);
    addEventListener("mouseup", (event) => void (event.button === 0 && up(event)), options);
    addEventListener(
      "click",
      (event) => {
        if (s.swallow && event.target === canvas) event.stopPropagation();
        s.swallow = false;
      },
      options,
    );
    // A release made elsewhere never arrives: the power is let down, the bag stays in the hand.
    for (const lost of ["blur", "pointercancel"]) addEventListener(lost, () => void (s.since = null), options);
    return () => {
      stop.abort();
      latest.current.emptied();
    };
  }, [canvas, s]);

  useFrame(({ camera, clock, gl }) => {
    if (!root.current || !view.current || !meter.current || !fill.current) return;
    const now = Date.now();
    const { me } = net.getState();
    const { seated, comfort } = local.getState();
    camera.getWorldPosition(eye);

    // ---- the bag in my hand ----
    if (s.held) {
      const { press, capture } = s.held;
      const strayed = !inLane(eye.x, eye.z);
      const lost = press.xr !== gl.xr.isPresenting || (press.xr && !capture?.hasPointerCapture(press.pointerId));
      if (strayed || lost || seated || me === null || s.cancels !== desk.cancelCount) {
        emptied();
        if (!lost) cue("refuse", press.source);
      }
    }
    s.cancels = desk.cancelCount;
    const { held } = s;
    const onDesk = held !== null && !held.press.xr;
    const power = onDesk && s.since !== null ? Math.min(1, (performance.now() - s.since) / CHARGE_MS) : 0;
    view.current.visible = onDesk;
    meter.current.visible = power > 0;
    if (onDesk) {
      view.current.position.copy(eye);
      camera.getWorldQuaternion(view.current.quaternion);
      fill.current.scale.x = METER.w * Math.max(0.001, power);
      fill.current.position.x = (METER.w * (power - 1)) / 2;
      // Drawn back as the power builds.
      place.copy(IN_VIEW).setZ(IN_VIEW.z + 0.18 * power).applyQuaternion(view.current.quaternion).add(eye);
      turn.copy(view.current.quaternion);
    } else if (held) {
      const space = handSpace[held.press.hand as "left" | "right"];
      if (space?.visible && space.parent) {
        const spot = s.trail.shift()!;
        s.trail.push(Object.assign(spot, { x: space.matrix.elements[12], y: space.matrix.elements[13], z: space.matrix.elements[14], t: clock.elapsedTime }));
        space.updateWorldMatrix(true, false);
        space.getWorldQuaternion(turn);
        place.set(0, -0.03, -0.05).applyMatrix4(space.matrixWorld);
      } else place.set(s.at.x, s.at.y, s.at.z);
    }
    if (held) Object.assign(s.at, { x: place.x, y: place.y, z: place.z });

    root.current.visible = eye.distanceTo(LAWN) < FAR_M;
    if (!root.current.visible) return;

    // ---- every bag ----
    let count = 0;
    const draw = (colour: string): void => {
      if (count === MOST_BAGS) return;
      bags.setMatrixAt(count, matrix.compose(place, turn, ONE));
      if (s.colours[count] !== colour) {
        bags.setColorAt(count, paint.set((s.colours[count] = colour)));
        bags.instanceColor!.needsUpdate = true;
      }
      count += 1;
    };
    if (held) draw(myColour);
    const flat = (at: Point, colour: string, ry = 0, rx = 0): void => {
      place.set(at.x, at.y, at.z);
      turn.setFromEuler(euler.set(rx, ry, 0));
      draw(colour);
    };
    const flying = (thrown: Throw, at: number, colour: string): void => {
      const t = at > now + 1000 ? Infinity : Math.max(0, now - at) / 1000;
      const down = landing(thrown);
      // Spinning flat as it flies, and lying along the board's slope (world/plan.ts) once down on it.
      flat(bagAt(thrown, t), colour, comfort.reducedMotion ? 0 : Math.min(t, down.t) * 5, down.on === "board" && t > down.t ? -down.board!.dir * 0.2 : 0);
    };
    const my = mine();
    const round = roundAt(my, now);
    const back = round.next === 0;
    if (s.fallen && now - s.fallen.at > landing(s.fallen.thrown).t * 1000 + FALLEN_MS) s.fallen = null;
    for (let i = 0; i < TOSS_BAGS; i += 1) {
      const thrown = back ? undefined : my.find((toss) => toss.bag === i);
      if (thrown) flying(thrown, thrown.at, myColour);
      else if (s.fallen?.bag === i) flying(s.fallen.thrown, s.fallen.at, myColour);
      else if (held?.bag !== i) {
        // Two by two, the first to throw on top.
        const k = TOSS_BAGS - 1 - i;
        flat({ x: STAND.x + (k % 2 ? 0.1 : -0.1), y: STAND.y + BAG_HALF * (1 + 2 * Math.floor(k / 2)), z: STAND.z }, myColour);
      }
    }
    if (party) for (let i = 0; i < RALLY_BAGS; i += 1) flat(rallyBag(i, now), RALLY_COLOUR);
    for (const [memberId, throws] of rounds()) {
      for (const toss of throws) {
        const hole = landing(toss).on === "hole";
        const due = hole ? restsAt(toss) : toss.at + landing(toss).t * 1000;
        if (now >= due && !s.landed.has(toss)) {
          s.landed.add(toss);
          // Not one that landed while nobody here was looking (a hidden page, the far end of the house).
          if (now - due < 1000) {
            // By its points: the near board's hole is worth nothing.
            const { points: won, words, close } = result(toss);
            s.said = { memberId, words };
            if (won === POINTS.hole || close) reactToToss(won === POINTS.hole, now);
            if (memberId === me) cue(won === POINTS.hole ? "over" : won ? "place" : "refuse", s.source);
          }
        }
      }
      if (memberId === me || now - throws[throws.length - 1].at > PLAYING_MS || roundAt(throws, now).next === 0) continue;
      const colour = others.get(memberId)?.colour;
      if (colour) for (const toss of throws) flying(toss, toss.at, colour);
    }
    bags.count = count;
    bags.instanceMatrix.needsUpdate = true;

    // ---- the sign ----
    if (now - s.signAt < 250) return;
    s.signAt = now;
    if (round.over) best = Math.max(best, round.points);
    const said = s.said && (s.said.memberId === me ? s.said.words : `${others.get(s.said.memberId)?.name ?? "A guest"}: ${s.said.words}`);
    const playing = [...rounds()].filter(([memberId, throws]) => memberId !== me && others.has(memberId) && now - throws[throws.length - 1].at < PLAYING_MS);
    const words = [
      said ?? "Take a bag from the stand and throw",
      my.length ? `This round: ${points(round.points)}, ${round.over ? "all four thrown" : `bag ${my[my.length - 1].bag + 1} of ${TOSS_BAGS}`}` : "Hole 3, board 1, grass 0. Four bags a round",
      `Best round this visit: ${points(best)}`,
      ...Array.from({ length: PLAYERS_SHOWN }, (_, i) => (playing[i] ? `${others.get(playing[i][0])!.name}: ${points(roundAt(playing[i][1], now).points)}` : "")),
    ];
    if (words.join("\n") !== s.sign) {
      s.sign = words.join("\n");
      setLines(words);
    }
  });

  return (
    <group ref={root} name="toss">
      <Parts parts={PROPS} />
      <primitive object={bags} {...INERT} />
      <mesh
        name="toss-stand"
        geometry={UNIT}
        material={UNSEEN}
        position={[STAND.x, STAND.y + 0.07, STAND.z]}
        scale={[0.46, 0.2, 0.32]}
        onPointerDown={(event: ThreeEvent<PointerEvent>) => {
          event.stopPropagation();
          const press = pressOf(event);
          if (press.xr) take(press, event.currentTarget as unknown as Capture);
        }}
        onPointerUp={(event: ThreeEvent<PointerEvent>) => {
          if (!s.held?.press.xr || event.pointerId !== s.held.press.pointerId) return;
          event.stopPropagation();
          // A controller that switched off with its button down has not let go (tableui/carry.ts): the bag goes back.
          if (wasLetGo(event.nativeEvent)) release();
          else emptied();
        }}
        onPointerCancel={(event: ThreeEvent<PointerEvent>) => {
          if (s.held?.press.xr && event.pointerId === s.held.press.pointerId) emptied();
        }}
        // The mouse, a finger, and the centre ring (controls/activate.ts). A hand has already taken its bag on the press.
        onClick={(event: ThreeEvent<MouseEvent>) => {
          event.stopPropagation();
          const press = pressOf(event as unknown as ThreeEvent<PointerEvent>);
          if (!press.xr) take(press, null);
        }}
      />
      <group position={[SIGN.x, SIGN.y, SIGN.z]} rotation={[0, SIGN.ry, 0]} name="toss-sign">
        <Label lines={lines} box={[SIGN.w, SIGN.h]} options={SIGN_TEXT} inert />
      </group>
      <group ref={view} visible={false}>
        {/* Round the eyes while a bag is held, so F, Enter and gamepad A press this and throw. */}
        <mesh geometry={DOME} material={UNSEEN_INSIDE} userData={{ onActivate: () => lob(null) }} />
        <group ref={meter} position={[IN_VIEW.x, IN_VIEW.y + 0.11, IN_VIEW.z]} name="toss-meter">
          <mesh geometry={PLANE} material={METER_BACK} scale={[METER.w + 0.012, METER.h + 0.012, 1]} renderOrder={998} {...INERT} />
          <mesh ref={fill} geometry={PLANE} material={METER_FILL} scale={[METER.w, METER.h, 1]} renderOrder={999} {...INERT} />
        </group>
      </group>
    </group>
  );
}
