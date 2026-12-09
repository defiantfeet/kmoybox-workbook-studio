import { z } from 'zod';
import { account } from '../../../lib/data';
import { demo, supabase } from '../../../lib/session';
import { readDemoWorkbooks } from '../../../lib/workbooks/demo-store';
import { syncCourseReleases } from '../../../lib/workbooks/repository';

const headers = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" };

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) return new Response(null, { status: 404, headers });
  if (demo) {
    const cover = (await readDemoWorkbooks()).covers?.[id.data];
    return cover ? new Response(new Uint8Array(Buffer.from(cover.image, 'base64')), {
      headers: { ...headers, 'Content-Type': cover.mime },
    }) : new Response(null, { status: 404, headers });
  }
  const publicClient = await supabase();
  const preview = await publicClient?.rpc('public_course_cover', { cover_id: id.data }).maybeSingle();
  const image = preview?.data as { mime: string; bytes: string } | null | undefined;
  if (image && image.bytes.startsWith('\\x')) return new Response(new Uint8Array(Buffer.from(image.bytes.slice(2), 'hex')), {
    headers: { ...headers, 'Content-Type': image.mime },
  });
  const { client } = await account();
  await syncCourseReleases(client);
  const { data } = await client.from('course_covers').select('mime,bytes').eq('id', id.data).maybeSingle();
  if (!data || typeof data.bytes !== 'string' || !data.bytes.startsWith('\\x')) return new Response(null, { status: 404, headers });
  return new Response(new Uint8Array(Buffer.from(data.bytes.slice(2), 'hex')), {
    headers: { ...headers, 'Content-Type': data.mime },
  });
}
