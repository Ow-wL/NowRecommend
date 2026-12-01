import type { Category } from './data';
import { parseShared } from './tasteType';

// Where a visit lands before the app draws (2026-12-01). Two cases, both settled by rewriting the address in place
// (history.replaceState: no reload, and no extra step for the back button):
//  - The pages a search engine lists (food-type/, music-type/, menu/; src/landing.ts) are the app itself now, not a page
//    of their own: someone coming from a search result opens the type test or the home screen at once.
//  - "#/type" is the screen where one picks food or music. A friend's link (?t=...) and an older link to the music test
//    (?c=music) name a field, so they open that field's screen.

/** The screen each search page opens. */
export const LANDING_ROUTES: Record<string, string> = { 'food-type': '#/type/food', 'music-type': '#/type/music', menu: '#/home' };

/** The field a "#/type" address names in its query, if any: the friend's type (food first), else ?c=. */
export function typeKindIn(search: string): Category | undefined {
  const shared = parseShared(search);
  if (shared) return !shared.types.food && shared.types.music ? 'music' : 'food';
  const c = new URLSearchParams(search).get('c');
  return c === 'food' || c === 'music' ? c : undefined;
}

/** The address to show instead of this one, or null to leave it. */
export function arrival(pathname: string, search: string, hash: string): string | null {
  const landing = pathname.match(/^(.*\/)(food-type|music-type|menu)\/(?:index\.html)?$/);
  if (landing) return `${landing[1]}${search}${LANDING_ROUTES[landing[2]]}`;
  if (hash === '#/type') { const kind = typeKindIn(search); if (kind) return `${pathname}${search}#/type/${kind}`; }
  return null;
}

try {
  const to = arrival(window.location.pathname, window.location.search, window.location.hash);
  if (to) window.history.replaceState(window.history.state, '', to);
} catch { /* the address stays as it is; the app opens its home screen */ }
