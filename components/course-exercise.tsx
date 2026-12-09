'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { identityReflectionScale, reflectionRatings, type IdentityReflectionPhase } from '../lib/workbooks/identity-reflection';
import type { ExerciseAnswers, ExerciseField } from '../lib/workbooks/exercise-schema';
import { studioPath } from '../lib/studio-path';
import { growthPlanGroups } from '../lib/workbooks/growth-plan';
import { ExerciseFields } from './course-exercise-fields';
import { useExerciseAutosave } from './course-exercise-autosave';

export function CourseExercise({ target, fields, initial, initialVersion, recoveryKey, tool, back, initialCompleted, initialAssessmentCount, assessment, identityPhase, assessmentResultHref, retake, planPdfHref }: {
  target: Parameters<typeof useExerciseAutosave>[0]['target']; fields: ExerciseField[]; initial: ExerciseAnswers;
  initialVersion: number; recoveryKey?: string; tool?: string; back?: string; initialCompleted: boolean; initialAssessmentCount: number; assessment?: boolean; identityPhase?: IdentityReflectionPhase; assessmentResultHref?: string; retake?: boolean; planPdfHref?: string;
}) {
  const autosave = useExerciseAutosave({ target, fields, initial, initialVersion, recoveryKey, initialCompleted, initialAssessmentCount });
  const { status, assessmentCount } = autosave;
  const router = useRouter();
  const submitted = !!identityPhase && assessmentCount > initialAssessmentCount;
  useEffect(() => {
    if (!assessmentResultHref || !submitted) return;
    if (retake) router.replace(assessmentResultHref);
    else router.refresh();
  }, [assessmentResultHref, retake, submitted, router]);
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
  const canExportPlan = !autosave.draftAvailable && (status === 'saved' || (status === 'ready' && initialVersion > 0));
  const error = ['error', 'conflict', 'changed', 'unavailable', 'invalid', 'login'].includes(status);
  return <section className="panel form-panel stack course-exercise" aria-label="Course exercise responses">
    <p role={error ? 'alert' : 'status'} className={error ? 'error' : 'muted'}>{messages[status]}</p>
    {autosave.recoveryError && <p className="muted">Browser recovery is unavailable. Keep this tab open until you see that responses are saved.</p>}
    {(!identityPhase || submitted) && autosave.completed && <p className="module-complete">{assessment ? 'Assessment submitted' : 'Exercise complete'}</p>}
    {assessment && <p>{autosave.assessmentCount} {autosave.assessmentCount === 1 ? 'attempt' : 'attempts'} submitted</p>}
    <fieldset disabled={blocked || submitted}>
      {planPdfHref ? growthPlanGroups(fields).map(group => <fieldset key={group.label} className="panel form-panel stack">
        <legend>{group.label}</legend>
        <ExerciseFields fields={group.fields} answers={autosave.answers} onChange={autosave.edit} />
      </fieldset>) : <ExerciseFields fields={fields} answers={autosave.answers} onChange={autosave.edit} tool={tool} ratingLabels={identityPhase ? identityReflectionScale : undefined} />}
    </fieldset>
    <div className="actions">
      <button className="primary" type="button" disabled={blocked || submitted || status === 'saving' || !autosave.draftAvailable}
        onClick={() => void autosave.save()}>{status === 'error' || status === 'login' ? 'Retry save' : 'Save now'}</button>
      {!planPdfHref && <button className="secondary" type="button" disabled={blocked || submitted || status === 'saving' || (!!identityPhase && !reflectionRatings(autosave.answers)) || (!assessment && autosave.completed && !autosave.draftAvailable)}
        onClick={() => void autosave.save(true)}>{assessment ? 'Submit assessment' : 'Mark exercise complete'}</button>}
      {planPdfHref && (canExportPlan ? <a className="secondary" href={studioPath(planPdfHref)}>Download saved plan PDF</a>
        : <p className="muted">Save your plan to download a printable PDF.</p>)}
      {identityPhase && !submitted && !reflectionRatings(autosave.answers) && <p className="muted">Select a response for all ten statements to submit.</p>}
      {autosave.draftAvailable && error && <button type="button" className="secondary" onClick={autosave.downloadDraft}>Download unsaved copy</button>}
      {autosave.hasConflictedRecovery && <button type="button" className="secondary" onClick={autosave.discardRecovered}>Keep saved version</button>}
      {status === 'conflict' && !autosave.hasConflictedRecovery && <button type="button" className="secondary"
        onClick={() => window.location.reload()}>Reload saved responses</button>}
      {back && <Link className="secondary" href={back} onClick={() => void autosave.save()}>{identityPhase && !submitted ? 'Skip for now' : 'Return to lesson'}</Link>}
    </div>
  </section>;
}
