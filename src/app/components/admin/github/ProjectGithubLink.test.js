import { describe, expect, it } from 'vitest';
import { repoFromInput } from './ProjectGithubLink';

describe('repoFromInput', () => {
    it('reads a name or a github.com address', () => {
        expect(repoFromInput(' me/repo ')).toBe('me/repo');
        expect(repoFromInput('https://github.com/me/repo.git')).toBe('me/repo');
        expect(repoFromInput('github.com/me/repo/')).toBe('me/repo');
        expect(repoFromInput('')).toBe('');
    });
});
