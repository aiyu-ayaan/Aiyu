import { describe, expect, it } from 'vitest';
import { isNewTheme } from './themeNew';

describe('isNewTheme', () => {
    const now = Date.parse('2027-01-10');
    it('is new for 60 days after addedAt', () => {
        expect(isNewTheme({ addedAt: '2026-12-17' }, now)).toBe(true);
        expect(isNewTheme({ addedAt: '2026-10-01' }, now)).toBe(false);
    });
    it('is not new without a valid date', () => {
        expect(isNewTheme({}, now)).toBe(false);
        expect(isNewTheme({ addedAt: 'soon' }, now)).toBe(false);
        expect(isNewTheme(null, now)).toBe(false);
    });
});
