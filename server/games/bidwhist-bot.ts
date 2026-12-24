/**
 * A simple, legal Bid Whist bot. It is handed only its own seat's view, so it
 * cannot use anything a human in that seat could not see.
 * shortcut: only ever bids high and does not remember played cards; upgrade when bot quality matters.
 */
import { SUITS, type Card, type Suit } from "../../shared/cards";
import { ledSuit, strength as cardStrength, trickWinner, type Action, type Contract, type View } from "./bidwhist";

function longestSuit(hand: readonly Card[]): Suit {
  const count = (suit: Suit) => hand.filter((card) => card.suit === suit).length;
  return [...SUITS].sort((a, b) => count(b) - count(a))[0];
}

/** Rank in this contract: the ace is best both ways, then the king (high) or the 2 (low). A joker has none. */
function rankIn(card: Card, contract: Contract): number {
  if (card.suit === "joker") return 0;
  return contract.direction === "low" && card.rank !== 14 ? 15 - card.rank : card.rank;
}

/** Sorted by the lowest `worth` first; the card id settles ties, so the same view always gives the same move. */
function cheapest(cards: readonly Card[], ...worth: ((card: Card) => number)[]): Card[] {
  return [...cards].sort((a, b) => worth.reduce((sum, by) => sum || by(a) - by(b), 0) || a.id.localeCompare(b.id));
}

/** Keeps jokers, trump and side winners, and empties short weak suits. In no-trump jokers go first: they never win. */
function chooseDiscards(hand: readonly Card[], contract: Contract): Card[] {
  const keep = (card: Card): number => {
    const rank = rankIn(card, contract);
    const suit = hand.filter((held) => held.suit === card.suit);
    if (contract.noTrump) return card.suit === "joker" ? -1 : rank * 100 + suit.length;
    if (card.suit === "joker") return 200 + card.rank;
    if (card.suit === contract.trump) return 100 + rank;
    const best = Math.max(...suit.map((held) => rankIn(held, contract)));
    if (rank === 14) return 85;
    if (rank === 13 && suit.length >= 2) return best === 14 ? 75 : 55;
    return rank - (best < 13 && suit.length <= 4 ? (5 - suit.length) * 3 : 0);
  };
  return cheapest(hand, keep).slice(0, 6);
}

function choosePlay(view: View, options: readonly Card[]): Card {
  const contract = view.contract!;
  const rank = (card: Card) => rankIn(card, contract);
  if (view.trick.length === 0) {
    const suited = contract.noTrump ? options.filter((card) => card.suit !== "joker") : options;
    const pool = suited.length ? suited : options;
    const sideAce = pool.find((card) => rank(card) === 14 && card.suit !== contract.trump);
    if (sideAce) return sideAce;
    const trumps = contract.noTrump ? [] : pool.filter((card) => card.suit === contract.trump || card.suit === "joker");
    if (trumps.length >= 4) return cheapest(trumps, (card) => -cardStrength(card, contract, contract.trump))[0];
    return cheapest(pool, (card) => -rank(card))[0];
  }
  const led = ledSuit(view.trick, contract);
  // After a joker lead in no-trump there is no led suit yet, so any suited card would take the book.
  const power = (card: Card) => cardStrength(card, contract, led ?? (card.suit === "joker" ? null : card.suit));
  const winner = trickWinner(view.trick, contract);
  const best = power(view.trick.find((play) => play.seat === winner)!.card);
  const winners = winner % 2 === view.turn % 2 ? [] : options.filter((card) => power(card) > best);
  if (winners.length) return cheapest(winners, power)[0];
  return cheapest(options, (card) => (contract.noTrump && card.suit === "joker" ? 0 : 1), power, rank)[0];
}

export function chooseAction(view: View): Action {
  const hand = view.hand ?? [];
  const legal = view.legal;
  if (!legal) throw new Error("Bot asked to act out of turn");

  if (view.phase === "auction") {
    const strength = hand.reduce((sum, card) => sum + (card.suit === "joker" ? 5 : Math.max(0, card.rank - 9)), 0);
    const opening = legal.bids.find((bid) => bid.kind === "high") ?? legal.bids[0];
    const bids = opening && (legal.mustBid || (strength >= 16 && opening.level <= 4));
    return { type: "bid", bid: bids ? opening : null };
  }
  if (view.phase === "declare") {
    return view.contract?.noTrump ? { type: "declare", direction: "high" } : { type: "declare", trump: longestSuit(hand) };
  }
  if (view.phase === "kitty") {
    return { type: "discard", cardIds: chooseDiscards(hand, view.contract!).map((card) => card.id) };
  }
  return { type: "play", cardId: choosePlay(view, hand.filter((card) => legal.cardIds.includes(card.id))).id };
}
