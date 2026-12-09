import Image from 'next/image';
import { studioPath } from '../lib/studio-path';

export function CourseCover({ coverId, fallback = false, eager = false }: { coverId?: string; fallback?: boolean; eager?: boolean }) {
  if (!coverId && !fallback) return null;
  return <Image className="course-cover" src={studioPath(coverId ? '/course-cover/' + coverId : '/studio-hero.webp')}
    alt="" loading={eager ? 'eager' : undefined} width={720} height={360} unoptimized />;
}
