'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { studioBasePath, studioPath } from '../lib/studio-path';
import { autosaveCourseLesson } from '../lib/workbooks/course-learning-actions';

type Intent = 'save' | 'complete' | 'continue';

function formSnapshot(form: HTMLFormElement) {
  const values = new FormData(form);
  return { values, key: JSON.stringify([...values]) };
}

export function CourseLessonForm({ slug, lesson, revision, version, initialComplete, nextHref, onCompleteHref, reflectionIds, children }: {
  slug: string; lesson: string; revision: number; version: number; initialComplete: boolean; nextHref: string;
  onCompleteHref?: string; reflectionIds: string[]; children: ReactNode;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const state = useRef({ key: '', version, blocked: false, ready: false, inFlight: null as Promise<boolean> | null });
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [completed, setCompleted] = useState(initialComplete);
  const [status, setStatus] = useState({ message: 'Loading your private responses…', error: false });
  const [saving, setSaving] = useState(false);
  const [copyStatus, setCopyStatus] = useState('');

  useEffect(() => {
    if (form.current) state.current.key = formSnapshot(form.current).key;
    state.current.ready = true;
    setStatus({ message: 'Responses autosave as you work.', error: false });
    let visited: string | undefined;
    let recording = false;
    let recorded = false;
    async function record() {
      if (document.visibilityState !== 'visible' || recording || recorded) return;
      recording = true;
      visited ??= new Date().toISOString();
      try {
        const response = await fetch(studioPath('/course-visit'), {
          method: 'POST', credentials: 'same-origin', keepalive: true,
          headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug, lesson, visited }),
        });
        recorded = response.ok;
      } catch { /* Retry when the tab reconnects or becomes visible again. */ }
      finally { recording = false; }
    }
    document.addEventListener('visibilitychange', record);
    window.addEventListener('online', record);
    void record();
    return () => {
      document.removeEventListener('visibilitychange', record);
      window.removeEventListener('online', record);
      clearTimeout(timeout.current);
    };
  }, [slug, lesson]);

  const persist = useCallback(async (intent: Intent = 'save'): Promise<boolean> => {
    const current = state.current;
    clearTimeout(timeout.current);
    while (current.inFlight) await current.inFlight;
    if (!form.current || !current.ready || current.blocked) return false;
    const { key, values } = formSnapshot(form.current);
    if (intent === 'save' && key === current.key) return true;
    setSaving(true);
    setStatus({ message: 'Saving responses…', error: false });
    const request = (async () => {
      try {
        const result = await autosaveCourseLesson(slug, lesson, revision, current.version, intent !== 'save', values);
        if (result.status !== 'saved') {
          current.blocked = result.status === 'conflict' || result.status === 'changed';
          const messages = {
            error: 'Could not save. Your responses are still here. Try again.',
            invalid: 'Review your responses before saving.',
            conflict: 'A newer version was saved in another tab. Copy your unsaved responses before reloading.',
            changed: 'This lesson changed. Copy your unsaved responses before reloading.',
            unavailable: 'This lesson is currently unavailable for saving.',
          };
          setStatus({ error: true, message: result.message ?? messages[result.status] });
          return false;
        }
        current.version = result.version;
        current.key = key;
        setCompleted(result.completed);
        if (result.completionChanged && intent === 'save') router.refresh();
        setStatus(result.needsAnswers
          ? { message: 'Draft saved. Answer every exercise before completing the lesson.', error: true }
          : { message: intent === 'save' ? 'Responses saved.' : 'Lesson completed.', error: false });
        return !result.needsAnswers;
      } catch {
        setStatus({ error: true, message: 'Could not save. Your responses are still here. Try again.' });
        return false;
      } finally {
        current.inFlight = null;
        setSaving(false);
      }
    })();
    current.inFlight = request;
    const saved = await request;
    if (saved && intent === 'continue') router.push(nextHref);
    else if (saved && intent === 'complete') {
      if (onCompleteHref && !completed) router.push(onCompleteHref);
      else router.refresh();
    }
    return saved;
  }, [slug, lesson, revision, router, nextHref, onCompleteHref, completed]);

  useEffect(() => {
    function dirty() {
      return Boolean(form.current && state.current.ready && formSnapshot(form.current).key !== state.current.key);
    }
    function flush(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.defaultPrevented || !dirty()) return;
      const link = event.target instanceof Element ? event.target.closest('a') : null;
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
      const target = new URL(link.href);
      if (target.origin !== location.origin || (studioBasePath && target.pathname !== studioBasePath && !target.pathname.startsWith(studioBasePath + '/')) || (target.pathname === location.pathname && target.search === location.search)) return;
      event.preventDefault();
      void persist().then(saved => { if (saved) router.push((studioBasePath ? target.pathname.slice(studioBasePath.length) : target.pathname) + target.search + target.hash); });
    }
    function beforeUnload(event: BeforeUnloadEvent) {
      if (dirty()) { event.preventDefault(); event.returnValue = ''; }
    }
    function visibility() {
      if (document.visibilityState === 'hidden' && dirty()) void persist();
    }
    document.addEventListener('click', flush, true);
    window.addEventListener('beforeunload', beforeUnload);
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('online', visibilitySave);
    function visibilitySave() { if (dirty()) void persist(); }
    return () => {
      document.removeEventListener('click', flush, true);
      window.removeEventListener('beforeunload', beforeUnload);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('online', visibilitySave);
    };
  }, [persist, router]);

  function change(event: FormEvent<HTMLFormElement>) {
    if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
      || !event.target.name || state.current.blocked) return;
    setStatus({ message: 'Unsaved changes.', error: false });
    clearTimeout(timeout.current);
    timeout.current = setTimeout(() => void persist(), 650);
  }

  async function copyReflection() {
    if (!form.current) return;
    const values = new FormData(form.current);
    const text = reflectionIds.map(id => String(values.get(id) ?? '').trim()).filter(Boolean).join('\n\n');
    if (!text) {
      setCopyStatus('Write a reflection before copying it.');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus('Reflection copied.');
    } catch {
      setCopyStatus('Clipboard unavailable. Select the reflection text to copy it.');
    }
  }

  return <form ref={form} className="stack course-lesson-form" onChange={change} onSubmit={event => {
    event.preventDefault();
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const intent = button instanceof HTMLButtonElement ? button.value as Intent : 'save';
    void persist(intent);
  }}>
    {completed && <p className="module-complete">Lesson complete</p>}
    <p className={status.error ? 'error feedback' : 'muted course-save-status'} role={status.error ? 'alert' : 'status'}>{status.message}</p>
    {children}
    <div className="actions course-lesson-actions">
      <button type="submit" className="secondary" value="save" disabled={saving}>Save responses</button>
      <button type="submit" className="primary" value="complete" disabled={saving}>{completed ? 'Save and keep complete' : 'Complete lesson'}</button>
      <button type="submit" className="secondary" value="continue" disabled={saving}>{completed ? 'Save and continue' : 'Complete and continue'}</button>
      {reflectionIds.length > 0 && <button className="secondary" type="button" onClick={() => void copyReflection()}>Copy reflection</button>}
    </div>
    {copyStatus && <p className="muted" aria-live="polite">{copyStatus}</p>}
  </form>;
}
