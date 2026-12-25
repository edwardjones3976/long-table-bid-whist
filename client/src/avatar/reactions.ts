/**
 * The automatic reactions at my own table, only while the comfort setting allows. At the end of a hand its winners
 * applaud or grin and everyone else shrugs or laughs along, once; at the end of the game the winners throw their arms
 * up. During play the bots ham it up: they flex when they cut a trick, clap a hand to their own face when their lead
 * is cut, and gasp at a nil or when spades break. All of it follows from what everyone at the table can see, so every
 * page shows the same reaction, and a laugh is never at a person: only bots clown, and only about themselves.
 *
 *   watchHands(seen, table, allowed)   call with each table snapshot; keep `seen`, play `bySeat` when it is not null
 *   watchPlay(was, now)                what the bots do about the change from one view of a hand to the next
 *   encore(won)                        what a bot goes on with, after its first reaction, when the game itself is over
 *   handWinners(game, view)            the seats that took the hand, from its public result
 *   reactionsOn(comfort)               the comfort setting (on by default)
 */
import type { View as BidWhistView } from "../../../server/games/bidwhist";
import type { View as SpadesView } from "../../../server/games/spades";
import type { View as TonkView } from "../../../server/games/tonk";
import type { Card } from "../../../shared/cards";
import type { GameId, GameView, Seat, TableSnapshot } from "../../../shared/protocol";
import type { Comfort } from "../state/local";
import { matchWinners } from "../ui/actions";
import type { Act } from "./motion";

export type Reaction = Extract<Act, "clap" | "grin" | "shrug" | "laugh" | "boston" | "flex" | "gasp" | "facepalm">;

const SEATS: readonly Seat[] = [0, 1, 2, 3];

/** The comfort setting for automatic reactions: Settings, "Reactions at the table". */
export const reactionsOn = (comfort: Pick<Comfort, "reactions">): boolean => comfort.reactions;

/** The seats that took the hand just scored: payouts in tonk, the better team score in spades, the bid made or set in bid whist. */
export function handWinners(game: GameId, view: GameView): Seat[] {
  if (game === "tonk") {
    const result = (view as TonkView).result;
    return result ? SEATS.filter((seat) => (result.points[seat] ?? 0) > 0) : [];
  }
  if (game === "spades") {
    const result = (view as SpadesView).result;
    if (!result || result[0].delta === result[1].delta) return [];
    const team = result[0].delta > result[1].delta ? 0 : 1;
    return [team, team + 2] as Seat[];
  }
  const result = (view as BidWhistView).result;
  if (!result) return [];
  const team = result.made ? result.team : 1 - result.team;
  return [team, team + 2] as Seat[];
}

/**
 * One table snapshot's worth of watching. `seen` is what the last call returned, or null for a table just
 * joined (a hand that ended before I arrived gets no reaction). Returns what to remember, and each seat's
 * reaction when a hand has just ended and reactions are on: winners clap or grin, the rest shrug or laugh,
 * varied by seat and hand so a table does not move as one. When that hand ended the game, the winners of the game
 * cheer and the rest applaud them.
 */
export function watchHands(seen: string | null, table: TableSnapshot, allowed: boolean): { seen: string; bySeat: (Reaction | null)[] | null } {
  const view = table.view;
  const over = !!view && (view.phase === "hand-over" || view.phase === "game-over") && (view as { result?: unknown }).result != null;
  const now = over ? `${table.tableId}:${(view as { handNumber?: number }).handNumber ?? 0}` : "";
  if (seen === null || now === "" || now === seen || !allowed) return { seen: now, bySeat: null };
  if (view!.phase === "game-over") {
    const won = matchWinners(view!);
    return { seen: now, bySeat: SEATS.map((seat) => (won.includes(seat) ? "boston" : "clap")) };
  }
  const winners = handWinners(table.game, view!);
  const hand = (view as { handNumber?: number }).handNumber ?? 0;
  const bySeat = SEATS.map((seat): Reaction => {
    // Partners (seats 0 and 2, 1 and 3) do different things.
    const odd = ((seat >> 1) + hand) % 2 === 1;
    // A lone winner always applauds, so every hand with a winner gets applause.
    return winners.includes(seat) ? (odd || winners.length === 1 ? "clap" : "grin") : odd ? "shrug" : "laugh";
  });
  return { seen: now, bySeat };
}

/** The game is over: the winning bots keep showing off, the others are good sports about it. */
export const encore = (won: boolean): readonly Reaction[] => (won ? ["flex", "boston"] : ["facepalm", "clap"]);

/** A bid whist contract this high makes the table gasp. */
const BIG_BID = 6;

/**
 * What the bots do about the change from one view of a hand to the next, by seat; empty when nothing worth it
 * happened. The end of a hand is watchHands' to react to.
 */
export function watchPlay(was: GameView | null, now: GameView | null): Partial<Record<Seat, Reaction>> {
  if (!was || !now || was.handNumber !== now.handNumber || now.phase === "hand-over" || now.phase === "game-over") return {};
  /** One seat's moment, and the others' answer to it. */
  const moment = (seat: Seat, theirs: Reaction, others: Reaction): Partial<Record<Seat, Reaction>> =>
    Object.fromEntries(SEATS.map((at) => [at, at === seat ? theirs : others]));

  if ("melds" in now) {
    const laid = now.melds.length > (was as TonkView).melds.length ? now.melds.at(-1) : undefined;
    return laid ? { [laid.seat]: "flex" } : {};
  }
  if ("bids" in now) {
    const nil = SEATS.find((seat) => now.bids[seat] === 0 && (was as SpadesView).bids[seat] === null);
    if (nil !== undefined) return moment(nil, "grin", "gasp");
    if (now.spadesBroken && !(was as SpadesView).spadesBroken) {
      const breaker = (now.trick.length ? now.trick : now.lastTrick!.plays).at(-1)!.seat;
      return moment(breaker, "flex", "gasp");
    }
  } else if (now.contract && !(was as BidWhistView).contract && now.contract.level >= BIG_BID) return moment(now.contract.seat, "flex", "gasp");

  const trick = now.lastTrick;
  const before = (was as SpadesView | BidWhistView).lastTrick;
  if (!trick || trick.plays[0].card.id === before?.plays[0].card.id) return {};
  // A joker plays as a trump, and has no suit in no-trump; the spades preset with jokers makes the 2 of diamonds a spade too.
  const trump = "bids" in now ? "spades" : (now.contract?.trump ?? null);
  const deuce = "bids" in now && now.options.preset === "jokers";
  const suitOf = (card: Card) => (card.suit === "joker" || (deuce && card.id === "diamonds-2") ? trump : card.suit);
  const lead = trick.plays.find((play) => suitOf(play.card)) ?? trick.plays[0];
  const best = trick.plays.find((play) => play.seat === trick.winner)!;
  // Only a trump takes a trick in another suit than the one led.
  return suitOf(best.card) === suitOf(lead.card) ? { [trick.winner]: "grin" } : { [trick.winner]: "flex", [lead.seat]: "facepalm" };
}
