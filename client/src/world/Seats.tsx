/**
 * Sitting down anywhere in the house: a pin over each free seat near a standing player (world/chairs.ts SIT_SPOTS), and a
 * Stand up sign in front of one who sits. Pressing a pin, by mouse, centre ring, ray or pinch, sets local.seated to the seat's
 * pose, and the rig does the rest (controls/Player.tsx), walking or jumping to stand up again included. Chairs at the card
 * tables have no pin: those are taken from the server, by the table's own markers (tableui/Tables.tsx).
 */
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useRef } from "react";
import { Color, LatheGeometry, Matrix4, MeshBasicMaterial, Raycaster, Vector2, type Group, type InstancedMesh, type Intersection } from "three";
import { cue } from "../controls/feedback";
import { desk } from "../controls/input";
import { carries, pressOf } from "../tableui/carry";
import { hoverGate, Label, Pressable, sourceOf } from "../tableui/Tables";
import { net } from "../net/store";
import { local, useLocal } from "../state/local";
import { freeSeats, givesWay, PIN_MAX, pointAt, sitSpotAt, sitters, type SitSpot } from "./chairs";
import { ground } from "./ground";
import { guestAt, GUESTS } from "./guests";

/** A map pin, its point down. */
const PIN = new LatheGeometry([[0, 0], [0.035, 0.08], [0.075, 0.16], [0.085, 0.21], [0.065, 0.265], [0, 0.29]].map(([r, y]) => new Vector2(r, y)), 14);
const PIN_MATERIAL = new MeshBasicMaterial();
const PLAIN = new Color("#ffd24a");
const LIT = new Color("#ffffff");
/** The pin's point is this far over the seat, and the pointed-at one grows this much. */
const PIN_UP = 0.4;
const GROW = 1.3;
/** Seconds between looks at who sits where. */
const LOOK_S = 0.2;
/** Pressed by a ray, a pinch or the mouse; a grip near one is for picking something up. */
const NO_GRIP = { pointerEventsType: { deny: "grab" } } as const;

/** The party's guests who sit, on their seats; they are there while the room has its walkers (world/Bots.tsx). */
const GUEST_SEATS: readonly string[] = GUESTS.flatMap((guest) => sitSpotAt(guestAt(guest, 0))?.id ?? []);
/** Stands for a guest among the members on a seat: it sorts before every member id, since a guest never gives way. */
const GUEST = "";

/** Who sits where right now, me left out. */
function taken(): Map<string, string[]> {
  const { poses, me, room } = net.getState();
  const seats = sitters(poses, me);
  if (room?.walkers?.length) for (const id of GUEST_SEATS) seats.set(id, [GUEST]);
  return seats;
}

const matrix = new Matrix4();
const centre = new Vector2(0, 0);
const ray = new Raycaster();
const hits: Intersection[] = [];

function sit(seat: SitSpot | undefined, source?: unknown): void {
  // One seat at a time: at a card table, or already on a chair, there is nothing to press.
  if (!seat || local.getState().seated) return;
  if (taken().has(seat.id)) return cue("refuse", source);
  cue("place", source);
  local.set({ seated: { x: seat.x, z: seat.z, ry: seat.ry } });
}

function Pins() {
  const mesh = useRef<InstancedMesh>(null);
  const word = useRef<Group>(null);
  // Which pin each pointer is on, the centre ring apart from the others; `moved` asks for the pins to be drawn again.
  const st = useRef({ pins: [] as SitSpot[], since: LOOK_S, on: new Map<number, string>(), ring: new Map<number, string>(), moved: false });

  // Colours before the first draw, so the material is built with them.
  useLayoutEffect(() => {
    for (let i = 0; i < PIN_MAX; i++) mesh.current!.setColorAt(i, PLAIN);
  }, []);

  useFrame(({ camera, gl }, delta) => {
    const pins = mesh.current;
    const s = st.current;
    if (!pins || !word.current) return;
    s.since += delta;
    const look = s.since >= LOOK_S;
    if (look) {
      s.since = 0;
      const me = desk.pose;
      s.pins = me && !local.getState().seated ? freeSeats(me, taken(), (seat) => ground.wallBetween(me.x, me.z, seat.x, seat.z)) : [];
    }
    // The centre ring points while the mouse is captured or a gamepad is used; the page's own pointer events do otherwise.
    const ring = !gl.xr.isPresenting && (desk.locked || desk.padActive);
    if (ring) {
      ray.setFromCamera(centre, camera);
      hits.length = 0;
      if (s.pins.length) pins.raycast(ray, hits);
      hits.sort((a, b) => a.distance - b.distance);
      if (pointAt(s.ring, 0, s.pins[hits[0]?.instanceId ?? -1]?.id ?? null)) s.moved = true;
    }
    if (look || s.moved) {
      s.moved = false;
      const on = [...(ring ? s.ring : s.on).values()];
      s.pins.forEach((seat, i) => {
        const lit = on.includes(seat.id);
        const size = lit ? GROW : 1;
        pins.setMatrixAt(i, matrix.makeScale(size, size, size).setPosition(seat.x, seat.height + PIN_UP, seat.z));
        pins.setColorAt(i, lit ? LIT : PLAIN);
      });
      pins.count = s.pins.length;
      pins.visible = pins.count > 0;
      pins.instanceMatrix.needsUpdate = true;
      if (pins.instanceColor) pins.instanceColor.needsUpdate = true;
      // Pointers and the view test against it, and three.js works it out only once.
      pins.computeBoundingSphere();
      // The word goes to the pin pointed at last.
      const named = s.pins.find((seat) => seat.id === on[on.length - 1]);
      word.current.visible = named !== undefined;
      if (named) word.current.position.set(named.x, named.height + PIN_UP + 0.47, named.z);
    }
    // The world turn: in VR the camera sits inside the rig, which is itself turned.
    if (word.current.visible) camera.getWorldQuaternion(word.current.quaternion);
  });

  /** The seat of the pin an event is on; the centre ring's press (controls/activate.ts) names it only in its hit. */
  const seatOf = (event: ThreeEvent<PointerEvent | MouseEvent>): SitSpot | undefined => st.current.pins[event.instanceId ?? event.intersections[0]?.instanceId ?? -1];

  return (
    <>
      <instancedMesh
        name="seat-pins"
        ref={mesh}
        args={[PIN, PIN_MATERIAL, PIN_MAX]}
        visible={false}
        {...NO_GRIP}
        onPointerMove={(event) => {
          // The mouse meets every pin along its ray, nearest first: the nearest is the one a click takes.
          event.stopPropagation();
          const press = pressOf(event);
          const seat = carries.blocked(press.pointerId, press.hand) ? undefined : seatOf(event);
          if (!pointAt(st.current.on, press.pointerId, seat?.id ?? null)) return;
          st.current.moved = true;
          if (seat && hoverGate(press.hand, performance.now())) cue("hover", press.source);
        }}
        onPointerOut={(event) => {
          if (pointAt(st.current.on, event.pointerId, null)) st.current.moved = true;
        }}
        onClick={(event) => {
          event.stopPropagation();
          sit(seatOf(event), sourceOf(event));
        }}
      />
      <group ref={word} visible={false}>
        <Label lines={["Sit"]} box={[0.3, 0.13]} inert />
      </group>
    </>
  );
}

/** In front of my own seat, a little under my eyes: how to get up, and a press that does it. */
function StandUp({ seat }: { seat: SitSpot }) {
  const stand = (): void => local.set({ seated: null });
  useEffect(() => {
    const timer = setInterval(() => {
      if (!givesWay(net.getState().me ?? GUEST, taken().get(seat.id))) return;
      cue("refuse");
      local.set({ seated: null });
    }, LOOK_S * 1000);
    return () => clearInterval(timer);
  }, [seat]);
  return (
    <Pressable
      name="stand-up"
      lines={["Stand up", "or just walk away"]}
      size={[0.36, 0.13]}
      position={[seat.x - Math.sin(seat.ry) * 0.9, seat.height + 0.6, seat.z - Math.cos(seat.ry) * 0.9]}
      rotation={[0, seat.ry, 0]}
      onPress={stand}
    />
  );
}

export function Seats() {
  const seat = useLocal((state) => state.seated && sitSpotAt(state.seated));
  return seat ? <StandUp seat={seat} /> : <Pins />;
}
