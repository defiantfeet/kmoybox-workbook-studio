import type { MetadataRoute } from 'next';
import { authURL } from '../lib/auth/recovery';
import { loadCommerce } from '../lib/workbooks/commerce-data';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const slug = 'beyond-the-box';
  const url = authURL('/workbooks/' + slug);
  const offer = url ? await loadCommerce(slug) : null;
  return url && offer?.publicLanding ? [{ url: url.href }] : [];
}
