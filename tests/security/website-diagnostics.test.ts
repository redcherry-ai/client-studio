/**
 * Enhancement E3c — website feedback diagnostics. Database / API level. Fictional data only.
 * Each value records its source; the client can correct (append-only); stored
 * page links lose sensitive parameters; other organisations see nothing.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { anonClient, buildWorld, service, type World } from './fixtures';

let w: World;
type Client = World['admin']['client'];
const ORIGIN = 'https://gamma-staging.example.co.nz';

async function website() {
  const a = w.admin.client;
  const pkg = (await a.rpc('create_proof_package', { p_project_id: w.projA1.id, p_title: 'New site', p_proof_type: 'website_preview', p_staging_origin: ORIGIN })).data as { id: string };
  const v = (await a.rpc('save_draft_version', { p_package_id: pkg.id, p_preview_url: `${ORIGIN}/`, p_deployment_ref: 'dpl_77' })).data as { id: string };
  await a.rpc('publish_artwork_version', { p_version_id: v.id, p_idempotency_key: randomUUID() }).throwOnError();
  return { pkg: pkg.id, version: v.id };
}
const send = (c: Client, version: string, items: unknown[]) => c.rpc('submit_artwork_feedback', {
  p_version_id: version, p_kind: 'change_request', p_body: '', p_items: items as never, p_files: [], p_idempotency_key: randomUUID(),
});
const itemsOf = async (feedbackId: string) => (await service.from('artwork_feedback_items').select('id, page_url').eq('feedback_id', feedbackId).order('sort_order')).data!;
const diagOf = async (itemId: string) => (await service.from('feedback_item_diagnostics').select('*').eq('feedback_item_id', itemId).order('created_at')).data!;

beforeAll(async () => { w = await buildWorld(); });

describe('page links', () => {
  it('sensitive and tracking parameters are removed before storing; harmless ones and plain anchors stay', async () => {
    const s = await website();
    const r = await send(w.managerA.client, s.version, [
      { page_url: `${ORIGIN}/shop?category=mugs&token=abc123&utm_source=mail&page=2#reviews`, description: 'Price is wrong' },
      { page_url: `${ORIGIN}/reset?email=sam@example.com&code=99#access_token=zzz`, description: 'Typo' },
      { page_url: `${ORIGIN}/contact?SessionID=x&gclid=1&API_KEY=k&lang=en`, description: 'Form label' },
    ]);
    expect(r.error).toBeNull();
    const urls = (await itemsOf((r.data as { id: string }).id)).map((i) => i.page_url);
    expect(urls).toEqual([`${ORIGIN}/shop?category=mugs&page=2#reviews`, `${ORIGIN}/reset`, `${ORIGIN}/contact?lang=en`]);
    // Stored links can never hold a token, even if written directly.
    expect((await service.from('artwork_feedback_items').select('id').like('page_url', '%token=%')).data).toHaveLength(0);
  });
});

describe('diagnostics', () => {
  it('are stored per item with the source of each value; blank values are dropped; nothing else is kept', async () => {
    const s = await website();
    const r = await send(w.managerA.client, s.version, [
      { general: true, description: 'Menu overlaps the logo', diagnostics: {
        same_device: true, device_type: 'phone', browser: 'Safari 18', os: 'iOS 18', viewport_width: 390, viewport_height: 844,
        steps: 'Open the menu, scroll down', sources: { device_type: 'studio', browser: 'studio', os: 'studio', viewport: 'studio' } } },
      { general: true, description: 'Footer colour', diagnostics: { same_device: false, device_type: 'desktop', browser: '', os: 'Windows 11', sources: { device_type: 'client' } } },
      { general: true, description: 'No details' },
    ]);
    expect(r.error).toBeNull();
    const items = await itemsOf((r.data as { id: string }).id);
    const [d1] = await diagOf(items[0].id);
    expect(d1).toMatchObject({ device_type: 'phone', browser: 'Safari 18', os: 'iOS 18', viewport_width: 390, viewport_height: 844, same_device: true, steps: 'Open the menu, scroll down' });
    expect(d1.sources).toEqual({ device_type: 'studio', browser: 'studio', os: 'studio', viewport: 'studio' });
    const [d2] = await diagOf(items[1].id);
    expect(d2.browser).toBeNull();
    expect(d2.sources).toEqual({ device_type: 'client', os: 'client' });   // a value without a source is the client's own
    expect(await diagOf(items[2].id)).toHaveLength(0);
    expect(Object.keys(d1).sort()).toEqual(['browser', 'created_at', 'device_type', 'feedback_item_id', 'id', 'organisation_id', 'os', 'recorded_by',
      'same_device', 'sources', 'steps', 'supersedes_id', 'viewport_height', 'viewport_width']);
  });

  it('invalid values are refused and nothing is stored', async () => {
    const s = await website();
    for (const diagnostics of [
      { device_type: 'toaster' }, { viewport_width: 390 }, { viewport_width: -1, viewport_height: 5 }, { viewport_width: 'wide', viewport_height: 2 },
      { browser: 'x'.repeat(101) }, { device_type: 'phone', sources: { device_type: 'guess' } }, { browser: 'Edge', sources: { cookies: 'studio' } }, 'phone',
    ]) {
      const r = await send(w.managerA.client, s.version, [{ general: true, description: 'Bug', diagnostics }]);
      expect(r.error?.message, JSON.stringify(diagnostics)).toBe('invalid_diagnostics');
    }
    expect((await service.from('artwork_feedback').select('id').eq('artwork_version_id', s.version)).data).toHaveLength(0);
  });

  it('the client corrects details: a new row supersedes the old; changed values become client-supplied; Red Cherry is told', async () => {
    const s = await website();
    const r = await send(w.contributorA.client, s.version, [{ general: true, description: 'Slider broken', diagnostics: {
      same_device: true, device_type: 'desktop', browser: 'Chrome 131', os: 'macOS', viewport_width: 1440, viewport_height: 900,
      sources: { device_type: 'studio', browser: 'studio', os: 'studio', viewport: 'studio' } } }]);
    const [item] = await itemsOf((r.data as { id: string }).id);
    const [first] = await diagOf(item.id);
    // The author corrects: it actually happened on a tablet. They cannot claim the new value was captured.
    const c = await w.contributorA.client.rpc('correct_feedback_diagnostics', { p_item_id: item.id, p_diagnostics: {
      same_device: false, device_type: 'tablet', browser: 'Chrome 131', os: 'iPadOS 18', viewport_width: 1440, viewport_height: 900,
      sources: { device_type: 'studio', os: 'studio' } } as never });
    expect(c.error).toBeNull();
    const all = await diagOf(item.id);
    expect(all).toHaveLength(2);
    expect(all[0]).toMatchObject({ id: first.id, device_type: 'desktop' });          // the original is untouched
    expect(all[1]).toMatchObject({ supersedes_id: first.id, device_type: 'tablet', os: 'iPadOS 18', same_device: false });
    expect(all[1].sources).toEqual({ device_type: 'client', browser: 'studio', os: 'client', viewport: 'studio' });
    expect((await service.from('notification_outbox').select('id').eq('template', 'admin_diagnostics_corrected').like('dedupe_key', `diagnostics:${all[1].id}%`)).data!.length).toBeGreaterThan(0);
    // A client manager of the organisation may also correct; append-only for everyone.
    expect((await w.managerA.client.rpc('correct_feedback_diagnostics', { p_item_id: item.id, p_diagnostics: { device_type: 'tablet', steps: 'Swipe twice' } as never })).error).toBeNull();
    expect((await service.from('feedback_item_diagnostics').update({ browser: 'Edited' }).eq('id', first.id)).error).not.toBeNull();
    expect((await service.from('feedback_item_diagnostics').delete().eq('id', first.id)).error).not.toBeNull();
    expect((await w.contributorA.client.from('feedback_item_diagnostics').insert({ organisation_id: w.orgA.id, feedback_item_id: item.id, recorded_by: w.contributorA.id } as never)).error).not.toBeNull();
  });

  it('only the author or a client manager may correct; Red Cherry and other organisations cannot', async () => {
    const s = await website();
    const r = await send(w.managerA.client, s.version, [{ general: true, description: 'Gap', diagnostics: { device_type: 'phone' } }]);
    const [item] = await itemsOf((r.data as { id: string }).id);
    const fix = (c: Client) => c.rpc('correct_feedback_diagnostics', { p_item_id: item.id, p_diagnostics: { device_type: 'desktop' } as never });
    expect((await fix(w.contributorA.client)).error?.message).toBe('not_authorised');    // not the author, not a manager
    expect((await fix(w.approverB.client)).error?.message).toBe('not_found');
    expect((await fix(w.managerB.client)).error?.message).toBe('not_found');
    expect((await fix(w.admin.client)).error?.message).toBe('not_authorised');
    expect((await fix(anonClient() as unknown as Client)).error).not.toBeNull();
    expect(await diagOf(item.id)).toHaveLength(1);
  });

  it('project members and Red Cherry can read diagnostics; other organisations cannot', async () => {
    const s = await website();
    const r = await send(w.managerA.client, s.version, [{ general: true, description: 'Overlap', diagnostics: { device_type: 'phone', browser: 'Firefox 133' } }]);
    const [item] = await itemsOf((r.data as { id: string }).id);
    for (const c of [w.admin.client, w.managerA.client, w.contributorA.client]) {
      expect((await c.from('feedback_item_diagnostics').select('id').eq('feedback_item_id', item.id)).data).toHaveLength(1);
    }
    for (const c of [w.managerB.client, w.approverB.client, anonClient()]) {
      expect((await c.from('feedback_item_diagnostics').select('id').eq('feedback_item_id', item.id)).data ?? []).toHaveLength(0);
    }
  });
});
