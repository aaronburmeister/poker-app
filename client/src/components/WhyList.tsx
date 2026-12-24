import { useState } from 'react';
import { CONCEPTS, type WhyPoint } from '../learning/explain';
import type { GuideId } from '../learning/positionGuide';

interface Props {
  points: WhyPoint[];
  onOpenPositionGuide?: (id: GuideId) => void;
}

/** "Why?": a button that opens the ideas behind the advice, each with its meaning a tap away */
export function WhyList({ points, onOpenPositionGuide }: Props) {
  const [open, setOpen] = useState(false);
  if (points.length === 0) return null;
  return (
    <div className="why">
      <button className="why-toggle" onClick={() => setOpen(o => !o)} aria-expanded={open}>
        {open ? 'Hide why ▴' : 'Why? ▾'}
      </button>
      {open && (
        <ul className="why-list">
          {points.map(p => (
            <li key={p.concept}>
              <details>
                <summary>{CONCEPTS[p.concept].title}<span className="why-hint">What's this?</span></summary>
                <p className="why-meaning">{CONCEPTS[p.concept].meaning}</p>
              </details>
              <p>{p.text}</p>
              {p.guide && onOpenPositionGuide && (
                <button className="why-guide" onClick={() => onOpenPositionGuide(p.guide!)}>Open the Position Guide</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
