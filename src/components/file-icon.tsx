import { fileExtension, isViewable } from '@/lib/files/types';
import { cn } from './ui';

const GROUPS: Array<[RegExp, string]> = [
  [/^(pdf)$/, 'bg-cherry-50 text-cherry-800 border-cherry-100'],
  [/^(jpe?g|png|gif|webp|tiff?|bmp|heic|heif|svg|dng|raw|cr2|nef)$/, 'bg-ok-50 text-ok-700 border-[#cfe6d8]'],
  [/^(ai|eps|psd|psb|indd|idml|indt|inx|sketch|fig|xd|afdesign|afphoto|afpub|cdr)$/, 'bg-warn-50 text-warn-700 border-[#f1dfbd]'],
  [/^(docx?|xlsx?|csv|pptx?|txt|rtf|odt|ods|odp|pages|numbers|key)$/, 'bg-info-50 text-info-700 border-[#d6e2ee]'],
];


/**
 * Small labelled badge showing the file type (no external icon assets).
 * With `fileId`, a previewable file's badge (PDF, JPG/PNG/WEBP, TXT/CSV) opens the portal's preview in a new tab;
 * the preview page itself checks access and whether the file is released.
 */
export function FileIcon({ filename, className, fileId }: { filename: string; className?: string; fileId?: string | null }) {
  const ext = fileExtension(filename) || 'file';
  const style = GROUPS.find(([re]) => re.test(ext))?.[1] ?? 'bg-paper text-ink-soft border-line';
  const classes = cn('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border text-[10px] font-semibold uppercase', style, className);
  if (fileId && isViewable(filename)) {
    return (
      <a href={`/files/${fileId}/view`} target="_blank" rel="noopener" title={`Preview ${filename}`} aria-label={`Preview ${filename}`} data-testid="file-preview-link"
        className={cn(classes, 'transition hover:border-cherry-700 hover:ring-2 hover:ring-cherry-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cherry-700')}>
        {ext.slice(0, 4)}
      </a>
    );
  }
  return <span aria-hidden className={classes}>{ext.slice(0, 4)}</span>;
}
