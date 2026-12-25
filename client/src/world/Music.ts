/**
 * The party's music: an original groove synthesised live with WebAudio
 * oscillators and noise. No samples and no existing tune; the patterns below
 * were written for this project. Each theme has its own feel.
 *
 * useMusic() (called by World) starts playing only after the first tap or key
 * press, follows the local store's music switch, volume and theme, and places
 * the sound at the music booth so it gets louder as you walk toward it.
 *
 * One track plays at a time (musicPlayer): a change of theme fades the old groove
 * right out, and only then does the new one begin, from its first bar. Steps a busy
 * or sleeping page missed are left out, never played late on top of the current ones.
 */
import { useEffect } from "react";
import { local, type Theme } from "../state/local";
import { obstacles } from "./layout";

export interface Groove {
  bpm: number;
  /** How late every second sixteenth is played, as a fraction of a step. */
  swing: number;
  /** Sixteen steps to the bar. */
  kick: number[];
  snap: number[];
  hat: number[];
  /** Steps on which the chord is struck. */
  stabs: number[];
  /** Steps each chord is held, like an organ's; left out, it is a short stab. */
  hold?: number;
  /** Semitones above the bar's root, or null for a rest. */
  bass: (number | null)[];
  /** Four bars: the bass root and the chord, as MIDI notes. */
  bars: { root: number; chord: number[] }[];
}

const _ = null;

export const GROOVES: Record<Theme, Groove> = {
  // A laid-back, sunny afternoon shuffle.
  july4: {
    bpm: 92,
    swing: 0.14,
    kick: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    snap: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1],
    stabs: [2, 7, 10],
    bass: [0, _, _, 0, _, _, 7, _, 0, _, _, _, 12, _, 10, _],
    bars: [
      { root: 41, chord: [65, 69, 72, 76] },
      { root: 40, chord: [64, 67, 71, 74] },
      { root: 38, chord: [62, 65, 69, 72] },
      { root: 43, chord: [62, 65, 67, 72] },
    ],
  },
  // A brighter late-night four-on-the-floor.
  newyear: {
    bpm: 112,
    swing: 0,
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snap: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    stabs: [0, 3, 6, 11],
    bass: [0, _, 0, _, _, 0, _, 12, 0, _, 0, _, _, 7, _, 10],
    bars: [
      { root: 45, chord: [60, 64, 67, 71] },
      { root: 41, chord: [60, 64, 65, 69] },
      { root: 38, chord: [60, 64, 65, 69] },
      { root: 40, chord: [62, 64, 69, 71] },
    ],
  },
  // A quiet morning: held organ chords, a slow bass and hardly any drum.
  mlk: {
    bpm: 76,
    swing: 0,
    kick: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    snap: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    hat: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    stabs: [0],
    hold: 16,
    bass: [0, _, _, _, _, _, 7, _, 12, _, _, _, _, _, 7, _],
    bars: [
      { root: 44, chord: [60, 63, 68, 70] },
      { root: 37, chord: [60, 65, 68, 72] },
      { root: 41, chord: [60, 63, 67, 68] },
      { root: 39, chord: [58, 63, 65, 68] },
    ],
  },
};

const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** One note with a quick attack and an exponential fall, through an optional filter. */
function note(
  context: AudioContext,
  out: AudioNode,
  at: number,
  length: number,
  level: number,
  source: OscillatorNode | AudioBufferSourceNode,
  filter?: { type: BiquadFilterType; frequency: number },
): void {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  let tail: AudioNode = source;
  if (filter) {
    const node = context.createBiquadFilter();
    node.type = filter.type;
    node.frequency.value = filter.frequency;
    tail.connect(node);
    tail = node;
  }
  tail.connect(gain).connect(out);
  source.start(at);
  source.stop(at + length + 0.05);
}

/** A note held at one level like an organ pipe, with a soft start and end. */
function hold(context: AudioContext, out: AudioNode, at: number, length: number, level: number, source: OscillatorNode): void {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + 0.12);
  gain.gain.setValueAtTime(level, at + length);
  gain.gain.linearRampToValueAtTime(0, at + length + 0.3);
  source.connect(gain).connect(out);
  source.start(at);
  source.stop(at + length + 0.35);
}

function playStep(context: AudioContext, out: AudioNode, noise: AudioBuffer, groove: Groove, step: number, at: number, stepLength: number): void {
  const i = step % 16;
  const bar = groove.bars[Math.floor(step / 16) % groove.bars.length];
  const tone = (type: OscillatorType, frequency: number) => {
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, at);
    return oscillator;
  };
  const hiss = () => {
    const source = context.createBufferSource();
    source.buffer = noise;
    return source;
  };
  if (groove.kick[i]) {
    const kick = tone("sine", 120);
    kick.frequency.exponentialRampToValueAtTime(45, at + 0.12);
    note(context, out, at, 0.25, 0.9, kick);
  }
  if (groove.snap[i]) note(context, out, at, 0.12, 0.3, hiss(), { type: "bandpass", frequency: 1800 });
  if (groove.hat[i]) note(context, out, at, 0.05, 0.12, hiss(), { type: "highpass", frequency: 7000 });
  const bass = groove.bass[i];
  if (bass !== null) note(context, out, at, stepLength * (groove.hold ? 6 : 1.8), 0.5, tone("triangle", hertz(bar.root + bass)), { type: "lowpass", frequency: 500 });
  if (groove.stabs.includes(i)) {
    for (const midi of bar.chord) {
      if (groove.hold) {
        // Two pipes to a key: the note and, softer, its octave.
        hold(context, out, at, stepLength * groove.hold, 0.055, tone("sine", hertz(midi)));
        hold(context, out, at, stepLength * groove.hold, 0.02, tone("sine", hertz(midi + 12)));
      } else note(context, out, at, stepLength * 2.5, 0.07, tone("triangle", hertz(midi)), { type: "lowpass", frequency: 1400 });
    }
  }
}

/** Seconds for a track to fade out; the next one begins as it reaches silence. */
export const FADE_S = 0.5;

/** Plays one groove at a time into `out`. Call pump often; it queues a quarter of a second ahead of the clock. */
export function musicPlayer(context: AudioContext, out: AudioNode, noise: AudioBuffer): { pump(theme: Theme): void; stop(): void } {
  let track: { theme: Theme; level: GainNode } | null = null;
  let step = 0;
  let nextAt = 0;
  const stop = () => {
    if (!track) return;
    // Notes already queued go through this track's own level, so they go quiet with it.
    const { gain } = track.level;
    gain.setValueAtTime(gain.value, context.currentTime);
    gain.linearRampToValueAtTime(0, context.currentTime + FADE_S);
    track = null;
  };
  const pump = (theme: Theme) => {
    const now = context.currentTime;
    const groove = GROOVES[theme];
    const stepLength = 60 / groove.bpm / 4;
    if (track?.theme !== theme) {
      stop();
      const level = context.createGain();
      level.connect(out);
      track = { theme, level };
      step = 0;
      nextAt = now + FADE_S;
    }
    const missed = Math.max(0, Math.ceil((now - nextAt) / stepLength));
    step = (step + missed) % 64;
    nextAt += missed * stepLength;
    while (nextAt < now + 0.25) {
      playStep(context, track!.level, noise, groove, step, nextAt + (step % 2 ? groove.swing * stepLength : 0), stepLength);
      step = (step + 1) % 64;
      nextAt += stepLength;
    }
  };
  return { pump, stop };
}

export function useMusic(): void {
  useEffect(() => {
    if (typeof AudioContext === "undefined") return;
    const booth = obstacles.find((o) => o.kind === "dj-booth")!.rect;
    let context: AudioContext | null = null;
    let master: GainNode | null = null;
    let player: ReturnType<typeof musicPlayer> | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let woken = false;

    const apply = () => {
      const { comfort, playerPose, xrActive } = local.getState();
      if (!woken) return;
      // A page in the background is quiet, so two tabs of the game never play over each other; a headset's page may be behind others.
      if (!comfort.music || (document.hidden && !xrActive)) {
        if (!timer) return;
        clearInterval(timer);
        timer = null;
        player?.stop();
        setTimeout(() => void (timer || context?.state !== "running" || context.suspend()), FADE_S * 1000);
        return;
      }
      if (!context) {
        context = new AudioContext();
        master = context.createGain();
        const panner = context.createPanner();
        panner.panningModel = "equalpower";
        panner.refDistance = 6;
        panner.rolloffFactor = 0.7;
        panner.positionX.value = (booth.x0 + booth.x1) / 2;
        panner.positionY.value = 1.2;
        panner.positionZ.value = (booth.z0 + booth.z1) / 2;
        master.connect(panner).connect(context.destination);
        const noise = context.createBuffer(1, context.sampleRate / 4, context.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
        player = musicPlayer(context, master, noise);
      }
      master!.gain.value = comfort.musicVolume * 0.6;
      if (playerPose) {
        const { listener } = context;
        // The ears turn with the head: in VR the pose's ry is the body, and the head's yaw is relative to it.
        const yaw = playerPose.ry + (playerPose.head?.yaw ?? 0);
        // Older Firefox has only the method form.
        if (listener.positionX) {
          listener.positionX.value = playerPose.x;
          listener.positionY.value = 1.6;
          listener.positionZ.value = playerPose.z;
          listener.forwardX.value = -Math.sin(yaw);
          listener.forwardZ.value = -Math.cos(yaw);
        } else {
          listener.setPosition(playerPose.x, 1.6, playerPose.z);
          listener.setOrientation(-Math.sin(yaw), 0, -Math.cos(yaw), 0, 1, 0);
        }
      }
      if (!timer) {
        void context.resume();
        timer = setInterval(() => player!.pump(local.getState().theme), 100);
      }
    };

    // Browsers only allow sound after the person has touched the page.
    const wake = () => {
      woken = true;
      apply();
    };
    window.addEventListener("pointerdown", wake);
    window.addEventListener("keydown", wake);
    document.addEventListener("visibilitychange", apply);
    const unsubscribe = local.subscribe(apply);
    // Joining the room was already a tap, so the music can usually start at once.
    if (navigator.userActivation?.hasBeenActive) wake();
    return () => {
      window.removeEventListener("pointerdown", wake);
      window.removeEventListener("keydown", wake);
      document.removeEventListener("visibilitychange", apply);
      unsubscribe();
      if (timer) clearInterval(timer);
      void context?.close();
    };
  }, []);
}
