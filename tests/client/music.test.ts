/**
 * The party music (client/src/world/Music.ts): never two tracks at once, and never a pile of late notes. A stand-in for
 * the browser's audio writes down when each sound starts and the level it goes through.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { FADE_S, GROOVES, musicPlayer } from "../../client/src/world/Music";

interface Level {
  fade: { from: number; to: number } | null;
}
let now = 0;
let sounds: { at: number; level: Level; frequency: number; stop?: number }[] = [];
const param = () => ({ value: 1, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {}, linearRampToValueAtTime: () => {} });

/** Every node passes on what it is connected to, so a sound finds the track level it was sent through. */
function audio() {
  const node = (extra: object = {}) => {
    const self: Record<string, unknown> = { frequency: param(), gain: param(), next: null, ...extra };
    self.connect = (to: unknown) => (self.next = to);
    return self;
  };
  const source = () => {
    const self = node();
    const sound = { at: 0, level: null as unknown as Level, frequency: 0, stop: 0 };
    self.frequency = { ...param(), setValueAtTime: (to: number) => (sound.frequency = to) };
    self.start = (at: number) => {
      let level = self as Record<string, unknown>;
      while (level.next !== out) level = level.next as Record<string, unknown>;
      sounds.push(Object.assign(sound, { at, level: level as unknown as Level }));
    };
    self.stop = (at: number) => (sound.stop = at);
    return self;
  };
  const out = node();
  const context = {
    get currentTime() {
      return now;
    },
    createGain() {
      const self = node({ fade: null });
      self.gain = { ...param(), linearRampToValueAtTime: (_: number, to: number) => (self.fade = { from: now, to }) };
      return self;
    },
    createOscillator: source,
    createBufferSource: source,
    createBiquadFilter: () => node(),
  };
  return musicPlayer(context as unknown as AudioContext, out as unknown as AudioNode, {} as AudioBuffer);
}

beforeEach(() => {
  now = 0;
  sounds = [];
});

describe("party music", () => {
  it("fades one track right out before the next begins, however fast the themes are changed", () => {
    const player = audio();
    const themes = Object.keys(GROOVES) as (keyof typeof GROOVES)[];
    // Three seconds of each, then one change on every pump.
    for (let i = 0; i < 90 + 12; i++) {
      player.pump(themes[(i < 90 ? Math.floor(i / 30) : i) % themes.length]);
      now += 0.1;
    }
    const tracks = [...new Set(sounds.map((sound) => sound.level))];
    expect(tracks.length).toBeGreaterThan(2);
    tracks.slice(1).forEach((track, i) => {
      const begins = Math.min(...sounds.filter((sound) => sound.level === track).map((sound) => sound.at));
      expect(tracks[i].fade, `track ${i} was faded`).not.toBeNull();
      expect(begins).toBeGreaterThanOrEqual(tracks[i].fade!.to - 1e-9);
    });
  });

  it("after a minute asleep it goes on from the current beat: the missed notes are not all played at once", () => {
    const player = audio();
    player.pump("july4");
    now = FADE_S;
    player.pump("july4");
    sounds = [];
    now = 60;
    player.pump("july4");
    expect(sounds.length).toBeGreaterThan(0);
    // A quarter of a second of this groove is at most a few steps of a few sounds each.
    expect(sounds.length).toBeLessThan(20);
    expect(Math.min(...sounds.map((sound) => sound.at))).toBeGreaterThanOrEqual(60);
  });

  it("holds each organ chord for the bar, through the track's own level, so a change of theme takes it away too", () => {
    const player = audio();
    for (; now < 4; now += 0.1) player.pump("mlk");
    const bar = (60 / GROOVES.mlk.bpm) * 4;
    // Four notes, each with its octave, on the first beat of a bar.
    const chords = sounds.filter((sound) => sound.frequency > 230);
    expect(chords.length).toBe(16);
    for (const chord of chords) expect(chord.stop! - chord.at).toBeGreaterThan(bar);
    player.pump("july4");
    expect(new Set(chords.map((chord) => chord.level)).size).toBe(1);
    expect(chords[0].level.fade!.to).toBeCloseTo(now + FADE_S);
  });

  it("turned off, the track fades and nothing more is queued until it starts again from silence", () => {
    const player = audio();
    for (; now < 2; now += 0.1) player.pump("newyear");
    const [track] = sounds.map((sound) => sound.level);
    player.stop();
    expect(track.fade!.to).toBeCloseTo(now + FADE_S);
    const before = sounds.length;
    const again = now;
    player.pump("newyear");
    now += FADE_S;
    player.pump("newyear");
    expect(sounds.slice(before).every((sound) => sound.level !== track && sound.at >= again + FADE_S - 1e-9)).toBe(true);
  });
});
