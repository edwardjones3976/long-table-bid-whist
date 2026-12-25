/**
 * Sitting on the house's own chairs, sofas and loungers (client/src/world/chairs.ts, drawn by world/Seats.tsx): which seats
 * are offered, who keeps one that two people pick at once, how high a sitter's eyes are, and where standing up puts them.
 */
import { describe, expect, it } from "vitest";
import { leaveChair, standing } from "../../client/src/controls/motion";
import { freeSeats, givesWay, PIN_MAX, PIN_RANGE, pointAt, seatEye, SIT_SPOTS, sitSpot, sitSpotAt, sitters } from "../../client/src/world/chairs";
import { ground } from "../../client/src/world/ground";
import { EYE_HEIGHT_SEATED, spawn, tableSpots } from "../../client/src/world/layout";

const nobody = new Map<string, string[]>();
const open = () => false;
const on = (id: string) => {
  const { x, z, ry } = sitSpot(id);
  return { x, z, ry, y: 0 };
};

describe("free seats", () => {
  it("offers the seats within reach of a pin, nearest first, and no more than a dozen", () => {
    const from = { x: -12.5, z: -22.6 };
    const seats = freeSeats(from, nobody, open);
    const away = seats.map((seat) => Math.hypot(seat.x - from.x, seat.z - from.z));
    expect(seats.map((seat) => seat.id)).toContain("picnic-0-1");
    expect(Math.max(...away)).toBeLessThanOrEqual(PIN_RANGE);
    expect(away).toEqual([...away].sort((a, b) => a - b));
    for (const at of SIT_SPOTS) expect(freeSeats(at, nobody, open).length).toBeLessThanOrEqual(PIN_MAX);
    expect(freeSeats({ x: 12, z: -35 }, nobody, open)).toEqual([]);
  });

  it("leaves out a seat someone sits on, and one behind a wall", () => {
    const from = { x: -5.5, z: 11.6 };
    const ids = (taken: Map<string, string[]>, hidden = open) => freeSeats(from, taken, hidden).map((seat) => seat.id);
    expect(ids(nobody)).toEqual(expect.arrayContaining(["foyer-0", "foyer-1"]));
    const taken = sitters({ ann: on("foyer-0"), me: on("foyer-1"), walker: { x: 0, z: 12, ry: 0 } }, "me");
    expect([...taken]).toEqual([["foyer-0", ["ann"]]]);
    expect(ids(taken)).not.toContain("foyer-0");
    expect(ids(taken)).toContain("foyer-1");
    expect(ids(nobody, () => true)).toEqual([]);
  });

  it("keeps each hand's own pin, so two hands held still on two pins report nothing new", () => {
    const pointed = new Map<number, string>();
    expect([pointAt(pointed, 1, "foyer-0"), pointAt(pointed, 2, "foyer-1")]).toEqual([true, true]);
    for (let frame = 0; frame < 3; frame++) expect([pointAt(pointed, 1, "foyer-0"), pointAt(pointed, 2, "foyer-1")]).toEqual([false, false]);
    // The newest is last, and one hand leaving keeps the other's.
    expect(pointAt(pointed, 1, "foyer-1")).toBe(true);
    expect([...pointed]).toEqual([[2, "foyer-1"], [1, "foyer-1"]]);
    expect([pointAt(pointed, 2, null), pointAt(pointed, 2, null)]).toEqual([true, false]);
    expect([...pointed]).toEqual([[1, "foyer-1"]]);
  });

  it("never offers a chair at a card table: no seat or host's place there is one of these", () => {
    for (const spot of tableSpots) for (const pose of [...spot.seats, spot.host]) expect(sitSpotAt(pose)).toBeNull();
  });

  it("lets exactly one of those who pick a seat at the same moment keep it, and a guest always", () => {
    const all = ["bea", "ann", "cy"];
    expect(all.filter((me) => !givesWay(me, all.filter((id) => id !== me)))).toEqual(["ann"]);
    expect(givesWay("ann", [""])).toBe(true);
    expect(givesWay("ann")).toBe(false);
  });
});

describe("sitting and standing", () => {
  it("puts the eyes higher on a stool and lower on a lounger, and leaves the card table's alone", () => {
    expect(seatEye(null)).toBe(EYE_HEIGHT_SEATED);
    expect(seatEye(sitSpot("gallery-0-0"))).toBeCloseTo(EYE_HEIGHT_SEATED);
    expect(seatEye(sitSpot("stool-0"))).toBeCloseTo(1.46);
    expect(seatEye(sitSpot("lounger-0"))).toBeCloseTo(1.03);
  });

  it("stands up from every seat onto dry floor close by, on the same side of any wall, facing the same way", () => {
    for (const seat of SIT_SPOTS) {
      const up = leaveChair(ground, seat, spawn);
      expect(Math.hypot(up.x - seat.x, up.z - seat.z), seat.id).toBeLessThan(1.6);
      expect(standing(ground, up.x, up.z), seat.id).toBeLessThan(0.1);
      expect(standing(ground, up.x, up.z), seat.id).toBeGreaterThanOrEqual(0);
      expect(ground.wallBetween(seat.x, seat.z, up.x, up.z), seat.id).toBe(false);
      expect(up.ry).toBe(seat.ry);
      expect(sitSpotAt(up), seat.id).toBeNull();
    }
  });
});
