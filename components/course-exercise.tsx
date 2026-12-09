'use client';

import Link from 'next/link';
import type { ExerciseAnswers, ExerciseField } from '../lib/workbooks/exercise-schema';
import { ExerciseFields } from './course-exercise-fields';
import { useExerciseAutosave } from './course-exercise-autosave';

export function CourseExercise({ target, fields, initial, initialVersion, recoveryKey, tool, back }: {
  target: Parameters<typeof useExerciseAutosave>[0]['target']; fields: ExerciseField[]; initial: ExerciseAnswers;
  initialVersion: number; recoveryKey?: string; tool?: string; back?: string;
}) {
  const autosave = useExerciseAutosave({ target, fields, initial, initialVersion, recoveryKey });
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
    <fieldset disabled={blocked}>
      <ExerciseFields fields={fields} answers={autosave.answers} onChange={autosave.edit} tool={tool} />
    </fieldset>
    <div className="actions">
      <button className="primary" type="button" disabled={blocked || status === 'saving' || !autosave.draftAvailable}
        onClick={() => void autosave.save()}>{status === 'error' || status === 'login' ? 'Retry save' : 'Save now'}</button>
      {autosave.draftAvailable && error && <button type="button" className="secondary" onClick={autosave.downloadDraft}>Download unsaved copy</button>}
      {autosave.hasConflictedRecovery && <button type="button" className="secondary" onClick={autosave.discardRecovered}>Keep saved version</button>}
      {status === 'conflict' && !autosave.hasConflictedRecovery && <button type="button" className="secondary"
        onClick={() => window.location.reload()}>Reload saved responses</button>}
      {back && <Link className="secondary" href={back} onClick={() => void autosave.save()}>Return to lesson</Link>}
    </div>
  </section>;
}
