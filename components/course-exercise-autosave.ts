'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { saveCourseExercise } from '../lib/workbooks/course-exercise-actions';
import { exerciseAnswers, type ExerciseAnswers, type ExerciseField, type ExerciseValue } from '../lib/workbooks/exercise-schema';

type Target = Parameters<typeof saveCourseExercise>[0];
type SaveStatus = Awaited<ReturnType<typeof saveCourseExercise>>['status'];
type Status = 'loading' | 'ready' | 'pending' | 'saving' | SaveStatus;
type RecoveryStore = { key: CryptoKey; name: string };
const expiry = 24 * 60 * 60 * 1000;
const recoverySchema = z.object({ version: z.number().int().nonnegative(), revision: z.number().int().positive(),
  answers: z.record(z.string(), z.unknown()), time: z.number().finite() });

function serialized(answers: ExerciseAnswers) {
  return JSON.stringify(answers, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value);
}

function bytes(value: string) {
  return Uint8Array.from(atob(value), letter => letter.charCodeAt(0));
}
function base64(value: Uint8Array) {
  // Encode chunks to keep large journal drafts below the function argument limit.
  let binary = '';
  for (let index = 0; index < value.length; index += 8192) binary += String.fromCharCode(...value.subarray(index, index + 8192));
  return btoa(binary);
}

async function openRecovery(secret: string): Promise<RecoveryStore> {
  const raw = bytes(secret);
  const [key, fingerprint] = await Promise.all([
    crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']),
    crypto.subtle.digest('SHA-256', raw),
  ]);
  return { key, name: 'kmoybox-course-recovery:' + base64(new Uint8Array(fingerprint)) };
}

async function readRecovery({ key, name }: RecoveryStore) {
  const raw = sessionStorage.getItem(name);
  if (!raw) return undefined;
  const [nonce, ciphertext] = raw.split('.');
  if (!nonce || !ciphertext) return undefined;
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(nonce) }, key, bytes(ciphertext));
  const decoded = recoverySchema.safeParse(JSON.parse(new TextDecoder().decode(plaintext)));
  if (!decoded.success || Date.now() - decoded.data.time > expiry) {
    sessionStorage.removeItem(name);
    return undefined;
  }
  return decoded.data;
}

export function useExerciseAutosave({ target, fields, initial, initialVersion, recoveryKey, initialCompleted, initialAssessmentCount }: {
  target: Target; fields: ExerciseField[]; initial: ExerciseAnswers; initialVersion: number; recoveryKey?: string; initialCompleted: boolean; initialAssessmentCount: number;
}) {
  const [answers, setAnswers] = useState(initial);
  const [status, setStatus] = useState<Status>('loading');
  const [draftAvailable, setDraftAvailable] = useState(false);
  const [completed, setCompleted] = useState(initialCompleted);
  const [assessmentCount, setAssessmentCount] = useState(initialAssessmentCount);
  const [recoveryError, setRecoveryError] = useState(false);
  const state = useRef({
    latest: initial, saved: serialized(initial), version: initialVersion, busy: false, blocked: false,
    ready: false, ticket: 0, submission: undefined as { id: string; signature: string } | undefined, store: undefined as RecoveryStore | undefined,
    conflicted: undefined as Record<string, unknown> | undefined,
  });
  const { slug, lessonId, key, revision } = target;
  const definitions = useRef(fields);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const persist = useCallback(async () => {
    const current = state.current;
    const store = current.store;
    if (!store || current.conflicted) return;
    const ticket = ++current.ticket;
    try {
      if (!current.busy && serialized(current.latest) === current.saved) {
        sessionStorage.removeItem(store.name);
        return;
      }
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const record = new TextEncoder().encode(JSON.stringify({
        revision, version: current.version, answers: current.latest, time: Date.now(),
      }));
      const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, store.key, record);
      if (current.ticket === ticket) sessionStorage.setItem(store.name, base64(iv) + '.' + base64(new Uint8Array(ciphertext)));
    } catch {
      setRecoveryError(true);
    }
  }, [revision]);

  const save = useCallback(async (submit = false) => {
    const current = state.current;
    clearTimeout(timer.current);
    if (!current.ready || current.busy || current.blocked || (!submit && serialized(current.latest) === current.saved)) return;
    current.busy = true;
    setStatus('saving');
    try {
      let submitting = submit;
      while (submitting || serialized(current.latest) !== current.saved) {
        const sent = current.latest;
        const signature = serialized(sent);
        if (submitting && current.submission?.signature !== signature) current.submission = { id: crypto.randomUUID(), signature };
        const result = await saveCourseExercise({ slug, lessonId, key, revision }, current.version, sent,
          submitting ? current.submission?.id : undefined);
        if (result.status !== 'saved') {
          if (result.status === 'conflict' || result.status === 'changed' || result.status === 'unavailable') current.blocked = true;
          setStatus(result.status);
          return;
        }
        if (result.completed !== undefined) setCompleted(result.completed);
        else if (signature !== current.saved) setCompleted(false);
        if (typeof result.assessmentCount === 'number') setAssessmentCount(result.assessmentCount);
        if (submitting) current.submission = undefined;
        submitting = false;
        current.version = result.version;
        current.saved = signature;
        void persist();
      }
      setDraftAvailable(false);
      setStatus('saved');
    } catch {
      setStatus('error');
    } finally {
      current.busy = false;
      void persist();
    }
  }, [slug, lessonId, key, revision, persist]);

  useEffect(() => {
    let active = true;
    async function restore() {
      const current = state.current;
      try {
        if (recoveryKey && globalThis.crypto?.subtle) {
          const store = await openRecovery(recoveryKey);
          const pending = await readRecovery(store);
          if (!active) return;
          current.store = store;
          if (pending && serialized(pending.answers as ExerciseAnswers) !== current.saved) {
            const decoded = exerciseAnswers(definitions.current, pending.answers);
            if (decoded && pending.version === current.version && pending.revision === revision) {
              current.latest = decoded;
              setAnswers(decoded);
              setDraftAvailable(true);
              setStatus('pending');
              timer.current = setTimeout(() => void save(), 650);
              return;
            }
            current.conflicted = pending.answers;
            current.blocked = true;
            setDraftAvailable(true);
            setStatus('conflict');
            return;
          }
          if (pending) sessionStorage.removeItem(store.name);
        } else if (active) setRecoveryError(true);
      } catch {
        if (active) setRecoveryError(true);
      } finally {
        if (active) current.ready = true;
      }
      if (active) setStatus('ready');
    }
    void restore();
    const onOnline = () => void save();
    const onHidden = () => { if (document.visibilityState === 'hidden') void save(); };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onHidden);
    return () => {
      active = false;
      clearTimeout(timer.current);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onHidden);
    };
  }, [recoveryKey, save, revision]);

  function edit(id: string, value?: ExerciseValue) {
    const current = state.current;
    if (current.blocked) return;
    const next = { ...current.latest };
    if (value === undefined) delete next[id];
    else next[id] = value;
    current.latest = next;
    setAnswers(next);
    const dirty = serialized(next) !== current.saved || current.busy;
    setDraftAvailable(dirty);
    setStatus(dirty ? 'pending' : 'ready');
    void persist();
    clearTimeout(timer.current);
    if (dirty) timer.current = setTimeout(() => void save(), 650);
  }

  function downloadDraft() {
    const current = state.current;
    const url = URL.createObjectURL(new Blob([JSON.stringify(current.conflicted ?? current.latest, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kmoybox-unsaved-course-exercise.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function discardRecovered() {
    const current = state.current;
    if (!current.conflicted) return;
    try { if (current.store) sessionStorage.removeItem(current.store.name); } catch { setRecoveryError(true); }
    current.conflicted = undefined;
    current.blocked = false;
    setDraftAvailable(false);
    setStatus('ready');
  }

  return { answers, status, completed, assessmentCount, draftAvailable, recoveryError, edit, save, downloadDraft, discardRecovered,
    hasConflictedRecovery: Boolean(state.current.conflicted),
  };
}
