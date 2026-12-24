/**
 * What a player sees of a match: their own hands in a headset, their own score by their cards, and the end of the game
 * told to everyone at the table. Pictures go to client/.e2e-screens/feel-*.png.
 */
import { expect, test, type Page } from "@playwright/test";
import { tableSpot } from "../../client/src/world/layout";
import { closeAll, enter, playToResults, problems, settle, shoot, tableOf, worldOf } from "./helpers";
import { button, carried, cues, enterHeadset, frames, gripOn, myTurn, park, point, readyAndStart, sitWithRay } from "./headset";

test.beforeEach(() => void (problems.length = 0));

const picture = (page: Page, name: string) => page.screenshot({ path: `client/.e2e-screens/feel-${name}.png` });
/** Tips the emulated head down by this many radians. */
const lookDown = (page: Page, angle: number) =>
  page.evaluate((a) => void (window as unknown as { __xr: { quaternion: { set(x: number, y: number, z: number, w: number): void } } }).__xr.quaternion.set(Math.sin(-a / 2), 0, 0, Math.cos(a / 2)), angle);
const inScene = (page: Page, name: string) =>
  page.evaluate((n) => !!(window as unknown as { __mansion: { three(): { scene: { getObjectByName(n: string): unknown } } } }).__mansion.three().scene.getObjectByName(n), name);

test("in a headset my controllers are hands that close on a card, and my own score stands by my cards", async ({ browser }) => {
  test.setTimeout(420_000);
  const page = await enterHeadset(browser, "Hands");
  await point(page, "left", [-0.13, 1.42, -0.42], [0.1, 0, -1]);
  await point(page, "right", [0.13, 1.42, -0.42], [-0.1, 0, -1]);
  await frames(page, 3);
  expect(await inScene(page, "hand-left")).toBe(true);
  expect(await inScene(page, "hand-right")).toBe(true);
  await picture(page, "hands-open");
  await park(page, "left");
  await park(page, "right");

  await sitWithRay(page, tableSpot("spades-1"), "right");
  await readyAndStart(page, "spades-1", "left", "right");
  const table = await myTurn(page, "bidding");
  expect(await worldOf(page, "my-plate")).not.toBeNull();
  await lookDown(page, 0.35);
  await frames(page, 4);
  await picture(page, "my-score-vr");
  await gripOn(page, "right", `card-${table.hand[6]}`);
  await button(page, "right", "squeeze", 1);
  await expect.poll(() => carried(page).then((all) => all.length)).toBe(1);
  await frames(page, 4);
  await picture(page, "hand-holding");
  await button(page, "right", "squeeze", 0);
  await closeAll([page]);
  expect(problems).toEqual([]);
});

test("the end of a game: gold words over the table, confetti, a fanfare, and my own score on the panel all along", async ({ browser }) => {
  test.setTimeout(420_000);
  const { page } = await enter(browser, "Ana", undefined, true);
  await page.getByTestId("table-bid-whist-1").click();
  await page.getByTestId("sit-0").click();
  await page.getByTestId("ready").click();
  await page.getByTestId("start").click();
  await expect(page.getByTestId("my-score")).toBeVisible();
  await settle(page, 1500);
  await shoot(page, "feel-my-score");
  expect((await cues(page)).filter(({ cue }) => cue === "over")).toHaveLength(0);

  await playToResults("bid-whist", [page, null, null, null], page);
  expect((await tableOf(page))?.phase).toBe("game-over");
  await expect.poll(() => inScene(page, "confetti")).toBe(true);
  expect((await cues(page)).filter(({ cue }) => cue === "over")).toHaveLength(1);
  await settle(page, 1500);
  await picture(page, "game-over");
  // The party ends; the result stays.
  await expect.poll(() => inScene(page, "confetti")).toBe(false);
  await shoot(page, "feel-result");
  await closeAll([page]);
  expect(problems).toEqual([]);
});
