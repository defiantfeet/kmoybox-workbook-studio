import { courseOutlineValid, courseSchema, moduleSchema, workbookSchema } from './schema';
import { identityReflectionActivity, identityReflectionJournal } from './identity-reflection';
import { manifestoId } from './commerce';
import { growthPlanActivity } from './growth-plan';
import { beyondTheBox, beyondTheBoxBibliography, beyondTheBoxFoundations } from '../../content/beyond-the-box';

export function beyondTheBoxDraft() {
  const book = {
    ...workbookSchema.parse(beyondTheBox),
    course: courseSchema.parse(beyondTheBox.course),
    sample: false,
  };
  const drafts = beyondTheBox.modules.flatMap(([chapter, lessons], chapterIndex) =>
    lessons.map(([title, objective, durationMinutes, body, guided, growthTool, reflection, action, affirmation], lessonIndex) => {
      const position = chapterIndex * 100 + lessonIndex;
      // These IDs remain stable when copy or ordering changes in the editor.
      const id = (block: number) => 'b7b00100-62d9-46ba-a8fd-' + String(position * 10 + block).padStart(12, '0');
      const first = chapterIndex === 0 && lessonIndex === 0;
      const last = chapterIndex === beyondTheBox.modules.length - 1 && lessonIndex === lessons.length - 1;
      const assessment = first || last ? identityReflectionActivity(first ? 'initial' : 'final') : undefined;
      const manifesto = chapterIndex === beyondTheBox.modules.length - 1 && lessonIndex === lessons.length - 2 ? {
        id: manifestoId, title: 'Personal Manifesto Builder', instructions: 'Put your values, boundaries, and intentions into your own words.',
        fields: [
          { id: 'values', label: 'What values guide me?', kind: 'journal' },
          { id: 'boundaries', label: 'What boundaries will I honor?', kind: 'journal' },
          { id: 'intentions', label: 'What will I practice going forward?', kind: 'journal' },
          { id: 'manifesto', label: 'My personal manifesto', kind: 'journal' },
        ],
      } : undefined;
      const foundation = beyondTheBoxFoundations[chapterIndex * 3 + lessonIndex];
      const [foundationTitle, note, ...sourceIds] = foundation;
      const references = sourceIds.map(key => {
        const source = beyondTheBoxBibliography.find(item => item.id === key);
        if (!source) throw new Error('Unknown Beyond the Box reference: ' + key);
        return source;
      });
      const content = moduleSchema.parse({
        format: 1, title, chapter, chapterOrder: chapterIndex + 1, order: lessonIndex + 1,
        courseLesson: { objective, durationMinutes, growthTool, affirmation,
          foundations: [{ title: foundationTitle, note, references }], ...(assessment && { activities: last ? [assessment, identityReflectionJournal, growthPlanActivity()] : [assessment] }), ...(manifesto && { activities: [manifesto] }) },
        blocks: [
          { id: id(1), kind: 'lesson', body },
          { id: id(2), kind: 'reflection', prompt: guided, guided: true },
          { id: id(3), kind: 'reflection', prompt: reflection },
          { id: id(4), kind: 'goal', prompt: action },
        ],
      });
      return { id: id(0), workbook_slug: book.slug, draft: content, edit_version: 1, published: null, revision: 0 };
    }));
  if (!courseOutlineValid(drafts.map(item => item.draft))) throw new Error('Invalid Beyond the Box course outline.');
  return { book, drafts };
}
