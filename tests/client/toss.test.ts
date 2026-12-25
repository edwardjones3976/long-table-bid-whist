import { act, createRoot, events, extend, type ReconcilerRoot } from "@react-three/fiber";
import { createElement } from "react";
import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildFigure } from "../../client/src/avatar/figure";
import { measure } from "../../client/src/avatar/measure";
import { ACT_MS, animate, newRig, RELEASE_MS } from "../../client/src/avatar/motion";
import {
  BAG_HALF,
  bagAt,
  BOARDS,
  handAt,
  inLane,
  landing,
  LINE_Z,
  lobbed,
  RALLY_BAGS,
  rallyAct,
  rallyBag,
  result,
  roundAt,
  STAND,
  swung,
  tapped,
  THROWERS,
  throwTo,
  type RoundThrow,
  type Throw,
} from "../../client/src/world/bags";
import { CYCLE_S, guestAt, GUESTS, reactToToss } from "../../client/src/world/guests";
import { activateAt } from "../../client/src/controls/activate";
import { handSpace } from "../../client/src/controls/Hands";
import { desk } from "../../client/src/controls/input";
import { net } from "../../client/src/net/store";
import { carries } from "../../client/src/tableui/carry";
import { Toss } from "../../client/src/world/Toss";
import { STARTING_LOOKS } from "../../shared/avatar";
import { MAX_TOSS_SPEED, TOSS_BAGS, type RoomSnapshot } from "../../shared/protocol";

/** The room server's side of the socket under the real net store. */
const server = vi.hoisted(() => {
  const handlers = new Map<string, (payload: unknown) => void>();
  const sent: { event: string; payload: any }[] = [];
  const emitWithAck = async (event: string, payload: unknown) => (sent.push({ event, payload }), { ok: true });
  const socket = { connected: true, on: (event: string, handler: (payload: unknown) => void) => handlers.set(event, handler), timeout: () => ({ emitWithAck }) };
  return { handlers, sent, socket };
});
vi.mock("socket.io-client", () => ({ io: () => server.socket }));

const [NEAR, FAR] = BOARDS;
/** Where a player stands to throw, and their eyes there. */
const EYE = { x: 10.9, y: 1.6, z: -30.6 };
const HAND = { x: 11.1, y: 0.95, z: -31 };
const gap = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const toHole = (seconds = 1.05): Throw => throwTo(HAND, { x: FAR.hole.x, y: 0.2, z: FAR.hole.z + 0.1 }, seconds);

describe("the guests' rally", () => {
  it("swings each bag in the thrower's drawn hand, and lets it go there", () => {
    for (const side of [0, 1] as const) {
      const { look } = GUESTS.find((guest) => guest.throws === side)!;
      const { x, z, ry } = guestAt(GUESTS.find((guest) => guest.throws === side)!, 0);
      const m = measure(look);
      const figure = buildFigure(look, "far");
      figure.root.position.set(x, 0, z);
      figure.root.rotation.y = ry;
      for (let ms = 0; ms <= RELEASE_MS; ms += 50) {
        const rig = animate({ t: 5, m, seed: 7, gait: { phase: 0, speed: 0 }, tuck: 0, floating: false, lie: 0, seated: null, act: { kind: "toss", ms }, calm: false }, newRig());
        for (const [name, turn] of Object.entries(rig.joints)) figure.joints[name as keyof typeof rig.joints].rotation.set(...turn);
        figure.joints.pelvis.position.y = rig.pelvisY + rig.lift;
        figure.root.updateMatrixWorld(true);
        const [hx, hy, hz] = figure.joints.handR.matrixWorld.elements.slice(12, 15);
        expect(gap(handAt(side, ms), { x: hx, y: hy, z: hz }), `${side} at ${ms}`).toBeLessThan(0.12);
      }
      figure.dispose();
    }
  });

  it("moves every bag without a jump, out of the hand of whoever is tossing, and onto the ground, a board or through its hole", () => {
    const STEP = 10;
    let thrown = 0;
    for (let i = 0; i < RALLY_BAGS; i += 1) {
      let last = rallyBag(i, 0);
      for (let ms = STEP; ms < CYCLE_S * 1000; ms += STEP) {
        const at = rallyBag(i, ms);
        expect(gap(at, last), `bag ${i} at ${ms}`).toBeLessThan(0.16);
        expect(at.y).toBeGreaterThan(0);
        last = at;
      }
    }
    for (let ms = 0; ms < CYCLE_S * 1000; ms += STEP) {
      for (const side of [0, 1] as const) {
        const act = rallyAct(side, ms);
        if (act?.kind !== "toss" || act.ms < RELEASE_MS || act.ms >= RELEASE_MS + STEP) continue;
        thrown += 1;
        const hand = handAt(side, RELEASE_MS);
        expect(Math.min(...Array.from({ length: RALLY_BAGS }, (_, i) => gap(rallyBag(i, ms), hand)))).toBeLessThan(0.16);
      }
    }
    expect(thrown).toBeGreaterThan(12);
  });
});

describe("a player's throw", () => {
  it("scores three in the hole, one on the board and nothing on the grass, and says which way a miss went", () => {
    expect(result(toHole())).toMatchObject({ points: 3, words: "In the hole! +3" });
    const down = landing(toHole());
    expect(bagAt(toHole(), down.t + 1).y).toBeLessThan(0.05);
    expect(result(throwTo(HAND, { x: FAR.x + 0.3, y: 0.15, z: FAR.z + 0.3 }, 1.05))).toMatchObject({ points: 1 });
    expect(result(throwTo(HAND, { x: 12, y: BAG_HALF, z: -36 }, 1))).toMatchObject({ points: 0, words: "Short of the board. +0", close: false });
    expect(result(throwTo(HAND, { x: 12, y: BAG_HALF, z: -41 }, 1)).words).toMatch(/^Past/);
    expect(result(throwTo(HAND, { x: 13.5, y: BAG_HALF, z: -39 }, 1)).words).toMatch(/^Wide/);
    // The near board is the guests': dropping one in its hole beside me is worth nothing.
    expect(result(throwTo(HAND, { x: NEAR.hole.x, y: 0.2, z: NEAR.hole.z }, 0.6)).points).toBe(0);
  });

  it("reaches the board from an ordinary underarm swing, and only drops from a still hand", () => {
    const swing = (speed: number, up: number, aside = 0) => {
      const ry = Math.atan2(FAR.hole.x - HAND.x, FAR.hole.z - HAND.z) + aside;
      return swung(HAND, { x: Math.sin(ry) * Math.cos(up) * speed, y: Math.sin(up) * speed, z: Math.cos(ry) * Math.cos(up) * speed });
    };
    expect(swing(0.8, 0.5)).toBeNull();
    expect(swung(HAND, { x: 0, y: 0, z: 0 })).toBeNull();
    // Relaxed or brisk, and a little off line, it still scores.
    for (const speed of [3.5, 4, 4.5, 5]) for (const up of [0.5, 0.65, 0.8]) expect(result(swing(speed, up)!).points, `${speed} at ${up}`).toBeGreaterThan(0);
    for (const speed of [4, 4.5]) for (const aside of [-0.087, 0.087]) for (const up of [0.5, 0.65, 0.8]) expect(result(swing(speed, up, aside)!).points, `${speed} at ${up}, ${aside} aside`).toBeGreaterThan(0);
    // It is still a throw to be made: too soft is short, too hard is long, off to the side is wide.
    expect(result(swing(2.5, 0.7)!).words).toMatch(/^Short/);
    expect(result(swing(6.5, 0.7)!).words).toMatch(/^Past/);
    expect(result(swing(4.5, 0.7, 0.3)!).points).toBe(0);
    const { v } = swing(40, 0.7)!;
    expect(Math.hypot(v.x, v.y, v.z)).toBeLessThan(MAX_TOSS_SPEED);
  });

  it("flies where a desktop player looks, further with more power", () => {
    const from = { x: 11.14, y: 1.4, z: -31.15 };
    const d = { x: FAR.x - EYE.x, y: 0.3 - EYE.y, z: FAR.z - EYE.z };
    const size = Math.hypot(d.x, d.y, d.z);
    const look = { x: d.x / size, y: d.y / size, z: d.z / size };
    const powers = Array.from({ length: 101 }, (_, i) => i / 100);
    const reach = powers.map((power) => HAND.z - landing(lobbed(from, EYE, look, power)).at.z);
    for (let i = 1; i < reach.length; i += 1) expect(reach[i]).toBeGreaterThan(reach[i - 1]);
    // There is a power for the hole, wide enough to hit and not to miss by accident.
    const sinks = powers.filter((power) => result(lobbed(from, EYE, look, power)).points === 3).length;
    expect(sinks).toBeGreaterThanOrEqual(2);
    expect(sinks).toBeLessThanOrEqual(10);
    // Turned away, it goes away.
    expect(landing(lobbed(from, EYE, { x: -look.x, y: 0, z: -look.z }, 0.5)).at.z).toBeGreaterThan(EYE.z);
  });

  it("lands a tap on the board from anywhere in the lane, looking down at it or level, and wide when facing aside", () => {
    const camera = new THREE.PerspectiveCamera();
    const tap = (x: number, z: number, at: readonly [x: number, y: number, z: number]) => {
      camera.position.set(x, 1.6, z);
      camera.lookAt(...at);
      // Where Toss.tsx holds the bag in view.
      return tapped(new THREE.Vector3(0.24, -0.2, -0.55).applyQuaternion(camera.quaternion).add(camera.position), camera.position, camera.getWorldDirection(new THREE.Vector3()));
    };
    let spots = 0;
    for (let x = 7; x <= 13.5; x += 0.25) {
      for (let z = LINE_Z; z <= -27.5; z += 0.25) {
        if (!inLane(x, z)) continue;
        spots += 1;
        for (const y of [0.3, 1.6]) {
          const thrown = tap(x, z, [FAR.x, y, FAR.z]);
          expect(result(thrown), `${x}, ${z}, looking at ${y}`).toMatchObject({ points: 1, words: "On the board. +1" });
          expect(Math.hypot(thrown.v.x, thrown.v.y, thrown.v.z)).toBeLessThan(MAX_TOSS_SPEED);
        }
      }
    }
    expect(spots).toBeGreaterThan(200);
    expect(result(tap(EYE.x, EYE.z, [FAR.x + 1.5, 0.3, FAR.z])).points).toBe(0);
  });

  it("is made near the stand and behind the line, where no guest and none of their bags ever come", () => {
    expect(inLane(EYE.x, EYE.z)).toBe(true);
    expect(inLane(STAND.x, LINE_Z - 0.1)).toBe(false);
    expect(inLane(STAND.x - 3.1, STAND.z)).toBe(false);
    for (let ms = 0; ms < CYCLE_S * 1000; ms += 50) {
      for (const guest of GUESTS) {
        const { x, z } = guestAt(guest, ms);
        for (const spot of [EYE, STAND]) if (Math.hypot(x - spot.x, z - spot.z) < 0.9) throw new Error(`${guest.id} at ${ms}`);
      }
      for (let i = 0; i < RALLY_BAGS; i += 1) if (Math.hypot(rallyBag(i, ms).x - STAND.x, rallyBag(i, ms).z - STAND.z) < 0.4) throw new Error(`bag ${i} at ${ms}`);
    }
  });

  it("counts rounds of four: each bag's points once it lies still, then the bags come back for the next", () => {
    const thrown = (bag: number, at: number): RoundThrow => ({ ...toHole(), bag, at });
    expect(roundAt([], 0)).toEqual({ points: 0, next: 0, over: false });
    expect(roundAt([thrown(0, 1000)], 1500)).toEqual({ points: 0, next: 1, over: false });
    expect(roundAt([thrown(0, 1000)], 3000)).toEqual({ points: 3, next: 1, over: false });
    const four = Array.from({ length: TOSS_BAGS }, (_, bag) => thrown(bag, 1000 + bag * 2000));
    expect(roundAt(four, 7100)).toMatchObject({ points: 9, next: null, over: false });
    expect(roundAt(four, 9000)).toEqual({ points: 12, next: null, over: true });
    expect(roundAt(four, 12000)).toEqual({ points: 12, next: 0, over: true });
    // The device's clock was set back meanwhile: the bags are not kept waiting for it.
    expect(roundAt(four, -600_000)).toEqual({ points: 12, next: 0, over: true });
    // One thrown after that still flies and lands in its own time.
    expect(roundAt([...four.slice(0, 3), thrown(3, -600_000)], -599_500)).toEqual({ points: 9, next: null, over: false });
  });

  it("has the two guests react to one in the hole and to a close miss, but never leave out their own throw", () => {
    const guests = ([0, 1] as const).map((side) => GUESTS.find((guest) => guest.throws === side)!);
    // A moment when neither is throwing, and stays so for as long as a cheer lasts.
    let quiet = CYCLE_S * 1000;
    const busy = (ms: number) => ([0, 1] as const).some((side) => rallyAct(side, ms) !== null);
    while (busy(quiet) || busy(quiet + 300)) quiet += 50;
    const where = guests.map((guest) => guestAt(guest, quiet));
    reactToToss(true, quiet);
    expect(guests.map((guest) => guestAt(guest, quiet + 200).act?.kind)).toEqual(["boston", "clap"]);
    expect(guests.map((guest) => guestAt(guest, quiet)).map(({ x, z, ry }) => [x, z, ry])).toEqual(where.map(({ x, z, ry }) => [x, z, ry]));
    reactToToss(false, quiet);
    expect(guests.map((guest) => guestAt(guest, quiet + 200).act?.kind)).toEqual(["gasp", "gasp"]);
    expect(guestAt(guests[0], quiet + ACT_MS.gasp + CYCLE_S * 1000).act?.kind).not.toBe("gasp");
    let toss = quiet;
    while (rallyAct(0, toss)?.kind !== "toss") toss += 50;
    reactToToss(true, toss);
    expect(guestAt(guests[0], toss).act?.kind).toBe("toss");
  });
});

it("puts the throwers where the rally says they stand", () => {
  for (const side of [0, 1] as const) expect(guestAt(GUESTS.find((guest) => guest.throws === side)!, 0)).toMatchObject({ x: THROWERS[side].x, z: THROWERS[side].z });
});

describe("playing it", () => {
  let root: ReconcilerRoot<HTMLCanvasElement>;
  let canvas: HTMLCanvasElement;
  let camera: THREE.PerspectiveCamera;
  let step: (ms: number) => Promise<void>;
  const xr = { enabled: false, isPresenting: false, addEventListener() {}, removeEventListener() {}, setAnimationLoop() {} };
  /** What reached the canvas itself: the mouse capture (controls/input.ts) listens there. */
  let reached: string[];
  let state: () => any;
  /** Every line of text drawn, for the sign. */
  let written: string[];
  // A new member id each time: the store ignores what a room it has left still says (net/store.ts).
  let me = "";
  let visit = 0;

  /** A mouse event in the middle of the canvas. */
  const mouse = (type: string, button = 0) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 400, clientY: 300, button });
    for (const [name, value] of Object.entries({ pointerId: 1, pointerType: "mouse", offsetX: 400, offsetY: 300 })) Object.defineProperty(event, name, { value });
    return act(async () => void canvas.dispatchEvent(event));
  };
  const lookAt = (x: number, y: number, z: number) => {
    camera.lookAt(x, y, z);
    camera.updateMatrixWorld();
  };
  const click = async () => {
    for (const type of ["pointerdown", "pointerup", "click"]) await mouse(type);
  };
  const holdFor = async (ms: number) => {
    await mouse("pointerdown");
    await step(ms);
    await mouse("pointerup");
    await mouse("click");
  };
  const bagsSent = () => server.sent.filter(({ event }) => event === "toss").map(({ payload }) => payload);

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date", "performance"], now: 1_700_000_000_000 });
    server.sent.length = 0;
    written = [];
    const pen = new Proxy({}, { get: (_, name) => (name === "measureText" ? () => ({ width: 10 }) : name === "fillText" ? (text: string) => written.push(text) : () => {}), set: () => true });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(pen as never);
    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    extend(THREE as never);
    canvas = document.createElement("canvas");
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600, x: 0, y: 0, toJSON() {} });
    document.body.append(canvas);
    reached = [];
    for (const type of ["pointerdown", "pointerup", "click"]) canvas.addEventListener(type, () => void reached.push(type));
    camera = new THREE.PerspectiveCamera(70, 800 / 600, 0.05, 200);
    camera.position.set(EYE.x, EYE.y, EYE.z);
    const gl = { domElement: canvas, xr, shadowMap: {}, render: (scene: THREE.Scene) => scene.updateMatrixWorld(), setPixelRatio() {}, setSize() {}, dispose() {}, forceContextLoss() {}, renderLists: { dispose() {} } };
    net.open();
    me = `me-${(visit += 1)}`;
    const member = (id: string, name: string) => ({ id, name, connected: true, tableId: null, look: STARTING_LOOKS[0] });
    server.handlers.get("room")!({ code: "ROOM", you: me, members: [member(me, "Ana"), member("bo", "Bo")], tables: [], walkers: [{ id: "w", name: "W", look: STARTING_LOOKS[1], loop: 0, since: 0 }] } as unknown as RoomSnapshot);
    root = createRoot(canvas);
    await root.configure({ gl: gl as never, camera, events, frameloop: "never", size: { width: 800, height: 600, top: 0, left: 0 } });
    await act(async () => void (state = (root.render(createElement(Toss)) as any).getState));
    state().events.connect(canvas);
    let t = 0;
    step = async (ms) => {
      for (let left = ms; left > 0; left -= 16) {
        vi.advanceTimersByTime(Math.min(16, left));
        await act(async () => state().advance((t += 0.016), true));
      }
    };
    await step(300);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    canvas.remove();
    xr.isPresenting = false;
    handSpace.right = null;
    vi.restoreAllMocks();
    vi.useRealTimers();
    await net.leaveRoom();
  });

  it("with the mouse: a click takes a bag, a hold throws it for points, and only the taking press reaches the canvas", async () => {
    lookAt(STAND.x, STAND.y + 0.08, STAND.z);
    await click();
    await step(50);
    expect(state().scene.getObjectByName("toss-meter").parent.visible).toBe(true);
    reached.length = 0;
    lookAt(FAR.x, 0.3, FAR.z);
    await mouse("pointerdown");
    await step(1260);
    expect(state().scene.getObjectByName("toss-meter").visible).toBe(true);
    await mouse("pointerup");
    await mouse("click");
    expect(reached).toEqual([]);
    expect(bagsSent()).toHaveLength(1);
    expect(bagsSent()[0].bag).toBe(0);
    expect(result(bagsSent()[0]).points).toBeGreaterThan(0);
    expect(net.getState().tosses).toMatchObject([{ memberId: me, bag: 0 }]);
    // Empty-handed, the canvas has its clicks back.
    await click();
    expect(reached).toEqual(["pointerdown", "pointerup", "click"]);
    // Three taps finish the round: each on the board, and the fifth bag has to wait for the four to come back.
    for (let i = 0; i < 3; i += 1) {
      lookAt(STAND.x, STAND.y + 0.08, STAND.z);
      await click();
      lookAt(FAR.x, 0.3, FAR.z);
      await holdFor(60);
    }
    expect(bagsSent().map(({ bag }) => bag)).toEqual([0, 1, 2, 3]);
    expect(new Set(bagsSent().map(({ round }) => round)).size).toBe(1);
    lookAt(STAND.x, STAND.y + 0.08, STAND.z);
    await click();
    await step(20);
    expect(state().scene.getObjectByName("toss-meter").parent.visible).toBe(false);
    await step(2000);
    expect(roundAt(net.getState().tosses, Date.now())).toMatchObject({ over: true });
    expect(roundAt(net.getState().tosses.slice(1), Date.now()).points).toBe(3);
    await step(3000);
    await click();
    await step(20);
    expect(state().scene.getObjectByName("toss-meter").parent.visible).toBe(true);
    // Esc puts it back unthrown.
    desk.cancelCount += 1;
    await step(20);
    expect(state().scene.getObjectByName("toss-meter").parent.visible).toBe(false);
    expect(bagsSent()).toHaveLength(4);
  });

  it("throws when the left button is let go, whatever the right one is doing", async () => {
    const take = async () => {
      lookAt(STAND.x, STAND.y + 0.08, STAND.z);
      await click();
      lookAt(FAR.x, 0.3, FAR.z);
      await step(20);
    };
    // A browser sends one pointerdown for the first button to go down and one pointerup for the last to come up.
    await take();
    for (const type of ["pointerdown", "mousedown"]) await mouse(type);
    await step(1000);
    await mouse("mousedown", 2);
    await step(260);
    await mouse("mouseup");
    await mouse("click");
    expect(bagsSent()).toHaveLength(1);
    expect(result(bagsSent()[0]).points).toBeGreaterThan(0);
    await step(3000);
    for (const type of ["mouseup", "pointerup"]) await mouse(type, 2);
    expect(bagsSent()).toHaveLength(1);
    // The right one first.
    await take();
    reached.length = 0;
    for (const type of ["pointerdown", "mousedown"]) await mouse(type, 2);
    await mouse("mousedown");
    await step(1260);
    // Letting go of the right one is not the throw.
    await mouse("mouseup", 2);
    expect(bagsSent()).toHaveLength(1);
    for (const type of ["pointerup", "mouseup", "click"]) await mouse(type);
    expect(bagsSent()).toHaveLength(2);
    expect(bagsSent()[1].v).toEqual(bagsSent()[0].v);
    expect(reached).not.toContain("click");
  });

  it("takes nothing from out of reach, and puts a bag back when its holder walks off or over the line", async () => {
    const held = () => state().scene.getObjectByName("toss-meter").parent.visible;
    camera.position.set(STAND.x, 1.6, STAND.z + 3.3);
    lookAt(STAND.x, STAND.y + 0.08, STAND.z);
    await click();
    await step(20);
    expect(held()).toBe(false);
    camera.position.set(EYE.x, EYE.y, EYE.z);
    lookAt(STAND.x, STAND.y + 0.08, STAND.z);
    await click();
    await step(20);
    expect(held()).toBe(true);
    camera.position.z = LINE_Z - 0.2;
    await step(20);
    expect(held()).toBe(false);
    expect(bagsSent()).toEqual([]);
    // The centre ring's press (F, Enter, gamepad A) takes one and, with it in the hand, throws it.
    camera.position.z = EYE.z;
    lookAt(STAND.x, STAND.y + 0.08, STAND.z);
    const centre = new THREE.Vector2(0, 0);
    activateAt(state().scene, camera, centre);
    await step(20);
    expect(held()).toBe(true);
    lookAt(FAR.x, 0.3, FAR.z);
    await step(20);
    activateAt(state().scene, camera, centre);
    expect(bagsSent()).toHaveLength(1);
    expect(result(bagsSent()[0]).points).toBe(1);
    await step(3000);
    expect(written).toEqual(expect.arrayContaining(["On the board. +1", "This round: 1 point, bag 1 of 4"]));
  });

  it("in a headset: the bag stays in the gripping hand, flies at the speed of its swing, and one just dropped is not counted", async () => {
    xr.isPresenting = true;
    const rig = new THREE.Group();
    // Turned right round, so a swing toward the rig's own -z is only toward the board if the rig's turn is counted.
    rig.position.set(EYE.x, 0, EYE.z);
    rig.rotation.y = Math.PI;
    const hand = (handSpace.right = new THREE.Object3D());
    hand.matrixAutoUpdate = false;
    rig.add(hand);
    const at = (x: number, y: number, z: number) => {
      hand.matrix.makeTranslation(x, y, z);
      rig.updateMatrixWorld(true);
    };
    let captured = false;
    const event = {
      pointerId: 7,
      pointerType: "grab",
      pointerState: { inputSource: { handedness: "right" } },
      nativeEvent: {},
      stopPropagation() {},
      currentTarget: { setPointerCapture: () => void (captured = true), releasePointerCapture: () => void (captured = false), hasPointerCapture: () => captured },
    };
    const stand = () => state().scene.getObjectByName("toss-stand").__r3f.handlers;
    at(-0.2, 0.9, 0.2);
    stand().onPointerDown(event);
    await step(200);
    expect(carries.inHand("right")?.thing).toBe("toss-bag");
    captured = false;
    stand().onPointerUp(event);
    expect(carries.inHand("right")).toBeUndefined();
    expect(bagsSent()).toEqual([]);

    stand().onPointerDown(event);
    // 4.5 m/s, 40 degrees up, for ten frames.
    for (let i = 0; i < 10; i += 1) {
      const s = i * 0.016 * 4.5;
      at(-0.2 - 0.13 * s * Math.cos(0.7), 0.8 + s * Math.sin(0.7), 0.2 + s * Math.cos(0.7));
      await step(16);
    }
    captured = false;
    stand().onPointerUp(event);
    const [thrown] = bagsSent();
    expect(thrown.bag).toBe(0);
    expect(thrown.v.z).toBeLessThan(-4);
    expect(landing(thrown).board).toBe(FAR);

    // A capture that is gone without a release (a controller switched off) puts the bag back.
    stand().onPointerDown(event);
    await step(20);
    captured = false;
    await step(20);
    expect(carries.inHand("right")).toBeUndefined();
    expect(bagsSent()).toHaveLength(1);
  });

  it("draws another player's throw and keeps their round, one more bag set than mine and the rally's", async () => {
    const bags = state().scene.getObjectByName("toss-bags") as THREE.InstancedMesh;
    expect(bags.count).toBe(TOSS_BAGS + RALLY_BAGS);
    const { from, v } = toHole();
    for (const bag of [0, 1]) server.handlers.get("toss")!({ memberId: "bo", round: 1, bag, from, v });
    await step(2000);
    expect(bags.count).toBe(TOSS_BAGS + RALLY_BAGS + 2);
    expect(written).toEqual(expect.arrayContaining(["Bo: In the hole! +3", "Bo: 6 points"]));
    const near = GUESTS.find((guest) => guest.throws === 0)!;
    const kinds = new Set(Array.from({ length: 20 }, (_, i) => guestAt(near, Date.now() - 1000 + i * 50).act?.kind));
    expect(kinds.has("boston") || kinds.has("toss")).toBe(true);
    // Their next round starts clean, also when its first bag was missed.
    server.handlers.get("toss")!({ memberId: "bo", round: 2, bag: 1, from, v });
    expect(net.getState().tosses).toMatchObject([{ round: 2, bag: 1 }]);
    server.handlers.get("toss")!({ memberId: "bo", round: 3, bag: 0, from, v });
    expect(net.getState().tosses).toMatchObject([{ round: 3, bag: 0 }]);
  });
});
