import { describe, expect, it } from 'vitest';
import { BUNDLE_PART_BYTES, BUNDLE_PART_FILES, manifestText, planBundle, safeZipNames, type BundleCandidate } from './bundle';

const P = 'p1';
const row = (id: string, o: Partial<BundleCandidate> = {}): BundleCandidate => ({
  id, project_id: P, bucket: 'project-files', object_path: `o/${id}/f`, original_filename: `${id}.pdf`, size_bytes: 10, sha256: null,
  category: 'deliverable', status: 'available', scan_status: 'clean', client_visible: true, ...o,
});

describe('bundle planning', () => {
  it('clients never get working files or unshared files; unreleased and unknown files are left out with a reason', () => {
    const rows = [row('a'), row('w', { category: 'working_file', client_visible: false }), row('h', { client_visible: false }),
      row('q', { status: 'quarantined', scan_status: 'pending' }), row('x', { project_id: 'other' })];
    const plan = planBundle(['a', 'w', 'h', 'q', 'x', 'missing', 'a'], rows, { admin: false, projectId: P });
    expect(plan.parts.flat().map((e) => e.id)).toEqual(['a']);
    expect(plan.excluded).toEqual([
      { id: 'w', reason: 'internal' }, { id: 'h', reason: 'internal' }, { id: 'q', reason: 'not_released' },
      { id: 'x', reason: 'not_found' }, { id: 'missing', reason: 'not_found' },
    ]);
  });
  it('Red Cherry can bundle internal files, but still only released ones', () => {
    const plan = planBundle(['w', 'q'], [row('w', { category: 'working_file', client_visible: false }), row('q', { status: 'rejected', scan_status: 'infected' })], { admin: true, projectId: P });
    expect(plan.parts.flat().map((e) => e.id)).toEqual(['w']);
    expect(plan.excluded).toEqual([{ id: 'q', reason: 'not_released' }]);
  });
  it('splits into parts by size and by count, and flags selections too large for one download', () => {
    const big = Array.from({ length: 3 }, (_, i) => row(`b${i}`, { size_bytes: BUNDLE_PART_BYTES / 2 + 1 }));
    expect(planBundle(big.map((r) => r.id), big, { admin: false, projectId: P }).parts.map((p) => p.length)).toEqual([1, 1, 1]);
    const many = Array.from({ length: BUNDLE_PART_FILES + 5 }, (_, i) => row(`m${i}`));
    expect(planBundle(many.map((r) => r.id), many, { admin: false, projectId: P }).parts.map((p) => p.length)).toEqual([BUNDLE_PART_FILES, 5]);
    const huge = Array.from({ length: 5 }, (_, i) => row(`h${i}`, { size_bytes: 600 * 1024 * 1024 }));
    expect(planBundle(huge.map((r) => r.id), huge, { admin: false, projectId: P }).too_large).toBe(true);
  });
  it('names are safe and unique inside the ZIP', () => {
    expect(safeZipNames(['logo.png', 'LOGO.png', '../../etc/passwd', 'a\u0000b.txt', '.hidden', 'logo.png'])).toEqual(
      ['logo.png', 'LOGO (2).png', '__.._etc_passwd', 'a_b.txt', '_hidden', 'logo (3).png']);
  });
  it('the manifest lists every file with size and checksum', () => {
    const m = manifestText({ project: 'Café signage', part: 1, parts: 2, createdAt: 'now', entries: [{ id: 'a', name: 'a.pdf', size: 10, sha256: 'f'.repeat(64), category: 'deliverable' }] });
    expect(m).toContain('Part 1 of 2');
    expect(m).toContain(`a.pdf\t10\t${'f'.repeat(64)}`);
  });
});
