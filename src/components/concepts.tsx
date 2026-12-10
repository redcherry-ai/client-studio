import { FileIcon } from './file-icon';
import { Badge } from './ui';
import { formatBytes, formatDateTime } from '@/lib/labels';
import type { Concept, ConceptResponse } from '@/lib/concepts';

const IMAGE = /\.(jpe?g|png|webp)$/i;
const nameOf = (f: Concept['files'][number]) => f.original_filename ?? f.file?.original_filename ?? 'file';

/** The concepts side by side. Images preview through the private preview route; everything else downloads. */
export function ConceptGallery({ concepts, selected, footer }: { concepts: Concept[]; selected?: Set<string>; footer?: (c: Concept) => React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {concepts.map((c) => {
        const preview = c.files.find((f) => IMAGE.test(nameOf(f)) && (f.file?.status ?? 'available') === 'available');
        return (
          <article key={c.id} className={`flex min-w-0 flex-col rounded-2xl border bg-surface p-4 ${selected?.has(c.id) ? 'border-cherry-600 ring-2 ring-cherry-600/20' : 'border-line'}`} data-testid="concept-card">
            <div className="mb-3 flex aspect-[4/3] items-center justify-center overflow-hidden rounded-xl bg-paper">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {preview ? <img src={`/api/files/${preview.file_id}/preview`} alt={`Concept ${c.label}: ${c.title}`} className="max-h-full max-w-full object-contain" loading="lazy" />
                : <span className="text-sm text-ink-faint">No image preview</span>}
            </div>
            <p className="text-xs font-semibold uppercase tracking-wide text-cherry-700">Concept {c.label}</p>
            <h3 className="text-base font-semibold">{c.title} {selected?.has(c.id) && <Badge tone="success">Selected</Badge>}</h3>
            {c.description && <p className="mt-1 whitespace-pre-wrap text-sm text-ink-soft">{c.description}</p>}
            {c.rationale && <details className="mt-2 text-sm"><summary className="cursor-pointer font-medium">Why this direction</summary><p className="mt-1 whitespace-pre-wrap text-ink-soft">{c.rationale}</p></details>}
            {c.reference_note && <p className="mt-2 text-xs text-ink-faint">Brief / mood board: {c.reference_note}</p>}
            {c.files.length > 0 && (
              <ul className="mt-3 space-y-1">
                {c.files.map((f) => (
                  <li key={f.file_id} className="flex items-center gap-2 text-sm">
                    <FileIcon filename={nameOf(f)} fileId={f.file_id} />
                    <span className="min-w-0 flex-1 truncate">{nameOf(f)}</span>
                    <span className="text-xs text-ink-faint">{formatBytes(f.size_bytes ?? f.file?.size_bytes)}</span>
                    <a href={`/api/files/${f.file_id}/download`} className="rounded-full px-2 py-0.5 text-xs font-medium text-cherry-700 hover:bg-cherry-50">Download</a>
                  </li>
                ))}
              </ul>
            )}
            {footer && <div className="mt-auto pt-3">{footer(c)}</div>}
          </article>
        );
      })}
    </div>
  );
}

const who = (r: ConceptResponse) => r.submitter?.full_name ?? r.submitter?.email ?? 'A client';

export function chosenOf(r: ConceptResponse, concepts: Concept[]) {
  return r.items.filter((i) => i.preferred).sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99))
    .map((i) => concepts.find((c) => c.id === i.concept_id)).filter((c): c is Concept => !!c);
}

/** Every response, newest first. Nothing is overwritten: a changed response is shown as replacing the earlier one. */
export function ConceptHistory({ responses, concepts }: { responses: ConceptResponse[]; concepts: Concept[] }) {
  if (responses.length === 0) return <p className="text-sm text-ink-soft">No responses yet.</p>;
  const replaced = new Set(responses.map((r) => r.supersedes_id).filter(Boolean));
  return (
    <ol className="space-y-3">
      {responses.map((r) => {
        const chosen = chosenOf(r, concepts);
        const notes = r.items.filter((i) => i.likes || i.dislikes || i.changes);
        return (
          <li key={r.id} className={`rounded-xl border border-line p-4 text-sm ${replaced.has(r.id) ? 'opacity-70' : ''}`} data-testid="concept-response">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <Badge tone={r.kind === 'final' ? 'success' : 'neutral'}>{r.kind === 'final' ? 'Final selection' : 'Preference'}</Badge>
              {replaced.has(r.id) && <Badge tone="muted">Replaced by a later response</Badge>}
              {r.supersedes_id && <Badge tone="muted">Changed</Badge>}
              <span className="text-xs text-ink-faint">{who(r)} · {formatDateTime(r.created_at)}</span>
            </div>
            <p className="font-medium">{r.none_suitable ? 'None of the concepts are suitable' : chosen.map((c, n) => `${chosen.length > 1 && r.items.some((i) => i.rank) ? `${n + 1}. ` : ''}Concept ${c.label} — ${c.title}`).join(', ')}</p>
            {r.reason && <p className="mt-1 whitespace-pre-wrap text-ink-soft">“{r.reason}”</p>}
            {r.combination_note && <p className="mt-1 whitespace-pre-wrap"><span className="text-ink-faint">Combine: </span>{r.combination_note}</p>}
            {notes.length > 0 && (
              <ul className="mt-2 space-y-1 border-t border-line pt-2">
                {notes.map((i) => {
                  const c = concepts.find((x) => x.id === i.concept_id);
                  return (
                    <li key={i.concept_id}><span className="font-medium">Concept {c?.label}:</span>
                      {i.likes && <span> Likes — {i.likes}.</span>}{i.dislikes && <span> Dislikes — {i.dislikes}.</span>}{i.changes && <span> Changes — {i.changes}.</span>}</li>
                  );
                })}
              </ul>
            )}
          </li>
        );
      })}
    </ol>
  );
}
