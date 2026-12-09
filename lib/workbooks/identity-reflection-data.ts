import 'server-only';

import { account } from '../data';
import { demo } from '../session';
import { readDemoWorkbooks } from './demo-store';
import type { ExerciseAnswers } from './exercise-schema';
import { identityReflectionIds, reflectionRatings } from './identity-reflection';

export async function loadIdentityReflection(includeFinal = true) {
  const initialKey = 'custom:' + identityReflectionIds.initial;
  const finalKey = 'custom:' + identityReflectionIds.final;
  if (demo) {
    const attempts = (await readDemoWorkbooks()).assessmentAttempts?.filter(row => row.course_slug === 'beyond-the-box');
    return {
      initial: reflectionRatings(attempts?.find(row => row.exercise_key === initialKey)?.answers),
      latestInitial: reflectionRatings(attempts?.findLast(row => row.exercise_key === initialKey)?.answers),
      final: reflectionRatings(attempts?.findLast(row => row.exercise_key === finalKey)?.answers),
    };
  }

  const { client, user } = await account();
  async function loadSnapshot(key: string, ascending: boolean) {
    const { data, error } = await client.from('course_assessment_attempts').select('answers')
      .eq('user_id', user.id).eq('course_slug', 'beyond-the-box').eq('exercise_key', key)
      .order('submitted_at', { ascending }).order('submission_id', { ascending }).limit(1).maybeSingle();
    if (error) throw new Error('Your Identity Reflection could not be loaded.');
    return reflectionRatings(data?.answers as ExerciseAnswers | undefined);
  }
  const [initial, latestInitial, final] = await Promise.all([
    loadSnapshot(initialKey, true), loadSnapshot(initialKey, false), includeFinal ? loadSnapshot(finalKey, false) : undefined,
  ]);
  return { initial, latestInitial, final };
}
