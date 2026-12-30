/**
 * Moving with no controllers in an emulated headset (tests/e2e/headset.ts): a closed hand is a thumbstick, centred
 * where it closed. It says nothing about how a real hand is tracked, or how any of this feels.
 */
import { expect, test, type Page } from "@playwright/test";
import type { Pose } from "../../shared/protocol";
import { closeAll, problems } from "./helpers";
import { aim, click, enterHeadset, fist, frames, moveBy, park, point, rig, thumb, trackHands, type Side } from "./headset";

test.beforeEach(() => void (problems.length = 0));

const OPEN_FLOOR: Pose = { x: 0, z: 15.5, ry: 0 };

async function goTo(page: Page, pose: Pose): Promise<void> {
  await page.evaluate((p) => window.__mansion.teleport(p), pose);
  await expect.poll(() => rig(page).then((r) => Math.hypot(r.x - pose.x, r.z - pose.z) < 0.01 && r.grounded)).toBe(true);
}
/** Holds a hand out in front of the waist, pointing ahead and a little down, closes it and waits until it steers. */
async function closeFist(page: Page, hand: Side): Promise<void> {
  await point(page, hand, [hand === "left" ? -0.2 : 0.2, 1.2, -0.35], [0, -0.3, -1]);
  await frames(page, 2);
  await fist(page, hand, true);
  await frames(page, 12); // counted in frames: an emulated headset draws only a few a second
}
const menuOpen = (page: Page): Promise<boolean> => page.evaluate(() => (window.__mansion.local.getState() as unknown as { vrMenu: boolean }).vrMenu);
/** The smallest angle between two headings. */
const turned = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

test("bare hands: the left fist walks and runs, the right one turns, teleports and jumps, a thumb swipe turns, and a fist presses nothing", async ({ browser }) => {
  test.setTimeout(240_000);
  const page = await enterHeadset(browser, "Barehand");
  await trackHands(page, true);
  await park(page, "left");
  await park(page, "right");
  await goTo(page, OPEN_FLOOR);

  // A fist held still goes nowhere; pushed ahead it walks, pushed further it runs, opened it stops.
  await closeFist(page, "left");
  expect((await rig(page)).z).toBeCloseTo(OPEN_FLOOR.z, 2);
  await moveBy(page, "left", [0, 0, -0.13]);
  await expect.poll(() => rig(page).then((r) => r.z)).toBeLessThan(OPEN_FLOOR.z - 0.5);
  expect((await rig(page)).running).toBe(false);
  await moveBy(page, "left", [0, 0, -0.1]);
  await expect.poll(() => rig(page).then((r) => r.running)).toBe(true);
  await fist(page, "left", false);
  await expect.poll(() => rig(page).then((r) => r.running)).toBe(false);
  await frames(page, 8);
  const rest = await rig(page);
  await frames(page, 8);
  expect((await rig(page)).z).toBeCloseTo(rest.z, 3);
  await park(page, "left");

  // Pushed sideways, the right fist turns once, to that side.
  await goTo(page, OPEN_FLOOR);
  await closeFist(page, "right");
  await moveBy(page, "right", [0.13, 0, 0]);
  await expect.poll(() => rig(page).then((r) => turned(OPEN_FLOOR.ry, r.ry))).toBeLessThan(-0.3);
  const once = (await rig(page)).ry;
  await frames(page, 8);
  expect((await rig(page)).ry).toBeCloseTo(once, 5);
  await fist(page, "right", false);
  await frames(page, 4);

  // Pushed ahead it aims, and opening the hand goes there.
  await goTo(page, OPEN_FLOOR);
  await closeFist(page, "right");
  await moveBy(page, "right", [0, 0, -0.13]);
  await expect.poll(() => rig(page).then((r) => r.aiming && r.aimValid)).toBe(true);
  const mark = await rig(page);
  expect(OPEN_FLOOR.z - mark.aimZ).toBeGreaterThan(1);
  await fist(page, "right", false);
  await expect.poll(() => rig(page).then((r) => Math.hypot(r.x - mark.aimX, r.z - mark.aimZ))).toBeLessThan(0.05);

  // Lifted quickly it jumps.
  await goTo(page, OPEN_FLOOR);
  await closeFist(page, "right");
  await moveBy(page, "right", [0, 0.25, 0]);
  await expect.poll(() => rig(page).then((r) => r.grounded), { intervals: [20] }).toBe(false);
  await fist(page, "right", false);
  await expect.poll(() => rig(page).then((r) => r.grounded)).toBe(true);

  // An open hand's thumb swipe turns too.
  await goTo(page, OPEN_FLOOR);
  await thumb(page, "right", "swipe-left");
  await expect.poll(() => rig(page).then((r) => turned(OPEN_FLOOR.ry, r.ry))).toBeGreaterThan(0.3);

  // A fist on the Menu button presses nothing, even if the headset sees a pinch in it; the open hand's pinch does.
  await goTo(page, OPEN_FLOOR);
  await aim(page, "right", "vr-menu");
  await fist(page, "right", true);
  await frames(page, 8);
  await click(page, "right", "trigger");
  await frames(page, 4);
  expect(await menuOpen(page)).toBe(false);
  await fist(page, "right", false);
  await frames(page, 4);
  await aim(page, "right", "vr-menu");
  await click(page, "right", "trigger");
  await expect.poll(() => menuOpen(page)).toBe(true);

  await closeAll([page]);
  expect(problems).toEqual([]);
});
