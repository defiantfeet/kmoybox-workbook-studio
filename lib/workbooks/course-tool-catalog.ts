import { findModule } from '../becoming/catalog';
import { defaultDomains } from '../becoming/wheel';
import { valueLibrary } from '../becoming/values';
import { habitStates, weekdays } from '../becoming/habits';
import type { ModuleContent } from './schema';
import type { ExerciseField } from './exercise-schema';

type Activity = { key: string; title: string; instructions?: string; fields: ExerciseField[]; tool?: string; assessment?: boolean };

const journal = (id: string, label: string): ExerciseField => ({ id, label, kind: 'journal' });
const short = (id: string, label: string): ExerciseField => ({ id, label, kind: 'short' });
const plan = (id: string, label: string): ExerciseField => ({ id, label, kind: 'plan' });
const table = (id: string, label: string, ...columns: string[]): ExerciseField => ({ id, label, kind: 'table', columns });
const rating = (id: string, label: string, min = 1): ExerciseField => ({ id, label, kind: 'rating', min, max: 10 });
const emotions: ExerciseField = { id: 'emotions', label: 'Emotions', kind: 'emotions' };
const states = habitStates.filter(state => state !== 'Not recorded');
const checkIn: ExerciseField = {
  id: 'logged-days', label: 'Days practiced', kind: 'multiple', limit: 7,
  options: weekdays.map(label => ({ id: label.toLowerCase(), label })),
};

const toolFields: Record<string, ExerciseField[]> = {
  'identity-mapping': [
    table('roles', 'Identity map', 'Role or label', 'Where it comes from', 'What fits today'),
    journal('reflection', 'Which part of your identity would you like to make more space for?'),
  ],
  'values-assessment': [
    { id: 'ranked-values', label: 'Choose and rank your core values', kind: 'ranking', limit: 5,
      options: valueLibrary.map(({ id, label }) => ({ id, label })) },
    journal('meaning', 'Why do these values matter to you?'),
    plan('practice', 'One way to practice a core value'),
  ],
  'life-timeline': [
    table('events', 'Turning points', 'Event', 'Approximate date', 'What changed'),
    journal('pattern', 'What do you notice when you look at the events together?'),
  ],
  'thought-record': [
    journal('situation', 'What happened?'), journal('thought', 'What thought came up?'), emotions,
    rating('intensity', 'Emotion intensity', 0), journal('response', 'How did you respond?'),
  ],
  'emotional-wheel': [
    emotions, rating('intensity', 'Emotion intensity', 0),
    journal('needs', 'What might this feeling be telling you that you need?'),
  ],
  'cognitive-reframing': [
    journal('thought', 'What is the thought?'), journal('supports', 'What evidence supports it?'),
    journal('alternatives', 'What evidence gives you another perspective?'),
    journal('balanced', 'What is a more balanced thought you could try?'),
  ],
  'inner-critic-dialogue': [
    table('dialogue', 'Dialogue', 'What your inner critic says', 'What it might be protecting', 'A kind and honest reply'),
    short('statement', 'Supportive statement to remember'),
  ],
  'mood-tracker': [
    emotions, rating('mood', 'Mood rating'), rating('energy', 'Energy rating'),
    journal('context', 'What was happening around this check-in?'),
  ],
  'relationship-inventory': [
    table('relationships', 'Relationship inventory', 'Connection', 'What feels supportive', 'Where you need space or reciprocity'),
    plan('next-step', 'One relationship intention'),
  ],
  'social-integration': [
    journal('connection', 'Where would you like to feel more connected?'),
    journal('support', 'What support would make that action easier?'), plan('participation', 'Your next participation step'),
  ],
  'boundary-builder': [
    journal('situation', 'What situation needs a boundary?'), journal('capacity', 'What are you willing and able to offer?'),
    short('script', 'How could you communicate your boundary in one sentence?'), plan('practice', 'Plan a way to practice'),
  ],
  'body-awareness-map': [
    { id: 'regions', label: 'Where do you notice a sensation?', kind: 'body' },
    journal('sensations', 'What do you notice in that area or elsewhere?'), rating('intensity', 'Sensation intensity', 0),
    journal('support', 'What response, if any, would feel supportive?'),
  ],
  'wheel-of-life': [
    ...defaultDomains.map(([id, label]) => rating(id, label)),
    journal('reflection', 'Where would a small change make a difference?'),
  ],
  'future-self-visualization': [
    journal('day', 'What does an ordinary day in your future look and feel like?'),
    journal('choices', 'What choices helped your future self get there?'), plan('first-step', 'Your first step this week'),
  ],
  'habit-tracker': [
    short('habit', 'Habit to practice'), checkIn,
    table('check-ins', 'Practice log (' + states.join(', ') + ')', 'Date', 'Status', 'Notes'),
    plan('next-week', 'Plan to keep practicing'),
  ],
};

export function lessonActivities(content: ModuleContent): Activity[] {
  const lesson = content.courseLesson;
  if (!lesson) return [];
  const tool = findModule(lesson.growthTool);
  const growth: Activity[] = tool ? [{
    key: 'growth:' + tool.slug, title: tool.title, instructions: tool.description, tool: tool.slug,
    fields: toolFields[tool.slug] ?? tool.fields.map((field, index) => journal('prompt-' + (index + 1), field.label)),
  }] : [];
  return [...growth, ...(lesson.activities ?? []).map(({ id, ...activity }) => ({ ...activity, key: 'custom:' + id }))];
}
