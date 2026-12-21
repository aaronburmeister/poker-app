import type { Card, Rank, Suit } from '@poker/shared';

const RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K', 'A'];
const SUITS: Suit[] = ['hearts', 'diamonds', 'clubs', 'spades'];

const cardKey = (c: Card) => `${c.rank}${c.suit}`;

export class Deck {
  /** Dealt from the end (pop) */
  private cards: Card[];

  constructor() {
    this.cards = [];
    for (const suit of SUITS) {
      for (const rank of RANKS) {
        this.cards.push({ rank, suit });
      }
    }
    this.shuffle();
  }

  /**
   * A deck that deals `top` first, in order, followed by the remaining cards shuffled.
   * Used by tests to set up exact hands and boards.
   */
  static withTopCards(top: Card[]): Deck {
    const deck = new Deck();
    const topKeys = new Set(top.map(cardKey));
    if (topKeys.size !== top.length) throw new Error('Duplicate card in stacked deck');
    const rest = deck.cards.filter(c => !topKeys.has(cardKey(c)));
    deck.cards = [...rest, ...[...top].reverse()];
    return deck;
  }

  private shuffle(): void {
    for (let i = this.cards.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.cards[i], this.cards[j]] = [this.cards[j], this.cards[i]];
    }
  }

  deal(): Card {
    const card = this.cards.pop();
    if (!card) throw new Error('Deck is empty');
    return card;
  }

  get remaining(): number {
    return this.cards.length;
  }
}
