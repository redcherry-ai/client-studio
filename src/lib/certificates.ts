import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { ChecklistResponse } from './checklists';

/**
 * Approval certificates (enhancement E3e). Built on demand from the approval
 * record only, so a certificate always matches the record. Nothing is stored
 * and no public link exists: the route streams it to an authorised viewer.
 */
export type CertificateRecord = {
  id: string;
  approval_type: 'client' | 'internal' | 'client_recorded';
  proof_type: 'artwork' | 'website_preview';
  organisation_name: string;
  project_title: string;
  project_reference: string | null;
  package_title: string;
  version_number: number;
  approved_at: string;
  approver_name: string | null;
  approver_role: string;
  channel: string;
  client_contact_name: string | null;
  received_at: string | null;
  evidence_notes: string | null;
  recorder_name: string | null;
  declaration_version: string;
  declaration_text: string;
  website_preview_url: string | null;
  website_deployment_ref: string | null;
  files: Array<{ original_filename: string; size_bytes: number | null; sha256: string | null }>;
  checklists: Array<{ name: string; version_number: number; responses: ChecklistResponse[] }>;
};

const CHANNELS: Record<string, string> = { email: 'Email', phone: 'Phone call', in_person: 'In person', other: 'Other', portal: 'Client Studio portal' };

export function certificateTitle(r: Pick<CertificateRecord, 'approval_type' | 'proof_type'>): string {
  const what = r.proof_type === 'website_preview' ? 'Website' : 'Artwork';
  if (r.approval_type === 'internal') return `Red Cherry internal ${what.toLowerCase()} approval record`;
  if (r.approval_type === 'client_recorded') return `${what} approval certificate (client approval recorded by Red Cherry)`;
  return `${what} approval certificate (client approval)`;
}

/** Date and time in New Zealand, plus the exact UTC instant. */
export function nzAndUtc(iso: string): string {
  const d = new Date(iso);
  const nz = new Intl.DateTimeFormat('en-NZ', {
    timeZone: 'Pacific/Auckland', day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit', hour12: true, timeZoneName: 'short',
  }).format(d);
  return `${nz} (UTC ${d.toISOString().replace(/\.\d{3}Z$/, 'Z')})`;
}

/** A stable SHA-256 of the record's contents, printed on the certificate so it can be checked against the record. */
export function recordFingerprint(r: CertificateRecord): string {
  const canonical = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(canonical)
      : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical((v as Record<string, unknown>)[k])])) : v;
  return createHash('sha256').update(JSON.stringify(canonical(r))).digest('hex');
}

const fmtBytes = (n: number | null) => (n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

let fontCache: Promise<[Uint8Array, Uint8Array, Uint8Array]> | null = null;
const fonts = () => (fontCache ??= Promise.all(['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf', 'DejaVuSansMono.ttf']
  .map(async (f) => new Uint8Array(await readFile(path.join(process.cwd(), 'assets', 'fonts', f))))) as Promise<[Uint8Array, Uint8Array, Uint8Array]>);

const CHERRY = rgb(0.6, 0.07, 0.16);
const INK = rgb(0.17, 0.15, 0.14);
const SOFT = rgb(0.42, 0.39, 0.37);
const LINE = rgb(0.88, 0.85, 0.83);

export async function buildCertificate(r: CertificateRecord, generatedAt = new Date()): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const [regBytes, boldBytes, monoBytes] = await fonts();
  const reg = await doc.embedFont(regBytes, { subset: true });
  const bold = await doc.embedFont(boldBytes, { subset: true });
  const mono = await doc.embedFont(monoBytes, { subset: true });
  const title = certificateTitle(r);
  const fingerprint = recordFingerprint(r);
  doc.setTitle(title);
  doc.setAuthor('Red Cherry Marketing & Design');
  doc.setCreator('Red Cherry Client Studio');
  doc.setProducer('Red Cherry Client Studio');
  doc.setCreationDate(generatedAt);
  doc.setModificationDate(generatedAt);

  const W = 595.28, H = 841.89, M = 50, CW = W - 2 * M;
  let page: PDFPage = doc.addPage([W, H]);
  let y = H - M;
  const pages: PDFPage[] = [page];
  const newPage = () => { page = doc.addPage([W, H]); pages.push(page); y = H - M; };
  const ensure = (h: number) => { if (y - h < M + 40) newPage(); };

  const wrap = (text: string, font: PDFFont, size: number, width: number): string[] => {
    const out: string[] = [];
    for (const para of text.replace(/\r/g, '').split('\n')) {
      let line = '';
      for (const word of para.split(/(\s+)/)) {
        const next = line + word;
        if (font.widthOfTextAtSize(next.trimEnd(), size) <= width) { line = next; continue; }
        if (line.trim()) out.push(line.trimEnd());
        let w = word.trimStart();
        while (font.widthOfTextAtSize(w, size) > width) { // very long tokens (hashes, URLs)
          let i = w.length;
          while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > width) i--;
          out.push(w.slice(0, i)); w = w.slice(i);
        }
        line = w;
      }
      out.push(line.trimEnd());
    }
    return out;
  };
  const text = (s: string, o: { font?: PDFFont; size?: number; color?: ReturnType<typeof rgb>; x?: number; width?: number; gap?: number } = {}) => {
    const font = o.font ?? reg, size = o.size ?? 10, x = o.x ?? M, width = o.width ?? CW - (x - M);
    for (const l of wrap(s, font, size, width)) {
      ensure(size + 4);
      page.drawText(l, { x, y: y - size, size, font, color: o.color ?? INK });
      y -= size + 4;
    }
    y -= o.gap ?? 0;
  };
  const heading = (s: string) => {
    ensure(40);
    y -= 8;
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: LINE });
    y -= 8;
    text(s, { font: bold, size: 11, color: CHERRY, gap: 2 });
  };
  const field = (label: string, value: string | null | undefined) => {
    if (!value) return;
    const lines = wrap(value, reg, 10, CW - 150);
    ensure(14 * lines.length);
    page.drawText(label, { x: M, y: y - 10, size: 9, font: bold, color: SOFT });
    for (const l of lines) { page.drawText(l, { x: M + 150, y: y - 10, size: 10, font: reg, color: INK }); y -= 14; }
  };

  // Header
  page.drawText('RED CHERRY', { x: M, y: y - 12, size: 12, font: bold, color: CHERRY });
  page.drawText('Marketing & Design · Client Studio', { x: M + bold.widthOfTextAtSize('RED CHERRY', 12) + 8, y: y - 12, size: 9, font: reg, color: SOFT });
  y -= 34;
  text(title, { font: bold, size: 18, gap: 4 });
  if (r.approval_type === 'internal') {
    text('This records Red Cherry’s own internal approval. It is not the client’s approval and does not replace client sign-off where that is required.', { size: 9, color: SOFT, gap: 4 });
  }

  heading('What was approved');
  field('Client', r.organisation_name);
  field('Project', r.project_reference ? `${r.project_title} (${r.project_reference})` : r.project_title);
  field(r.proof_type === 'website_preview' ? 'Website preview' : 'Proof', r.package_title);
  field('Version', `Version ${r.version_number}`);
  if (r.proof_type === 'website_preview') {
    field('Preview address', r.website_preview_url);
    field('Deployment reference', r.website_deployment_ref);
  }

  heading('Approval');
  if (r.approval_type === 'client') {
    field('Approved by', r.approver_name);
    field('Role', 'Designated client approver');
    field('How', CHANNELS.portal);
  } else if (r.approval_type === 'internal') {
    field('Approved by', r.approver_name);
    field('Role', 'Red Cherry administrator');
  } else {
    field('Approved by (client)', r.client_contact_name);
    field('Received by', CHANNELS[r.channel] ?? r.channel);
    field('Received at', r.received_at ? nzAndUtc(r.received_at) : null);
    field('Evidence / notes', r.evidence_notes);
    field('Recorded by', r.recorder_name ? `${r.recorder_name} (Red Cherry administrator)` : null);
  }
  field(r.approval_type === 'client_recorded' ? 'Recorded at' : 'Approved at', nzAndUtc(r.approved_at));

  if (r.files.length) {
    heading(`Approved files (${r.files.length})`);
    for (const f of r.files) {
      text(`${f.original_filename}${f.size_bytes != null ? ` · ${fmtBytes(f.size_bytes)}` : ''}`, { size: 10 });
      if (f.sha256) text(`SHA-256 ${f.sha256}`, { font: mono, size: 7.5, color: SOFT, gap: 3 });
    }
  }

  for (const c of r.checklists) {
    heading(`Checklist: ${c.name} (version ${c.version_number})`);
    for (const item of c.responses) {
      const mark = item.response === 'checked' ? '[✓]' : item.response === 'na' ? '[N/A]' : '[ ]';
      text(`${mark}  ${item.label}${item.required ? '' : ' (optional)'}`, { size: 9.5 });
      if (item.response === 'na' && item.reason) text(`Reason: ${item.reason}`, { x: M + 30, size: 9, color: SOFT });
    }
    y -= 2;
  }

  heading(`Declaration (wording version ${r.declaration_version})`);
  text(r.declaration_text, { size: 9.5 });

  heading('About this certificate');
  text('Generated on request from the approval record held in Red Cherry Client Studio. Approval records cannot be changed or deleted, so every copy of this certificate shows the same details.', { size: 9, color: SOFT, gap: 4 });
  field('Certificate ID', r.id);
  field('Generated', nzAndUtc(generatedAt.toISOString()));
  ensure(30);
  page.drawText('Record fingerprint (SHA-256)', { x: M, y: y - 9, size: 9, font: bold, color: SOFT });
  y -= 14;
  text(fingerprint, { font: mono, size: 7.5, color: SOFT });

  pages.forEach((p, i) => {
    p.drawText(`${title} · ${r.id}`, { x: M, y: 28, size: 7, font: reg, color: SOFT });
    const n = `Page ${i + 1} of ${pages.length}`;
    p.drawText(n, { x: W - M - reg.widthOfTextAtSize(n, 7), y: 28, size: 7, font: reg, color: SOFT });
  });
  return doc.save({ useObjectStreams: true });
}

type Db = import('@supabase/supabase-js').SupabaseClient<import('./supabase/database.types').Database>;

/** Loads the record AS THE VIEWER: RLS decides whether they may see it. Null = not found / not allowed. */
export async function loadCertificateRecord(supabase: Db, approvalId: string): Promise<CertificateRecord | null> {
  if (!/^[0-9a-f-]{36}$/i.test(approvalId)) return null;
  const { data: a } = await supabase.from('artwork_approvals')
    .select('id, project_id, approval_type, version_number, approved_at, approver_role, channel, client_contact_name, received_at, evidence_notes, declaration_version, declaration_text, project_title, website_preview_url, website_deployment_ref, proof_package_id, approver:profiles!artwork_approvals_approver_id_fkey(full_name, email), recorder:profiles!artwork_approvals_recorded_by_fkey(full_name, email), files:artwork_approval_files(original_filename, size_bytes, sha256), checklist:approval_checklist_responses(responses, version:approval_checklist_versions(name, version_number))')
    .eq('id', approvalId).maybeSingle();
  if (!a) return null;
  const [{ data: pkg }, { data: project }] = await Promise.all([
    supabase.from('proof_packages').select('title, proof_type').eq('id', a.proof_package_id).maybeSingle(),
    supabase.from('projects').select('reference, organisation:organisations!inner(name)').eq('id', a.project_id).maybeSingle(),
  ]);
  if (!pkg || !project) return null;
  const person = (p: { full_name: string | null; email: string } | null) => (p ? p.full_name ?? p.email : null);
  type Check = { responses: ChecklistResponse[]; version: { name: string; version_number: number } | null };
  return {
    id: a.id,
    approval_type: a.approval_type as CertificateRecord['approval_type'],
    proof_type: pkg.proof_type === 'website_preview' ? 'website_preview' : 'artwork',
    organisation_name: (project.organisation as unknown as { name: string }).name,
    project_title: a.project_title,
    project_reference: project.reference ?? null,
    package_title: pkg.title,
    version_number: a.version_number,
    approved_at: a.approved_at,
    approver_name: person(a.approver as never),
    approver_role: a.approver_role,
    channel: a.channel,
    client_contact_name: a.client_contact_name,
    received_at: a.received_at,
    evidence_notes: a.evidence_notes,
    recorder_name: person(a.recorder as never),
    declaration_version: a.declaration_version,
    declaration_text: a.declaration_text,
    website_preview_url: a.website_preview_url,
    website_deployment_ref: a.website_deployment_ref,
    files: [...(a.files ?? [])].map((f) => ({ original_filename: f.original_filename, size_bytes: f.size_bytes, sha256: f.sha256 })),
    checklists: ((a.checklist ?? []) as unknown as Check[]).map((c) => ({ name: c.version?.name ?? 'Checklist', version_number: c.version?.version_number ?? 1, responses: c.responses })),
  };
}

export const certificateFilename = (r: CertificateRecord) =>
  `${r.approval_type === 'internal' ? 'internal-approval' : 'approval-certificate'}-${r.package_title}-v${r.version_number}`
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 100) + '.pdf';
