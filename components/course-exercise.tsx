'use client';

import Link from 'next/link';
import type { ExerciseAnswers, ExerciseField } from '../lib/workbooks/exercise-schema';
import { ExerciseFields } from './course-exercise-fields';
import { useExerciseAutosave } from './course-exercise-autosave';

export function CourseExercise({ target, fields, initial, initialVersion, recoveryKey, tool, back, initialCompleted, initialAssessmentCount, assessment }: {
  target: Parameters<typeof useExerciseAutosave>[0]['target']; fields: ExerciseField[]; initial: ExerciseAnswers;
  initialVersion: number; recoveryKey?: string; tool?: string; back?: string; initialCompleted: boolean; initialAssessmentCount: number; assessment?: boolean;
}) {
  const autosave = useExerciseAutosave({ target, fields, initial, initialVersion, recoveryKey, initialCompleted, initialAssessmentCount });
  const { status } = autosave;
  const blocked = status === 'loading' || status === 'conflict' || status === 'changed' || status === 'unavailable';
  const messages = {
    loading: 'Checking for saved responses…', ready: initialVersion ? 'Saved responses loaded.' : 'Responses save as you work.',
    pending: 'Unsaved changes.', saving: 'Saving…', saved: 'Responses saved.',
    error: 'Could not save. Your responses are still here. Try again when connected.',
    invalid: 'Could not save. Check the length and format of your responses.',
    login: 'Sign in again to save. Keep this tab open so you can retry.',
    changed: 'This lesson changed after you opened it. Keep a copy of your unsaved responses before reloading.',
    unavailable: 'This exercise is no longer available. You can keep a copy of any unsaved responses.',
    conflict: 'There is a newer saved version or an earlier recovery draft. Your unsaved work has been kept separate.',
  };
  const error = ['error', 'conflict', 'changed', 'unavailable', 'invalid', 'login'].includes(status);
  return <section className="panel form-panel stack course-exercise" aria-label="Course exercise responses">
    <p role={error ? 'alert' : 'status'} className={error ? 'error' : 'muted'}>{messages[status]}</p>
    {autosave.recoveryError && <p className="muted">Browser recovery is unavailable. Keep this tab open until you see that responses are saved.</p>}
    {autosave.completed && <p className="module-complete">{assessment ? 'Assessment submitted' : 'Exercise complete'}</p>}
    {assessment && <p>{autosave.assessmentCount} {autosave.assessmentCount === 1 ? 'attempt' : 'attempts'} submitted</p>}
    <fieldset disabled={blocked}>
      <ExerciseFields fields={fields} answers={autosave.answers} onChange={autosave.edit} tool={tool} />
    </fieldset>
    <div className="actions">
      <button className="primary" type="button" disabled={blocked || status === 'saving' || !autosave.draftAvailable}
        onClick={() => void autosave.save()}>{status === 'error' || status === 'login' ? 'Retry save' : 'Save now'}</button>
      <button className="secondary" type="button" disabled={blocked || status === 'saving' || (!assessment && autosave.completed && !autosave.draftAvailable)}
        onClick={() => void autosave.save(true)}>{assessment ? 'Submit assessment' : 'Mark exercise complete'}</button>
      {autosave.draftAvailable && error && <button type="button" className="secondary" onClick={autosave.downloadDraft}>Download unsaved copy</button>}
      {autosave.hasConflictedRecovery && <button type="button" className="secondary" onClick={autosave.discardRecovered}>Keep saved version</button>}
      {status === 'conflict' && !autosave.hasConflictedRecovery && <button type="button" className="secondary"
        onClick={() => window.location.reload()}>Reload saved responses</button>}
      {back && <Link className="secondary" href={back} onClick={() => void autosave.save()}>Return to lesson</Link>}
    </div>
  </section>;
}
