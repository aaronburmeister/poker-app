import { RANKS_HIGH_TO_LOW } from '@poker/shared';

interface Props {
  /** Hand keys in the range ("AKs", "QJo", "77") */
  hands: Set<string>;
  /** The player's current hand, outlined if given */
  highlight?: string | null;
}

/**
 * The standard 13×13 starting-hand grid: pairs on the diagonal, suited hands above it,
 * offsuit hands below it.
 */
export function RangeChart({ hands, highlight }: Props) {
  return (
    <div className="range-chart" role="table" aria-label="Starting hand chart">
      {RANKS_HIGH_TO_LOW.map((rowRank, i) => (
        <div key={rowRank} className="range-row" role="row">
          {RANKS_HIGH_TO_LOW.map((colRank, j) => {
            const key = i === j
              ? `${rowRank}${colRank}`
              : i < j ? `${rowRank}${colRank}s` : `${colRank}${rowRank}o`;
            const inRange = hands.has(key);
            const kind = i === j ? 'pair' : i < j ? 'suited' : 'offsuit';
            return (
              <div
                key={key}
                role="cell"
                className={[
                  'range-cell',
                  `range-cell--${kind}`,
                  inRange ? 'range-cell--in' : '',
                  key === highlight ? 'range-cell--mine' : '',
                ].filter(Boolean).join(' ')}
                title={`${key}: ${inRange ? 'in range' : 'not in range'}`}
              >
                {key}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
