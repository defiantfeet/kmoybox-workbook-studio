import { FoundationNotes } from './academic-references';
import { RichText } from './rich-text';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { lessonActivities } from '../lib/workbooks/course-tool-catalog';
import { findModule } from '../lib/becoming/catalog';
import type { AnswerValue, Block, ModuleContent } from '../lib/workbooks/schema';

export function WorkbookBlocks({ content, answers = {}, activityHref, embedded, excludeActivities = [] }: {
  content: ModuleContent;
  answers?: Record<string, AnswerValue>;
  activityHref?: string;
  embedded?: ReactNode;
  excludeActivities?: string[];
}) {
  function renderBlock(block: Block) {
    const answer = answers[block.id];
    const selected = typeof answer === 'string' ? answer : '';
    if (block.kind === 'lesson') {
      if (block.rich?.length) return <RichText key={block.id} lines={block.rich} />;
      return <div className="module-lesson" key={block.id}>{block.body.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)}</div>;
    }
    if (block.kind === 'reflection') {
      return <label key={block.id} id={'exercise-' + block.id}>{block.prompt}<textarea name={block.id} rows={4} maxLength={2000} defaultValue={selected} /></label>;
    }
    if (block.kind === 'goal') {
      const goal = typeof answer === 'object' && answer !== null ? answer : undefined;
      return <fieldset className="exercise-options" key={block.id} id={'exercise-' + block.id}>
        <legend>{block.prompt}</legend>
        <label>My goal<input name={block.id + '.goal'} maxLength={500} defaultValue={goal?.goal} /></label>
        <label>My first step<input name={block.id + '.step'} maxLength={500} defaultValue={goal?.step} /></label>
        <label>Target date (optional)<input type="date" name={block.id + '.date'} defaultValue={goal?.date} /></label>
      </fieldset>;
    }
    const options = block.kind === 'choice' ? block.options
      : Array.from({ length: block.max }, (_, index) => ({ id: String(index + 1), label: String(index + 1) }));
    return <fieldset className="exercise-options" key={block.id} id={'exercise-' + block.id}>
      <legend>{block.prompt}</legend>
      {block.kind === 'rating' && <p className="muted">1 – {block.low} · {block.max} – {block.high}</p>}
      <div className={block.kind === 'rating' ? 'rating-options' : 'choice-options'}>
        {options.map(option => <label key={option.id}>
          <input type="radio" name={block.id} value={option.id} defaultChecked={selected === option.id} />
          <span>{option.label}</span>
        </label>)}
      </div>
    </fieldset>;
  }

  const lesson = content.courseLesson;
  if (!lesson) return <div className="module-blocks">{content.blocks.map(renderBlock)}</div>;
  const tool = findModule(lesson.growthTool);
  const { blocks } = content;
  return <div className="module-blocks">
    <p><strong>Learning objective</strong> · {lesson.objective} <span className="muted">({lesson.durationMinutes} min)</span></p>
    <section className="module-blocks">
      <h3>Learn</h3>
      {blocks.filter(block => block.kind === 'lesson').map(renderBlock)}
      {lesson.foundations?.length ? <FoundationNotes foundations={lesson.foundations} /> : null}
    </section>
    <section className="module-blocks">
      <h3>Explore</h3>
      {blocks.filter(block => block.kind === 'reflection' && block.guided || block.kind === 'choice' || block.kind === 'rating').map(renderBlock)}
    </section>
    {tool && <section className="module-blocks">
      <h3>Apply</h3>
      {activityHref ? lessonActivities(content).filter(activity => !excludeActivities.includes(activity.key)).map(activity => <Link key={activity.key} className="text-button"
        href={activityHref + encodeURIComponent(activity.key)}>Open {activity.title}</Link>) :
        <Link className="text-button" href={'/becoming/' + tool.slug} target="_blank" rel="noopener noreferrer">
          Open {tool.title} (new tab)
        </Link>}
      {embedded}
    </section>}
    <section className="module-blocks">
      <h3>Reflect</h3>
      {blocks.filter(block => block.kind === 'reflection' && !block.guided).map(renderBlock)}
    </section>
    <section className="module-blocks">
      <h3>Act</h3>
      {blocks.filter(block => block.kind === 'goal').map(renderBlock)}
    </section>
    <section className="module-lesson">
      <h3>Affirm</h3>
      <p>{lesson.affirmation}</p>
    </section>
  </div>;
}
