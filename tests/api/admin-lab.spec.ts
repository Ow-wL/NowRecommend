import { test, expect, type Route } from '@playwright/test';

// 실험실 (2026-12-01), against a fake server: one sentence goes to the lab route once, and the two answers show side by
// side with their model, time and picks; a model with no key says so instead of an empty column.
const API = 'http://127.0.0.1:5999';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE' };
const fulfill = (route: Route, body: unknown, status = 200) =>
  route.request().method() === 'OPTIONS' ? route.fulfill({ status: 204, headers: cors }) : route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
const pick = (name: string, detail = '') => ({ name, detail, tasteReason: '좋아요', contextReason: `${name}은 비 오는 저녁에 따뜻해요`, confidence: 'high', releaseYear: null, listed: null, ingredients: ['밀'] });

test('the lab sends one sentence and shows Gemini and Claude side by side', async ({ page }) => {
  const admin = { id: 'a1', email: 'op@example.com', name: '운영자', createdAt: null, isAdmin: true };
  await page.context().addInitScript(account => { localStorage.setItem('nowrecommend-auth-v1', JSON.stringify(account)); }, { token: 'tok', user: admin });
  await page.route(`${API}/api/**`, route => fulfill(route, {}));
  await page.route(`${API}/api/auth/me`, route => fulfill(route, { user: admin, hasStore: false, storeUpdatedAt: null, storeVersion: 0 }));
  await page.route(`${API}/api/me/store`, route => fulfill(route, { store: null, updatedAt: null, version: 0 }));
  const asked: unknown[] = [];
  await page.route(`${API}/api/admin/lab/compare`, route => {
    if (route.request().method() === 'POST') asked.push(route.request().postDataJSON());
    return fulfill(route, { conditions: { tags: ['따뜻한'], excluded: ['매콤함'] }, parsedBy: 'rule',
      answers: [{ provider: 'gemini', model: 'gemini-3.5-flash-lite', ms: 2400, picks: [pick('칼국수'), pick('수제비')], dropped: 'excluded=1', error: null },
                { provider: 'claude', model: null, ms: null, picks: [], dropped: null, error: 'not_configured' }] });
  });
  await page.goto('/#/admin/lab');
  await expect(page.getByRole('heading', { name: '같은 문장, 두 모델' })).toBeVisible();
  await page.getByLabel('상황 문장').fill('비 오는 저녁, 맵지 않은 국물');
  await page.getByRole('button', { name: '두 모델로 비교하기' }).click();
  const gemini = page.locator('.ac-lab-answer', { hasText: 'Gemini (지금 서비스)' });
  await expect(gemini).toContainText('gemini-3.5-flash-lite · 2.4초');
  await expect(gemini.locator('.ac-lab-picks li')).toHaveCount(2);
  await expect(gemini).toContainText('서버 검사에서 걸러진 것: excluded=1');
  await expect(page.locator('.ac-lab-answer', { hasText: 'Claude' })).toContainText('이 서버에 키가 설정돼 있지 않아요.');
  await expect(page.getByText('읽은 조건: 따뜻한, 매콤함 빼기')).toBeVisible();
  await expect(page.getByRole('button', { name: '두 모델로 비교하기' })).toBeEnabled();  // ready for the next sentence
  expect(asked).toEqual([{ category: 'food', text: '비 오는 저녁, 맵지 않은 국물' }]);
});
