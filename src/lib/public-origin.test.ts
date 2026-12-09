import { afterEach, describe, expect, it } from 'vitest';
import { publicOrigin, publicUrl } from './public-origin';

const saved = process.env.APP_URL;
afterEach(() => {
  if (saved === undefined) delete process.env.APP_URL;
  else process.env.APP_URL = saved;
});

describe('public origin for redirects', () => {
  it('uses APP_URL, not the address the server listens on', () => {
    process.env.APP_URL = 'https://studio.example.co.nz/';
    expect(publicOrigin('http://0.0.0.0:3000')).toBe('https://studio.example.co.nz');
    expect(publicUrl('/login?next=%2Fdashboard', 'http://0.0.0.0:3000').toString()).toBe('https://studio.example.co.nz/login?next=%2Fdashboard');
  });
  it('falls back to the request origin when APP_URL is missing or invalid', () => {
    delete process.env.APP_URL;
    expect(publicOrigin('http://localhost:3000')).toBe('http://localhost:3000');
    process.env.APP_URL = 'not a url';
    expect(publicOrigin('http://localhost:3000')).toBe('http://localhost:3000');
  });
  it('never redirects off the public site', () => {
    process.env.APP_URL = 'https://studio.example.co.nz';
    expect(publicUrl('//evil.example/x', 'http://0.0.0.0:3000').toString()).toBe('https://studio.example.co.nz/');
    expect(publicUrl('https://evil.example/x', 'http://0.0.0.0:3000').toString()).toBe('https://studio.example.co.nz/');
  });
});
