import { beyondTheBoxIdentityReflection as curriculum } from '../content/beyond-the-box';
import { identityReflectionScale, identityReflectionScore } from '../lib/workbooks/identity-reflection';

const response = (rating?: number) => rating ? rating + ' · ' + identityReflectionScale[rating - 1] : 'No submission';
const signed = (change: number) => change > 0 ? '+' + change : String(change);

export function IdentityReflectionResults({ initial, final }: { initial?: number[]; final?: number[] }) {
  const before = identityReflectionScore(initial);
  const after = identityReflectionScore(final);
  return <section className="panel form-panel stack" aria-label="Identity Reflection results">
    <h3>Your Identity Reflection</h3>
    <p className="muted">The comparison uses your first initial submission and your most recent final submission. Each total ranges from {curriculum.scoring.minimum} to {curriculum.scoring.maximum}.</p>
    <dl className="identity-reflection-totals">
      {([['Initial', before], ['Final', after]] as const).map(([label, score]) => <div key={label}>
        <dt>{label} total score</dt>
        <dd>{score ? score.total + '/' + curriculum.scoring.maximum : 'No submission'}</dd>
        {score && <dd className="muted">Average {score.average.toFixed(2)}/5</dd>}
      </div>)}
      <div><dt>Overall score change</dt><dd>{before && after ? signed(after.total - before.total) : 'Unavailable'}</dd></div>
    </dl>
    <h4>Your reflection categories</h4>
    {curriculum.categories.map(({ title }, index) => <div className="stack identity-reflection-category" key={title}>
      <strong>{title}</strong>
      {([['Initial', before], ['Final', after]] as const).map(([label, score]) => <div className="identity-reflection-bar" key={label}>
        <span>{label}</span>
        {score ? <><meter min={0} max={5} value={score.categories[index]} aria-label={title + ', ' + label} />
          <span>{score.categories[index].toFixed(2)}/5</span></> : <span className="muted">No submission</span>}
      </div>)}
    </div>)}
    <details>
      <summary>Compare individual responses</summary>
      <ol className="stack">{curriculum.statements.map((statement, index) => {
        const first = initial?.[index];
        const last = final?.[index];
        return <li key={statement}><strong>{statement}</strong>
          <p>Initial: {response(first)} · Final: {response(last)} · Change: {first === undefined || last === undefined ? 'Unavailable' : signed(last - first)}</p>
        </li>;
      })}</ol>
    </details>
  </section>;
}
