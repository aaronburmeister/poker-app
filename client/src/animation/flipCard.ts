import { motionAllowed } from './motion';

const FLIP_MS = 550;
/** The point where the card is edge-on, and its back gives way to its face */
const EDGE = 0.45;

const turned = (deg: number, scale: string) => `perspective(600px) rotateY(${deg}deg) scale(${scale})`;

/**
 * Turn a card that already shows its face over from its back. The back is a cover that goes
 * once the card is edge-on; until `delay` has passed, the card lies face down.
 *
 * Phones draw opponents' face-down cards small, so --flip-from (CSS) says what size to start.
 */
export function flipCard(card: HTMLElement, delay = 0) {
  if (!motionAllowed()) return;
  const cover = document.createElement('div');
  cover.className = 'card-back card-cover';
  card.append(cover);

  const timing: KeyframeAnimationOptions = { delay, duration: FLIP_MS, fill: 'backwards' };
  card.animate([
    { transform: turned(0, 'var(--flip-from, 1)'), easing: 'ease-in' },
    { transform: turned(90, '1.04'), offset: EDGE },
    { transform: turned(-90, '1.04'), offset: EDGE, easing: 'ease-out' },
    { transform: turned(0, '1') },
  ], timing);
  const going = cover.animate(
    [{ opacity: 1 }, { opacity: 1, offset: EDGE }, { opacity: 0, offset: EDGE }, { opacity: 0 }],
    { ...timing, fill: 'both' },
  );
  going.onfinish = going.oncancel = () => cover.remove();
}
