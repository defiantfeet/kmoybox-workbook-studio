'use client';

import { useActionState, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { saveModuleDraft } from '../lib/workbooks/actions';
import { moduleSchema, type Block, type ModuleContent } from '../lib/workbooks/schema';
import { modules as growthTools } from '../lib/becoming/catalog';
import { RichTextEditor } from './rich-text-editor';
import { activitiesSchema } from '../lib/workbooks/exercise-schema';
import type { CourseGroup } from '../lib/workbooks/course-builder-model';
import { WorkbookBlocks } from './workbook-blocks';

const blockLabels: Record<Block['kind'], string> = {
  lesson: 'Written lesson', reflection: 'Short-answer reflection', choice: 'Multiple choice',
  rating: 'Rating scale', goal: 'Goal-setting exercise',
};

function newBlock(kind: Block['kind']): Block {
  const id = crypto.randomUUID();
  switch (kind) {
    case 'lesson': return { id, kind, body: '' };
    case 'choice': return { id, kind, prompt: '', options: [
      { id: crypto.randomUUID(), label: '' }, { id: crypto.randomUUID(), label: '' },
    ] };
    case 'rating': return { id, kind, prompt: '', max: 5, low: '', high: '' };
    case 'reflection': return { id, kind, prompt: '' };
    case 'goal': return { id, kind, prompt: '' };
  }
}

export function ModuleEditor({ slug, id, version, initial, course, groups }: {
  slug: string; id: string | null; version: number; initial: ModuleContent; course: boolean; groups?: CourseGroup[];
}) {
  const [content, setContent] = useState(initial);
  const lesson = content.courseLesson;
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [kind, setKind] = useState<Block['kind']>('lesson');
  const [preview, setPreview] = useState<ModuleContent | null>(null);
  const [previewError, setPreviewError] = useState('');
  const [result, submit, pending] = useActionState(() => saveModuleDraft(slug, id, version, content), { message: '' });

  function patch<K extends keyof ModuleContent>(key: K, value: ModuleContent[K]) {
    setContent(current => ({ ...current, [key]: value }));
    setPreview(null);
    setPreviewError('');
  }

  function updateBlock(id: string, replacement: Block) {
    patch('blocks', content.blocks.map(item => item.id === id ? replacement : item));
  }

  function move(index: number, offset: number) {
    const blocks = [...content.blocks];
    const [item] = blocks.splice(index, 1);
    blocks.splice(index + offset, 0, item);
    patch('blocks', blocks);
  }

  async function importModule(file: File) {
    setPreview(null);
    setPreviewError('');
    if (file.size > 500_000) {
      setPreviewError('Choose a module JSON file smaller than 500 KB.');
      return;
    }
    try {
      const parsed = moduleSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        setPreviewError(issue.path.join(' · ') + ': ' + issue.message);
        return;
      }
      if (course !== Boolean(parsed.data.courseLesson)) {
        setPreviewError('Choose a JSON file for this content type.');
        return;
      }
      setContent(parsed.data);
    } catch {
      setPreviewError('Choose a valid module JSON file.');
    }
  }

  async function importActivities(file: File) {
    if (!lesson) return;
    if (file.size > 96_000) {
      setPreviewError('Choose an exercise definitions file under 96 KB.');
      return;
    }
    try {
      const parsed = activitiesSchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) {
        const issue = parsed.error.issues[0];
        setPreviewError('Exercise definitions: ' + issue.path.join(' · ') + ' ' + issue.message);
        return;
      }
      const byId = new Map(lesson.activities?.map(item => [item.id, item]));
      for (const item of parsed.data) byId.set(item.id, item);
      if (byId.size > 12) {
        setPreviewError('A lesson can contain up to 12 custom exercises.');
        return;
      }
      patch('courseLesson', { ...lesson, activities: [...byId.values()] });
    } catch {
      setPreviewError('Choose a valid JSON exercise definitions file.');
    }
  }

  function showPreview() {
    const parsed = moduleSchema.safeParse(content);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setPreviewError(issue.path.join(' · ') + ': ' + issue.message);
      return;
    }
    setPreviewError('');
    setPreview(parsed.data);
  }

  return <>
    <form action={submit} className="stack">
      <fieldset disabled={pending || !ready}>
        {!id && <label>Import {course ? 'a lesson' : 'a module'} from JSON (optional)<input type="file" accept=".json,application/json"
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void importModule(file);
          }} /></label>}
        <div className="editor-fields">
          <label>{course ? 'Lesson title' : 'Module title'}<input required maxLength={120} value={content.title} onChange={event => patch('title', event.target.value)} /></label>
          {course && groups?.length ? <label>Module<select value={content.chapterOrder} onChange={event => {
            const chosen = groups.find(group => group.order === Number(event.target.value));
            if (!chosen) return;
            setContent(current => ({ ...current, chapter: chosen.title, chapterOrder: chosen.order }));
            setPreview(null);
            setPreviewError('');
          }}>{groups.map(group => <option key={group.id} value={group.order}>{group.title}</option>)}</select></label> : <>
            <label>{course ? 'Module title' : 'Chapter title'}<input required maxLength={120} list="workbook-chapters" value={content.chapter} onChange={event => patch('chapter', event.target.value)} /></label>
            <label>{course ? 'Module order' : 'Chapter order'}<input type="number" min={1} max={999} required value={content.chapterOrder || ''} onChange={event => patch('chapterOrder', Number(event.target.value))} /></label>
          </>}
          <label>{course ? 'Lesson order' : 'Module order'}<input type="number" min={1} max={999} required value={content.order || ''} onChange={event => patch('order', Number(event.target.value))} /></label>
        </div>
        {lesson && <div className="editor-fields">
          <label><input type="checkbox" checked={lesson.required !== false}
            onChange={event => patch('courseLesson', { ...lesson, required: event.target.checked })} /> Required for course completion</label>
          <label>Learning objective<textarea required maxLength={500} rows={2} value={lesson.objective}
            onChange={event => patch('courseLesson', { ...lesson, objective: event.target.value })} /></label>
          <label>Estimated minutes<input type="number" required min={1} max={180} value={lesson.durationMinutes || ''}
            onChange={event => patch('courseLesson', { ...lesson, durationMinutes: Number(event.target.value) })} /></label>
          <label>Interactive growth tool<select required value={lesson.growthTool}
            onChange={event => patch('courseLesson', { ...lesson, growthTool: event.target.value })}>
            <option value="">Choose a tool</option>
            {growthTools.map(tool => <option key={tool.slug} value={tool.slug}>{tool.title}</option>)}
          </select></label>
          <label>Affirmation<textarea required maxLength={500} rows={2} value={lesson.affirmation}
            onChange={event => patch('courseLesson', { ...lesson, affirmation: event.target.value })} /></label>
        </div>}
        {lesson && <details>
          <summary>Custom exercises</summary>
          {lesson.activities?.length ? <ul className="editor-list">{lesson.activities.map(item =>
            <li key={item.id}>{item.title}</li>)}</ul> : null}
          <label>Import exercise definitions (JSON)<input type="file" accept=".json,application/json" onChange={event => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (file) void importActivities(file);
          }} /></label>
          <p className="muted">Definitions with a matching ID update the existing exercise. Save the lesson draft to retain your changes.</p>
        </details>}
        <div className="stack">
          {content.blocks.map((block, index) => <fieldset key={block.id} className="editor-block">
            <legend>{index + 1}. {course && block.kind === 'lesson' ? 'Educational content'
              : course && block.kind === 'goal' ? 'Action assignment'
              : course && block.kind === 'reflection' && block.guided ? 'Guided exercise' : blockLabels[block.kind]}</legend>
            <div className="actions editor-tools">
              <button type="button" className="secondary" aria-label={'Move block ' + (index + 1) + ' up'} disabled={index === 0} onClick={() => move(index, -1)}><ArrowUp size={16} aria-hidden /></button>
              <button type="button" className="secondary" aria-label={'Move block ' + (index + 1) + ' down'} disabled={index === content.blocks.length - 1} onClick={() => move(index, 1)}><ArrowDown size={16} aria-hidden /></button>
              <button type="button" className="secondary" aria-label={'Remove block ' + (index + 1)} onClick={() => patch('blocks', content.blocks.filter(item => item.id !== block.id))}><X size={16} aria-hidden /></button>
            </div>
            {block.kind === 'lesson'
              ? course ? <RichTextEditor id={'lesson-' + block.id} body={block.body} value={block.rich}
                onChange={(body, rich) => updateBlock(block.id, { ...block, body, rich })} />
              : <label>Lesson text<textarea required maxLength={6000} rows={5} value={block.body} onChange={event => updateBlock(block.id, { ...block, body: event.target.value })} /></label>
              : <label>Question or prompt<textarea required maxLength={600} rows={2} value={block.prompt} onChange={event => updateBlock(block.id, { ...block, prompt: event.target.value })} /></label>}
            {course && block.kind === 'reflection' && <label>Purpose<select value={block.guided ? 'guided' : 'reflection'}
              onChange={event => updateBlock(block.id, { ...block, guided: event.target.value === 'guided' ? true : undefined })}>
              <option value="reflection">Reflection prompt</option><option value="guided">Guided exercise</option>
            </select></label>}
            {block.kind === 'choice' && <div className="stack">
              {block.options.map((option, optionIndex) => <div className="editor-option" key={option.id}>
                <label>Option {optionIndex + 1}<input required maxLength={120} value={option.label} onChange={event =>
                  updateBlock(block.id, { ...block, options: block.options.map(item => item.id === option.id ? { ...item, label: event.target.value } : item) })} /></label>
                <button type="button" className="secondary" disabled={block.options.length <= 2} aria-label={'Remove option ' + (optionIndex + 1)} onClick={() =>
                  updateBlock(block.id, { ...block, options: block.options.filter(item => item.id !== option.id) })}><X size={16} aria-hidden /></button>
              </div>)}
              <button type="button" className="secondary" disabled={block.options.length >= 8} onClick={() =>
                updateBlock(block.id, { ...block, options: [...block.options, { id: crypto.randomUUID(), label: '' }] })}>Add option</button>
            </div>}
            {block.kind === 'rating' && <div className="editor-fields">
              <label>Highest rating<input type="number" required min={2} max={10} value={block.max || ''} onChange={event => updateBlock(block.id, { ...block, max: Number(event.target.value) })} /></label>
              <label>Low label<input required maxLength={120} value={block.low} onChange={event => updateBlock(block.id, { ...block, low: event.target.value })} /></label>
              <label>High label<input required maxLength={120} value={block.high} onChange={event => updateBlock(block.id, { ...block, high: event.target.value })} /></label>
            </div>}
          </fieldset>)}
          <div className="editor-option">
            <label>Block type<select value={kind} onChange={event => setKind(event.target.value as Block['kind'])}>
              {Object.entries(blockLabels).map(([key, label]) => <option key={key} value={key}>{course && key === 'lesson' ? 'Educational content' : course && key === 'goal' ? 'Action assignment' : label}</option>)}
            </select></label>
            <button type="button" className="secondary" disabled={content.blocks.length >= 24} onClick={() => patch('blocks', [...content.blocks, newBlock(kind)])}><Plus size={16} aria-hidden /> Add block</button>
          </div>
        </div>
        <div className="actions">
          <button className="primary" type="submit">Save draft</button>
          <button className="secondary" type="button" onClick={showPreview}>Preview {course ? 'lesson' : 'module'}</button>
        </div>
      </fieldset>
      {result.message && <p className="error" role="alert">{result.message}</p>}
      {previewError && <p className="error" role="alert">{previewError}</p>}
    </form>
    {preview && <section className="editor-preview" aria-labelledby="module-preview">
      <h3 id="module-preview">{course ? 'Lesson' : 'Module'} preview</h3>
      <p className="eyebrow">{preview.chapter}</p>
      <h4 className="preview-title">{preview.title}</h4>
      <fieldset disabled aria-label={course ? 'Read-only lesson preview' : 'Read-only module preview'}><WorkbookBlocks content={preview} /></fieldset>
    </section>}
  </>;
}
