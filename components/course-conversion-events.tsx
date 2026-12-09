'use client';

import { useEffect, useRef } from 'react';
import { studioPath } from '../lib/studio-path';

export function CourseConversionEvent({ slug, kind }: {
  slug: string; kind: 'landing_view' | 'assessment_start' | 'free_lesson_start';
}) {
  const previous = useRef('');
  useEffect(() => {
    const key = slug + ':' + kind;
    if (previous.current === key) return;
    previous.current = key;
    void fetch(studioPath('/course-conversion'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ slug, kind }),
    }).catch(() => undefined);
  }, [slug, kind]);
  return null;
}
