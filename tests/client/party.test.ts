import { Euler, Matrix4, Vector3, type SkinnedMesh } from "three";
import { describe, expect, it } from "vitest";
import { buildFigure } from "../../client/src/avatar/figure";
import { measure } from "../../client/src/avatar/measure";
import { animate, newRig, STILL, stepGait, stepLie, type Doing } from "../../client/src/avatar/motion";
import { STARTING_LOOKS, type Look } from "../../shared/avatar";
import { ground } from "../../client/src/world/ground";
import { isWalkable, pool, SEAT_HEIGHT, tableSpots } from "../../client/src/world/layout";
import { CYCLE_S, guestAt, GUESTS, legsOf, type Guest } from "../../client/src/world/guests";
import { SIT_SPOTS, sitSpotAt, type SitSpot } from "../../client/src/world/chairs";
import { FLAT } from "../../client/src/world/solids";
import { structure, type Part } from "../../client/src/world/plan";

const sits = (guest: Guest) => sitSpotAt(guestAt(guest, 0)) !== null;
const swims = (guest: Guest) => (guest.y ?? 0) < 0;
const afoot = GUESTS.filter((guest) => !sits(guest) && !swims(guest));

describe("the backyard party", () => {
  it("has more than twenty guests, no two dressed alike, some at every activity", () => {
    expect(GUESTS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(GUESTS.map((guest) => JSON.stringify(guest.look))).size).toBe(GUESTS.length);
    expect(new Set(GUESTS.map((guest) => guest.look.skin)).size).toBeGreaterThanOrEqual(20);
    const doing = new Set(GUESTS.flatMap((guest) => legsOf(guest).legs.map((leg) => leg.doing)));
    for (const each of ["grill", "eat", "chat", "dance", "dj"] as const) expect(doing).toContain(each);
    expect(GUESTS.filter(sits).length).toBeGreaterThanOrEqual(5);
    expect(GUESTS.filter(swims)).toHaveLength(2);
    expect(GUESTS.filter((guest) => (legsOf(guest).pace ?? 0) > 3)).toHaveLength(2);
    expect(GUESTS.filter((guest) => guest.throws !== undefined)).toHaveLength(2);
  });

  it("gives every stop on a route some time, and comes round again every cycle", () => {
    for (const guest of GUESTS) {
      const { legs, period } = legsOf(guest);
      for (const leg of legs) expect(leg.to - leg.from, guest.id).toBeGreaterThan(leg.doing ? 1.5 : 0);
      expect(legs[legs.length - 1].to, guest.id).toBeCloseTo(period, 6);
      const [a, b] = [guestAt(guest, 5000), guestAt(guest, 5000 + CYCLE_S * 1000)];
      expect(Math.hypot(a.x - b.x, a.z - b.z), guest.id).toBeLessThan(1e-6);
    }
  });

  it("walks everyone on open floor at a steady pace, facing the way they go, and never through each other", () => {
    const stuck: string[] = [];
    const last = new Map(GUESTS.map((guest) => [guest.id, guestAt(guest, 0)]));
    const STEP_MS = 50;
    for (let ms = 0; ms <= CYCLE_S * 1000; ms += STEP_MS) {
      const now = new Map(GUESTS.map((guest) => [guest.id, guestAt(guest, ms)]));
      for (const guest of afoot) {
        const [p, q] = [last.get(guest.id)!, now.get(guest.id)!];
        if (!isWalkable(q.x, q.z) || ground.blocked(q.x, q.z, FLAT) || ground.water(q.x, q.z) !== null || ground.wallBetween(p.x, p.z, q.x, q.z)) stuck.push(`${guest.id} at (${q.x.toFixed(2)}, ${q.z.toFixed(2)})`);
        const step = Math.hypot(q.x - p.x, q.z - p.z);
        const { pace } = legsOf(guest);
        expect(step, guest.id).toBeLessThanOrEqual((pace * STEP_MS) / 1000 + 1e-6);
        // Never backward or sideways, but for the turn at a corner or a stop.
        if (step > 0.01) expect(-(Math.sin(q.ry) * (q.x - p.x) + Math.cos(q.ry) * (q.z - p.z)) / step, `${guest.id} at ${ms}`).toBeGreaterThan(-0.2);
      }
      for (const guest of GUESTS.filter(swims)) {
        const q = now.get(guest.id)!;
        expect(q.x > pool.deep.x0 + 0.5 && q.x < pool.deep.x1 - 0.5 && q.z > pool.deep.z0 + 0.5 && q.z < pool.deep.z1 - 0.5, guest.id).toBe(true);
      }
      const all = [...now];
      all.forEach(([a, p], i) => {
        for (const [b, q] of all.slice(i + 1)) if (Math.hypot(p.x - q.x, p.z - q.z) < 0.6) stuck.push(`${a} meets ${b} at ${ms / 1000} s`);
      });
      for (const [id, pose] of now) last.set(id, pose);
    }
    expect([...new Set(stuck)]).toEqual([]);
  });

  it("moves the legs of everyone who is on the move, at any distance: nobody glides", () => {
    for (const guest of [...afoot, ...GUESTS.filter(swims)].filter((each) => each.route.length > 1)) {
      const m = measure(guest.look);
      const rig = newRig();
      let gait = { phase: 0, speed: 0 };
      let lie = 0;
      let last = guestAt(guest, 0);
      let [low, high, moved] = [Infinity, -Infinity, 0];
      for (let ms = 16; ms < (CYCLE_S * 1000) / (guest.laps ?? 1); ms += 16) {
        const now = guestAt(guest, ms);
        const step = Math.hypot(now.x - last.x, now.z - last.z);
        gait = stepGait(gait, step, 0.016, m);
        lie = stepLie(lie, { floating: swims(guest), act: null, gait }, 0.016);
        last = now;
        if (gait.speed < STILL) continue;
        moved += step;
        animate({ t: ms / 1000, m, seed: 7, gait, tuck: 0, floating: swims(guest), lie, seated: null, act: null, doing: now.doing, calm: false }, rig);
        [low, high] = [Math.min(low, rig.joints.thighL[0]), Math.max(high, rig.joints.thighL[0])];
      }
      expect(moved, guest.id).toBeGreaterThan(4);
      expect(high - low, guest.id).toBeGreaterThan(swims(guest) ? 0.4 : 0.55);
    }
  });

  it("keeps a dancer's lower foot near the floor while the other steps, and lays a swimmer along the water", () => {
    const { look } = GUESTS.find((guest) => guest.id === "dance-1")!;
    const m = measure(look);
    const figure = buildFigure(look, "far");
    const pose = (scene: Partial<Parameters<typeof animate>[0]>) => {
      const rig = animate({ t: 0, m, seed: 7, gait: { phase: 0, speed: 0 }, tuck: 0, floating: false, lie: 0, seated: null, act: null, calm: false, ...scene }, newRig());
      for (const [name, turn] of Object.entries(rig.joints)) figure.joints[name as keyof typeof rig.joints].rotation.set(...turn);
      figure.joints.pelvis.position.y = rig.pelvisY + rig.lift;
      figure.root.updateMatrixWorld(true);
      const y = (name: keyof typeof rig.joints) => figure.joints[name].matrixWorld.elements[13];
      return { y, z: (name: keyof typeof rig.joints) => figure.joints[name].matrixWorld.elements[14] };
    };
    let stepped = 0;
    for (let t = 0; t < 2.4; t += 0.05) {
      const { y } = pose({ t, doing: "dance" });
      const [l, r] = [y("footL"), y("footR")];
      expect(Math.min(l, r), `${t}`).toBeGreaterThan(m.ankle - 0.06);
      expect(Math.min(l, r), `${t}`).toBeLessThan(m.ankle + 0.06);
      stepped = Math.max(stepped, Math.abs(l - r));
    }
    expect(stepped).toBeGreaterThan(0.08);
    const swimmer = pose({ floating: true, lie: 1, gait: { phase: 1, speed: 1 } });
    expect(Math.abs(swimmer.y("head") - swimmer.y("footL"))).toBeLessThan(0.45);
    expect(swimmer.z("head")).toBeLessThan(swimmer.z("footL") - 0.9);
    figure.dispose();
  });
});

describe("seats", () => {
  it("puts every seat on a drawn piece of furniture, at the height of its top, each with a name of its own", () => {
    expect(new Set(SIT_SPOTS.map((spot) => spot.id)).size).toBe(SIT_SPOTS.length);
    const parts = structure();
    for (const spot of SIT_SPOTS) {
      const tops = parts
        .filter((part) => Math.abs(part.x - spot.x) <= part.sx / 2 + 0.05 && Math.abs(part.z - spot.z) <= Math.max(part.sz, part.sx) / 2 + 0.05)
        .map((part) => part.y + part.sy / 2);
      expect(tops.some((top) => Math.abs(top - spot.height) < 0.05), `${spot.id} ${tops.map((top) => top.toFixed(2)).join(" ")}`).toBe(true);
    }
  });

  /** How deep a point is inside a drawn part, m; 0 or less is outside it. */
  const inside = (part: Part, at: Vector3): number => {
    const q = at.clone().applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(part.rx, part.ry, part.rz)).setPosition(part.x, part.y, part.z).invert());
    const up = part.sy / 2 - Math.abs(q.y);
    if (part.shape === "box") return Math.min(part.sx / 2 - Math.abs(q.x), part.sz / 2 - Math.abs(q.z), up);
    if (part.shape === "cyl") return Math.min(part.sx / 2 - Math.hypot(q.x, q.z), up);
    return part.shape === "ball" ? ((1 - Math.hypot((q.x / part.sx) * 2, (q.y / part.sy) * 2, (q.z / part.sz) * 2)) * Math.min(part.sx, part.sy, part.sz)) / 2 : 0;
  };
  /** Every drawn point of these limbs of a sitter that is more than `give` inside the furniture. */
  function sunk(look: Look, seats: readonly Omit<SitSpot, "id">[], limbs: RegExp, give: number, doing?: Doing, times = [0]): string[] {
    const m = measure(look);
    const figure = buildFigure(look, "near");
    const mesh = figure.root.getObjectByProperty("isSkinnedMesh", true) as SkinnedMesh;
    const names = mesh.skeleton.bones.map((bone) => Object.entries(figure.joints).find(([, joint]) => joint === bone)?.[0] ?? "cloth");
    const [points, bones] = [mesh.geometry.getAttribute("position"), mesh.geometry.getAttribute("skinIndex")];
    const found = new Set<string>();
    for (const seat of seats) {
      const near = parts.filter((part) => part.sy > 0.021 && Math.hypot(part.x - seat.x, part.z - seat.z) < 2.5);
      for (const t of times) {
        const rig = animate({ t, m, seed: 7, gait: { phase: 0, speed: 0 }, tuck: 0, floating: false, lie: 0, seated: { holding: false, lean: 0, look: null, height: seat.height }, act: null, doing, calm: false }, newRig());
        for (const [name, turn] of Object.entries(rig.joints)) figure.joints[name as keyof typeof rig.joints].rotation.set(...turn);
        figure.joints.pelvis.position.y = rig.pelvisY + rig.lift;
        figure.setHem(rig.hem);
        figure.root.position.set(seat.x, 0, seat.z);
        figure.root.rotation.y = seat.ry;
        figure.root.updateMatrixWorld(true);
        mesh.skeleton.update();
        for (let i = 0; i < points.count; i++) {
          const limb = names[bones.getX(i)];
          if (!limbs.test(limb)) continue;
          const at = mesh.applyBoneTransform(i, new Vector3().fromBufferAttribute(points, i)).applyMatrix4(mesh.matrixWorld);
          if (near.some((part) => inside(part, at) > give)) found.add(`${look.build} ${look.height} ${look.bottom}: ${limb} in the seat at ${seat.x.toFixed(2)}, ${seat.z.toFixed(2)}`);
        }
      }
    }
    figure.dispose();
    return [...found];
  }
  const parts = structure();

  it("keeps the legs, arms and hands of every body out of every seat and table, the card tables' too", () => {
    const all = [...SIT_SPOTS, ...tableSpots.flatMap((table) => table.seats.map(({ x, z, ry }) => ({ x, z, ry, height: SEAT_HEIGHT })))];
    const bodies = [...STARTING_LOOKS, { ...STARTING_LOOKS[0], height: "shortest" as const }, { ...STARTING_LOOKS[1], height: "shortest" as const }, { ...STARTING_LOOKS[0], height: "tallest" as const }];
    for (const look of bodies) {
      expect(sunk(look, all, /shin|foot|Arm|hand/, 0.02)).toEqual([]);
      // A cushion gives a little under the thighs, and under the loose hem of shorts.
      expect(sunk(look, all, /thigh/, 0.04)).toEqual([]);
    }
  }, 60_000);

  it("keeps the seated guests' arms and legs out of their seats and the table while they eat and talk", () => {
    const times = Array.from({ length: 24 }, (_, i) => i / 2);
    for (const guest of GUESTS.filter(sits)) {
      const pose = guestAt(guest, 0);
      expect(sunk(guest.look, [sitSpotAt(pose)!], /thigh|shin|foot|Arm|hand/, 0.02, pose.doing, times), guest.id).toEqual([]);
    }
  }, 60_000);

  it("tells a sitter by where their body is: only with their feet on the floor, in the middle of a seat nobody can walk into", () => {
    for (const spot of SIT_SPOTS) {
      expect(sitSpotAt({ x: spot.x, y: 0, z: spot.z })?.id).toBe(spot.id);
      expect(ground.blocked(spot.x, spot.z, FLAT), spot.id).toBe(true);
      expect(sitSpotAt({ x: spot.x, y: spot.height, z: spot.z })).toBeNull();
      expect(sitSpotAt({ x: spot.x + 0.2, y: 0, z: spot.z })).toBeNull();
    }
  });
});
