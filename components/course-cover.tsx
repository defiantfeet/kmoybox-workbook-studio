import Image from 'next/image';
import { studioPath } from '../lib/studio-path';

export function CourseCover({ coverId }: { coverId?: string }) {
  if (!coverId) return null;
  return <Image className="course-cover" src={studioPath('/course-cover/' + coverId)}
    alt="" width={720} height={360} unoptimized />;
}
