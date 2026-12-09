export const beyondTheBoxCertificateLessons = 21;

export function certificateEligible(slug: string, total: number, completed: number) {
  return slug === 'beyond-the-box' && total === beyondTheBoxCertificateLessons && completed === total;
}

export function certificatePdfPath(slug: string) {
  return '/course-documents/' + slug + '/certificate';
}
