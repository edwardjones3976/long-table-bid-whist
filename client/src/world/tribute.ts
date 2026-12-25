/**
 * The six pictures for Martin Luther King Jr. Day. ORIGINAL PROCEDURAL ART made
 * for this project, in flat poster shapes: composed here, not traced from any
 * photograph, painting or poster. The caption plates give plain facts; his speeches
 * and writings are under copyright and are not quoted.
 *
 *   "portrait"    Dr. King, head and shoulders
 *   "washington"  at the lectern, the memorial's columns behind him and the crowd along the pool
 *   "selma"       marchers arm in arm crossing the steel arch bridge
 *   "boycott"     people walking to work past an empty bus
 *   "service"     hands of many tones around a young tree
 *   "peace"       reading by candlelight
 *
 * Every shape is a path in thousandths of the picture's height (art.ts).
 */
import type { ArtOp, Place } from "./art";
import { rng } from "./plan";

export type TributeId = "portrait" | "washington" | "selma" | "boycott" | "service" | "peace";

/** The plate under each frame: what it shows, then one fact. */
export const CAPTIONS: Record<TributeId, readonly [string, string]> = {
  portrait: ["Dr. Martin Luther King Jr.", "Born January 15, 1929, in Atlanta, Georgia"],
  washington: ["March on Washington for Jobs and Freedom", "August 28, 1963"],
  selma: ["Selma to Montgomery marches", "Alabama, March 1965"],
  boycott: ["Montgomery bus boycott, 1955 to 1956", "People walked to work for more than a year"],
  service: ["A day of service", "Third Monday of January, first observed in 1986"],
  peace: ["Nobel Peace Prize, 1964", "Dr. King was 35 years old"],
};

const HERE: Place = [0, 0, 1, 1];
const fill = (d: string, color: string, at: Place = HERE): ArtOp => ({ kind: "path", d, color, at });
const line = (d: string, color: string, width: number, at: Place = HERE): ArtOp => ({ kind: "path", d, color, line: width, at });
const oval = (x: number, y: number, rx: number, ry: number) => `M${x - rx},${y}a${rx},${ry} 0 1 0 ${rx * 2},0a${rx},${ry} 0 1 0 ${-rx * 2},0Z`;
const block = (x0: number, y0: number, x1: number, y1: number) => `M${x0},${y0}H${x1}V${y1}H${x0}Z`;
/** The same shape on both sides of a face or a body. */
const both = (d: string, color: string, [x, y, sx, sy]: Place, width?: number): ArtOp[] =>
  [1, -1].map((side) => ({ kind: "path", d, color, line: width, at: [x, y, sx * side, sy] }));

const SKIN = { deep: "#43281b", shade: "#6a422b", base: "#8b5a3a", light: "#a8714a", warm: "#b67f56", bright: "#c38d62" };

/** Dr. King's head, turned a little to the left, where the light is. The origin is between the eyes; the crown is 212 up and the chin 184 down. */
function head(at: Place): ArtOp[] {
  const face: Place = [at[0] - 9 * at[2], at[1], at[2], at[3]];
  return [
    // Ears.
    fill("M-132,-40 C-154,-54 -163,-28 -157,2 C-153,28 -142,50 -124,48Z", SKIN.base, at),
    fill("M-138,-24 C-149,-32 -152,-12 -148,6 C-145,20 -140,32 -132,32 C-138,14 -142,-6 -138,-24Z", SKIN.shade, at),
    fill("M132,-40 C152,-54 161,-28 155,2 C151,28 140,50 124,48Z", SKIN.shade, at),
    fill("M138,-24 C147,-32 150,-12 146,6 C143,20 138,32 132,32 C138,14 142,-6 138,-24Z", SKIN.deep, at),
    // The face: widest at the full cheeks, with a soft round jaw and a short chin.
    fill("M-131,-66 C-135,-24 -143,18 -139,60 C-135,106 -104,152 -58,175 C-24,190 16,190 50,175 C96,152 132,106 137,60 C141,18 135,-24 131,-66 C127,-142 74,-192 0,-192 C-74,-192 -127,-142 -131,-66Z", SKIN.base, at),
    // The side turned from the light, in two steps.
    fill("M66,-180 C104,-160 127,-122 131,-66 C135,-24 141,18 137,60 C132,106 96,152 50,175 C38,181 26,184 12,185 C58,168 90,134 101,94 C108,68 99,48 107,20 C113,-8 100,-32 103,-62 C106,-110 92,-150 66,-180Z", SKIN.shade, at),
    fill("M122,-104 C128,-92 130,-80 131,-66 C135,-24 141,18 137,60 C133,92 114,124 84,148 C106,116 116,86 120,52 C123,14 118,-26 122,-56Z", SKIN.deep, at),
    // Planes of light: the high forehead, the cheekbones, the jaw and the chin.
    fill("M-104,-80 C-102,-116 -68,-143 -18,-144 C26,-145 58,-130 74,-102 C50,-86 20,-79 -16,-77 C-52,-75 -82,-71 -104,-80Z", SKIN.light, at),
    fill("M-82,-98 C-70,-122 -40,-133 -8,-131 C14,-129 22,-117 10,-108 C-16,-95 -56,-90 -82,-98Z", SKIN.bright, at),
    fill("M-130,16 C-112,6 -82,14 -62,32 C-58,60 -74,92 -102,106 C-122,92 -132,54 -130,16Z", SKIN.light, at),
    fill("M-120,26 C-104,18 -84,24 -76,36 C-80,52 -98,62 -112,58 C-120,50 -122,38 -120,26Z", SKIN.warm, at),
    fill("M52,38 C68,24 86,22 98,28 C98,50 88,70 72,78 C58,70 50,54 52,38Z", SKIN.light, at),
    fill("M-44,168 C-30,159 10,159 24,168 C12,178 -32,178 -44,168Z", SKIN.light, at),
    fill("M-32,168 C-22,163 -8,163 0,168 C-8,173 -24,173 -32,168Z", SKIN.warm, at),
    // Eye sockets.
    fill("M-110,-22 C-102,-46 -44,-46 -26,-20 C-24,-2 -38,10 -64,12 C-90,12 -108,-2 -110,-22Z", SKIN.shade, face),
    fill("M26,-20 C44,-46 102,-46 110,-22 C108,-2 90,12 64,12 C38,10 24,-2 26,-20Z", `${SKIN.deep}a0`, face),
    // Eyes: the white, the iris, the pupil and the glint, half under heavy upper lids.
    ...both("M37,-6 C48,-16 78,-17 93,-5 C82,6 50,7 37,-6Z", "#d9c8b2", face),
    ...both("M50,-14 C58,-17 74,-17 80,-13 C81,-2 74,5 65,5 C56,5 49,-3 50,-14Z", "#27150d", face),
    ...both(oval(65, -6, 6, 6), "#0d0705", face),
    fill(oval(-69, -9, 2.6, 2.6), "#fffaf0", face),
    fill(oval(61, -9, 2.6, 2.6), "#efe5d6", face),
    fill("M-33,-6 C-46,-21 -80,-23 -97,-4 C-101,-22 -87,-35 -64,-35 C-44,-35 -31,-22 -33,-6Z", SKIN.light, face),
    fill("M33,-6 C46,-21 80,-23 97,-4 C101,-22 87,-35 64,-35 C44,-35 31,-22 33,-6Z", SKIN.base, face),
    ...both("M33,-4 C46,-16 79,-18 98,-1", "#1d100a", face, 5),
    ...both("M38,-26 C52,-38 80,-38 95,-22", SKIN.deep, face, 2.4),
    ...both("M39,-4 C52,7 78,6 91,-5", SKIN.deep, face, 2),
    ...both("M40,15 C56,25 80,23 95,13", SKIN.shade, face, 3),
    // Brows: thick, level near the nose and arched outward.
    ...both("M26,-43 C46,-57 86,-62 113,-34 C94,-46 60,-47 28,-31Z", "#1b100b", face),
    // Nose: the shaded side, the lit bridge, a broad base and the nostrils.
    fill("M12,-36 C20,-6 28,20 46,44 C56,62 48,76 30,79 L4,80 L4,-36Z", SKIN.shade, face),
    fill("M-6,-34 C-14,-8 -24,20 -29,42 C-18,63 12,65 21,48 C15,16 8,-10 3,-34Z", SKIN.light, face),
    fill("M-3,-14 C-8,6 -14,22 -15,40 C-9,54 8,55 13,41 C8,20 3,4 0,-14Z", SKIN.bright, face),
    fill("M-27,40 C-52,44 -58,70 -42,78 C-30,83 -18,78 -12,70Z", SKIN.light, face),
    fill("M27,42 C52,44 58,70 42,78 C30,83 18,78 12,70Z", SKIN.shade, face),
    fill("M-40,75 C-32,65 -18,68 -10,76 C-18,82 -32,82 -40,75Z M40,75 C32,65 18,68 10,76 C18,82 32,82 40,75Z", "#2a160e", face),
    fill("M-12,72 C-5,80 7,80 12,72 C8,87 -8,87 -12,72Z", SKIN.shade, face),
    // The folds from the nose round the mouth.
    ...both("M58,64 C74,78 85,96 88,116", `${SKIN.deep}60`, face, 4),
    // The mouth: full lips, closed and calm.
    fill("M-62,116 C-40,106 -16,101 0,107 C16,101 40,106 62,116 C38,122 -38,122 -62,116Z", "#70402f", face),
    fill("M-61,117 C-36,122 36,122 61,117 C48,144 24,152 0,152 C-24,152 -48,144 -61,117Z", "#965a48", face),
    fill("M-38,128 C-16,125 8,125 20,129 C8,140 -24,140 -38,128Z", "#b97c66", face),
    line("M-65,115 C-38,120 -14,116 0,119 C14,116 38,120 65,115", "#2c130d", 3.6, face),
    fill("M-36,154 C-14,159 14,159 36,154 C22,163 -22,163 -36,154Z", SKIN.shade, face),
    // The moustache: slim and neat, close along the lip, open under the nose.
    ...both("M4,94 C22,87 47,93 64,111 C46,109 26,106 5,106Z", "#1a0f0a", face),
    // Hair: close-cropped and rounded, well back at the temples, thinning to the skin in two soft steps.
    fill("M-134,0 C-147,-96 -130,-174 -66,-200 C-24,-216 28,-216 70,-200 C130,-174 147,-96 134,0 C127,-24 119,-58 110,-86 C102,-108 92,-124 74,-136 C50,-148 26,-153 0,-153 C-26,-153 -50,-148 -74,-136 C-92,-124 -102,-108 -110,-86 C-119,-58 -127,-24 -134,0Z", "#6b432c", at),
    fill("M-135,-14 C-148,-98 -131,-175 -66,-201 C-24,-217 28,-217 70,-201 C131,-175 148,-98 135,-14 C129,-36 122,-68 114,-94 C106,-115 95,-130 76,-142 C51,-153 26,-157 0,-157 C-26,-157 -51,-153 -76,-142 C-95,-130 -106,-115 -114,-94 C-122,-68 -129,-36 -135,-14Z", "#3b251a", at),
    fill("M-136,-32 C-149,-102 -132,-177 -66,-203 C-24,-219 28,-219 70,-203 C132,-177 149,-102 136,-32 C131,-54 126,-80 119,-103 C111,-124 98,-137 78,-148 C52,-158 26,-162 0,-162 C-26,-162 -52,-158 -78,-148 C-98,-137 -111,-124 -119,-103 C-126,-80 -131,-54 -136,-32Z", "#17100d", at),
    fill("M-128,-112 C-116,-160 -76,-186 -28,-196 C-56,-181 -94,-160 -112,-128Z", "#33241c", at),
  ];
}

/** Suit, shirt, tie and the neck inside the collar, to 700 down. Same origin as the head. */
function suit(at: Place): ArtOp[] {
  return [
    fill("M-90,214 C-180,262 -300,284 -356,360 C-390,420 -396,560 -400,720 L400,720 C396,560 390,420 356,360 C300,284 180,262 90,214Z", "#1c2230", at),
    fill("M-92,216 L-10,450 L0,470 L10,450 L92,216 C60,262 -60,262 -92,216Z", "#f3efe6", at),
    fill("M14,300 L90,222 L10,456 L0,440Z", "#cfccc8", at),
    // The neck, with the jaw's shadow across it.
    fill("M-86,110 C-84,170 -86,200 -91,222 C-62,276 -30,292 0,294 C30,292 62,276 91,222 C86,200 84,170 86,110Z", SKIN.shade, at),
    fill("M-85,150 C-85,190 -88,206 -91,222 C-80,244 -66,258 -52,270 C-60,240 -62,214 -60,180Z", SKIN.base, at),
    fill("M-86,120 C-62,196 -26,214 4,214 C42,214 72,190 86,120 L86,190 C70,236 34,250 2,250 C-36,248 -70,222 -85,180Z", SKIN.deep, at),
    // Tie.
    fill("M-26,278 L26,278 L18,322 L-18,322Z", "#101420", at),
    fill("M-18,322 L18,322 L36,560 L0,650 L-36,560Z", "#1b2136", at),
    fill("M-14,326 L-2,326 L-10,604 L-30,552Z", "#33406a", at),
    // Collar, standing close round the neck.
    fill("M-90,204 L-106,252 L-60,330 L-14,282 C-48,272 -75,246 -90,204Z", "#ffffff", at),
    fill("M90,204 L106,252 L60,330 L14,282 C48,272 75,246 90,204Z", "#dedbd6", at),
    // Lapels, and the light along the shoulder.
    fill("M-356,360 C-306,288 -236,276 -180,254 C-240,316 -304,350 -336,460 C-346,540 -350,620 -352,720 L-400,720 C-396,560 -390,420 -356,360Z", "#2c3650", at),
    fill("M-106,226 L-166,288 L-156,372 L-198,390 L-14,700 L-4,560 C-52,460 -86,350 -106,226Z", "#2a3450", at),
    fill("M106,226 L166,288 L156,372 L198,390 L14,700 L4,560 C52,460 86,350 106,226Z", "#141926", at),
  ];
}

const king = (at: Place): ArtOp[] => [...suit(at), ...head(at)];

function portrait(): ArtOp[] {
  return [
    fill(block(0, 0, 750, 1000), "#e6c27c"),
    fill("M0,0 H750 V420 C560,350 240,350 0,470Z", "#f0dbb0"),
    fill("M0,1000 V640 C200,540 520,520 750,600 V1000Z", "#c98f3f"),
    fill(block(0, 0, 46, 1000), "#23406d"),
    fill(block(704, 0, 750, 1000), "#23406d"),
    ...king([375, 404, 1.21, 1.23]),
  ];
}

/** Skin tones for everyone else in the pictures, and the hair and coats they wear. */
const TONES = ["#4f3021", "#6b4430", "#8a5a3c", "#a87350", "#c99470", "#e3b793", "#f0cdb0"];
const HAIR = ["#17110e", "#2a1c15", "#4b3324", "#7a5a38", "#b9b2a8"];
const COATS = ["#23406d", "#6d3b32", "#3d4f45", "#8a6a3a", "#2b2f3a", "#75808f", "#a8894e", "#54395a"];
const pick = (random: () => number, list: readonly string[]) => list[Math.floor(random() * list.length)];

interface Dress {
  skin: string;
  coat: string;
  hair: string;
  hat?: string;
  /** A skirt under the coat instead of trousers. */
  skirt?: string;
}

/** Someone seen from the front, 700 tall, walking, with the feet at the origin. `linked`: arms through the neighbours' arms. */
function walker({ skin, coat, hair, hat, skirt }: Dress, at: Place, linked: boolean, stride = 1): ArtOp[] {
  const [front, back] = stride > 0 ? [0, -26] : [-26, 0];
  return [
    ...(skirt
      ? [
          fill(`M-44,-220 L-40,${front - 24} H-16 L-10,-220Z M10,-220 L16,${back - 24} H40 L44,-220Z`, skin, at),
          fill("M-84,-330 L-98,-170 H98 L84,-330Z", skirt, at),
        ]
      : [fill(`M-78,-330 L-64,${front - 14} H-16 L0,-290 L16,${back - 14} H64 L78,-330Z`, "#22262f", at)]),
    fill(`${oval(-40, front - 10, 30, 14)} ${oval(40, back - 10, 30, 14)}`, "#15161a", at),
    // Coat, its shaded side, shirt and lapels.
    fill("M-36,-572 C-92,-560 -116,-536 -120,-486 L-98,-262 H98 L120,-486 C116,-536 92,-560 36,-572Z", coat, at),
    fill("M36,-572 C92,-560 116,-536 120,-486 L98,-262 H30 C52,-360 56,-480 36,-572Z", "#00000038", at),
    fill("M-34,-574 L0,-446 L34,-574Z", "#f1ece2", at),
    fill("M-8,-556 H8 L10,-468 L0,-448 L-10,-468Z", hat || !skirt ? "#2b3148" : "#f1ece2", at),
    line("M0,-446 V-268", "#0000004d", 4, at),
    ...(linked
      ? [...both("M100,-520 L128,-404 L58,-366", coat, at, 50), ...both("M112,-384 L58,-352", "#0000002e", at, 8), ...both(oval(48, -362, 22, 20), skin, at)]
      : [...both("M100,-524 L118,-404 L108,-306", coat, at, 46), ...both(oval(108, -280, 19, 24), skin, at)]),
    // Neck and head, lit from the left.
    fill("M-24,-610 H24 V-572 C12,-556 -12,-556 -24,-572Z", skin, at),
    fill("M-24,-600 C-10,-584 10,-584 24,-600 V-580 H-24Z", "#00000040", at),
    fill(oval(0, -668, 50, 44), hair, at),
    fill(`M-48,-660 C-50,-616 -28,-588 0,-588 C28,-588 50,-616 48,-660 C46,-704 -46,-704 -48,-660Z ${oval(-49, -646, 8, 13)} ${oval(49, -646, 8, 13)}`, skin, at),
    fill("M20,-694 C52,-684 50,-612 14,-589 C30,-606 34,-650 20,-694Z", "#00000030", at),
    fill(skirt && !hat ? "M-58,-622 C-70,-700 -40,-728 0,-728 C40,-728 70,-700 58,-622 C50,-640 50,-672 34,-686 C10,-676 -20,-676 -36,-686 C-50,-670 -48,-640 -58,-622Z" : "M-51,-650 C-58,-704 -34,-722 0,-722 C34,-722 58,-704 51,-650 C46,-676 38,-686 26,-690 H-26 C-38,-686 -46,-676 -51,-650Z", hair, at),
    ...both("M10,-664 C18,-670 30,-670 37,-662", "#17110e", at, 5),
    ...both(oval(23, -650, 6, 4.5), "#17110e", at),
    line("M0,-652 L-5,-630 L5,-628", "#0000004d", 4, at),
    line("M-15,-611 C-6,-607 6,-607 15,-611", "#5a2a22", 5, at),
    ...(hat ? [fill("M-82,-680 C-40,-662 40,-662 82,-680 C60,-700 48,-698 44,-704 C44,-744 20,-752 0,-744 C-20,-752 -44,-744 -44,-704 C-48,-698 -60,-700 -82,-680Z", hat, at), line("M-44,-700 C-20,-690 20,-690 44,-700", "#00000059", 10, at)] : []),
  ];
}

/** Dr. King as a walker: his own head and suit in place of the plain ones. */
const kingWalking = ([x, y, sx, sy]: Place): ArtOp[] => {
  const body: Dress = { skin: SKIN.base, coat: "#1c2230", hair: "#17100d" };
  return [...walker(body, [x, y, sx, sy], true), ...head([x, y - 640 * sy, sx * 0.37, sy * 0.37])];
};

/** Heads and shoulders in rows, small and close together at the back, larger at the front. */
function crowd(random: () => number, rows: number, y0: number, y1: number, r0: number, r1: number, span: (y: number) => [number, number]): ArtOp[] {
  const out: ArtOp[] = [];
  for (let row = 0; row < rows; row++) {
    const t = (row / (rows - 1)) ** 1.6;
    const [y, r] = [y0 + (y1 - y0) * t, r0 + (r1 - r0) * t];
    const [from, to] = span(y);
    const heads: ArtOp[] = [];
    for (let x = from + r * random(); x < to; x += r * (2.5 + random() * 0.6)) {
      const up = y + (random() - 0.5) * r * 0.7;
      out.push(fill(`M${x - r * 1.7},${up + r * 3.4}C${x - r * 1.7},${up} ${x + r * 1.7},${up} ${x + r * 1.7},${up + r * 3.4}Z`, random() < 0.4 ? "#f0ebe0" : pick(random, COATS)));
      // Facing the speaker, and so the viewer: hair round the face, now and then a hat for the sun, features where they are large enough to see.
      const tone = Math.floor(random() ** 1.7 * TONES.length);
      const hair = random() < 0.15 ? HAIR[4] : pick(random, HAIR.slice(0, tone > 3 ? 4 : 2));
      heads.push(fill(oval(x, up - r * 0.12, r * 0.92, r * 0.98), hair), fill(oval(x, up + r * 0.18, r * 0.74, r * 0.82), TONES[tone]));
      if (r > 9) heads.push(fill(`${oval(x - r * 0.28, up + r * 0.14, r * 0.09, r * 0.08)} ${oval(x + r * 0.28, up + r * 0.14, r * 0.09, r * 0.08)}`, "#17110e"), line(`M${x - r * 0.2},${up + r * 0.62} Q${x},${up + r * 0.7} ${x + r * 0.2},${up + r * 0.62}`, "#5a2a22", r * 0.08));
      if (random() < 0.16) heads.push(fill(`${oval(x, up - r * 0.68, r * 0.8, r * 0.5)} ${oval(x, up - r * 0.4, r * 1.3, r * 0.3)}`, "#efe2c4"));
    }
    out.push(...heads);
  }
  return out;
}

function washington(): ArtOp[] {
  const random = rng(1963);
  const out = [
    fill(block(0, 0, 1334, 1000), "#a9cbe6"),
    fill("M0,0 H1334 V170 C1000,120 700,210 380,150 C220,120 100,150 0,130Z", "#84b2d8"),
    fill("M620,250 C680,214 740,226 780,250 C840,232 900,250 920,272 H600Z M1080,190 C1120,164 1180,172 1204,194 C1250,184 1290,200 1300,214 H1066Z", "#eef4f6"),
    // The monument at the far end of the pool, the trees either side of it, and the water between.
    fill("M944,430 L954,132 L964,110 L974,132 L984,430Z", "#f3efe6"),
    fill("M964,110 L974,132 L984,430 H966Z", "#c5c9cc"),
    fill("M420,440 C470,396 540,408 580,392 C660,372 740,404 800,398 C850,390 890,412 920,432 H1010 C1040,404 1090,396 1140,400 C1200,380 1270,392 1334,384 V520 H420Z", "#4d6f55"),
    fill("M420,470 C560,430 760,440 920,452 H1010 C1130,436 1240,444 1334,436 V1000 H420Z", "#7f9c6a"),
    fill("M930,452 H998 L1150,1000 H770Z", "#bcd6e6"),
    fill("M948,452 H978 L986,760 L960,860 L936,760Z", "#e6eef0"),
    line("M930,452 L770,1000 M998,452 L1150,1000", "#efe9db", 9),
    ...crowd(random, 15, 470, 960, 5, 30, (y) => [430, 912 - (y - 452) * 0.3]),
    ...crowd(random, 15, 470, 960, 5, 30, (y) => [1016 + (y - 452) * 0.29, 1360]),
    // The memorial: the edge of the roof and three fluted columns.
    fill("M0,0 H560 V74 H0Z", "#f4efe3"),
    fill("M0,74 H540 V112 H0Z", "#d9d2c2"),
    line("M0,92 H540", "#b7af9e", 4),
    fill("M0,860 H640 V1000 H0Z", "#d9d2c2"),
    fill("M0,860 H640 V884 H0Z", "#f4efe3"),
  ];
  for (const x of [70, 270, 470]) {
    out.push(fill(`M${x - 66},112 H${x + 66} V140 H${x - 66}Z`, "#f4efe3"), fill(`M${x - 52},140 H${x + 52} L${x + 60},860 H${x - 60}Z`, "#ebe4d5"));
    out.push(fill(`M${x + 16},140 H${x + 52} L${x + 60},860 H${x + 18}Z`, "#c9c1b0"));
    for (const flute of [-34, -14, 6, 26]) out.push(line(`M${x + flute},150 L${x + flute * 1.15},850`, "#b9b09e", 5));
  }
  const at: Place = [372, 470, 0.72, 0.76];
  out.push(...king(at));
  // The lectern, his hands on its edges, and the microphones.
  out.push(fill("M150,836 H594 L574,1000 H170Z", "#6b4a30"), fill("M128,800 H616 L600,846 H144Z", "#94683f"), fill("M128,800 H616 L613,812 H131Z", "#b98a58"));
  for (const [x, turn] of [[176, 0.12], [568, -0.12]]) {
    out.push(fill("M-40,-6 C-44,-40 -20,-52 8,-50 C34,-48 46,-30 42,-4 C40,18 -38,18 -40,-6Z", SKIN.base, [x, 806, 1, 1, turn]));
    for (const finger of [-24, -6, 12, 28]) out.push(line(`M${finger},-26 L${finger - 2},16`, finger < 0 ? SKIN.light : SKIN.base, 15, [x, 806, 1, 1, turn]), line(`M${finger + 8},-20 L${finger + 7},18`, SKIN.shade, 2.5, [x, 806, 1, 1, turn]));
  }
  for (const [x, y, lean] of [[262, 742, -14], [318, 722, -6], [434, 722, 6], [490, 742, 14]]) {
    out.push(line(`M${x - lean},812 L${x},${y + 20}`, "#5e656e", 7), fill(oval(x, y, 17, 27), "#2b2f36"), fill(oval(x - 5, y - 6, 6, 13), "#8b939c"), line(`M${x - 16},${y + 5} H${x + 16}`, "#aeb6bd", 4));
  }
  return out;
}

function selma(): ArtOp[] {
  const random = rng(1965);
  const out = [
    fill(block(0, 0, 1334, 1000), "#f0d9b5"),
    fill("M0,0 H1334 V210 C1000,300 420,150 0,280Z", "#dcbf94"),
    fill(oval(1090, 190, 84, 84), "#fbf0d6"),
    // The river and its banks, then the road running back to the far side.
    fill(block(0, 500, 1334, 640), "#8fb0b5"),
    fill("M0,486 C160,450 330,470 470,492 H860 C1010,466 1190,452 1334,480 V524 H0Z", "#6f8562"),
    fill("M560,492 H774 L1334,900 V1000 H0 V900Z", "#8b8880"),
    fill("M654,492 H680 L720,1000 H610Z", "#a39f95"),
  ];
  // Two steel arches, one each side of the road, with their hangers and the braces between.
  const arch = (x0: number, x1: number, foot: number, top: number, color: string, width: number) => {
    const at = (t: number) => [x0 + (x1 - x0) * t, foot - (foot - top) * 4 * t * (1 - t)];
    out.push(line(`M${x0},${foot} Q${(x0 + x1) / 2},${2 * top - foot} ${x1},${foot}`, color, width));
    for (let i = 1; i < 12; i++) {
      const [x, y] = at(i / 12);
      out.push(line(`M${x},${y} V${foot}`, color, width * 0.36));
      if (i > 1) {
        const [px, py] = at((i - 1) / 12);
        out.push(line(`M${px},${py + width} L${x},${y + width * 2.4}`, color, width * 0.24));
      }
    }
    out.push(line(`M${x0 - 90},${foot} H${x1 + 90}`, color, width * 0.9));
  };
  arch(190, 1144, 520, 130, "#8d99a0", 20);
  arch(40, 1294, 600, 44, "#4d5b66", 32);
  // The rows behind, then the front row arm in arm with Dr. King at the centre.
  for (let row = 0; row < 5; row++) {
    const [face, scale, gap] = [418 + row * 12, 0.26 + row * 0.08, 58 + row * 21];
    for (let x = 667 - gap * 5.5 + (row % 2) * gap * 0.5; x < 667 + gap * 5.6; x += gap) {
      out.push(...walker({ skin: pick(random, TONES), coat: pick(random, COATS), hair: pick(random, HAIR), hat: random() < 0.3 ? pick(random, ["#4a4038", "#6b6456", "#2b2f3a"]) : undefined }, [x, face + scale * 640, scale, scale], true, random() < 0.5 ? 1 : -1));
    }
  }
  const row: Dress[] = [
    { skin: TONES[5], coat: "#6b6f78", hair: HAIR[4] },
    { skin: TONES[1], coat: "#7a2f35", hair: HAIR[0], skirt: "#7a2f35" },
    { skin: TONES[2], coat: "#59503f", hair: HAIR[0], hat: "#3e382e" },
    { skin: TONES[3], coat: "#2f6072", hair: HAIR[1], skirt: "#244b5a" },
    { skin: TONES[0], coat: "#44506a", hair: HAIR[4] },
    { skin: TONES[6], coat: "#3c3a44", hair: HAIR[3] },
  ];
  row.forEach((dress, i) => {
    const place = i < 3 ? i - 3 : i - 2;
    out.push(...walker(dress, [667 + place * 184, 992 - (i % 2) * 8, 0.8, 0.8], true, i % 2 ? 1 : -1));
  });
  out.push(...kingWalking([667, 1000, 0.86, 0.86]));
  return out;
}

function boycott(): ArtOp[] {
  const out = [
    fill(block(0, 0, 1334, 1000), "#f3d6a6"),
    fill(oval(240, 250, 120, 120), "#fbeecb"),
    // The street waking up: shopfronts, then the kerb and the road.
    fill("M0,330 H150 V270 H330 V350 H520 V240 H760 V320 H930 V260 H1160 V340 H1334 V640 H0Z", "#c98f62"),
    fill("M330,350 H520 V640 H330Z M760,320 H930 V640 H760Z", "#a96f4b"),
    fill(block(0, 640, 1334, 1000), "#8d8a86"),
    fill("M0,800 H1334 V1000 H0Z", "#cfc4b0"),
    line("M0,800 H1334", "#f1e9d8", 12),
  ];
  for (let i = 0; i < 9; i++) out.push(fill(block(30 + i * 150, 390, 80 + i * 150, 460), i % 3 ? "#7c4c36" : "#fbe3a8"));
  // The bus, with nobody in it.
  out.push(
    fill("M360,350 C360,316 384,300 420,300 H1230 C1268,300 1288,322 1290,360 L1296,690 H350Z", "#5f8a63"),
    fill("M360,350 C360,316 384,300 420,300 H1230 C1268,300 1288,322 1290,360 L1290,384 H358Z", "#f2ead6"),
    fill("M350,560 H1294 V592 H350Z", "#f2ead6"),
    fill("M350,664 H1296 V694 H350Z", "#3c5a42"),
  );
  for (let i = 0; i < 6; i++) out.push(fill(block(392 + i * 118, 406, 492 + i * 118, 528), "#2f4350"), fill(`M${392 + i * 118},528 L${452 + i * 118},406 H${476 + i * 118} L${416 + i * 118},528Z`, "#4d6674"), fill(`M${402 + i * 118},528 V496 C${402 + i * 118},480 ${480 + i * 118},480 ${480 + i * 118},496 V528Z`, "#8a5a3a"));
  out.push(fill(block(1112, 400, 1176, 664), "#2f4350"), line("M1144,400 V664", "#f2ead6", 7), fill(block(1200, 406, 1272, 528), "#4d6674"), fill(oval(1276, 620, 13, 13), "#fbe3a8"));
  for (const x of [520, 1080]) out.push(fill(oval(x, 694, 58, 58), "#1e2024"), fill(oval(x, 694, 26, 26), "#b9b6ae"));
  // People going to work on foot.
  const people: [Dress, number, number, number][] = [
    [{ skin: TONES[2], coat: "#23406d", hair: HAIR[0], hat: "#1a2c4a" }, 130, 930, 0.8],
    [{ skin: TONES[0], coat: "#a5493a", hair: HAIR[0], skirt: "#7c3328" }, 330, 960, 0.8],
    [{ skin: TONES[1], coat: "#6d5a3c", hair: HAIR[4], hat: "#4b3d28" }, 545, 940, 0.84],
    [{ skin: TONES[3], coat: "#e0b04a", hair: HAIR[1], skirt: "#54395a" }, 760, 972, 0.8],
    [{ skin: TONES[1], coat: "#3d4f45", hair: HAIR[0] }, 975, 944, 0.84],
    [{ skin: TONES[2], coat: "#75808f", hair: HAIR[0], skirt: "#3f4a5c", hat: "#3f4a5c" }, 1190, 968, 0.8],
  ];
  people.forEach(([dress, x, y, scale], i) => {
    out.push(fill(oval(x + 40, y - 6, 120, 16), "#00000026"), ...walker(dress, [x, y, scale, scale], false, i % 2 ? 1 : -1));
    // A lunch pail or a work bag in the hand.
    const [bx, by] = [x + 108 * scale * (i % 2 ? 1 : -1), y - 250 * scale];
    out.push(line(`M${bx - 20},${by + 12} C${bx - 16},${by - 18} ${bx + 16},${by - 18} ${bx + 20},${by + 12}`, "#2b221a", 6), fill(`M${bx - 40},${by + 10} H${bx + 40} L${bx + 44},${by + 74} H${bx - 44}Z`, i % 2 ? "#8b5e3c" : "#9aa3a8"), fill(`M${bx - 41},${by + 26} H${bx + 41} V${by + 34} H${bx - 41}Z`, "#00000040"));
  });
  return out;
}

/** An open hand seen from above, reaching up from its sleeve at the origin; the fingertips are 330 away. */
function hand(skin: string, sleeve: string, at: Place): ArtOp[] {
  return [
    fill("M-52,-150 L-46,120 H46 L52,-150Z", skin, at),
    ...[[-46, -262], [-17, -300], [14, -308], [44, -280]].map(([x, y]) => line(`M${x * 0.86},-170 L${x},${y}`, skin, 29, at)),
    line("M46,-120 C78,-140 92,-168 98,-196", skin, 30, at),
    fill("M-58,-196 C-60,-140 -54,-110 -46,-84 H50 C62,-120 62,-160 58,-196 C30,-214 -30,-214 -58,-196Z", skin, at),
    // Knuckles, the gaps between the fingers and the nails.
    line("M-30,-186 L-32,-262 M-1,-188 L-1,-278 M29,-188 L30,-270", "#00000033", 4, at),
    line("M-50,-184 C-46,-190 -38,-190 -34,-184 M-20,-190 C-16,-196 -8,-196 -4,-190 M10,-190 C14,-196 22,-196 26,-190 M40,-184 C44,-190 50,-190 54,-184", "#0000002e", 4, at),
    ...[[-46, -266], [-17, -304], [14, -312], [44, -284]].map(([x, y]) => fill(oval(x, y, 9, 11), "#ffffff4d", at)),
    fill("M-70,20 H70 L84,420 H-84Z", sleeve, at),
    fill("M-74,14 H74 V52 H-74Z", "#ffffff2e", at),
  ];
}

function service(): ArtOp[] {
  const out = [fill(block(0, 0, 1334, 1000), "#e9ddc2")];
  // Broad rays of morning light, then a bed of turned soil.
  for (let i = 0; i < 16; i += 2) {
    const [a, b] = [(i / 16) * Math.PI * 2, ((i + 1) / 16) * Math.PI * 2];
    out.push(fill(`M667,500 L${667 + Math.cos(a) * 1000},${500 + Math.sin(a) * 1000} L${667 + Math.cos(b) * 1000},${500 + Math.sin(b) * 1000}Z`, "#f0cf87"));
  }
  out.push(fill(oval(667, 500, 296, 296), "#b9853e"), fill(oval(667, 500, 280, 280), "#5a3d2a"), fill(oval(655, 488, 226, 222), "#6e4c34"));
  const sleeves = ["#23406d", "#d9a441", "#8a3f35", "#3f6f6a", "#f4efe3", "#54395a", "#6f8f5f", "#c8743f", "#7892b0", "#2b2f3a"];
  const order = [0, 5, 2, 6, 1, 4, 3, 0, 5, 2];
  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2 + 0.16;
    out.push(...hand(TONES[order[i]], sleeves[i], [667 + Math.sin(angle) * 412, 500 - Math.cos(angle) * 412, 0.82, 0.82, angle + Math.PI]));
  }
  // The young tree they are planting together.
  out.push(fill(oval(667, 512, 92, 86), "#4a3122"), fill(oval(660, 504, 66, 60), "#5c3f2b"), line("M667,520 C662,480 672,450 667,410", "#7a5a34", 15));
  for (const [x, y, turn, size, color] of [[667, 470, -1.1, 1, "#4f7d4c"], [667, 462, 1.05, 1.05, "#6b9a58"], [667, 440, -0.5, 1.1, "#6b9a58"], [667, 432, 0.55, 1.05, "#4f7d4c"], [667, 420, 0.02, 1.15, "#86b46a"]] as const) {
    out.push(fill("M0,0 C-34,-30 -32,-84 0,-120 C32,-84 34,-30 0,0Z", color, [x, y, size, size, turn]), line("M0,-6 V-96", "#ffffff59", 4, [x, y, size, size, turn]));
  }
  return out;
}

function peace(): ArtOp[] {
  const random = rng(1964);
  const out = [
    fill(block(0, 0, 1334, 1000), "#2c3650"),
    // A window with the first light, and a dove on the sill.
    fill(block(858, 96, 1254, 560), "#e8dcc4"),
    fill(block(882, 120, 1230, 536), "#53709c"),
    fill("M882,360 C980,310 1130,330 1230,300 V536 H882Z", "#d99a6a"),
    fill("M882,440 C990,396 1130,420 1230,396 V536 H882Z", "#f0c98a"),
    line("M1056,120 V536 M882,328 H1230", "#e8dcc4", 14),
    fill(block(836, 552, 1276, 586), "#f4ecda"),
    fill("M960,552 C930,540 924,500 954,476 C972,462 990,460 1004,466 C1012,446 1040,440 1056,456 L1078,466 L1054,474 C1056,512 1030,548 996,552Z", "#ffffff"),
    fill("M954,476 C930,480 900,470 876,486 C896,510 930,524 968,516Z", "#dfe5ea"),
    fill(oval(1044, 462, 4, 4), "#2b2f3a"),
  ];
  // Shelves of books behind the chair.
  for (let shelf = 0; shelf < 3; shelf++) {
    const y = 250 + shelf * 220;
    for (let x = 30; x < 780; ) {
      const [w, h] = [22 + random() * 26, 120 + random() * 60];
      out.push(fill(block(x, y - h, x + w, y), pick(random, ["#6d3b32", "#3f6f6a", "#8a6a3a", "#4a5f86", "#a8894e", "#54395a", "#b9b2a0"])), fill(block(x + 5, y - h + 18, x + w - 5, y - h + 25), "#e8d9b0"));
      x += w + 4;
    }
    out.push(fill(block(0, y, 800, y + 18), "#6f4c30"));
  }
  // The glow of the candle, and Dr. King in the light of it.
  out.push(fill(oval(700, 610, 400, 340), "#f3c86a24"), fill(oval(700, 610, 270, 230), "#f3c86a30"));
  out.push(...king([420, 420, 0.86, 0.9]));
  // The table, the open book under his hands, the candle and the medal in its case.
  out.push(fill("M0,836 H1334 V1000 H0Z", "#7a4f30"), fill("M0,836 H1334 V856 H0Z", "#a8713f"));
  out.push(fill("M180,926 L230,808 C300,784 380,790 420,816 C460,790 540,784 610,808 L660,926 C560,900 470,906 420,934 C370,906 280,900 180,926Z", "#f5edda"), fill("M420,816 C460,790 540,784 610,808 L660,926 C560,900 470,906 420,934Z", "#dfd3ba"), line("M420,816 V934", "#a89a7e", 5));
  for (let i = 0; i < 4; i++) out.push(line(`M${246 - i * 9},${832 + i * 19} C290,${814 + i * 19} 350,${816 + i * 20} 392,${836 + i * 20} M${450},${836 + i * 20} C490,${816 + i * 20} 552,${814 + i * 19} ${596 + i * 9},${832 + i * 19}`, "#a89a7e", 5));
  for (const side of [-1, 1]) {
    const at: Place = [420 + side * 232, 872, side, 1];
    out.push(fill("M40,-150 C110,-140 152,-40 142,64 L30,64 C24,10 18,-90 40,-150Z", "#1c2230", at), fill("M26,-34 L58,-46 L62,46 L26,40Z", "#f3efe6", at));
    out.push(fill("M34,-30 C-10,-44 -56,-34 -70,-14 C-76,4 -60,12 -40,10 C-46,26 -30,36 34,34Z", SKIN.base, at), line("M-62,-10 L-14,-14 M-52,8 L-10,4 M-40,24 L-6,20", SKIN.shade, 4, at));
  }
  out.push(fill("M716,884 C716,866 824,866 824,884 V898 H716Z", "#c9a24a"), fill(block(750, 690, 790, 878), "#f6eeda"), fill(block(774, 690, 790, 878), "#dccfae"), line("M770,690 V672", "#2b221a", 5));
  out.push(fill("M770,598 C796,634 800,680 770,686 C740,680 744,634 770,598Z", "#f3a63c"), fill("M770,632 C784,652 784,678 770,682 C756,678 756,652 770,632Z", "#fff0b8"));
  out.push(fill("M960,900 L980,812 H1190 L1210,900Z", "#23406d"), fill("M978,892 L994,822 H1176 L1192,892Z", "#3a5c91"), fill(oval(1085, 857, 48, 31), "#b98a2e"), fill(oval(1083, 854, 42, 27), "#e6bd5a"), fill("M1085,834 L1090,850 L1108,851 L1094,860 L1098,875 L1084,866 L1069,874 L1074,859 L1060,850 L1078,849Z", "#b98a2e"));
  return out;
}

const DRAW: Record<TributeId, () => ArtOp[]> = { portrait, washington, selma, boycott, service, peace };

/** The shapes of one picture, back to front; the same every time. */
export const tribute = (id: TributeId): ArtOp[] => DRAW[id]();
