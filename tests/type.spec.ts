import { test, expect, type Page } from '@playwright/test';
import { STATEMENTS, TYPE_DETAILS } from '../src/typeContent';

// Since 2026-11-23: 24 statements on a 5-point scale. 'first' agrees fully with every first-side statement and disagrees
// fully with the others, so each axis reads 100% to its first side; 'last' the reverse.
async function answerAll(page: Page, side: 'first' | 'last' = 'first') {
  const all = [...STATEMENTS.food, ...STATEMENTS.music];
  for (let i = 0; i < 24; i++) {
    const text = (await page.locator('.type-question h2').textContent())!.trim();
    const statement = all.find(s => s.text === text)!;
    const agree = (statement.key === 'a') === (side === 'first');
    await page.getByRole('button', { name: agree ? '매우 그렇다' : '전혀 아니다' }).click();
  }
}
const captureClipboard = (page: Page) => page.addInitScript(() => {
  Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t: string) => { (window as any).copied = t; return Promise.resolve(); } }, configurable: true });
});

test('a result says who you are, how far you lean and who you get along with', async ({ page }) => {
  await page.goto('/#/type/food');
  await page.getByRole('button', { name: '테스트 시작' }).click();
  await answerAll(page);
  await expect(page.locator('.type-result h2')).toContainText('혼밥 국밥 장인');
  await expect(page.locator('.type-line')).toHaveText(TYPE_DETAILS.food.SHTA.line);
  await expect(page.locator('.type-pole')).toHaveCount(4);  // what each leaning side means
  for (const part of ['이런 사람이에요', '강점', '이럴 땐 조심', '자주 하는 말', '추천 활용 팁']) await expect(page.locator('.type-result')).toContainText(part);
  await expect(page.locator('.type-list li').first()).toHaveText(TYPE_DETAILS.food.SHTA.traits[0]);
  await expect(page.locator('.type-leans li')).toHaveCount(4);
  await expect(page.locator('.type-leans li').first()).toContainText('100%');
  await expect(page.locator('.type-quick li')).toHaveCount(3);  // strength, caution, picks at a glance
  await expect(page.locator('.type-related')).toContainText('잘 맞는 유형');
  await expect(page.locator('.type-card img')).toBeVisible();
});

test('a friend opens the link, sees the type, takes the test and gets the match', async ({ page, browser }) => {
  await captureClipboard(page);
  await page.goto('/#/type/food');
  await page.getByRole('button', { name: '테스트 시작' }).click();
  await answerAll(page);
  await page.getByRole('button', { name: /친구에게 보내고/ }).click();
  await expect(page.locator('.toast')).toContainText('링크를 복사했어요');
  const copied: string = await page.evaluate(() => (window as any).copied);
  const url = copied.split('\n')[1];
  expect(url).toMatch(/\/type\/\?t=f-SHTA-99999999&from=share#\/type$/);  // through type/ (2026-11-29), whose link preview is the type picture; marked as shared (2026-11-30)

  const friend = await (await browser.newContext()).newPage();
  await friend.goto(url);
  await expect(friend).toHaveURL(/\/\?t=f-SHTA-99999999#\/type\/food$/);  // type/ passes the link on to the app, which drops from=share once counted
  await expect(friend.locator('.type-friend h2')).toContainText('혼밥 국밥 장인');
  await expect(friend.locator('.type-match')).toHaveCount(0);
  await friend.getByRole('button', { name: /나도 테스트하고 궁합 보기/ }).click();
  await answerAll(friend, 'last');
  await expect(friend.locator('.type-result h2')).toContainText('브런치 모임장');
  await expect(friend.locator('.type-match-score')).toContainText('46%');  // a link carries 99 at most, so the opposite of a full lean reads 46
  await expect(friend.locator('.type-match-score')).toBeFocused();
  await expect(friend.locator('.type-match')).toContainText('갈리는 점');
  await friend.reload();
  await expect(friend.locator('.type-match-score')).toContainText('46%');  // a link carries 99 at most, so the opposite of a full lean reads 46
  await friend.getByRole('button', { name: '친구 결과 닫기' }).click();
  await expect(friend.locator('.type-friend')).toHaveCount(0);
  expect(new URL(friend.url()).search).toBe('');
  await friend.context().close();
});

test('a name in a link shows as text, and a broken link is ignored', async ({ page }) => {
  await page.goto(`/?t=f-SHTA&n=${encodeURIComponent('<b>민지</b>')}#/type`);
  await expect(page.locator('.type-friend-who')).toHaveText('<b>민지</b>님의 음식 유형');
  await expect(page.locator('.type-friend-who b')).toHaveCount(0);
  await page.goto('/?t=f-NOPE#/type');
  await page.reload();
  await expect(page.locator('.type-friend')).toHaveCount(0);
  await expect(page.locator('.type-doors .door')).toHaveCount(2);  // names no field, so the screen where one picks
});

test('the type page opens on picking food or music, and each has an address', async ({ page }) => {
  // 2026-12-01: "#/type" showed the food test at once; now it is two doors like the home screen.
  await page.addInitScript(() => localStorage.setItem('nowrecommend-prototype-v1', JSON.stringify({ version: 2, name: '검증', profiles: { food: { selected: [], tags: [], disliked: [] }, music: { selected: [], tags: [], disliked: [] } }, favorites: [], history: [], tasteTypes: { food: { code: 'SHTA', date: '2026-11-30T00:00:00.000Z', source: 'quiz', scores: [6, 6, 6, 6] } } })));
  await page.goto('/#/type');
  await expect(page.getByRole('heading', { level: 1, name: '취향 유형 테스트' })).toBeVisible();
  await expect(page.locator('.type-doors .door.food')).toContainText('내 유형 SHTA · 혼밥 국밥 장인');
  await expect(page.locator('.type-doors .door.music')).toContainText('24문장 · 3분');
  await page.locator('.type-doors .door.music').click();
  await expect(page).toHaveURL(/#\/type\/music$/);
  await expect(page.getByRole('heading', { level: 1, name: '음악 취향 유형 테스트' })).toBeVisible();
  await expect(page.getByRole('button', { name: '테스트 시작' })).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/#\/type$/);
  await page.locator('.type-doors .door.food').click();
  await expect(page.locator('.type-result h2')).toContainText('혼밥 국밥 장인');
  await page.getByRole('button', { name: '취향 유형', exact: true }).first().click();  // the link back above the title
  await expect(page.locator('.type-doors .door')).toHaveCount(2);
  await page.goto('/?c=music#/type');  // the address older pages linked to
  await expect(page).toHaveURL(/\?c=music#\/type\/music$/);
});

test('a link with only music opens on music', async ({ page }) => {
  await page.goto('/?t=m-CIRF-1133#/type');
  await expect(page.locator('.type-friend-who')).toHaveText('친구의 음악 유형');
  await expect(page.locator('.type-friend h2')).toContainText('재즈바 단골');
});

test('a saved result from the old eight questions still shows and invites a retake', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('nowrecommend-prototype-v1', JSON.stringify({ version: 2, name: '검증', profiles: { food: { selected: [], tags: [], disliked: [] }, music: { selected: [], tags: [], disliked: [] } }, favorites: [], history: [], tasteTypes: { food: { code: 'MLTA', date: '2026-11-03T00:00:00.000Z', source: 'quiz' } } })));
  await page.goto('/#/type/food');
  await expect(page.locator('.type-result h2')).toContainText('맑은 국물 명상가');
  await expect(page.locator('.type-leans')).toHaveCount(0);
  await expect(page.locator('.type-result')).toContainText('문장이 새로 바뀌었으니');
});

for (const width of [320, 390]) test(`the result and a friend's panel fit a ${width} screen`, async ({ page }) => {
  await page.setViewportSize({ width, height: 800 });
  await page.goto('/?t=f-SHTA-3432#/type');
  await page.getByRole('button', { name: /나도 테스트하고 궁합 보기/ }).click();
  await answerAll(page);
  await expect(page.locator('.type-match')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('switching food and music halfway keeps each test where it was, and focus follows the question', async ({ page }) => {
  // Review 2026-11-26: the switch threw the answers away, and starting left keyboard focus on the page body.
  await page.goto('/#/type/food');
  await page.getByRole('button', { name: '테스트 시작' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.type-question h2')).toBeFocused();
  await page.getByRole('button', { name: '그렇다', exact: true }).click();
  await page.getByRole('button', { name: '그렇다', exact: true }).click();
  await expect(page.locator('.type-question small')).toHaveText('3 / 24');
  await page.getByRole('group', { name: '테스트 분야' }).getByRole('button', { name: '음악' }).click();
  await expect(page.locator('.type-question')).toHaveCount(0);  // music has a test of its own, not started
  await page.getByRole('group', { name: '테스트 분야' }).getByRole('button', { name: '음식' }).click();
  await expect(page.locator('.type-question small')).toHaveText('3 / 24');
  await page.getByRole('button', { name: '이전 문장' }).click();
  await expect(page.locator('.type-question h2')).toBeFocused();
});

// 2026-12-08: the atlas's sheet was drawn inside the page that a dialog makes inert, so none of its buttons answered.
test('a type opened from the atlas moves to another type, starts at its top and closes', async ({ page }) => {
  await page.goto('/#/type/music');
  await page.getByRole('button', { name: /^EVRF .* 자세히 보기$/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: /^EVRF / })).toBeVisible();
  await dialog.locator('.type-related button').first().click();
  await expect(dialog.locator('h2')).not.toHaveText(/^EVRF /);
  await expect.poll(() => dialog.evaluate(d => d.scrollTop)).toBe(0);
  await dialog.locator('.type-related').scrollIntoViewIfNeeded();
  await dialog.getByRole('button', { name: '닫기' }).click();  // still in reach after scrolling
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('main')).not.toHaveAttribute('inert', '');
});

test('the type card opens at full size', async ({ page }) => {
  await page.goto('/#/type/food');
  await page.getByRole('button', { name: '테스트 시작' }).click();
  await answerAll(page);
  await page.getByRole('button', { name: '유형 카드 크게 보기' }).click();
  const dialog = page.getByRole('dialog', { name: '내 유형 카드' });
  await expect(dialog.locator('img')).toBeVisible();
  expect(await dialog.locator('img').evaluate(i => i.getBoundingClientRect().width)).toBeGreaterThan(300);
  await expect(dialog.getByRole('button', { name: '저장' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});
