import { describe, expect, it } from 'vitest';
import { maxUploadBytes, maxUploadMb } from './uploads';

describe('upload limit setting', () => {
  it('defaults to 50 MB (Free plan)', () => expect(maxUploadMb(undefined)).toBe(50));
  it('can be raised to 100 MB (Pro plan)', () => expect(maxUploadBytes('100')).toBe(104_857_600));
  it('never exceeds the 100 MB confirmed ceiling', () => expect(maxUploadMb('500')).toBe(100));
  it('ignores junk', () => expect(maxUploadMb('abc')).toBe(50));
});
