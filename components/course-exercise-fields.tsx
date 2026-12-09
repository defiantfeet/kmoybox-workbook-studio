'use client';

import { useId, useState } from 'react';
import { bodyRegions } from '../lib/becoming/body';
import { valueLibrary } from '../lib/becoming/values';
import { emptyDomains } from '../lib/becoming/wheel';
import { emptyIdentity } from '../lib/becoming/identity';
import type { ExerciseAnswers, ExerciseField, ExercisePlan, ExerciseRow, ExerciseValue } from '../lib/workbooks/exercise-schema';
import { BodyOutline } from './body-outline';
import { EmotionPicker } from './emotion-picker';
import { IdentityGraph } from './identity-graph';
import { ValuesOrder, ValuesPicker } from './values-controls';
import { WheelRadar } from './wheel-radar';

function strings(value: ExerciseValue | undefined): string[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
}

function rows(value: ExerciseValue | undefined): ExerciseRow[] {
  return Array.isArray(value) ? value.filter(item => typeof item === 'object') : [];
}

function toggle(list: string[], id: string) {
  return list.includes(id) ? list.filter(item => item !== id) : [...list, id];
}

const emptyPlan: ExercisePlan = { goal: '', step: '', support: '', date: '' };
const planLabels = { goal: 'My goal', step: 'My first step', support: 'Support or resources', date: 'Target date' } as const;

function Field({ field, value, change, id, ratingLabels }: {
  field: ExerciseField; ratingLabels?: readonly string[]; value?: ExerciseValue; change: (value?: ExerciseValue) => void; id: string;
}) {
  const text = typeof value === 'string' ? value : '';
  if (field.kind === 'short') return <label>{field.label}<input maxLength={500} value={text} onChange={event => change(event.target.value)} /></label>;
  if (field.kind === 'journal') return <label>{field.label}<textarea maxLength={10000} rows={6} value={text}
    onChange={event => change(event.target.value)} /></label>;
  if (field.kind === 'rating') return <label>{field.label}
    <select id={id} value={typeof value === 'number' ? value : ''} onChange={event => change(event.target.value ? Number(event.target.value) : undefined)}>
      <option value="">Choose a rating</option>
      {Array.from({ length: field.max - field.min + 1 }, (_, i) => field.min + i).map(n => <option key={n} value={n}>{n}{ratingLabels?.[n - field.min] && ' · ' + ratingLabels[n - field.min]}</option>)}
    </select>
  </label>;
  if (field.kind === 'emotions') return <EmotionPicker value={strings(value)} onChange={change} showWheel />;
  if (field.kind === 'body') {
    const selected = strings(value);
    return <fieldset className="stack"><legend>{field.label}</legend>
      <BodyOutline selected={bodyRegions.filter(region => selected.includes(region))}
        onChange={region => change(toggle(selected, region))} />
      <div className="values-options">{bodyRegions.map(region => <label key={region} className="values-option">
        <input type="checkbox" checked={selected.includes(region)} onChange={() => change(toggle(selected, region))} />{region}
      </label>)}</div>
    </fieldset>;
  }
  if (field.kind === 'plan') {
    const plan = value && typeof value === 'object' && !Array.isArray(value) ? value : emptyPlan;
    return <fieldset className="stack"><legend>{field.label}</legend>
      {(Object.keys(planLabels) as (keyof ExercisePlan)[]).map(key => <label key={key}>{planLabels[key]}
        <input type={key === 'date' ? 'date' : 'text'} maxLength={500} value={plan[key]}
          onChange={event => change({ ...plan, [key]: event.target.value })} />
      </label>)}
    </fieldset>;
  }
  if (field.kind === 'table') {
    const list = rows(value);
    return <fieldset className="stack"><legend>{field.label}</legend>
      {list.map((row, i) => <fieldset key={row.id} id={id + '-' + row.id} className="course-exercise-row stack">
        <legend>Row {i + 1}</legend>
        <div className="editor-fields">{field.columns.map((column, j) => {
          const type = field.columnTypes?.[j];
          const edit = (text: string) => change(list.map(item => item.id !== row.id ? item :
            { ...item, cells: item.cells.map((cell, k) => k === j ? text : cell) }));
          return <label key={j}>{column}
            {type === 'week' ? <select value={row.cells[j]} onChange={event => edit(event.target.value)}>
              <option value="">Choose a week</option>
              {Array.from({ length: 13 }, (_, i) => i + 1).map(week => <option key={week} value={week}>{week}</option>)}
            </select> : <input type={type === 'date' ? 'date' : 'text'} maxLength={500} value={row.cells[j]}
              onChange={event => edit(event.target.value)} />}
          </label>;
        })}</div>
        <button className="secondary" type="button" aria-label={'Remove row ' + (i + 1)}
          onClick={() => change(list.filter(item => item.id !== row.id))}>Remove row</button>
      </fieldset>)}
      <button className="secondary" type="button" disabled={list.length >= 30}
        onClick={() => change([...list, { id: crypto.randomUUID(), cells: field.columns.map(() => '') }])}>Add row</button>
    </fieldset>;
  }

  if (field.kind === 'multiple' || field.kind === 'ranking') {
    const selected = strings(value);
    const options = field.options.map(option => ({
      ...option, definition: field.kind === 'ranking' ? valueLibrary.find(item => item.id === option.id)?.definition ?? '' : '',
    }));
    const items = selected.flatMap(key => options.find(option => option.id === key) ?? []);
    return <fieldset className="stack"><legend>{field.label}</legend>
      <ValuesPicker values={options} selected={selected} limit={field.limit} onChange={change} />
      {field.kind === 'ranking' && items.length > 0 && <ValuesOrder items={items} move={(index, direction) => {
        const other = index + direction;
        if (!selected[other]) return;
        const order = [...selected];
        [order[index], order[other]] = [order[other], order[index]];
        change(order);
      }} />}
    </fieldset>;
  }
  return null;
}

export function ExerciseFields({ fields, answers, onChange, tool, ratingLabels }: {
  fields: ExerciseField[]; answers: ExerciseAnswers; onChange: (id: string, value?: ExerciseValue) => void; tool?: string; ratingLabels?: readonly string[];
}) {
  const id = useId();
  const [selected, setSelected] = useState('');
  const wheel = tool === 'wheel-of-life' ? emptyDomains().map(domain => {
    const value = answers[domain.id];
    return { ...domain, id: id + '-' + domain.id, rating: typeof value === 'number' ? value : null };
  }) : null;
  const identity = tool === 'identity-mapping' ? rows(answers.roles).filter(item => item.cells[0]?.trim()) : null;
  return <div className="stack course-exercise-fields">
    {wheel && <WheelRadar domains={wheel} highlighted="" />}
    {identity && <IdentityGraph map={{ ...emptyIdentity, nodes: identity.map(row => ({
      id: row.id, label: row.cells[0], category: '', classification: '', notes: '',
    })) }} selected={selected} pick={row => {
      setSelected(row);
      document.getElementById('rating-' + id + '-roles-' + row)?.querySelector('input')?.focus();
    }} />}
    {fields.map(field => <Field key={field.id} field={field} ratingLabels={ratingLabels} value={answers[field.id]}
      id={'rating-' + id + '-' + field.id} change={value => onChange(field.id, value)} />)}
  </div>;
}
