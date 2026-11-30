// Where a visit came from (2026-11-30): links handed out by the operator carry ?from=kakao and the like, a shared type
// link carries ?from=share, and a visit from a search engine or another site is told by its referrer. The server only
// counts it per day under the source's name (stats_daily "from:kakao", and "reached:kakao" once that visit saw a first
// result: a type, a recommendation or a pair). Nothing that tells one browser or person from another is kept or sent,
// and nothing is stored in the browser: the source lives in this page's memory, and a reload (which keeps the referrer)
// is told apart by the navigation's type instead (GPT review 2026-11-30; the policy says the browser keeps only a date).

export const SOURCES = ['kakao', 'insta', 'threads', 'x', 'everytime', 'cafe', 'community', 'dev', 'guide', 'share', 'search', 'other'] as const;
export type Source = typeof SOURCES[number];
export const SOURCE_LABEL: Record<Source, string> = {
  kakao: '카카오톡', insta: '인스타그램', threads: '스레드', x: 'X(트위터)', everytime: '에브리타임', cafe: '네이버 카페',
  community: '커뮤니티', dev: '개발자 커뮤니티', guide: '소개 페이지', share: '공유 링크', search: '검색', other: '그 밖의 곳',
};

const isSource = (value: string): value is Source => (SOURCES as readonly string[]).includes(value);

/** The source of this page load: ?from= first (an unknown name counts as "other"), then the referrer's site; null for a
 *  visit typed in, from a bookmark, or from this site itself. */
export function landingSource(search: string, referrer: string, ownHost: string): Source | null {
  const from = new URLSearchParams(search).get('from')?.trim().toLowerCase();
  if (from) return isSource(from) ? from : 'other';
  let host = '';
  try { host = referrer ? new URL(referrer).hostname.toLowerCase() : ''; } catch { return null; }
  if (!host || host === ownHost.toLowerCase()) return null;
  const on = (...names: string[]) => names.some(n => host === n || host.endsWith(`.${n}`));
  if (on('cafe.naver.com')) return 'cafe';
  // Search result pages only: a blog or news page on the same portal is another site, not a search.
  if (on('google.com', 'google.co.kr', 'search.naver.com', 'search.daum.net', 'bing.com', 'duckduckgo.com', 'search.zum.com', 'search.yahoo.com')) return 'search';
  if (on('instagram.com')) return 'insta';
  if (on('threads.net', 'threads.com')) return 'threads';
  if (on('kakao.com', 'kakaocdn.net')) return 'kakao';
  if (on('x.com', 'twitter.com', 't.co')) return 'x';
  if (on('everytime.kr')) return 'everytime';
  return 'other';
}

let landing: { source: Source; reached: boolean } | null = null;
/** A reload or going back to the page is not a new arrival (the referrer stays the same on both). */
const returning = () => {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return nav?.type === 'reload' || nav?.type === 'back_forward';
  } catch { return false; }
};

/** Counts where this visit came from, once for the page (the first source seen wins). Returns the source. */
export function noteLanding(send: (event: `from:${Source}`) => void, { search = location.search, referrer = document.referrer, host = location.hostname, again = returning() }:
  { search?: string; referrer?: string; host?: string; again?: boolean } = {}): Source | null {
  if (landing) return landing.source;
  const source = again ? null : landingSource(search, referrer, host);
  if (!source) return null;
  landing = { source, reached: false };
  send(`from:${source}`);
  return source;
}

/** Counts, once, that the visit from a source got as far as a first result. Nothing for a visit with no known source. */
export function noteReached(send: (event: `reached:${Source}`) => void): void {
  if (!landing || landing.reached) return;
  landing.reached = true;
  send(`reached:${landing.source}`);
}

/** For tests: as if the page had just opened. */
export function forgetLanding(): void { landing = null; }

/** Takes ?from= out of the address once it is read, so a link copied from the address bar does not carry it on. */
export function dropFromParam(): void {
  try {
    const params = new URLSearchParams(location.search);
    if (!params.has('from')) return;
    params.delete('from');
    const rest = params.toString();
    history.replaceState(history.state, '', `${location.pathname}${rest ? `?${rest}` : ''}${location.hash}`);
  } catch { /* the address keeps it; nothing else depends on it */ }
}
