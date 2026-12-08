import { describe, expect, it } from 'vitest';
import { pdfText } from '../../tests/pdf-text';
import { buildCertificate, certificateFilename, certificateTitle, nzAndUtc, recordFingerprint, type CertificateRecord } from './certificates';

const base: CertificateRecord = {
  id: '11111111-2222-4333-8444-555555555555', approval_type: 'client', proof_type: 'artwork',
  organisation_name: 'Tūī Coffee Roasters', project_title: 'Spring promo — “Kōwhai” range', project_reference: 'RC-0042', package_title: 'Poster',
  version_number: 3, approved_at: '2026-12-10T01:30:00Z', approver_name: 'Mere Ngata', approver_role: 'designated_client_approver', channel: 'portal',
  client_contact_name: null, received_at: null, evidence_notes: null, recorder_name: null, declaration_version: 'client-v2',
  declaration_text: 'I confirm I have checked this artwork and approve it for production.', website_preview_url: null, website_deployment_ref: null,
  files: [{ original_filename: 'poster-v3.pdf', size_bytes: 2_400_000, sha256: 'ab'.repeat(32) }],
  checklists: [{ name: 'Print check', version_number: 2, responses: [
    { key: 'item_1', label: 'Spelling checked', required: true, response: 'checked', reason: null },
    { key: 'item_2', label: 'Barcode checked', required: true, response: 'na', reason: 'No barcode on a poster' },
  ] }],
};

describe('approval certificates', () => {
  it('shows NZ time with its UTC instant', () => {
    expect(nzAndUtc('2026-12-10T01:30:00Z')).toMatch(/10 December 2026.*2:30:00\s?pm NZDT.*UTC 2026-12-10T01:30:00Z/i);
    expect(nzAndUtc('2026-07-10T01:30:00Z')).toMatch(/1:30:00\s?pm NZST/i);
  });

  it('titles client, recorded, website and internal approvals distinctly', () => {
    expect(certificateTitle(base)).toBe('Artwork approval certificate (client approval)');
    expect(certificateTitle({ ...base, approval_type: 'client_recorded' })).toBe('Artwork approval certificate (client approval recorded by Red Cherry)');
    expect(certificateTitle({ ...base, proof_type: 'website_preview' })).toBe('Website approval certificate (client approval)');
    expect(certificateTitle({ ...base, approval_type: 'internal' })).toBe('Red Cherry internal artwork approval record');
  });

  it('the fingerprint is stable and changes with any detail', () => {
    expect(recordFingerprint(base)).toBe(recordFingerprint({ ...base }));
    expect(recordFingerprint({ ...base, version_number: 4 })).not.toBe(recordFingerprint(base));
  });

  it('renders every detail of the record, including macrons, checklist answers and full checksums', async () => {
    const t = pdfText(await buildCertificate(base, new Date('2026-12-11T00:00:00Z')));
    for (const s of ['Artwork approval certificate (client approval)', 'Tūī Coffee Roasters', '“Kōwhai”', 'RC-0042', 'Version 3', 'Mere Ngata', 'Designated client approver',
      'UTC 2026-12-10T01:30:00Z', 'poster-v3.pdf', 'Print check (version 2)', 'Spelling checked', 'N/A', 'No barcode on a poster', 'wording version client-v2',
      'approve it for production', base.id]) expect(t).toContain(s);
    expect(t.replace(/ /g, '')).toContain('ab'.repeat(32));
    expect(t.replace(/ /g, '')).toContain(recordFingerprint(base));
  });

  it('website certificates carry the exact deployment; internal records say they are not client approval', async () => {
    const web = pdfText(await buildCertificate({ ...base, proof_type: 'website_preview', website_preview_url: 'https://preview.example.co.nz/', website_deployment_ref: 'dpl_8f2k1' }));
    expect(web).toContain('https://preview.example.co.nz/');
    expect(web).toContain('dpl_8f2k1');
    const internal = pdfText(await buildCertificate({ ...base, approval_type: 'internal', approver_name: 'Studio Admin' }));
    expect(internal).toContain('not the client’s approval');
    const rec = pdfText(await buildCertificate({ ...base, approval_type: 'client_recorded', channel: 'email', client_contact_name: 'Mere Ngata', received_at: '2026-12-09T22:14:00Z', evidence_notes: 'Email: “All good, go ahead”', recorder_name: 'Studio Admin' }));
    expect(rec).toContain('Email: “All good, go ahead”');
    expect(rec).toContain('Studio Admin (Red Cherry administrator)');
  });

  it('long content flows onto more pages and filenames are safe', async () => {
    const many = { ...base, files: Array.from({ length: 60 }, (_, i) => ({ original_filename: `file-${i}.pdf`, size_bytes: 1000, sha256: 'c'.repeat(64) })) };
    const t = pdfText(await buildCertificate(many));
    expect(t).toContain('file-59.pdf');
    expect(t).toMatch(/Page 1 of [2-9]/);
    expect(certificateFilename({ ...base, package_title: 'Tūī "menu"/../x' })).toBe('approval-certificate-tui-menu-x-v3.pdf');
  });
});
