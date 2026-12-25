/** Martin Luther King Jr. Day: the pictures and where they hang, the decor, and the setting that turns it on. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { artwork } from "../../client/src/world/art";
import { doors, HOUSE, obstacles, roomAt, signs, WALL_HEIGHT, walls } from "../../client/src/world/layout";
import { ARTWORKS, artworks, BANNER, BANNERS, decor, PLATE, plateY, SERVICE_BOARD, structure } from "../../client/src/world/plan";
import { CAPTIONS, tribute, type TributeId } from "../../client/src/world/tribute";

const ids = Object.keys(CAPTIONS) as TributeId[];
const pictures = artworks("mlk");
/** The boards on the walls: the pictures, and the list of things to do. */
const boards = [...pictures, SERVICE_BOARD];

describe("the pictures", () => {
  it("draws all six, the same every time, each a different one", () => {
    for (const id of ids) {
      expect(artwork(id)).toEqual(tribute(id));
      expect(tribute(id).length, id).toBeGreaterThan(60);
      for (const op of tribute(id)) {
        expect(op.color).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/);
        if (op.kind === "path") expect(op.d, id).toMatch(/^M[-\d.,\sMLHVCQaZe]+$/);
      }
    }
    expect(new Set(ids.map((id) => JSON.stringify(tribute(id)))).size).toBe(ids.length);
  });

  it("hangs each one once: in the two gallery frames, the foyer and three in the kitchen", () => {
    expect(pictures.map((art) => art.id).sort()).toEqual([...ids].sort());
    expect(pictures.slice(0, 2).map(({ x, y, z }) => [x, y, z])).toEqual(ARTWORKS.map(({ x, y, z }) => [x, y, z]));
    const rooms = boards.map((b) => roomAt(b.x + Math.sin(b.ry) * 0.5, b.z + Math.cos(b.ry) * 0.5)!.id);
    expect(rooms).toEqual(["gallery", "gallery", "foyer", "kitchen", "kitchen", "kitchen", "kitchen"]);
  });

  it("keeps them flat on solid wall, clear of doors, signs, windows and tall furniture", () => {
    for (const b of boards) {
      const alongX = Math.abs(Math.cos(b.ry)) > 0.5;
      const [at, line] = alongX ? [b.x, b.z] : [b.z, b.x];
      const reach = b.w / 2 + 0.08;
      const wall = walls.find((w) => (alongX ? w.az === w.bz && Math.abs(w.az - line) < 0.2 : w.ax === w.bx && Math.abs(w.ax - line) < 0.2) && Math.min(alongX ? w.ax : w.az, alongX ? w.bx : w.bz) <= at - reach && Math.max(alongX ? w.ax : w.az, alongX ? w.bx : w.bz) >= at + reach);
      expect(wall, `a wall behind ${b.x}, ${b.z}`).toBeDefined();
      // The back wall of the house is one long window.
      expect(wall!.az === wall!.bz && wall!.az === HOUSE.z0).toBe(false);
      for (const sign of signs.filter((s) => Math.abs(s.ry - b.ry) < 0.1 && Math.abs((alongX ? s.z : s.x) - line) < 0.3)) expect(Math.abs((alongX ? sign.x : sign.z) - at)).toBeGreaterThan(reach + 1);
      // Nothing taller than a bench stands within half a metre of the picture.
      for (const p of structure().filter((p) => p.sx < 20 && p.sz < 20 && p.y - p.sy / 2 < b.y && p.y + p.sy / 2 > b.y - b.h / 2 && p.y + p.sy / 2 < WALL_HEIGHT - 0.05)) {
        const ahead = (p.x - b.x) * Math.sin(b.ry) + (p.z - b.z) * Math.cos(b.ry);
        const across = Math.abs(alongX ? p.x - b.x : p.z - b.z);
        expect(ahead > 0.02 && ahead < 0.5 && across < b.w / 2, `${p.shape} at ${p.x}, ${p.z}`).toBe(false);
      }
    }
  });

  it("puts a caption plate under every frame, above the bench, with a title and one fact", () => {
    for (const art of pictures) {
      expect(plateY(art) + PLATE.h / 2).toBeLessThan(art.y - art.h / 2 - 0.08);
      expect(plateY(art) - PLATE.h / 2).toBeGreaterThan(0.42);
    }
    const facts = Object.values(CAPTIONS).flat().join(" ");
    for (const fact of ["January 15, 1929", "Atlanta", "1955 to 1956", "August 28, 1963", "Nobel Peace Prize, 1964", "1965", "Third Monday of January", "1986"]) expect(facts).toContain(fact);
  });
});

describe("the decor", () => {
  it("leaves the door gaps open and hangs nothing at head height away from the walls and the counter", () => {
    const counter = obstacles.find((o) => o.kind === "potluck-counter")!.rect;
    for (const p of decor("mlk")) {
      const onWall = boards.some((b) => Math.hypot(p.x - b.x, p.z - b.z) < 0.1);
      const onCounter = p.x > counter.x0 && p.x < counter.x1 && p.z > counter.z0 && p.z < counter.z1;
      // The bands go round the card tables.
      if (onWall || onCounter || (p.shape === "cyl" && p.y < 0.74)) continue;
      expect(p.y - p.sy / 2, `${p.shape} at ${p.x}, ${p.z}`).toBeGreaterThan(2.2);
    }
  });

  it("hangs every dove from a rafter, clear of everything else up there", () => {
    const rafters = structure().filter((p) => p.sx > 40 && p.y > WALL_HEIGHT && p.sz < 0.5);
    const threads = decor("mlk").filter((p) => p.sx === 0.008);
    expect(threads).toHaveLength(8);
    for (const t of threads) {
      expect(t.y + t.sy / 2).toBeCloseTo(WALL_HEIGHT);
      expect(rafters.some((r) => Math.abs(r.z - t.z) < r.sz / 2 && Math.abs(r.x - t.x) < r.sx / 2), `a rafter over ${t.x}, ${t.z}`).toBe(true);
      const near = [...structure(), ...decor("mlk")].filter((p) => p.y + p.sy / 2 > 2.5 && p.y - p.sy / 2 < WALL_HEIGHT - 0.01 && Math.abs(p.x - t.x) < p.sx / 2 + 0.35 && Math.abs(p.z - t.z) < p.sz / 2 + 0.35);
      // Its own seven parts and nothing more.
      expect(near.map((p) => `${p.shape} ${p.x},${p.y},${p.z}`)).toHaveLength(7);
    }
  });

  it("keeps the banners under the rafters, over the doors and off the signs", () => {
    for (const banner of BANNERS) {
      expect(banner.y + BANNER.h / 2).toBeLessThan(WALL_HEIGHT);
      expect(banner.y - BANNER.h / 2).toBeGreaterThan(2.55);
      for (const sign of signs) expect(Math.hypot(sign.x - banner.x, sign.z - banner.z)).toBeGreaterThan(BANNER.w / 2 + 1);
    }
    expect(BANNERS.filter((b) => doors.some((d) => Math.hypot(d.x - b.x, d.z - b.z) < 0.2))).toHaveLength(2);
  });
});

describe("the saved theme", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("comes back as it was saved, and an unknown or broken one is the first theme", async () => {
    const load = async (theme: unknown) => {
      vi.resetModules();
      vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ theme }), setItem: () => {} });
      return (await import("../../client/src/state/local")).local.getState().theme;
    };
    for (const theme of ["july4", "newyear", "mlk"]) expect(await load(theme)).toBe(theme);
    for (const theme of ["halloween", "toString", 3, null, undefined, {}]) expect(await load(theme)).toBe("july4");
  });
});
