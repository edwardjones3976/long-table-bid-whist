import { Group, Vector3, type SkinnedMesh } from "three";
import { describe, expect, it } from "vitest";
import { buildFigure } from "../../client/src/avatar/figure";
import { measure } from "../../client/src/avatar/measure";
import { animate, newRig, seedOf } from "../../client/src/avatar/motion";
import { applyRig } from "../../client/src/avatar/pose";
import { SIT_SPOTS, sitSpotAt } from "../../client/src/world/chairs";
import { cooking, FIRES, KEPT, PIECES, turnAt, type Cooked } from "../../client/src/world/Grill";
import { guestAt, GUESTS, type Guest } from "../../client/src/world/guests";
import { obstacles } from "../../client/src/world/layout";
import { footprint, GRATE, grateTop, structure, type Part } from "../../client/src/world/plan";
import { solidOf } from "../../client/src/world/solids";

const look = (fire = FIRES[0], i = 0, s = 0, still = false): Cooked => cooking(fire, i, s, still, { heat: 0, turn: 0, lift: 0, size: 1, since: 0 });
const COOKS = ["cook-near", "cook-far"].map((id) => GUESTS.find((guest) => guest.id === id)!);
/** A round in 2026, and the one after: one of each kind. */
const rounds = (fire: (typeof FIRES)[number]) => [0, 1].map((n) => Math.floor(1.78e9 / fire.period) + n);

/** A guest's own figure, posed as world/Avatars.tsx poses them. */
function poser(guest: Guest) {
  const figure = buildFigure(guest.look, "near");
  const root = new Group().add(figure.root);
  const rig = newRig();
  const pose = (s: number, calm = false) => {
    const at = guestAt(guest, s * 1000);
    const spot = sitSpotAt(at);
    const seated = spot && { holding: false, lean: 0, look: null, height: spot.height };
    applyRig(figure, animate({ t: s, m: measure(guest.look), seed: seedOf(`guest-${guest.id}`), gait: { phase: 0, speed: 0 }, tuck: 0, floating: false, lie: 0, seated, act: null, doing: at.doing, calm }, rig));
    root.position.set(at.x, 0, at.z);
    root.rotation.y = at.ry;
    root.updateMatrixWorld(true);
    return at;
  };
  return { figure, root, pose };
}
/** Points down the middle of a cook's spatula blade, heel to tip: makeSpatula in world/Party.tsx. */
const blade = ({ figure }: ReturnType<typeof poser>) => [-0.355, -0.42, -0.485].map((y) => figure.joints.handR.localToWorld(new Vector3(0, y, 0)));
/** The parts of the scene a point is inside, by the box round each. */
const inside = (parts: readonly Part[], { x, y, z }: Vector3) =>
  parts.filter((p) => {
    const f = footprint(p);
    return x > f.x0 && x < f.x1 && z > f.z0 && z < f.z1 && y > low(p) && y < top(p);
  });
const low = (p: Part) => p.y - (Math.abs(Math.sin(p.rz)) > 0.7 ? p.sx : p.sy) / 2;
const top = (p: Part) => 2 * p.y - low(p);

describe("the grills", () => {
  it("turns each piece on a flick of the spatula, while the cook stands at the grill", () => {
    FIRES.forEach((fire, f) => {
      for (const round of rounds(fire)) {
        PIECES.forEach((_, i) => {
          const at = turnAt(fire, round, i);
          const beat = at / 2.6 + fire.own;
          expect(Math.abs(beat - Math.round(beat))).toBeLessThan(1e-5);
          for (const s of [at, at + 0.65]) {
            const cook = guestAt(COOKS[f], s * 1000);
            expect(cook.doing, `${COOKS[f].id} piece ${i}`).toBe("grill");
            expect(Math.hypot(cook.x - fire.x, cook.z - fire.z)).toBeLessThan(1.1);
          }
        });
      }
    });
  });

  it("browns a piece from raw to done, turned over once on the way, and never jumps", () => {
    for (const fire of FIRES) {
      const start = rounds(fire).find((round) => (round + fire.behind) % 2 === 0)!;
      PIECES.forEach((_, i) => {
        const [from, to] = [turnAt(fire, start, i) + 0.65, turnAt(fire, start + 2, i)];
        let last = look(fire, i, from);
        expect(last.heat).toBeLessThan(0.05);
        let hops = 0;
        for (let s = from; s < to; s += 0.02) {
          const now = look(fire, i, s);
          expect(now.heat).toBeGreaterThanOrEqual(last.heat - 1e-9);
          expect(now.turn).toBeGreaterThanOrEqual(last.turn - 1e-9);
          expect(Math.abs(now.lift - last.lift)).toBeLessThan(0.03);
          expect(now.size).toBeCloseTo(1, 1);
          if (now.lift > 0 && last.lift === 0) hops += 1;
          last = now;
        }
        expect(hops).toBe(1);
        expect(last.turn).toBeCloseTo(Math.PI);
        expect(last.heat).toBeGreaterThan(0.95);
      });
    }
  });

  it("keeps every piece on the grate with Reduce motion", () => {
    for (let s = 1.78e9; s < 1.78e9 + 72; s += 0.1) for (const fire of FIRES) PIECES.forEach((_, i) => expect(look(fire, i, s, true)).toMatchObject({ lift: 0, size: 1 }));
  });

  it("lays every piece over the bars, inside the fire box", () => {
    for (const { x, z, bits } of [...PIECES, ...KEPT]) {
      for (const { at } of bits) {
        const e = at.elements;
        const reach = (row: number) => Math.hypot(e[row], e[row + 4], e[row + 8]) / 2;
        expect(Math.abs(x + e[12]) + reach(0)).toBeLessThan(GRATE.w / 2);
        expect(Math.abs(z + e[14]) + reach(2)).toBeLessThan(GRATE.d / 2);
      }
    }
    for (const id of ["grill", "grill-far"]) {
      const bars = structure().filter((p) => p.tag === id && p.shape === "box" && p.sy === 0.012);
      expect(bars.length).toBeGreaterThan(4);
      for (const bar of bars) expect(bar.y + bar.sy / 2).toBeCloseTo(grateTop(obstacles.find((o) => o.id === id)!));
    }
  });

  it("has each cook rest the spatula on the bars, and turn only what it comes near", () => {
    FIRES.forEach((fire, f) => {
      const cook = poser(COOKS[f]);
      for (const round of rounds(fire)) {
        PIECES.forEach(({ x, z }, i) => {
          const at = turnAt(fire, round, i);
          let nearest = Infinity;
          for (let s = at; s < at + 0.65; s += 0.05) {
            cook.pose(s);
            for (const p of blade(cook)) nearest = Math.min(nearest, Math.hypot(p.x - fire.x - x, p.z - fire.z - z));
          }
          expect(nearest, `${COOKS[f].id} piece ${i}`).toBeLessThan(0.25);
          for (const s of [at + 0.7, at + 1.6, at + 2.5]) {
            // Not once they turn to leave.
            if (guestAt(COOKS[f], s * 1000 + 400).doing !== "grill") continue;
            cook.pose(s);
            const [, , tip] = blade(cook);
            expect(tip.y, COOKS[f].id).toBeGreaterThanOrEqual(fire.y);
            expect(tip.y, COOKS[f].id).toBeLessThan(fire.y + 0.02);
          }
        });
      }
    });
  });

  it("keeps the near cook's spatula out of the prep table and what is on it", () => {
    const cook = poser(COOKS[0]);
    const near = structure().filter((p) => Math.abs(p.x + 17.4) < 0.9 && Math.abs(p.z + 23.5) < 0.5 && p.sx < 3);
    let there = 0;
    for (const calm of [false, true]) {
      for (let s = 1.78e9; s < 1.78e9 + 360; s += 0.1) {
        if (guestAt(COOKS[0], s * 1000).x < -17.41 || !guestAt(COOKS[0], s * 1000).doing) continue;
        cook.pose(s, calm);
        there += 1;
        for (const p of blade(cook)) expect(inside(near, p).map((part) => `${part.shape} ${part.color}`)).toEqual([]);
      }
    }
    expect(there).toBeGreaterThan(300);
  });
});

describe("the party's tables", () => {
  const tables = [
    { name: "picnic", x0: -13.7, x1: -11.3, z0: -24.9, z1: -24.1, top: 0.76 },
    { name: "prep", x0: -18.2, x1: -16.6, z0: -23.85, z1: -23.15, top: 0.75 },
  ];

  it("rests every dish on the table or on what is under it, and leaves no step to climb", () => {
    for (const table of tables) {
      const over = structure().filter((p) => p.x > table.x0 && p.x < table.x1 && p.z > table.z0 && p.z < table.z1 && low(p) > table.top - 0.045 && top(p) > table.top + 0.001);
      expect(over.length, table.name).toBeGreaterThan(20);
      for (const p of over) {
        const name = `${table.name}: ${p.shape} ${p.color} at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`;
        const f = footprint(p);
        expect(f.x0 >= table.x0 && f.x1 <= table.x1 && f.z0 >= table.z0 && f.z1 <= table.z1, name).toBe(true);
        // Something it touches starts lower: the table itself, or the plate, bun or bowl it is on.
        const held = Math.abs(low(p) - table.top) < 0.001 || over.some((q) => q !== p && low(q) < low(p) - 0.001 && top(q) >= low(p) - 0.001 && Math.hypot(q.x - p.x, q.z - p.z) < Math.max(q.sx, q.sz, q.sy) / 2 + 0.02);
        expect(held, name).toBe(true);
        // The steel tray and the board were there before the food, and are no higher than the food on them.
        if (Math.max(f.x1 - f.x0, f.z1 - f.z0) < 0.35) expect(solidOf(p)?.stand, name).toBe(false);
      }
    }
  });

  it("lays a plate in front of every picnic seat", () => {
    const plates = structure().filter((p) => p.shape === "cyl" && p.sy === 0.012 && p.y < 0.8 && p.z < -24);
    for (const spot of SIT_SPOTS.filter((each) => each.id.startsWith("picnic-"))) {
      expect(plates.some((p) => Math.abs(p.x - spot.x) < 0.05 && Math.abs(p.z - spot.z) < 0.65), spot.id).toBe(true);
    }
  });

  it("keeps the dishes out of the sitters' hands", () => {
    const [picnic] = tables;
    const dishes = structure().filter((p) => p.x > picnic.x0 && p.x < picnic.x1 && p.z > picnic.z0 && p.z < picnic.z1 && low(p) > picnic.top - 0.001);
    for (const guest of GUESTS.filter((each) => each.id.startsWith("picnic-"))) {
      const sitter = poser(guest);
      const body = sitter.figure.root.getObjectByName("body") as SkinnedMesh;
      const { position, skinIndex } = body.geometry.attributes;
      const hands = Array.from({ length: position.count }, (_, i) => i).filter((i) => body.skeleton.bones[skinIndex.getX(i)].name.startsWith("hand"));
      expect(hands.length).toBeGreaterThan(20);
      for (let s = 1.78e9; s < 1.78e9 + 20; s += 0.2) {
        sitter.pose(s);
        for (const i of hands) {
          const at = sitter.root.localToWorld(body.applyBoneTransform(i, new Vector3().fromBufferAttribute(position, i)));
          if (at.y < 1) expect(inside(dishes, at).map((p) => `${guest.id}: ${p.shape} ${p.color}`)).toEqual([]);
        }
      }
    }
  });
});
