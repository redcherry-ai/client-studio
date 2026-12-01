import { fileExtension } from '@/lib/files/types';
import { cn } from './ui';

const GROUPS: Array<[RegExp, string]> = [
  [/^(pdf)$/, 'bg-cherry-50 text-cherry-800 border-cherry-100'],
  [/^(jpe?g|png|gif|webp|tiff?|bmp|heic|heif|svg|dng|raw|cr2|nef)$/, 'bg-ok-50 text-ok-700 border-[#cfe6d8]'],
  [/^(ai|eps|psd|psb|indd|idml|indt|inx|sketch|fig|xd|afdesign|afphoto|afpub|cdr)$/, 'bg-warn-50 text-warn-700 border-[#f1dfbd]'],
  [/^(docx?|xlsx?|csv|pptx?|txt|rtf|odt|ods|odp|pages|numbers|key)$/, 'bg-info-50 text-info-700 border-[#d6e2ee]'],
];

/** Small labelled badge showing the file type (no external icon assets). */
export function FileIcon({ filename, className }: { filename: string; className?: string }) {
  const ext = fileExtension(filename) || 'file';
  const style = GROUPS.find(([re]) => re.test(ext))?.[1] ?? 'bg-paper text-ink-soft border-line';
  return (
    <span aria-hidden className={cn('inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border text-[10px] font-semibold uppercase', style, className)}>
      {ext.slice(0, 4)}
    </span>
  );
}
