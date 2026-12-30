import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useAwake } from "../../client/src/state/awake";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const locks: { released: boolean; release: () => Promise<void> }[] = [];
const request = vi.fn(async () => {
  const lock = { released: false, release: async () => void (lock.released = true) };
  locks.push(lock);
  return lock;
});

afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "wakeLock");
  locks.length = 0;
  request.mockClear();
});

it("keeps the screen on in a room, asks again after the page was hidden, and lets go on leaving", async () => {
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
  const { rerender } = renderHook(({ on }) => useAwake(on), { initialProps: { on: false } });
  await settle();
  expect(request).not.toHaveBeenCalled();

  rerender({ on: true });
  await settle();
  document.dispatchEvent(new Event("pointerdown"));
  await settle();
  expect(request).toHaveBeenCalledTimes(1); // already held

  locks[0].released = true; // what the browser does when the page is hidden
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(request).toHaveBeenCalledTimes(2);

  rerender({ on: false });
  expect(locks[1].released).toBe(true);
  document.dispatchEvent(new Event("visibilitychange"));
  await settle();
  expect(request).toHaveBeenCalledTimes(2);
});

it("lets go of a lock that arrives after leaving, and shrugs off a refusal or a browser without one", async () => {
  renderHook(() => useAwake(true)).unmount();
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
  renderHook(() => useAwake(true)).unmount();
  await settle();
  expect(locks.map((lock) => lock.released)).toEqual([true]);
  request.mockRejectedValueOnce(new Error("low battery"));
  renderHook(() => useAwake(true));
  await settle();
  expect(locks).toHaveLength(1);
});
