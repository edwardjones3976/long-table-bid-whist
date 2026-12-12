/**
 * A simple, legal Bid Whist bot. It is handed only its own seat's view, so it
 * cannot use anything a human in that seat could not see.
 * It considers the current trick, without counting cards or looking ahead.
 */
import { SUITS, type Card, type Suit } from "../../shared/cards";
import { cardStrength, ledSuit, trickWinner, type Action, type View } from "./bidwhist";

function longestSuit(hand: readonly Card[]): Suit {
  const count = (suit: Suit) => hand.filter((card) => card.suit === suit).length;
  return [...SUITS].sort((a, b) => count(b) - count(a))[0];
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
  const contract = view.contract!;
  const weakestFirst = (a: Card, b: Card) => cardStrength(a, contract) - cardStrength(b, contract);
  if (view.phase === "kitty") {
    const ordered = [...hand].sort(weakestFirst);
    return { type: "discard", cardIds: ordered.slice(0, 6).map((card) => card.id) };
  }

  const options = hand.filter((card) => legal.cardIds.includes(card.id)).sort(weakestFirst);
  const { trick, turn } = view;
  // A no-trump trick led only by jokers still needs its first suited card.
  if (ledSuit(trick, contract) === null) return { type: "play", cardId: options.at(-1)!.id };

  // Save winners when our partner is ahead. Otherwise spend only what it takes to win.
  if (trickWinner(trick, contract) === (turn + 2) % 4) return { type: "play", cardId: options[0].id };
  const winner = options.find((card) => trickWinner([...trick, { seat: turn, card }], contract) === turn);
  return { type: "play", cardId: (winner ?? options[0]).id };
}
