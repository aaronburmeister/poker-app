import { useCallback, useEffect, useState } from 'react';
import { REFERENCE_RANGES, rangeFraction } from '@poker/shared';
import { CardComponent } from './CardComponent';
import { RangeChart } from './RangeChart';
import {
  DRILL_TYPES, generateDrill, loadDrillScores, saveDrillScores, scoreAnswer,
  type Drill, type DrillAnswer, type DrillType,
} from '../learning/drills';

interface Props {
  onExit: () => void;
}

const ANSWER_LABEL: Record<DrillAnswer, string> = { RAISE: 'Raise', CALL: 'Call', FOLD: 'Fold' };
const ANSWER_KEY: Record<string, DrillAnswer> = { r: 'RAISE', c: 'CALL', f: 'FOLD' };

export function DrillMode({ onExit }: Props) {
  const [type, setType] = useState<DrillType>('open');
  const [drill, setDrill] = useState<Drill>(() => generateDrill('open'));
  const [round, setRound] = useState(0);
  const [answer, setAnswer] = useState<DrillAnswer | null>(null);
  const [scores, setScores] = useState(loadDrillScores);

  useEffect(() => { saveDrillScores(scores); }, [scores]);

  const deal = useCallback((t: DrillType) => {
    setDrill(generateDrill(t));
    setRound(r => r + 1);
    setAnswer(null);
  }, []);

  function chooseType(t: DrillType) {
    setType(t);
    deal(t);
  }

  const answerWith = useCallback((a: DrillAnswer) => {
    if (answer || !drill.options.includes(a)) return;
    setAnswer(a);
    setScores(s => ({ ...s, [type]: scoreAnswer(s[type], a === drill.correct) }));
  }, [answer, drill, type]);

  // Keyboard: R / C / F to answer, Enter or Space for the next drill
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      const key = e.key.toLowerCase();
      if (!answer && ANSWER_KEY[key]) answerWith(ANSWER_KEY[key]);
      else if (answer && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); deal(type); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [answer, answerWith, deal, type]);

  const score = scores[type];
  const accuracy = score.answered > 0 ? Math.round((score.correct / score.answered) * 100) : null;
  const correct = answer !== null && answer === drill.correct;
  const chart = drill.chart ? REFERENCE_RANGES[drill.chart] : null;
  const description = DRILL_TYPES.find(d => d.type === type)!.description;

  return (
    <div className="drill-container">
      <div className="drill-header">
        <h1 className="menu-title drill-title">Practice Drills</h1>
        <button className="btn btn-ghost" onClick={onExit}>Back</button>
      </div>

      <div className="position-tabs" role="tablist">
        {DRILL_TYPES.map(d => (
          <button
            key={d.type}
            role="tab"
            aria-selected={d.type === type}
            className={`position-tab ${d.type === type ? 'position-tab--active' : ''}`}
            onClick={() => chooseType(d.type)}
          >
            {d.label}
          </button>
        ))}
      </div>
      <p className="drill-description">{description}</p>

      <div className="drill-score">
        {score.answered === 0
          ? 'No answers yet.'
          : <>{score.correct} of {score.answered} correct ({accuracy}%) · streak {score.streak} · best {score.bestStreak}</>}
      </div>

      <div className="drill-spot">
        <div className="drill-facts">
          {drill.facts.map(f => (
            <div key={f.label} className="drill-fact">
              <span className="drill-fact-label">{f.label}</span>
              <span className="drill-fact-value">{f.value}</span>
            </div>
          ))}
        </div>

        {drill.board.length > 0 && (
          <div className="drill-cards-row">
            <span className="drill-cards-label">Board</span>
            <div className="drill-cards">
              {drill.board.map((c, i) => <CardComponent key={`${round}-b${i}`} card={c} />)}
            </div>
          </div>
        )}
        <div className="drill-cards-row">
          <span className="drill-cards-label">Your hand</span>
          <div className="drill-cards">
            {drill.heroCards.map((c, i) => <CardComponent key={`${round}-h${i}`} card={c} />)}
          </div>
        </div>

        <p className="drill-prompt">{drill.prompt}</p>

        <div className="drill-options">
          {drill.options.map(o => (
            <button
              key={o}
              className={[
                'btn',
                o === 'FOLD' ? 'btn-danger' : o === 'CALL' ? 'btn-secondary' : 'btn-primary',
                answer && o === drill.correct ? 'drill-option--correct' : '',
                answer === o && !correct ? 'drill-option--wrong' : '',
              ].filter(Boolean).join(' ')}
              disabled={answer !== null}
              onClick={() => answerWith(o)}
            >
              {ANSWER_LABEL[o]} <span className="drill-key">{o[0]}</span>
            </button>
          ))}
        </div>
      </div>

      {answer && (
        <div className={`drill-feedback ${correct ? 'drill-feedback--correct' : 'drill-feedback--wrong'}`}>
          <div className="drill-verdict">
            {correct ? '✓ Correct' : `✗ Not quite: the answer is ${ANSWER_LABEL[drill.correct].toLowerCase()}`}
          </div>
          <p className="drill-explanation">{drill.explanation}</p>
          {chart && (
            <div className="position-chart">
              <div className="position-chart-caption">
                <strong>{chart.title}</strong>: about {Math.round(rangeFraction(chart.hands) * 100)}% of hands.
                Your hand, {drill.handKey}, is outlined.
              </div>
              <RangeChart hands={chart.hands} highlight={drill.handKey} />
            </div>
          )}
          <button className="btn btn-primary drill-next" onClick={() => deal(type)} autoFocus>
            Next drill <span className="drill-key">Enter</span>
          </button>
        </div>
      )}
    </div>
  );
}
