import { describe, expect, it } from 'vitest';
import { countWords, EMPTY_DRAFT, MAX_WORDS, supportProblem, type SupportDraft } from './support';

const ok: SupportDraft = { ...EMPTY_DRAFT, email: 'ana@example.com', issue: 'download', message: 'The Texas map stops at 40%.' };
const words = (n: number) => Array(n).fill('word').join(' ');

describe('support form', () => {
  it('counts words split on any whitespace', () => {
    expect(countWords('')).toBe(0);
    expect(countWords('   ')).toBe(0);
    expect(countWords(' one  two\n\nthree\tfour ')).toBe(4);
    expect(countWords("can't find 123 Main St.")).toBe(5);
  });

  it('accepts a complete form', () => {
    expect(supportProblem(ok)).toBeNull();
  });

  it('needs a valid email', () => {
    expect(supportProblem({ ...ok, email: '' })).toBe('email');
    expect(supportProblem({ ...ok, email: 'ana@' })).toBe('email');
    expect(supportProblem({ ...ok, email: 'ana example.com' })).toBe('email');
    expect(supportProblem({ ...ok, email: `${'a'.repeat(64)}@${'b'.repeat(190)}.com` })).toBe('email');
    expect(supportProblem({ ...ok, email: '  Ana@Example.com ' })).toBeNull();
  });

  it('needs an issue, and a few words for Other', () => {
    expect(supportProblem({ ...ok, issue: null })).toBe('issue');
    expect(supportProblem({ ...ok, issue: 'other', issueOther: '  ' })).toBe('other');
    expect(supportProblem({ ...ok, issue: 'other', issueOther: 'x'.repeat(81) })).toBe('other');
    expect(supportProblem({ ...ok, issue: 'other', issueOther: 'Battery drains' })).toBeNull();
    expect(supportProblem({ ...ok, issue: 'gps', issueOther: '' })).toBeNull();
  });

  it(`allows up to ${MAX_WORDS} words`, () => {
    expect(supportProblem({ ...ok, message: ' \n ' })).toBe('message');
    expect(supportProblem({ ...ok, message: words(MAX_WORDS) })).toBeNull();
    expect(supportProblem({ ...ok, message: words(MAX_WORDS + 1) })).toBe('tooLong');
    expect(supportProblem({ ...ok, message: 'x'.repeat(1501) })).toBe('tooLong');
  });
});
