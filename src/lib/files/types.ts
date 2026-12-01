/**
 * Allowed upload types (by extension). MUST match
 * private.allowed_upload_extension() in
 * supabase/migrations/20261202000200_file_types_and_storage.sql — the database
 * enforces it; this copy lets the UI reject a file before uploading it.
 *
 * Executables, scripts and web pages (exe, js, html, sh, bat, …) are never
 * accepted. SVG, PDF and Office files are accepted but treated as untrusted:
 * they are only ever served as downloads from the storage domain, never
 * rendered in the application's origin.
 */
export const ALLOWED_UPLOAD_EXTENSIONS = [
  // documents
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'ppt', 'pptx', 'txt', 'rtf', 'odt', 'ods', 'odp', 'pages', 'numbers', 'key',
  // images
  'jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'bmp', 'heic', 'heif', 'svg',
  // design source
  'ai', 'eps', 'psd', 'psb', 'indd', 'idml', 'indt', 'inx', 'sketch', 'fig', 'xd', 'afdesign', 'afphoto', 'afpub', 'cdr', 'dng', 'raw', 'cr2', 'nef',
  // fonts
  'otf', 'ttf', 'woff', 'woff2',
  // media
  'mp4', 'mov', 'm4v', 'mp3', 'wav',
  // archives (contents scanned by the malware scanner)
  'zip',
] as const;

export function fileExtension(filename: string): string {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(filename.trim());
  return m ? m[1].toLowerCase() : '';
}

export function isAllowedUpload(filename: string): boolean {
  return (ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(fileExtension(filename));
}
