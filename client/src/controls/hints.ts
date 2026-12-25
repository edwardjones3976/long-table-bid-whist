/**
 * The words of the wrist hints (Hands.tsx draws them): the few controls that matter right now, said the same
 * way as the Controls list in the menu. Pure, so the wording can be tested.
 */
export interface HintInput {
  /** A controller is in the left hand; false means tracked hands, which steer with a closed fist (controls/fist.ts). */
  controller: boolean;
  /** Seated at a card table: no walking, running, jumping or teleporting. */
  seated: boolean;
  /** Seated on one of the house's chairs, sofas or loungers instead: walking or jumping stands up. */
  chair: boolean;
  /** The main hand: its stick turns, the other hand's stick moves. */
  dominant: "left" | "right";
  /** "smooth" is Walk and teleport; "teleport" is Teleport only. */
  locomotion: "smooth" | "teleport";
  /** Jumping is switched on in the comfort settings. */
  jump: boolean;
}

export function hintLines({ controller, seated, chair, dominant, locomotion, jump }: HintInput): string[] {
  const move = dominant === "right" ? "Left" : "Right";
  const turn = dominant === "right" ? "Right" : "Left";
  if (!controller) {
    if (chair) return [`Push your ${move.toLowerCase()} fist${locomotion === "teleport" ? " forward" : ""}, or pinch at the sign: stand up`, "Point and pinch: press what the ray points at", "Pinch at a thing you touch: take it", "Menu button beside you: settings, leave"];
    // A pinch is a tracked hand's grip and trigger at once.
    return seated
      ? ["Pinch at a card, pile or token: take it", "Open your fingers over a drop zone: place it", "Point and pinch: press what the ray points at", "Menu button beside you: settings, leave"]
      : [
          "Point and pinch: press buttons and chairs",
          "Pinch at a thing you touch: take it",
          locomotion === "smooth" ? `${move} fist: push it to walk, far to run` : `${move} fist forward, then open it: teleport`,
          `${turn} fist: push it sideways to turn`,
          `${turn} fist forward, then open it: teleport`,
          ...(jump ? [`${turn} fist, lifted quickly: jump`] : []),
          "Menu button beside you: settings, leave",
        ];
  }
  // Jump is the main hand's lower face button (controls/Player.tsx).
  const jumpKey = dominant === "right" ? "A" : "X";
  if (chair) {
    return [
      `Move to stand up: ${move} stick${locomotion === "teleport" ? " forward" : ""}, or ${jumpKey}`,
      "Grip: take what that hand touches",
      "Trigger: press what the ray points at",
      `${turn} stick: turn. Stick click: recentre`,
      "Menu button: menu    Y: hide these hints",
    ];
  }
  if (seated) {
    return [
      "Grip: take the card, pile or token you touch",
      "Let go over a drop zone: place it. Elsewhere: it goes back",
      "Trigger: press what the ray points at",
      "Trigger held on a card: carry it from afar",
      `${turn} stick: turn. Stick click: recentre`,
      "B: put back what you carry",
      "Menu button: menu    Y: hide these hints",
    ];
  }
  return [
    "Grip: take what that hand touches",
    "Trigger: press what the ray points at",
    locomotion === "smooth" ? `${move} stick: walk. Click it: run` : `${move} stick forward, let go: teleport`,
    `${turn} stick: turn. Forward, let go: teleport`,
    jump ? `${jumpKey}: jump    B: cancel` : "B: cancel",
    "Menu button: menu    Y: hide these hints",
  ];
}
