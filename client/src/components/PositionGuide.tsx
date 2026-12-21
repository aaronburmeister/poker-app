import { REFERENCE_RANGES, rangeFraction } from '@poker/shared';
import { RangeChart } from './RangeChart';
import {
  CHART_FOOTNOTE, GUIDE_BY_ID, GUIDE_SECTIONS, POSITION_INTRO, type GuideId,
} from '../learning/positionGuide';

interface Props {
  selected: GuideId;
  onSelect: (id: GuideId) => void;
  onClose: () => void;
  /** The section for the viewer's current seat, marked "You" */
  mySection?: GuideId;
  /** The viewer's hole cards as a hand key, highlighted in the chart */
  myHand?: string | null;
}

export function PositionGuide({ selected, onSelect, onClose, mySection, myHand }: Props) {
  const section = GUIDE_BY_ID[selected];
  const range = section.rangeId ? REFERENCE_RANGES[section.rangeId] : null;
  const pct = range ? Math.round(rangeFraction(range.hands) * 100) : null;
  const handInRange = range && myHand ? range.hands.has(myHand) : null;

  return (
    <div className="rankings-overlay" onClick={onClose}>
      <div className="rankings-modal position-modal" onClick={e => e.stopPropagation()}>
        <div className="rankings-header">
          <span className="rankings-title">Position Guide</span>
          <button className="rankings-close" onClick={onClose} aria-label="Close position guide">✕</button>
        </div>

        <div className="position-intro">
          {POSITION_INTRO.map((p, i) => <p key={i}>{p}</p>)}
        </div>

        <div className="position-tabs" role="tablist">
          {GUIDE_SECTIONS.map(s => (
            <button
              key={s.id}
              role="tab"
              aria-selected={s.id === selected}
              className={`position-tab ${s.id === selected ? 'position-tab--active' : ''}`}
              onClick={() => onSelect(s.id)}
            >
              {s.label}
              {s.id === mySection && <span className="position-tab-you">You</span>}
            </button>
          ))}
        </div>

        <div className="position-section">
          <div className="position-headline">
            {section.headline}
            <span className="position-seats">{section.seats}</span>
          </div>
          <ul className="position-tips">
            {section.tips.map((tip, i) => <li key={i}>{tip}</li>)}
          </ul>

          {range && (
            <div className="position-chart">
              <div className="position-chart-caption">
                <strong>{range.title}</strong>: about {pct}% of hands. {range.situation}.
              </div>
              <RangeChart hands={range.hands} highlight={myHand} />
              {myHand && (
                <div className={`position-chart-mine ${handInRange ? 'in' : 'out'}`}>
                  {selected === mySection
                    ? `Your hand, ${myHand}, is ${handInRange ? 'in' : 'not in'} this range.`
                    : `Your hand, ${myHand}, would ${handInRange ? '' : 'not '}be in this range from this seat.`}
                </div>
              )}
              <p className="position-footnote">{CHART_FOOTNOTE}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
