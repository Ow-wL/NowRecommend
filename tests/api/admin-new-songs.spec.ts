import { test, expect, type Route } from '@playwright/test';

// 신곡 (2026-12-03), against a fake server: an admin ticks how a song sounds and only then may put it into recommendations.
const API = 'http://127.0.0.1:5999';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE' };
const fulfill = (route: Route, body: unknown, status = 200) =>
  route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: cors }) : route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });

test('an admin listens, ticks traits, and puts a song into recommendations', async ({ page }) => {
  const admin = { id: 'a1', email: 'op@example.com', name: '운영자', createdAt: null, isAdmin: true };
  await page.context().addInitScript(account => { localStorage.setItem('nowrecommend-auth-v1', JSON.stringify(account)); }, { token: 'tok', user: admin });
  await page.route(`${API}/api/**`, route => fulfill(route, {}));
  await page.route(`${API}/api/auth/me`, route => fulfill(route, { user: admin, hasStore: false, storeUpdatedAt: null, storeVersion: 0 }));
  await page.route(`${API}/api/me/store`, route => fulfill(route, { store: null, updatedAt: null, version: 0 }));
  const song = (n: number, title: string) => ({ id: `mb-00000000-000${n}`, title, artist: '시험 가수', released: '2026-11-30', established: true, state: 'new', tags: [] as string[], source: 'musicbrainz' });
  let waiting = [song(1, '첫 신곡'), song(2, '둘째 신곡')];
  const saved: unknown[] = [];
  await page.route(`${API}/api/admin/new-songs/search`, route => fulfill(route, { songs: waiting, total: waiting.length, page: 1, size: 20, counts: { new: waiting.length, ready: 2 - waiting.length, skip: 0 }, tags: ['차분함', '활기참', '보컬'] }));
  await page.route(`${API}/api/admin/new-songs/mb-*`, route => {
    if (route.request().method() !== 'POST') return fulfill(route, {});
    saved.push(route.request().postDataJSON());
    waiting = waiting.slice(1);
    return fulfill(route, { ...song(1, '첫 신곡'), state: 'ready', tags: ['차분함'] });
  });
  await page.goto('/#/admin/songs');
  const first = page.locator('.ac-newsong', { hasText: '첫 신곡' });
  await expect(first.getByRole('link', { name: /첫 신곡 YouTube에서 들어 보기/ })).toHaveAttribute('href', /youtube\.com\/results/);
  await expect(first.getByRole('button', { name: '추천에 쓰기' })).toBeDisabled();  // nothing said about how it sounds
  await first.getByRole('button', { name: '차분함' }).click();
  await first.getByRole('button', { name: '추천에 쓰기' }).click();
  await expect(page.locator('.ac-newsong')).toHaveCount(1);
  expect(saved).toEqual([{ state: 'ready', tags: ['차분함'] }]);
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true });
});
