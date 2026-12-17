import type { Category } from './data';
export type Page = 'home' | 'recommend' | 'onboard' | 'favorites' | 'history' | 'taste' | 'login' | 'complete' | 'type' | 'admin' | 'pair' | 'terms' | 'privacy' | 'notice';
export type Step = 'input' | 'results';
/** `kind`: on the type page, the field whose test is open (#/type/food); none is the screen where one picks (#/type, 2026-12-01). */
/** `notice`: on the notice page, the one notice open (#/notice/pause, #/notice/<uuid>); none is the list (2026-12-18). */
export type View = { page: Page; category: Category; step: Step; kind?: Category; notice?: string };
export const defaultView: View = { page: 'home', category: 'food', step: 'input', kind: undefined, notice: undefined };
export function viewReducer(state: View, patch: Partial<View>): View { return { ...state, ...patch }; }
export function routeFor(view: View): string {
  if (view.page === 'type') return view.kind ? `#/type/${view.kind}` : '#/type';
  if (view.page === 'notice') return view.notice ? `#/notice/${view.notice}` : '#/notice';
  return ['recommend','onboard'].includes(view.page) ? `#/${view.page}/${view.category}/${view.step}` : `#/${view.page}`;
}
/** The token of a password reset link (`#/reset/<token>`, mailed by the server), or '' for any other address. */
export const resetTokenIn = (hash: string): string => hash.match(/^#\/reset\/([A-Za-z0-9_.-]{20,600})$/)?.[1] ?? '';
/** The token of an address confirmation link from the sign-up mail (#/verify/<token>, 2026-11-18). */
export const verifyTokenIn = (hash: string): string => hash.match(/^#\/verify\/([A-Za-z0-9_.-]{20,600})$/)?.[1] ?? '';
export function parseRoute(hash: string): View {
  if (hash.startsWith('#/reset/') || hash.startsWith('#/verify/')) return { ...defaultView, page: 'login' };  // the login page shows the new-password form, or the confirmation
  const match = hash.match(/^#\/(recommend|onboard)\/(food|music)(?:\/(input|confirm|results))?$/);
  if (match) return { page: match[1] as Page, category: match[2] as Category, step: match[3] === 'results' ? 'results' : 'input' };
  const kind = hash.match(/^#\/type\/(food|music)$/)?.[1] as Category | undefined;
  if (kind) return { ...defaultView, page: 'type', kind };
  const notice = hash.match(/^#\/notice\/([a-z0-9-]{4,40})$/)?.[1];
  if (notice) return { ...defaultView, page: 'notice', notice };
  if (/^#\/admin\/[a-z]+$/.test(hash)) return { ...defaultView, page: 'admin' };  // a section of the admin console (2026-11-26)
  const page = hash.slice(2);
  return ['home','favorites','history','taste','login','complete','type','admin','pair','terms','privacy','notice'].includes(page) ? { ...defaultView, page: page as Page } : defaultView;
}
export type Direction = 'forward' | 'back';
/** How deep a screen sits: home, then the menu-level screens, then what opens from them, then the completion. */
const depth = (v: View): number => v.page === 'home' ? 0 : v.page === 'complete' || v.page === 'notice' && v.notice ? 3 : ['onboard', 'type', 'admin'].includes(v.page) || (v.page === 'recommend' && v.step === 'results') ? 2 : 1;
/** Left-to-right order of screens at one depth: the menu order, food before music. */
const lateral = (v: View): number => ['home', 'recommend', 'pair', 'onboard', 'favorites', 'history', 'taste', 'admin', 'login', 'type', 'terms', 'privacy', 'notice'].indexOf(v.page) * 2 + (['recommend', 'onboard'].includes(v.page) && v.category === 'music' || v.page === 'type' && v.kind ? 1 : 0);
/** Which way a move reads: deeper or to the right in the menu is forward, back up or to the left is back. */
export function navigationDirection(from: View, to: View): Direction {
  const a = depth(from), b = depth(to);
  if (a !== b) return b > a ? 'forward' : 'back';
  return lateral(to) >= lateral(from) ? 'forward' : 'back';
}
