import Link from 'next/link';
import { answerText, type BriefAnswers, type BriefField } from '@/lib/brief';

/** Read-only template answers (review step, request pages, admin). */
export function BriefAnswersView({ templateName, fields, answers, files = [], editHref }: {
  templateName: string | null; fields: BriefField[]; answers: BriefAnswers;
  files?: Array<{ id: string; original_filename: string; status?: string }>; editHref?: string;
}) {
  const rows = fields.filter((f) => f.type !== 'explanation');
  if (!templateName || rows.length === 0) return null;
  const answered = rows.filter((f) => f.type === 'heading' || answerText(f, answers[f.key]) !== null);
  return (
    <section data-testid="brief-answers">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">About this job <span className="font-normal text-ink-faint">· {templateName}</span></h3>
        {editHref && <Link href={editHref} className="text-sm text-cherry-700 hover:underline">Edit</Link>}
      </div>
      {answered.filter((f) => f.type !== 'heading').length === 0 ? <p className="text-sm text-ink-soft">No answers given.</p> : (
        <dl className="space-y-2 text-sm">
          {answered.map((f) => f.type === 'heading'
            ? <dt key={f.key} className="pt-2 text-xs font-semibold uppercase tracking-wide text-ink-faint">{f.label}</dt>
            : (
              <div key={f.key} className="grid grid-cols-1 gap-1 sm:grid-cols-[220px_1fr]">
                <dt className="text-ink-soft">{f.label}</dt>
                <dd className="whitespace-pre-wrap">
                  {f.type === 'file_upload' && Array.isArray(answers[f.key])
                    ? (answers[f.key] as string[]).map((id) => {
                        const file = files.find((x) => x.id === id);
                        return <span key={id} className="mr-2 inline-block">{file?.status === 'available' ? <a href={`/api/files/${id}/download`} className="text-cherry-700 hover:underline">{file.original_filename}</a> : (file?.original_filename ?? 'File')}</span>;
                      })
                    : f.type === 'colour'
                      ? <span className="inline-flex items-center gap-2"><span className="h-4 w-4 rounded border border-line" style={{ background: String(answers[f.key]) }} aria-hidden />{String(answers[f.key]).toUpperCase()}</span>
                      : answerText(f, answers[f.key])}
                </dd>
              </div>
            ))}
        </dl>
      )}
    </section>
  );
}
