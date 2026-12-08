import { describe, expect, it } from 'vitest';
import { parseUserAgent } from './diagnostics';

describe('parseUserAgent', () => {
  it.each([
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', { device_type: 'phone', browser: 'Safari 18', os: 'iOS 18' }],
    ['Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1', { device_type: 'tablet', browser: 'Chrome 131', os: 'iPadOS 17' }],
    ['Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', { device_type: 'phone', browser: 'Chrome 131', os: 'Android 14' }],
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.2903.51', { device_type: 'desktop', browser: 'Edge 131', os: 'Windows 10/11' }],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:133.0) Gecko/20100101 Firefox/133.0', { device_type: 'desktop', browser: 'Firefox 133', os: 'macOS' }],
  ])('%s', (ua, expected) => expect(parseUserAgent(ua)).toEqual(expected));
  it('returns nothing for an empty header', () => expect(parseUserAgent('')).toEqual({ device_type: null, browser: null, os: null }));
});
