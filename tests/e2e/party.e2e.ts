/**
 * The backyard party as a player walks into it: every guest is there and walks on moving legs, the chairs can be sat on, and
 * a bag thrown at the board is seen by the others. The day's third theme is walked through too.
 * Pictures for a person to judge go to client/.e2e-screens/party/.
 */
import { writeFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { STARTING_LOOKS } from "../../shared/avatar";
import { sitSpot } from "../../client/src/world/chairs";
import { tableSpot } from "../../client/src/world/layout";
import { WALKERS, type Pose } from "../../shared/protocol";
import { GUESTS } from "../../client/src/world/guests";
import { CAPTIONS } from "../../client/src/world/tribute";
import { closeAll, enter, ownServer, problems, screenOf, settle } from "./helpers";

await ownServer({ WALKERS: String(WALKERS) });
test.beforeEach(() => void (problems.length = 0));

interface Hooks {
  avatars(): { memberId: string; animated: number; detail: string }[];
  three(): { gl: { info: { render: { calls: number; triangles: number } } } };
}

async function goTo(page: Page, pose: Pose): Promise<void> {
  await page.evaluate((p) => window.__mansion.teleport(p), pose);
  await page.waitForFunction((p) => {
    const at = window.__mansion.local.getState().playerPose;
    return at !== null && Math.hypot(at.x - p.x, at.z - p.z) < 0.05;
  }, pose);
}
const facing = (x: number, z: number, tx: number, tz: number): Pose => ({ x, z, ry: Math.atan2(x - tx, z - tz) });
const guestsOf = (page: Page) => page.evaluate(() => (window.__mansion as unknown as Hooks).avatars().filter((a) => a.memberId.startsWith("guest-")));

const VIEWS: [name: string, pose: Pose][] = [
  ["yard", facing(0, -19.5, 0, -30)],
  ["grills", facing(-17.5, -28, -20.3, -24.5)],
  ["grill", facing(-18.6, -22.3, -20, -23.6)],
  ["picnic", facing(-10.8, -26.6, -12.5, -24.5)],
  ["sofa", facing(-2.2, -21.4, -3.6, -24.2)],
  ["dance", facing(0, -23, 4, -26)],
  ["pool", facing(-2, -29, -8, -34)],
  ["toss", facing(9.3, -29.5, 12, -36)],
  ["race", facing(1, -28.5, 4, -36)],
  ["lawn", facing(18, -27, 18, -38)],
];

test("the backyard is full of guests who walk on moving legs", async ({ browser }) => {
  const { page } = await enter(browser, "Guest", undefined, true, false);
  await goTo(page, VIEWS[0][1]);
  await expect.poll(async () => (await guestsOf(page)).length).toBe(GUESTS.length);
  const before = await guestsOf(page);
  await settle(page, 1500);
  const after = await guestsOf(page);
  // Only figures in view are posed; tests/client/party.test.ts checks that the legs of every walking guest move.
  const posed = after.filter((guest) => guest.animated > before.find((was) => was.memberId === guest.memberId)!.animated);
  expect(posed.length).toBeGreaterThan(5);
  for (const [name, pose] of VIEWS) {
    await goTo(page, pose);
    await settle(page, 900);
    await page.screenshot({ path: `client/.e2e-screens/party/${name}.png` });
    console.log(name, JSON.stringify(await page.evaluate(() => (window.__mansion as unknown as Hooks).three().gl.info.render)));
  }
  await closeAll([page]);
  expect(problems).toEqual([]);
});

/** Turns the captured look by this many pixels, as a mouse would. */
const look = (page: Page, x: number, y: number) => page.evaluate(([dx, dy]) => (window.__mansion as unknown as { look(x: number, y: number): void }).look(dx, dy), [x, y]);
const seated = (page: Page) => page.evaluate(() => window.__mansion.local.getState().seated);
const tosses = (page: Page) => page.evaluate(() => (window.__mansion.getState() as unknown as { tosses: { memberId: string; bag: number }[] }).tosses);

test("a player sits on a free seat and walks off it again", async ({ browser }) => {
  const { page } = await enter(browser, "Sitter", undefined, true, false);
  // The east sofa of the yard is free: guests sit on the west one.
  await goTo(page, facing(3.5, -20.6, 3.5, -24.5));
  await settle(page, 800);
  const pin = await page.evaluate(() => {
    const pins = (window.__mansion as unknown as { three(): { scene: import("three").Scene } }).three().scene.getObjectByName("seat-pins") as import("three").InstancedMesh;
    const all = Array.from({ length: pins.count }, (_, i) => Array.from(pins.instanceMatrix.array.slice(i * 16 + 12, i * 16 + 15)));
    return all.find(([x, , z]) => Math.abs(x - 3.5) < 1.2 && z < -23.5) ?? null;
  });
  expect(pin).not.toBeNull();
  const at = await screenOf(page, [pin![0], pin![1] + 0.18, pin![2]]);
  await page.mouse.move(at.x, at.y);
  await settle(page, 400);
  await page.screenshot({ path: "client/.e2e-screens/party/pins.png" });
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => seated(page)).toMatchObject({ x: expect.closeTo(pin![0], 3), z: expect.closeTo(pin![2], 3) });
  await settle(page, 900);
  await page.screenshot({ path: "client/.e2e-screens/party/seated.png" });
  await page.keyboard.down("w");
  await expect.poll(() => seated(page)).toBeNull();
  await page.keyboard.up("w");
  await closeAll([page]);
  expect(problems).toEqual([]);
});

/**
 * One low picture beside each sitter's knees, four to a sheet, taken with a camera of its own: from eye height a table or a
 * neighbour hides half the legs. `out` and `side` are how far in front of the hips and beside them it stands.
 */
async function closeUps(page: Page, name: string, seats: { x: number; z: number; ry: number; side: number }[], out: number): Promise<void> {
  const url = await page.evaluate(
    ({ seats, out }) => {
      const { gl, scene, camera } = (window.__mansion as unknown as { three(): import("@react-three/fiber").RootState }).three();
      const sheet = Object.assign(document.createElement("canvas"), { width: 1280, height: Math.ceil(seats.length / 2) * 400 });
      const eye = camera.clone();
      for (const [i, { x, z, ry, side }] of seats.entries()) {
        const [fx, fz] = [-Math.sin(ry), -Math.cos(ry)];
        eye.position.set(x + fx * out - fz * side, 0.62, z + fz * out + fx * side);
        eye.lookAt(x + fx * 0.22, 0.36, z + fz * 0.22);
        eye.updateMatrixWorld();
        gl.render(scene, eye);
        sheet.getContext("2d")!.drawImage(gl.domElement, (i % 2) * 640, Math.floor(i / 2) * 400, 640, 400);
      }
      return sheet.toDataURL("image/png");
    },
    { seats, out },
  );
  writeFileSync(`client/.e2e-screens/party/legs-${name}.png`, Buffer.from(url.split(",")[1], "base64"));
}

test("people of every size sit on every kind of seat, for a person to judge their legs", async ({ browser }) => {
  test.setTimeout(240_000);
  const { page, code } = await enter(browser, "Viewer", undefined, true, false);
  const bodies = [STARTING_LOOKS[4], STARTING_LOOKS[3], { ...STARTING_LOOKS[5], height: "shortest" as const }, { ...STARTING_LOOKS[1], height: "tallest" as const }];
  const people: Page[] = [];
  for (const [i, look] of bodies.entries()) {
    const { page: person } = await enter(browser, `Sitter ${i + 1}`, code);
    expect(await person.evaluate((l) => (window.__mansion as unknown as { net: { setLook(l: unknown): Promise<{ ok: boolean }> } }).net.setLook(l), look)).toMatchObject({ ok: true });
    people.push(person);
  }
  const groups: [name: string, seats: string[], view: Pose][] = [
    ["foyer-bench", ["foyer-0", "foyer-1"], facing(-4.1, 12.3, -5.5, 10.6)],
    ["gallery-bench", ["gallery-bench-0-0", "gallery-bench-0-1"], facing(-5.6, 2.6, -7.2, 1)],
    ["gallery-chairs", ["gallery-0-0", "gallery-0-1", "gallery-0-2", "gallery-0-3"], facing(-3.4, -12.2, -5, -14.4)],
    ["kitchen-stools", ["stool-1", "stool-2", "stool-3", "stool-4"], facing(17.6, -6.4, 15.3, -8.4)],
    ["family-table", ["family-0", "family-1", "family-3", "family-4"], facing(17.4, -2.4, 19.4, -4.4)],
    ["lounge-sofa", ["tonk-lounge-sofa-0", "tonk-lounge-sofa-1", "tonk-lounge-sofa-2", "tonk-lounge-pouffe-0"], { x: 0, z: 0, ry: 0 }],
    ["yard-sofa", ["yard-sofa-1-0", "yard-sofa-1-1", "yard-sofa-1-2", "yard-pouffe-1-1"], facing(1.6, -21.5, 3.5, -24)],
    ["picnic", ["picnic-0-1", "picnic-1-2"], facing(-10.4, -26.4, -12, -24.5)],
    ["loungers", ["lounger-2", "lounger-3"], facing(-7.6, -26.9, -7.6, -30)],
  ];
  const sofa = sitSpot("tonk-lounge-sofa-1");
  groups.find(([name]) => name === "lounge-sofa")![2] = facing(sofa.x + 2.9, sofa.z + 2.1, sofa.x + 0.4, sofa.z);
  let pitch = 0;
  for (const [name, seats, view] of groups) {
    for (const [i, id] of seats.entries()) {
      const { x, z, ry } = sitSpot(id);
      await people[i].evaluate((pose) => (window.__mansion as unknown as { net: { sendPose(pose: unknown): void } }).net.sendPose(pose), { x, z, ry });
    }
    await goTo(page, view);
    if (!pitch) await look(page, 0, (pitch = 170));
    await settle(page, 1500);
    await page.screenshot({ path: `client/.e2e-screens/party/seat-${name}.png` });
    const open = /bench|sofa|loungers/.test(name);
    await closeUps(page, name, seats.map((id) => ({ ...sitSpot(id), side: open ? 0.8 : 0.95 })), open ? 1.1 : 0.45);
  }
  for (const [seat, person] of people.entries()) {
    await person.getByTestId("table-spades-1").click();
    await person.getByTestId(`sit-${seat}`).click();
  }
  const table = tableSpot("spades-1");
  for (const [n, dx, dz] of [[1, 2.1, 0.9], [2, -0.9, 2.1]] as const) {
    await goTo(page, facing(table.x + dx, table.z + dz, table.x, table.z));
    await settle(page, 1500);
    await page.screenshot({ path: `client/.e2e-screens/party/seat-cards-${n}.png` });
  }
  // The host's stand is between seats 0 and 3: each is looked at from its other side.
  await closeUps(page, "cards", table.seats.map((seat, i) => ({ ...seat, side: i === 3 ? 0.95 : -0.95 })), 0.45);
  await closeAll([page, ...people]);
  expect(problems).toEqual([]);
});

test("a player takes a bag and throws it at the board, and the other people in the room see it", async ({ browser }) => {
  const { page, code } = await enter(browser, "Thrower", undefined, true, false);
  const { page: other } = await enter(browser, "Watcher", code);
  await goTo(page, facing(10.9, -30, 10.2, -30.9));
  await look(page, 0, 260);
  await settle(page, 500);
  await page.screenshot({ path: "client/.e2e-screens/party/bags.png" });
  const stand = await screenOf(page, "toss-stand");
  await page.mouse.click(stand.x, stand.y);
  await goTo(page, facing(10.9, -30, 12, -39));
  await settle(page, 400);
  await page.mouse.move(640, 420);
  await page.mouse.down();
  await settle(page, 700);
  await page.screenshot({ path: "client/.e2e-screens/party/power.png" });
  await page.mouse.up();
  await expect.poll(async () => (await tosses(page)).length).toBe(1);
  await expect.poll(async () => (await tosses(other)).length).toBe(1);
  expect((await tosses(other))[0].memberId).toBe((await tosses(page))[0].memberId);
  await settle(page, 2500);
  await page.screenshot({ path: "client/.e2e-screens/party/thrown.png" });
  await closeAll([page, other]);
  expect(problems).toEqual([]);
});

test("Dr. King Day dresses the house", async ({ browser }) => {
  const { page } = await enter(browser, "Visitor", undefined, true, false);
  await page.evaluate(() => window.__mansion.local.set({ theme: "mlk" }));
  const onTheWalls = () =>
    page.evaluate(() => {
      const names: string[] = [];
      (window as unknown as { __mansion: { three(): { scene: { traverse(each: (object: { name: string }) => void): void } } | undefined } }).__mansion.three()?.scene.traverse(({ name }) => {
        if (/^(art-|tribute-words)/.test(name)) names.push(name);
      });
      return names.sort();
    });
  // His six pictures in place of the house's own two, the banners and the board of things to do.
  await expect.poll(async () => [...new Set(await onTheWalls())]).toEqual([...Object.keys(CAPTIONS).map((id) => `art-${id}`).sort(), "tribute-words"]);
  expect((await onTheWalls()).filter((name) => name === "tribute-words")).toHaveLength(2);
  const views: [string, Pose][] = [
    ["foyer", facing(0, 16.5, 0, 0)],
    ["portrait", facing(-5.5, 12.6, -5.5, 10.17)],
    ["gallery-west", facing(1, 1, -7.8, 0)],
    ["gallery-east", facing(-1, 1, 7.8, 0)],
    ["kitchen", facing(12, -4, 20, -10)],
    ["kitchen-peace", facing(12, -3, 12, -0.17)],
    ["kitchen-service", facing(20, -2.6, 20, -0.17)],
    ["kitchen-boycott", facing(21.6, -5, 23.8, -5)],
    ["kitchen-north", facing(14, -12.5, 13, -18)],
    ["lounge", facing(-10, -9, -20, -9)],
    ["yard", facing(0, -19.5, 0, -30)],
  ];
  for (const [name, pose] of views) {
    await goTo(page, pose);
    await settle(page, 700);
    await page.screenshot({ path: `client/.e2e-screens/party/king-${name}.png` });
  }
  await closeAll([page]);
  expect(problems).toEqual([]);
});
