/**
 * The framed pieces on the walls. All are ORIGINAL PROCEDURAL ART made for this
 * project. The two below are abstract arrangements of plain shapes generated from
 * a fixed seed. No image, artist, artwork, emblem or text is copied or imitated,
 * and there are no figures or faces. The Dr. King Day pictures, which do show
 * people, are in tribute.ts.
 *
 *   "gathering"  rings of seats around a shared table, with light radiating outward:
 *                the family around the card table.
 *   "rhythm"     a patchwork of stripes, half-squares and dots crossed by a rising
 *                and falling line of beats: the music corner and the dance floor.
 *
 * artwork(id) returns a deterministic list of shapes in a unit square
 * (x right, y down); paintArtwork draws that list onto a canvas. A "path" is SVG
 * path data instead, in thousandths of the picture's height both ways, so a face
 * keeps its proportions on a canvas of any width.
 */
import { rng } from "./plan";
import { tribute, type TributeId } from "./tribute";

export type ArtOp =
  | { kind: "rect"; x: number; y: number; w: number; h: number; rot: number; color: string }
  | { kind: "disc"; x: number; y: number; r: number; color: string }
  | { kind: "tri"; points: [number, number, number, number, number, number]; color: string }
  /** `line` strokes the path that wide instead of filling it. `at` places it: x, y, scale across, scale down, turn. */
  | { kind: "path"; d: string; color: string; line?: number; at?: Place };

export type Place = readonly [x: number, y: number, sx: number, sy: number, turn?: number];
export type ArtId = "gathering" | "rhythm" | TributeId;

const WARM = ["#b5533c", "#d9a441", "#7a4a2e", "#e7d3a8", "#3f6f6a", "#2f4a6b"];
const pick = (random: () => number, colors: string[]) => colors[Math.floor(random() * colors.length)];

function gathering(): ArtOp[] {
  const random = rng(1863);
  const ops: ArtOp[] = [{ kind: "rect", x: 0.5, y: 0.5, w: 1, h: 1, rot: 0, color: "#f1e6cf" }];
  // Light radiating from the table.
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    ops.push({ kind: "rect", x: 0.5 + Math.cos(angle) * 0.4, y: 0.5 + Math.sin(angle) * 0.4, w: 0.16, h: 0.018, rot: angle, color: i % 2 ? "#d9a441" : "#b5533c" });
  }
  // Three generations of seats around it.
  [0.33, 0.24, 0.15].forEach((radius, ring) => {
    const count = 16 - ring * 4;
    for (let i = 0; i < count; i++) {
      const angle = ((i + ring / 2) / count) * Math.PI * 2;
      ops.push({ kind: "disc", x: 0.5 + Math.cos(angle) * radius, y: 0.5 + Math.sin(angle) * radius, r: 0.034 - ring * 0.006, color: pick(random, WARM) });
    }
  });
  ops.push({ kind: "disc", x: 0.5, y: 0.5, r: 0.085, color: "#3f6f6a" }, { kind: "disc", x: 0.5, y: 0.5, r: 0.05, color: "#e7d3a8" }, { kind: "disc", x: 0.5, y: 0.5, r: 0.02, color: "#b5533c" });
  // A border of small triangles.
  for (let i = 0; i < 20; i++) {
    const a = i / 20;
    const color = pick(random, WARM);
    ops.push({ kind: "tri", points: [a, 0, a + 0.05, 0, a + 0.025, 0.045], color }, { kind: "tri", points: [a, 1, a + 0.05, 1, a + 0.025, 0.955], color });
  }
  return ops;
}

function rhythm(): ArtOp[] {
  const random = rng(1920);
  const ops: ArtOp[] = [{ kind: "rect", x: 0.5, y: 0.5, w: 1, h: 1, rot: 0, color: "#2b2a33" }];
  const [columns, rows] = [8, 6];
  const [w, h] = [1 / columns, 1 / rows];
  for (let column = 0; column < columns; column++) {
    for (let row = 0; row < rows; row++) {
      const [x, y] = [column * w, row * h];
      const [first, second] = [pick(random, WARM), pick(random, WARM)];
      ops.push({ kind: "rect", x: x + w / 2, y: y + h / 2, w: w * 0.94, h: h * 0.94, rot: 0, color: first });
      const style = Math.floor(random() * 3);
      if (style === 0) ops.push({ kind: "tri", points: [x, y, x + w, y, x, y + h], color: second });
      else if (style === 1) for (let i = 0; i < 3; i++) ops.push({ kind: "rect", x: x + w / 2, y: y + h * (0.25 + i * 0.25), w: w * 0.8, h: h * 0.1, rot: 0, color: second });
      else ops.push({ kind: "disc", x: x + w / 2, y: y + h / 2, r: h * 0.3, color: second });
    }
  }
  // The beat: a line of dots that rises and falls across the patchwork.
  for (let i = 0; i < 32; i++) {
    const t = (i + 0.5) / 32;
    ops.push({ kind: "disc", x: t, y: 0.5 + Math.sin(t * Math.PI * 4) * 0.22, r: i % 4 === 0 ? 0.03 : 0.016, color: "#f6efe0" });
  }
  return ops;
}

export function artwork(id: ArtId): ArtOp[] {
  if (id === "gathering") return gathering();
  return id === "rhythm" ? rhythm() : tribute(id);
}

/** Draws the shapes over the canvas, or over its top `H` pixels. */
export function paintArtwork(canvas: HTMLCanvasElement, ops: readonly ArtOp[], H = canvas.height): void {
  const context = canvas.getContext("2d")!;
  const W = canvas.width;
  for (const op of ops) {
    context.fillStyle = op.color;
    if (op.kind === "path") {
      const [x, y, sx, sy, turn = 0] = op.at ?? [0, 0, 1, 1];
      context.save();
      context.scale(H / 1000, H / 1000);
      context.translate(x, y);
      context.rotate(turn);
      context.scale(sx, sy);
      if (op.line) {
        context.strokeStyle = op.color;
        context.lineWidth = op.line;
        context.lineCap = context.lineJoin = "round";
        context.stroke(new Path2D(op.d));
      } else context.fill(new Path2D(op.d));
      context.restore();
      continue;
    }
    context.beginPath();
    if (op.kind === "disc") {
      context.arc(op.x * W, op.y * H, op.r * H, 0, Math.PI * 2);
    } else if (op.kind === "tri") {
      const p = op.points;
      context.moveTo(p[0] * W, p[1] * H);
      context.lineTo(p[2] * W, p[3] * H);
      context.lineTo(p[4] * W, p[5] * H);
    } else {
      context.save();
      context.translate(op.x * W, op.y * H);
      // On a canvas that is not square, a bar pointing away from the centre has to turn with the stretch.
      context.rotate(Math.atan2(Math.sin(op.rot) * H, Math.cos(op.rot) * W));
      context.rect((-op.w * W) / 2, (-op.h * H) / 2, op.w * W, op.h * H);
      context.restore();
    }
    context.fill();
  }
}
