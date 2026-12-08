/**
 * Website feedback diagnostics (spec v1.5 §9). Only a coarse summary is kept:
 * device type, browser + major version, operating system and window size.
 * The raw user-agent string is never stored.
 */
export type DeviceType = 'desktop' | 'laptop' | 'tablet' | 'phone' | 'other';
export type Source = 'studio' | 'client' | 'preview';
export type Captured = { device_type: DeviceType | null; browser: string | null; os: string | null };

export const DEVICE_LABELS: Record<DeviceType, string> = { desktop: 'Desktop computer', laptop: 'Laptop', tablet: 'Tablet', phone: 'Phone', other: 'Other' };
export const SOURCE_LABELS: Record<Source, string> = {
  studio: 'Captured from Client Studio',
  client: 'Supplied by the client',
  preview: 'Captured from the website preview',
};
export const DIAGNOSTICS_NOTICE =
  'We record only the device type, browser and version, operating system and window size — no browsing history, page contents or device identifiers. Automatic details are approximate and come from the browser you are using now.';

const major = (v: string | undefined) => (v ? v.split('.')[0] : '');

/** A best-effort summary of a User-Agent header. Unknown → null (the client can fill it in). */
export function parseUserAgent(ua: string | null | undefined): Captured {
  const s = (ua ?? '').slice(0, 1000);
  if (!s) return { device_type: null, browser: null, os: null };
  let os: string | null = null;
  let m: RegExpExecArray | null;
  if ((m = /iPhone OS (\d+)/.exec(s)) || (m = /CPU OS (\d+)/.exec(s))) os = `${/iPad/.test(s) ? 'iPadOS' : 'iOS'} ${m[1]}`;
  else if ((m = /Android (\d+)/.exec(s))) os = `Android ${m[1]}`;
  else if (/Windows NT 10/.test(s)) os = 'Windows 10/11';
  else if ((m = /Windows NT (\d+\.\d+)/.exec(s))) os = `Windows NT ${m[1]}`;
  else if (/CrOS/.test(s)) os = 'ChromeOS';
  else if (/Mac OS X/.test(s)) os = 'macOS';
  else if (/Linux/.test(s)) os = 'Linux';

  let browser: string | null = null;
  if ((m = /Edg(?:A|iOS)?\/([\d.]+)/.exec(s))) browser = `Edge ${major(m[1])}`;
  else if ((m = /SamsungBrowser\/([\d.]+)/.exec(s))) browser = `Samsung Internet ${major(m[1])}`;
  else if ((m = /(?:OPR|Opera)\/([\d.]+)/.exec(s))) browser = `Opera ${major(m[1])}`;
  else if ((m = /(?:Firefox|FxiOS)\/([\d.]+)/.exec(s))) browser = `Firefox ${major(m[1])}`;
  else if ((m = /(?:Chrome|CriOS)\/([\d.]+)/.exec(s))) browser = `Chrome ${major(m[1])}`;
  else if (/Safari\//.test(s) && (m = /Version\/([\d.]+)/.exec(s))) browser = `Safari ${major(m[1])}`;

  const device_type: DeviceType = /iPad|Tablet/.test(s) || (/Android/.test(s) && !/Mobile/.test(s)) ? 'tablet'
    : /Mobi|iPhone|Android/.test(s) ? 'phone' : 'desktop';
  return { device_type, browser, os };
}
