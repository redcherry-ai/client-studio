/**
 * Enhancement E2b (spec v1.5 §5) — custom briefing templates.
 * Database / API level. Fictional data only.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, service, type World } from './fixtures';

let w: World;
const cat: Record<string, string> = {};
beforeAll(async () => {
  w = await buildWorld();
  for (const c of (await service.from('project_categories').select('id, name')).data!) cat[c.name] = c.id;
});

async function draft(category: string, method: 'written' | 'moodboard' | 'both' = 'written') {
  return (await w.managerA.client.from('job_requests').insert({
    organisation_id: w.orgA.id, title: `Request ${randomUUID().slice(0, 4)}`, idempotency_key: randomUUID(), category_id: cat[category],
    deliverables: 'Artwork files', intended_use: 'Print and web', briefing_method: method,
    description: method === 'moodboard' ? null : 'A clear written description of what we need, with enough detail to start.',
  }).select('id').single()).data!.id as string;
}
async function addMoodboardItem(requestId: string) {
  const board = (await service.from('project_moodboards').insert({ organisation_id: w.orgA.id, job_request_id: requestId, created_by: w.managerA.id }).select('id').single()).data!;
  await service.from('moodboard_items').insert({ organisation_id: w.orgA.id, moodboard_id: board.id, item_type: 'external_link', external_url: 'https://example.com/inspo', created_by: w.managerA.id }).throwOnError();
}
const save = (id: string, answers: Record<string, unknown>, c = w.managerA.client) => c.rpc('save_brief_answers', { p_job_request_id: id, p_answers: answers as never });
const submit = (id: string) => w.managerA.client.rpc('submit_job_request', { p_job_request_id: id });
const template = async (name: string) => (await service.from('brief_templates').select('id, current_version_id').eq('name', name).single()).data!;

describe('template administration', () => {
  it('the eight starter templates are published and linked to categories', async () => {
    const { data } = await w.managerA.client.from('brief_templates').select('name, status').order('name');
    expect(data!.map((t) => t.name)).toEqual(expect.arrayContaining([
      'Business cards and stationery', 'General design brief', 'Logo and brand identity', 'Packaging and labels',
      'Print advertising and marketing', 'Social media and digital', 'Website design', 'Wedding and event stationery']));
    // Clients can read the published questions (needed to show the form)…
    const logo = await template('Logo and brand identity');
    const v = await w.managerA.client.from('brief_template_versions').select('id, fields').eq('id', logo.current_version_id!).maybeSingle();
    expect(v.data?.id).toBe(logo.current_version_id);
    expect((v.data!.fields as Array<{ key: string }>).some((f) => f.key === 'business_name')).toBe(true);
    // …but not other templates' drafts or superseded versions they have no request for.
    expect((await anonClient().from('brief_template_versions').select('id')).data ?? []).toEqual([]);
    const { data: links } = await w.managerA.client.from('brief_template_categories').select('category_id').eq('template_id', (await template('Wedding and event stationery')).id);
    expect(links!.map((l) => l.category_id)).toEqual([cat['Print Design']]);
  });

  it('only Red Cherry creates, edits and publishes; drafts and working copies stay private; visitors see nothing', async () => {
    expect((await w.managerA.client.from('brief_templates').insert({ name: 'Rogue' })).error).not.toBeNull();
    const t = (await w.admin.client.from('brief_templates').insert({ name: 'Signage brief' }).select('id').single()).data!;
    expect((await w.managerA.client.from('brief_templates').select('id').eq('id', t.id)).data).toEqual([]);
    await w.admin.client.from('brief_template_fields').insert({ template_id: t.id, key: 'sign_size', type: 'short_text', label: 'Sign size', required: true }).throwOnError();
    expect((await w.managerA.client.from('brief_template_fields').select('id').eq('template_id', t.id)).data).toEqual([]);
    expect((await w.managerA.client.from('brief_template_fields').insert({ template_id: t.id, key: 'x', type: 'short_text', label: 'x' })).error).not.toBeNull();
    expect((await w.managerA.client.rpc('publish_brief_template', { p_template_id: t.id })).error?.message).toBe('not_authorised');
    expect((await w.admin.client.rpc('publish_brief_template', { p_template_id: t.id })).data).toMatchObject({ status: 'published' });
    expect((await w.managerA.client.from('brief_templates').select('id').eq('id', t.id)).data).toHaveLength(1);
    expect((await anonClient().from('brief_templates').select('id')).data ?? []).toEqual([]);
  });

  it('publishing validates questions; published versions are frozen; later edits need a new publish', async () => {
    const t = (await w.admin.client.from('brief_templates').insert({ name: 'Vehicle wrap brief' }).select('id').single()).data!;
    expect((await w.admin.client.rpc('publish_brief_template', { p_template_id: t.id })).error?.message).toBe('template_has_no_questions');
    await w.admin.client.from('brief_template_fields').insert({ template_id: t.id, key: 'vehicle', type: 'dropdown', label: 'Vehicle', options: ['Van'] }).throwOnError();
    expect((await w.admin.client.rpc('publish_brief_template', { p_template_id: t.id })).error?.message).toBe('template_field_needs_options');
    expect((await w.admin.client.from('brief_template_fields').insert({ template_id: t.id, key: 'Bad Key', type: 'short_text', label: 'x' })).error?.code).toBe('23514');
    await w.admin.client.from('brief_template_fields').update({ options: ['Van', 'Ute', 'Truck'] }).eq('template_id', t.id).throwOnError();
    const v1 = (await w.admin.client.rpc('publish_brief_template', { p_template_id: t.id })).data.current_version_id;
    await w.admin.client.from('brief_template_fields').update({ label: 'Vehicle type' }).eq('template_id', t.id).throwOnError();
    const frozen = (await service.from('brief_template_versions').select('fields').eq('id', v1).single()).data!.fields as Array<{ label: string }>;
    expect(frozen[0].label).toBe('Vehicle');
    expect((await service.from('brief_template_versions').update({ name: 'x' }).eq('id', v1)).error).not.toBeNull();
    const v2 = (await w.admin.client.rpc('publish_brief_template', { p_template_id: t.id })).data.current_version_id;
    expect(v2).not.toBe(v1);
  });
});

describe('answers and submission', () => {
  it('required questions are enforced server-side', async () => {
    const id = await draft('Branding & Identity');
    expect((await submit(id)).error?.message).toBe('request_brief_incomplete');
    const missing = (await w.managerA.client.rpc('get_brief_missing', { p_job_request_id: id })).data as string[];
    expect(missing).toEqual(['Business or brand name', 'What does the business do?', 'Who are your customers?', 'Where will the logo appear?']);
    await save(id, { business_name: 'Tūī Coffee', business_description: 'Small-batch roastery', target_audience: 'Locals', intended_uses: ['Signage', 'Website'] }).then((r) => expect(r.error).toBeNull());
    expect((await submit(id)).error).toBeNull();
  });

  it('a visual-only brief skips subjective questions but still needs the factual ones', async () => {
    const id = await draft('Branding & Identity', 'moodboard');
    await addMoodboardItem(id);
    const missing = (await w.managerA.client.rpc('get_brief_missing', { p_job_request_id: id })).data as string[];
    expect(missing).toEqual(['Business or brand name', 'Where will the logo appear?']);
    await save(id, { business_name: 'Tūī Coffee', intended_uses: ['Print'] });
    expect((await submit(id)).error).toBeNull();
  });

  it('answers are validated by type; unknown questions are ignored; another request’s files are refused', async () => {
    const id = await draft('Packaging & Labels');
    const bad: Array<[Record<string, unknown>, string]> = [
      [{ printing_method: 'Screen printing' }, 'Printing method'],
      [{ finishing: ['Gloss', 'Glitter'] }, 'Finishing preferences'],
      [{ product_name: 'x'.repeat(501) }, 'Product name'],
      [{ dieline: [w.fileA1.id] }, 'Dieline or printer template'],
    ];
    for (const [answers, label] of bad) {
      const r = await save(id, answers);
      expect(r.error?.message, label).toBe('invalid_brief_answer');
      expect(r.error?.details).toBe(label);
    }
    const web = await draft('Website & Digital Assets');
    expect((await save(web, { existing_url: 'javascript:alert(1)' })).error?.details).toBe('Existing website address');
    expect((await save(web, { launch_date: '2026-02-31' })).error).not.toBeNull();
    const ok = await save(id, { product_name: 'Flat White Blend', printing_method: 'Digital', finishing: ['Matte'], not_a_question: 'ignored' });
    expect(ok.data).toEqual({ product_name: 'Flat White Blend', printing_method: 'Digital', finishing: ['Matte'] });
  });

  it('only the request’s own people can answer, and only while it is a draft', async () => {
    const id = await draft('Other');
    expect((await save(id, { style_keywords: 'x' }, w.managerB.client)).error?.message).toBe('not_authorised');
    expect((await save(id, { style_keywords: 'x' }, w.contributorA.client)).error?.message).toBe('not_authorised');
    expect((await save(id, { style_keywords: 'warm, friendly' })).error).toBeNull();
    expect((await submit(id)).error).toBeNull();
    expect((await save(id, { style_keywords: 'changed after submission' })).error?.message).toBe('not_authorised');
    expect((await w.managerB.client.from('job_request_brief_responses').select('job_request_id').eq('job_request_id', id)).data).toEqual([]);
    expect((await w.managerA.client.from('job_request_brief_responses').update({ answers: {} }).eq('job_request_id', id).select()).data ?? []).toEqual([]);
  });

  it('a draft keeps its questions and answers when the template is republished; the submitted snapshot never changes', async () => {
    // A throwaway category + template, so the starter templates are never changed by tests.
    const tag = randomUUID().slice(0, 6);
    const category = (await service.from('project_categories').insert({ name: `Test category ${tag}`, sort_order: 999 }).select('id').single()).data!;
    cat[`t-${tag}`] = category.id;
    const t = (await w.admin.client.from('brief_templates').insert({ name: `Event poster ${tag}` }).select('id').single()).data!;
    await w.admin.client.from('brief_template_fields').insert([
      { template_id: t.id, key: 'platforms', type: 'multiple_choice', label: 'Platforms', required: true, options: ['Instagram', 'Facebook'], sort_order: 1 },
      { template_id: t.id, key: 'quantity', type: 'number', label: 'How many?', required: true, options: [], sort_order: 2 },
    ]).throwOnError();
    await w.admin.client.from('brief_template_categories').insert({ template_id: t.id, category_id: category.id }).throwOnError();
    const v1 = (await w.admin.client.rpc('publish_brief_template', { p_template_id: t.id })).data.current_version_id;
    const id = await draft(`t-${tag}`);
    await save(id, { platforms: ['Instagram'], quantity: 6 }).then((r) => expect(r.error).toBeNull());
    expect((await service.from('job_requests').select('brief_template_version_id').eq('id', id).single()).data!.brief_template_version_id).toBe(v1);

    await w.admin.client.from('brief_template_fields').insert({ template_id: t.id, key: 'budget', type: 'short_text', label: 'Ad budget', required: true, sort_order: 3 }).throwOnError();
    await w.admin.client.rpc('publish_brief_template', { p_template_id: t.id }).throwOnError();
    // The draft keeps the version it started on, so the new required question does not block it.
    expect((await service.from('job_requests').select('brief_template_version_id').eq('id', id).single()).data!.brief_template_version_id).toBe(v1);
    expect((await submit(id)).error).toBeNull();
    const snap = (await service.from('job_requests').select('submitted_snapshot').eq('id', id).single()).data!.submitted_snapshot as { brief: { template_name: string; answers: Record<string, unknown>; questions: Array<{ key: string }> } };
    expect(snap.brief.template_name).toBe(`Event poster ${tag}`);
    expect(snap.brief.answers).toEqual({ platforms: ['Instagram'], quantity: '6' });
    expect(snap.brief.questions.map((q) => q.key)).toEqual(['platforms', 'quantity']);
    // Editing the template later does not change the submitted record.
    await w.admin.client.from('brief_template_fields').update({ label: 'Renamed' }).eq('template_id', t.id).throwOnError();
    await w.admin.client.rpc('publish_brief_template', { p_template_id: t.id }).throwOnError();
    expect(((await service.from('job_requests').select('submitted_snapshot').eq('id', id).single()).data!.submitted_snapshot as typeof snap).brief.questions.map((q) => q.key)).toEqual(['platforms', 'quantity']);
    // A new request uses the latest published version.
    const fresh = await draft(`t-${tag}`);
    expect((await w.managerA.client.rpc('get_brief_missing', { p_job_request_id: fresh })).data).toHaveLength(3); // incl. the added question
  });

  it('a category with several templates lets the client choose; only linked templates are allowed', async () => {
    const id = await draft('Print Design');
    const wedding = await template('Wedding and event stationery');
    const logo = await template('Logo and brand identity');
    expect((await w.managerA.client.rpc('set_request_brief_template', { p_job_request_id: id, p_template_id: logo.id })).error?.message).toBe('template_not_available');
    expect((await w.managerA.client.rpc('set_request_brief_template', { p_job_request_id: id, p_template_id: wedding.id })).error).toBeNull();
    expect((await w.managerA.client.rpc('get_brief_missing', { p_job_request_id: id })).data).toContain('Event date');
    expect((await w.managerB.client.rpc('set_request_brief_template', { p_job_request_id: id, p_template_id: wedding.id })).error?.message).toBe('not_authorised');
  });
});
