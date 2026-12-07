import { test, expect, type Route } from '@playwright/test';
import { items } from '../../src/data';

// Getting new people in (2026-11-30), against a fake server: where a visit came from is counted by name (?from=), once,
// and again when it reaches a first result; the home page offers the type test; a type result offers sending it first;
// the age question says what waits behind it; the admin overview lists the sources.
const API = 'http://127.0.0.1:5999';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE' };
const fulfill = (route: Route, body: unknown, status = 200) =>
  route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: cors }) : route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });

async function server(page: import('@playwright/test').Page) {
  const events: string[] = [];
  await page.route(`${API}/api/catalog**`, route => fulfill(route, { catalogVersion: 'db-test', items }));
  await page.route(`${API}/api/stats`, route => { if (route.request().method() === 'POST') events.push(route.request().postDataJSON().event); return route.request().method() === 'OPTIONS' ? fulfill(route, {}) : route.fulfill({ status: 204, headers: cors }); });
  await page.route(`${API}/api/parse`, route => fulfill(route, { conditions: null, source: 'local' }));
  const food = items.filter(i => i.category === 'food').slice(0, 3);
  await page.route(`${API}/api/recommend`, route => fulfill(route, { results: food.map(item => ({ item, tasteReason: '좋아하는 맛에 가까워요', contextReason: '이번 상황에 맞아요' })),
    meta: { mode: 'retrieval_only', eligibleCount: 17, newCount: food.length, catalogVersion: 'db-test', requestId: 'r' } }));
  return events;
}

test('a link with ?from= is counted once by its name, again when it reaches a result, and leaves the address', async ({ page }) => {
  const events = await server(page);
  await page.goto('/?from=kakao#/home');
  await expect.poll(() => events).toContain('from:kakao');
  await expect(page).toHaveURL(/\/#\/home$/);  // ?from= is gone from the address
  await page.getByLabel('지금 상황').fill('비 오는 저녁, 혼자 맵지 않게');
  await page.getByRole('button', { name: /메뉴 골라 줘/ }).click();
  await expect(page.locator('.result-card, .rec-card, [data-result]').first()).toBeVisible().catch(() => undefined);
  await expect.poll(() => events).toContain('reached:kakao');
  await page.reload();  // a reload is no new arrival
  await page.waitForTimeout(800);
  expect(events.filter(e => e.startsWith('from:'))).toEqual(['from:kakao']);
  expect(events.filter(e => e.startsWith('reached:'))).toEqual(['reached:kakao']);
});

test('the home page offers the type test until there is a type, and says no sign-up is needed', async ({ page }) => {
  await server(page);
  await page.goto('/#/home');
  await expect(page.locator('.promise-free')).toHaveText('가입 없이 바로');
  await page.getByRole('button', { name: /나는 어떤 음식·음악 유형일까/ }).click();
  await expect(page).toHaveURL(/#\/type$/);
});

test('a type result offers sending it to a friend before anything else', async ({ page }) => {
  await server(page);
  await page.addInitScript(() => localStorage.setItem('nowrecommend-prototype-v1', JSON.stringify({ version: 2, name: '검증', profiles: { food: { selected: [], tags: [], disliked: [] }, music: { selected: [], tags: [], disliked: [] } }, favorites: [], history: [],
    tasteTypes: { food: { code: 'MLTA', date: '2026-11-29T00:00:00.000Z', source: 'quiz', counts: [3, 3, 3, 3] } } })));
  await page.goto('/#/type/food');
  const result = page.locator('.type-result');
  await expect(result.locator('.type-share-top').getByRole('button', { name: '친구에게 보내고 궁합 보기' })).toBeVisible();
  const [share, glance] = [await result.locator('.type-share-top').boundingBox(), await result.locator('.type-glance').boundingBox()];
  expect(share!.y).toBeLessThan(glance!.y);
  await expect(result.getByRole('button', { name: '친구에게 보내고 궁합 보기' })).toHaveCount(1);
  await page.goto('/#/home');
  await expect(page.getByRole('button', { name: /나는 어떤 음식·음악 유형일까/ })).toHaveCount(0);  // has a type already
});

test.describe('before the age question is answered', () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test('a friend\'s link says a result is waiting; a plain visit says what the site does', async ({ page }) => {
    await server(page);
    await page.goto('/?t=f-SHTA-3432&from=share#/type');
    await expect(page.getByRole('dialog')).toContainText('친구가 보낸 취향 유형 결과가 기다리고 있어요');
    await page.goto('/#/home');
    await expect(page.getByRole('dialog')).toContainText('가입 없이 바로 써요');
  });
});

test('the admin overview lists where visits came from', async ({ page }) => {
  const admin = { id: 'a1', email: 'op@example.com', name: '운영자', createdAt: null, isAdmin: true };
  await page.context().addInitScript(account => { localStorage.setItem('nowrecommend-auth-v1', JSON.stringify(account)); }, { token: 'tok', user: admin });
  await server(page);
  await page.route(`${API}/api/auth/me`, route => fulfill(route, { user: admin, hasStore: false, storeUpdatedAt: null, storeVersion: 0 }));
  await page.route(`${API}/api/me/store`, route => fulfill(route, { store: null, updatedAt: null, version: 0 }));
  const day = (d: string, counts: Record<string, number>) => ({ day: d, counts });
  await page.route(`${API}/api/admin/overview**`, route => fulfill(route, { days: 7, series: [day('2026-11-29', { visit: 3, 'from:kakao': 4, 'reached:kakao': 1 }), day('2026-11-30', { 'from:kakao': 6, 'reached:kakao': 2, 'from:search': 2 })],
    kpis: Object.fromEntries(['visit', 'recommend', 'signup', 'login', 'ai', 'clientError', 'feedback', 'report'].map(k => [k, { current: 1, previous: 1 }])),
    trackedSince: {}, accounts: { total: 1, confirmed: 1, suspended: 0, admins: 1, newInPeriod: 0, loggedInWeek: 1 }, todo: { openReports: 0, newFeedback: 0, clientErrorsToday: 0 }, quotas: [] }));
  await page.goto('/#/admin');
  await page.getByRole('button', { name: '7일' }).click().catch(() => undefined);
  const panel = page.locator('.ac-panel', { hasText: '들어온 곳' }).first();
  const rows = panel.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('카카오톡');
  await expect(rows.first()).toContainText('30% (3/10)');
  await expect(rows.nth(1)).toContainText('검색');
});

// The funnel (2026-12-08, src/funnel.ts): each step once per page load, as a day count; the admin overview shows what is left.
test('a page load counts each step it reaches once, the example chip apart, and a reload starts again', async ({ page }) => {
  const events = await server(page);
  await page.goto('/#/home');
  await expect.poll(() => events).toContain('step:open');
  await page.locator('.promise-examples .chip').first().click();
  await expect.poll(() => events).toContain('step:result');
  expect(events).toEqual(expect.arrayContaining(['step:chip', 'step:ask']));
  await page.locator('.result-grid .more-toggle').first().click();
  await page.getByRole('button', { name: /추천 이유 보기$/ }).click();
  await expect.poll(() => events).toContain('step:detail');
  // A click the page cancels opens nothing, so it is not a way out.
  const map = page.getByRole('dialog').getByRole('link', { name: /네이버 지도에서 찾기/ });
  await map.evaluate(a => a.addEventListener('click', e => e.preventDefault(), { once: true }));
  await map.click();
  await page.waitForTimeout(300);
  expect(events).not.toContain('step:out');
  // The real click opens the map in a new tab (kept offline here) and counts once; the next link does not count again.
  await page.context().route(/^https:\/\/(map\.naver\.com|www\.10000recipe\.com)\//, route => route.abort());
  await map.click();
  await expect.poll(() => events).toContain('step:out');
  await page.getByRole('dialog').getByRole('link', { name: /만개의레시피/ }).click();
  await page.waitForTimeout(300);
  const steps = events.filter(e => e.startsWith('step:'));
  expect(steps.filter(e => e === 'step:out')).toHaveLength(1);
  expect(new Set(steps).size).toBe(steps.length);  // nothing twice in one page load
  await page.reload();
  await expect.poll(() => events.filter(e => e === 'step:open').length).toBe(2);
});

test('the admin overview shows how many stayed from step to step', async ({ page }) => {
  const admin = { id: 'a1', email: 'op@example.com', name: '운영자', createdAt: null, isAdmin: true };
  await page.context().addInitScript(account => { localStorage.setItem('nowrecommend-auth-v1', JSON.stringify(account)); }, { token: 'tok', user: admin });
  await server(page);
  await page.route(`${API}/api/auth/me`, route => fulfill(route, { user: admin, hasStore: false, storeUpdatedAt: null, storeVersion: 0 }));
  await page.route(`${API}/api/me/store`, route => fulfill(route, { store: null, updatedAt: null, version: 0 }));
  const counts = { 'step:open': 100, 'step:ask': 60, 'step:chip': 20, 'step:result': 50, 'step:detail': 20, 'step:choose': 10, 'step:out': 15 };
  await page.route(`${API}/api/admin/overview**`, route => fulfill(route, { days: 7, series: [{ day: '2026-12-08', counts }],
    kpis: Object.fromEntries(['visit', 'recommend', 'signup', 'login', 'ai', 'clientError', 'feedback', 'report'].map(k => [k, { current: 1, previous: 1 }])),
    trackedSince: {}, accounts: { total: 1, confirmed: 1, suspended: 0, admins: 1, newInPeriod: 0, loggedInWeek: 1 }, todo: { openReports: 0, newFeedback: 0, clientErrorsToday: 0 }, quotas: [] }));
  await page.goto('/#/admin');
  await page.getByRole('button', { name: '7일' }).click().catch(() => undefined);
  const rows = page.locator('.ac-panel', { hasText: '추천 흐름' }).first().locator('tbody tr');
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(1)).toContainText('예시 칩으로 20');
  await expect(rows.nth(1)).toContainText('앱 열기의 60% (40 빠짐)');
  await expect(rows.nth(2)).toContainText('추천 요청의 83% (10 빠짐)');  // 50 of 60 asked saw results
  await expect(rows.nth(3)).toContainText('결과 봄의 40%');               // details, a choice and a way out: each of the results
  await expect(rows.nth(3)).not.toContainText('빠짐');
  await expect(rows.nth(5)).toContainText('결과 봄의 30%');               // more than chose: not chained
  await page.locator('.ac-panel', { hasText: '추천 흐름' }).first().screenshot({ path: 'artifacts/admin-funnel.png' });
});
