import { beforeEach, describe, expect, it } from 'vitest';
import { forgetLanding, landingSource, noteLanding, noteReached, SOURCES } from './source';

beforeEach(() => forgetLanding());

describe('where a visit came from', () => {
  it('takes ?from= first, and an unknown name as other', () => {
    expect(landingSource('?from=kakao', 'https://www.google.com/', 'nowrec.kr')).toBe('kakao');
    expect(landingSource('?t=f-SHTA&from=Share', '', 'nowrec.kr')).toBe('share');
    expect(landingSource('?from=<script>', '', 'nowrec.kr')).toBe('other');
  });
  it('tells search engines, communities and this site apart by the referrer', () => {
    expect(landingSource('', 'https://search.naver.com/search.naver?query=x', 'nowrec.kr')).toBe('search');
    expect(landingSource('', 'https://m.blog.naver.com/someone/1', 'nowrec.kr')).toBe('other');  // a blog, not a search
    expect(landingSource('', 'https://cafe.naver.com/some', 'nowrec.kr')).toBe('cafe');
    expect(landingSource('', 'https://l.instagram.com/', 'nowrec.kr')).toBe('insta');
    expect(landingSource('', 'https://t.co/abc', 'nowrec.kr')).toBe('x');
    expect(landingSource('', 'https://example.org/post', 'nowrec.kr')).toBe('other');
    expect(landingSource('', 'https://nowrec.kr/food-type/', 'nowrec.kr')).toBeNull();
    expect(landingSource('', '', 'nowrec.kr')).toBeNull();
    expect(landingSource('', 'not a url', 'nowrec.kr')).toBeNull();
  });
  it("counts a page's landing once, the first source winning, and its first result once", () => {
    const sent: string[] = [], send = (e: string) => { sent.push(e); };
    expect(noteLanding(send, { search: '?from=kakao', referrer: '', host: 'nowrec.kr', again: false })).toBe('kakao');
    noteLanding(send, { search: '?from=share', referrer: '', host: 'nowrec.kr', again: false });
    noteReached(send); noteReached(send);
    expect(sent).toEqual(['from:kakao', 'reached:kakao']);
  });
  it('does not count a reload, which keeps the referrer', () => {
    const sent: string[] = [];
    expect(noteLanding(e => { sent.push(e); }, { search: '', referrer: 'https://www.google.com/', host: 'nowrec.kr', again: true })).toBeNull();
    noteReached(e => { sent.push(e); });
    expect(sent).toEqual([]);
  });
  it('counts no result for a visit with no known source', () => {
    const sent: string[] = [];
    noteLanding(e => { sent.push(e); }, { search: '', referrer: '', host: 'nowrec.kr', again: false });
    noteReached(e => { sent.push(e); });
    expect(sent).toEqual([]);
  });
  it('names only plain words, which the server lists too (server/tests/test_admin_access.py checks both lists match)', () => {
    for (const s of SOURCES) expect(s).toMatch(/^[a-z]+$/);
  });
});
