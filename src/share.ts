import type { Category, Item } from './data';
import type { Conditions } from './domain';

/** What leaves the app when the person shares: the request's name, the items by name, the conditions, and the public address.
 * No account, no history id, no hash state. */
export type ShareInput = { title: string; items: Pick<Item, 'name' | 'subtitle' | 'category'>[]; conditions?: string[] };
export const conditionLabels = (c: Conditions) => [...c.tags, ...c.excluded.map(t => `${t} 제외`)];
const listed = (items: ShareInput['items']) => items.map((item, n) => `${items.length > 1 ? `${n + 1}. ` : ''}${item.name}${item.category === 'music' ? ` – ${item.subtitle}` : ''}`);
export function shareText({ title, items, conditions = [] }: ShareInput): string {
  const lines = [`지금 추천 · ${title}`, ...listed(items)];
  if (conditions.length) lines.push(`조건: ${conditions.join(' · ')}`);
  return lines.join('\n');
}
const COUNT = ['', '하나', '둘', '셋', '넷', '다섯'];
/** 2026-12-06 (plans-feedback §3-4 ①): the candidates alone, put as a question to friends ("셋 중 뭐 먹을래?"). What the
 * person typed and the conditions read from it stay here unless they choose to send them: the sentence can say more
 * about them (health, who they are with) than they meant to tell a group chat. */
export function picksText(category: Category, items: ShareInput['items']): string {
  const among = items.length > 1 && items.length < COUNT.length ? `${COUNT[items.length]} 중` : '이 중에';
  return [`${among} 뭐 ${category === 'music' ? '들을래' : '먹을래'}?`, ...listed(items)].join('\n');
}
export const appAddress = () => `${location.origin}${location.pathname}`;
export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed';
/** The system share sheet where there is one; otherwise the text goes to the clipboard. */
export async function shareResults(input: ShareInput | string): Promise<ShareOutcome> {
  const text = typeof input === 'string' ? input : shareText(input), url = appAddress();
  if (typeof navigator.share === 'function') {
    try { await navigator.share({ title: '지금 추천', text, url }); return 'shared'; }
    catch (error) { if ((error as Error).name === 'AbortError') return 'cancelled'; }
  }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); return 'copied'; } catch { return 'failed'; }
}
