import { account, demoSnapshot } from '../../lib/data';
import { demo } from '../../lib/session';
import { readDemoWorkbooks } from '../../lib/workbooks/demo-store';

export async function GET(request: Request) {
  const workbooksOnly = new URL(request.url).searchParams.get('scope') === 'workbooks';
  let data: object;
  if (demo) {
    const [snapshot, workbook] = await Promise.all([demoSnapshot(), readDemoWorkbooks()]);
    const workbooks = {
      workbookResponses: snapshot.answers, moduleResponses: workbook.progress,
      courseExerciseAttempts: workbook.exerciseAttempts ?? [], courseAssessments: workbook.assessmentAttempts ?? [],
      courseLearning: Object.entries(workbook.learning ?? {}).map(([course_slug, value]) => ({ course_slug, ...value })),
    };
    data = workbooksOnly ? workbooks : {
      journalEntries: snapshot.journal, goals: snapshot.goals, milestones: snapshot.milestones,
      goalHistory: snapshot.activity, ...workbooks,
    };
  } else {
    const { client } = await account();
    const result = await client.rpc(workbooksOnly ? 'export_workbook_activity' : 'export_personal_activity');
    if (result.error || !result.data) return new Response('Your export could not be created.', { status: 500, headers: { 'Cache-Control': 'private, no-store' } });
    data = result.data;
  }
  const filename = workbooksOnly ? 'kmoybox-workbook-responses.json' : 'kmoybox-personal-activity.json';
  return new Response(JSON.stringify({ formatVersion: 1, exportedAt: new Date().toISOString(), ...data }, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="' + filename + '"',
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
