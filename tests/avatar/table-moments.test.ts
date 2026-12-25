/**
 * What makes a table lively: the bots' moments during play and the cheer at the end (avatar/reactions.ts), my own hand
 * in VR (controls/handShape.ts), and who won and how I stand, in the words every page shows (ui/actions.ts). Whole
 * matches are played by the real engines and their bots, so the public views are the ones a page gets.
 */
import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { GAMES } from "../../server/games/index";
import type { Card } from "../../shared/cards";
import { STARTING_LOOKS } from "../../shared/avatar";
import type { GameId, GameView, Seat, SeatInfo, TableId, TableSnapshot, TableSummary } from "../../shared/protocol";
import { buildFigure, JOINT_NAMES } from "../../client/src/avatar/figure";
import { measure } from "../../client/src/avatar/measure";
import { ACT_MS, actNow, animate, newRig, type Act } from "../../client/src/avatar/motion";
import { encore, watchHands, watchPlay } from "../../client/src/avatar/reactions";
import { handGeometry } from "../../client/src/controls/handShape";
import { describeTable, matchWinners } from "../../client/src/ui/actions";
import { resultHeadline } from "../../client/src/tableui/helpers";

const TABLE_OF: Record<GameId, TableId> = { tonk: "tonk-1", spades: "spades-1", "bid-whist": "bid-whist-1" };
const GAME_LIST: GameId[] = ["tonk", "spades", "bid-whist"];

/** Every view seat 0 gets of one whole match between four bots. */
function matchOf(game: GameId, seed: number): GameView[] {
  let state32 = seed;
  const shuffle = (deck: Card[]): Card[] => {
    const out = [...deck];
    for (let i = out.length - 1; i > 0; i -= 1) {
      state32 = (state32 * 1664525 + 1013904223) % 0x100000000;
      const j = Math.floor((state32 / 0x100000000) * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  const engine = GAMES[game];
  const options = engine.checkOptions(undefined);
  let state = engine.newMatch(shuffle(engine.deck(options)), options);
  const views = [engine.viewFor(state, 0) as unknown as GameView];
  for (let step = 0; step < 6000 && state.phase !== "game-over"; step += 1) {
    state = state.phase === "hand-over" ? engine.nextHand(state, shuffle(engine.deck(options))) : engine.apply(state, state.turn, engine.chooseAction(engine.viewFor(state, state.turn)));
    views.push(engine.viewFor(state, 0) as unknown as GameView);
  }
  expect(state.phase).toBe("game-over");
  return views;
}

const person = (seat: number): SeatInfo => ({ occupant: seat ? "bot" : "human", memberId: seat ? null : "me", name: seat ? `Bot ${seat + 1}` : "Ana", ready: true, connected: true });
const describeAs = (game: GameId, view: GameView, you: Seat | null) =>
  describeTable({
    summary: { id: TABLE_OF[game], game, status: "playing", seats: [person(0), person(1), person(2), person(3)], host: null, managerId: "me", options: GAMES[game].checkOptions(undefined) } as TableSummary,
    snapshot: { tableId: TABLE_OF[game], game, revision: 1, you, view } as TableSnapshot,
    meId: you === null ? "host" : "me",
    selection: [],
  });

describe("the bots' moments during play", () => {
  const heart = (rank: string) => ({ id: `${rank}H`, suit: "hearts", rank });
  const spade = (rank: string) => ({ id: `${rank}S`, suit: "spades", rank });
  const trick = (cards: { id: string }[], winner: Seat, first: Seat = 0) => ({ plays: cards.map((card, i) => ({ seat: ((first + i) % 4) as Seat, card })), winner });
  const spadesView = (over: object = {}) =>
    ({ phase: "play", handNumber: 1, turn: 0, bids: [3, 3, 3, 3], spadesBroken: true, trick: [], lastTrick: null, options: { preset: "standard" }, ...over }) as unknown as GameView;

  it("flexes for a cut trick while the one whose lead was cut hides its face, and only grins for a plain one", () => {
    const cut = trick([heart("A"), heart("2"), spade("3"), heart("5")], 2);
    expect(watchPlay(spadesView(), spadesView({ lastTrick: cut }))).toEqual({ 2: "flex", 0: "facepalm" });
    const plain = trick([heart("4"), heart("K"), heart("3"), heart("5")], 1);
    expect(watchPlay(spadesView({ lastTrick: cut }), spadesView({ lastTrick: plain }))).toEqual({ 1: "grin" });
    // The same trick still lying there is no second moment.
    expect(watchPlay(spadesView({ lastTrick: cut }), spadesView({ lastTrick: cut }))).toEqual({});
  });

  it("counts a joker, and the 2 of diamonds where it is a spade, as the trump it plays as", () => {
    const joker = { id: "joker-big", suit: "joker", rank: 16 };
    const deuce = { id: "diamonds-2", suit: "diamonds", rank: 2 };
    const won = (view: object, cards: { id: string }[], winner: Seat) => watchPlay(spadesView(view), spadesView({ ...view, lastTrick: trick(cards, winner) }));
    const jokers = { options: { preset: "jokers" } };
    expect(won(jokers, [spade("A"), joker, spade("3"), spade("5")], 1)).toEqual({ 1: "grin" });
    expect(won(jokers, [deuce, spade("K"), joker, spade("5")], 2)).toEqual({ 2: "grin" });
    expect(won(jokers, [{ ...deuce, id: "diamonds-9" }, deuce, heart("3"), heart("5")], 1)).toEqual({ 1: "flex", 0: "facepalm" });
    expect(won({}, [{ ...deuce, id: "diamonds-9" }, heart("3"), { ...deuce, id: "diamonds-K" }, deuce], 2)).toEqual({ 2: "grin" });
    const whist = (trump: string | null) => ({ bids: undefined, contract: { level: 4, trump } });
    const bidWhist = (trump: string | null, cards: { id: string }[], winner: Seat) => {
      const view = (over: object = {}) => {
        const { bids: _, ...rest } = spadesView({ ...whist(trump), ...over }) as unknown as Record<string, unknown>;
        return rest as unknown as GameView;
      };
      return watchPlay(view(), view({ lastTrick: trick(cards, winner) }));
    };
    expect(bidWhist("spades", [spade("A"), joker, spade("3"), spade("5")], 1)).toEqual({ 1: "grin" });
    expect(bidWhist("spades", [heart("A"), joker, heart("3"), heart("5")], 1)).toEqual({ 1: "flex", 0: "facepalm" });
    // No trump: a joker is worth nothing, and the first card after it says which suit was led.
    expect(bidWhist(null, [joker, heart("3"), heart("A"), spade("A")], 2)).toEqual({ 2: "grin" });
  });

  it("gasps at a nil and when spades break", () => {
    expect(watchPlay(spadesView({ phase: "bid", bids: [3, null, null, null] }), spadesView({ phase: "bid", bids: [3, 0, null, null] }))).toEqual({ 0: "gasp", 1: "grin", 2: "gasp", 3: "gasp" });
    const broken = [{ seat: 1, card: heart("4") }, { seat: 2, card: spade("2") }];
    expect(watchPlay(spadesView({ spadesBroken: false }), spadesView({ trick: broken }))).toEqual({ 0: "gasp", 1: "gasp", 2: "flex", 3: "gasp" });
  });

  it("says nothing across a deal, at the end of a hand, or with no view before", () => {
    const cut = trick([heart("A"), heart("2"), spade("3"), heart("5")], 2);
    expect(watchPlay(null, spadesView({ lastTrick: cut }))).toEqual({});
    expect(watchPlay(spadesView({ handNumber: 1 }), spadesView({ handNumber: 2, lastTrick: cut }))).toEqual({});
    for (const phase of ["hand-over", "game-over"]) expect(watchPlay(spadesView(), spadesView({ phase, lastTrick: cut }))).toEqual({});
  });

  it("finds something to clown about in every game, never from one view to itself", () => {
    for (const game of GAME_LIST) {
      const views = matchOf(game, 7);
      const kinds = new Set<string>();
      views.forEach((view, i) => {
        expect(watchPlay(view, view)).toEqual({});
        for (const kind of Object.values(watchPlay(views[i - 1] ?? null, view))) kinds.add(kind);
      });
      expect(kinds.has("flex"), game).toBe(true);
    }
  });

  it("holds a pose that reads: the hands at the face for a gasp, one over it for a facepalm, both fists up to flex", () => {
    const look = STARTING_LOOKS[0];
    const m = measure(look);
    const at = (kind: Act) => {
      const figure = buildFigure(look, "simple");
      const rig = animate({ t: 1, m, seed: 7, gait: { phase: 0, speed: 0 }, tuck: 0, floating: false, lie: 0, seated: { holding: true, lean: 0, look: null }, act: { kind, ms: ACT_MS[kind] / 2 }, calm: true }, newRig());
      for (const name of JOINT_NAMES) figure.joints[name].rotation.set(...rig.joints[name]);
      figure.root.updateMatrixWorld(true);
      const place = (name: "head" | "handL" | "handR") => figure.joints[name].getWorldPosition(new Vector3());
      // The middle of the head, above the joint it turns on.
      const face = figure.joints.head.localToWorld(new Vector3(0, m.head / 2, 0));
      return { face, left: place("handL"), right: place("handR") };
    };
    const gasp = at("gasp");
    for (const hand of [gasp.left, gasp.right]) expect(hand.distanceTo(gasp.face)).toBeLessThan(m.head * 0.95);
    const palm = at("facepalm");
    expect(palm.right.distanceTo(palm.face)).toBeLessThan(m.head * 0.95);
    expect(palm.right.z).toBeLessThan(palm.face.z);
    expect(palm.left.distanceTo(palm.face)).toBeGreaterThan(m.head);
    const flex = at("flex");
    for (const hand of [flex.left, flex.right]) expect(hand.y).toBeGreaterThan(flex.face.y - m.head / 2);
  });

  it("raises the brows in each and ends back at rest; one dated ahead waits its turn", () => {
    const m = measure(STARTING_LOOKS[0]);
    const brows = (kind: Act, ms: number) => animate({ t: 1, m, seed: 7, gait: { phase: 0, speed: 0 }, tuck: 0, floating: false, lie: 0, seated: null, act: { kind, ms }, calm: true }, newRig()).brows;
    for (const kind of ["flex", "gasp", "facepalm"] as const) {
      expect(ACT_MS[kind]).toBeLessThan(2000);
      expect(brows(kind, ACT_MS[kind] / 2), kind).toBeGreaterThan(0.3);
      expect(brows(kind, ACT_MS[kind] - 1), kind).toBeLessThan(0.05);
    }
    const queued = [{ memberId: "bot", kind: "boston" as const, at: 1000 }, { memberId: "bot", kind: "flex" as const, at: 3000 }];
    expect(actNow("bot", 1500, queued)).toEqual({ kind: "boston", ms: 500 });
    expect(actNow("bot", 3100, queued)).toEqual({ kind: "flex", ms: 100 });
  });
});

describe("the end of a game", () => {
  it("names the match's winners in every game, cheers them and applauds with the rest", () => {
    for (const game of GAME_LIST) {
      const views = matchOf(game, 11);
      const last = views.at(-1)!;
      const winners = matchWinners(last);
      expect(winners.length, game).toBeGreaterThan(0);
      const scores = (last as unknown as { scores: number[] }).scores;
      const best = Math.max(...scores);
      // Two scores are the teams', four are the players' own.
      for (const seat of winners) expect(scores[scores.length === 2 ? seat % 2 : seat], game).toBe(best);
      const seen = watchHands("", { tableId: TABLE_OF[game], game, revision: 1, you: 0, view: last } as TableSnapshot, true).bySeat!;
      seen.forEach((kind, seat) => expect(kind).toBe(winners.includes(seat as Seat) ? "boston" : "clap"));
      const described = describeAs(game, last, 0);
      expect(described.winners).toEqual(winners);
      expect(resultHeadline(described, "game-over")).toMatch(/won|win/i);
      expect(matchWinners(views[0])).toEqual([]);
    }
    expect(encore(true)[0]).toBe("flex");
    expect(encore(false).at(-1)).toBe("clap");
  });

  it("always says how I stand, in my own words, and nothing for the host, who does not play", () => {
    for (const game of GAME_LIST) {
      const views = matchOf(game, 3);
      for (const view of views) {
        const { mine } = describeAs(game, view, 0);
        expect(mine.length, game).toBeGreaterThan(0);
        expect(mine[0], game).toMatch(/^(You|Us|Your)/);
      }
      expect(describeAs(game, views[0], null).mine).toEqual([]);
    }
  });
});

describe("my own hand in VR", () => {
  it("is life size, longer open than as a fist, with its thumb up", () => {
    const box = (grasp: "open" | "closed") => {
      const geometry = handGeometry(grasp);
      geometry.computeBoundingBox();
      return geometry.boundingBox!.getSize(new Vector3());
    };
    const [open, closed] = [box("open"), box("closed")];
    expect(open.z).toBeGreaterThan(0.16);
    expect(open.z).toBeLessThan(0.23);
    expect(closed.z).toBeLessThan(open.z - 0.04);
    for (const size of [open, closed]) for (const axis of ["x", "y"] as const) expect(size[axis]).toBeLessThan(0.14);
    expect(handGeometry("open").boundingBox!.max.y).toBeGreaterThan(-handGeometry("open").boundingBox!.min.y);
    // Built once: a hand that opens and closes makes nothing new.
    expect(handGeometry("open")).toBe(handGeometry("open"));
  });
});
