import { useEffect } from "react";

/**
 * Keeps the screen on while `on`, where the browser allows it: a phone that locks drops the connection, and the seat with
 * it. The browser lets go whenever the page is hidden, so it is asked again on coming back, and on a press in case it
 * wanted one first. A refusal (low battery, an insecure page) changes nothing.
 */
export function useAwake(on: boolean): void {
  useEffect(() => {
    if (!on || !("wakeLock" in navigator)) return;
    let live = true;
    let lock: WakeLockSentinel | null = null;
    const held = (): boolean => lock !== null && !lock.released;
    async function ask(): Promise<void> {
      if (document.visibilityState !== "visible" || held()) return;
      try {
        const got = await navigator.wakeLock.request("screen");
        // Left the room, or another ask won, while this one was on its way.
        if (!live || held()) await got.release();
        else lock = got;
      } catch {
        // The screen simply follows the phone's own setting.
      }
    }
    void ask();
    document.addEventListener("visibilitychange", ask);
    document.addEventListener("pointerdown", ask);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", ask);
      document.removeEventListener("pointerdown", ask);
      void lock?.release().catch(() => {});
    };
  }, [on]);
}
