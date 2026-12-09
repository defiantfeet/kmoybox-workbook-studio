'use client';

import type { ValueDefinition } from '../lib/becoming/values';

export function ValuesPicker({ values, selected, limit, onChange }: {
  values: ValueDefinition[]; selected: string[]; limit: number; onChange: (ids: string[]) => void;
}) {
  return <div className="values-options">
    {values.map(value => <label className="values-option" key={value.id}>
      <input type="checkbox" checked={selected.includes(value.id)}
        disabled={selected.length >= limit && !selected.includes(value.id)}
        onChange={event => onChange(event.target.checked ? [...selected, value.id] : selected.filter(id => id !== value.id))} />
      <span><strong>{value.label}</strong><small>{value.definition}</small></span>
    </label>)}
  </div>;
}

export function ValuesOrder({ items, move }: {
  items: { id: string; label: string }[];
  move: (index: number, direction: number) => void;
}) {
  return <ol className="values-ranked">{items.map((value, index) => <li key={value.id}>
    <div className="values-rank-row"><strong>{value.label}</strong>
      <button type="button" className="secondary" disabled={index === 0} onClick={() => move(index, -1)}
        aria-label={'Move ' + value.label + ' up'}>Move up</button>
      <button type="button" className="secondary" disabled={index === items.length - 1} onClick={() => move(index, 1)}
        aria-label={'Move ' + value.label + ' down'}>Move down</button>
    </div>
  </li>)}</ol>;
}
