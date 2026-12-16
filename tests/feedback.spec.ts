import { test, expect, type Page } from '@playwright/test';
import { onboard } from './ui';

// 2026-12-06 (plans-feedback.md §3-1, §3-2 ①, §3-4 ①): what the beta panel asked for, in its first, smallest form.
const captureClipboard = (page: Page) => page.addInitScript(() => {
  Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: (t: string) => { (window as any).copied = t; return Promise.resolve(); } }, configurable: true });
});

async function foodResults(page: Page) {
  await page.goto('/'); await onboard(page);
  await page.getByLabel('지금의 상황').fill('비 오는 저녁, 혼자 맵지 않게');
  await page.getByRole('button', { name: /추천받기$/ }).click();
  await expect(page.locator('.result-grid .item-card')).toHaveCount(3);
}

test('the home examples say they recommend at a press', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.promise h1, .promise-hero h1, h1').first()).toContainText('한 문장이면 끝.');
  const examples = page.getByRole('group', { name: '쓰기 귀찮다면? 눌러서 바로 추천' });
  await expect(examples).toBeVisible();
  await expect(examples.getByRole('button')).toHaveCount(3);
});

test('a menu name is copied from its details, and nothing else with it', async ({ page }) => {
  await captureClipboard(page);
  await foodResults(page);
  await page.locator('.result-grid .more-toggle').first().click();
  await page.getByRole('button', { name: /추천 이유 보기$/ }).click();
  const dialog = page.getByRole('dialog');
  const name = (await dialog.locator('h2').first().innerText()).trim();
  await dialog.getByRole('button', { name: '메뉴 이름 복사' }).click();
  expect(await page.evaluate(() => (window as any).copied)).toBe(name);
  await expect(dialog.getByRole('status')).toContainText('배달앱 검색창에 붙여 넣어 보세요');
  // Each delivery app's own page (no search or order link exists for outside sites), named as what it opens.
  const apps = dialog.getByRole('region', { name: '배달앱에서 찾기' }).getByRole('link');
  await expect(apps).toHaveCount(3);
  await expect(apps.first()).toHaveAttribute('href', 'https://www.baemin.com/');
  await expect(apps.first()).toHaveAccessibleName('배달의민족 홈페이지 열기 (새 탭)');
});

test('sharing shows what goes first and leaves the sentence out unless asked', async ({ page }) => {
  await captureClipboard(page);
  await foodResults(page);
  const names = (await page.locator('.result-grid .item-card h3').allInnerTexts()).map(n => n.trim());
  await page.getByRole('button', { name: '공유', exact: true }).click();
  const preview = page.getByLabel('보낼 내용');
  await expect(preview).toContainText('셋 중 뭐 먹을래?');
  await expect(preview).not.toContainText('비 오는 저녁');
  await expect(preview).not.toContainText('조건:');
  await page.getByRole('button', { name: '보내기' }).click();
  const copied: string = await page.evaluate(() => (window as any).copied);
  expect(copied.split('\n').slice(0, 4)).toEqual(['셋 중 뭐 먹을래?', ...names.map((n, i) => `${i + 1}. ${n}`)]);
  expect(copied).not.toContain('비 오는 저녁');
  await expect(page.getByLabel('보낼 내용')).toHaveCount(0);  // the dialog closes once it went

  // Ticked, the sentence and the conditions go as before.
  await page.getByRole('button', { name: '공유', exact: true }).click();
  await page.getByLabel('내가 쓴 문장과 조건도 함께 보내기').check();
  await expect(page.getByLabel('보낼 내용')).toContainText('지금 추천 · 비 오는 저녁, 혼자 맵지 않게');
  await expect(page.getByLabel('보낼 내용')).toContainText('조건:');
});

test('a chosen menu goes by its name alone, shown first, with nothing to tick', async ({ page }) => {
  await captureClipboard(page);
  await foodResults(page);
  const first = page.locator('.result-grid .item-card').first();
  const name = (await first.locator('h3').innerText()).trim();
  await first.locator('.select-button').click();
  await page.locator('.completion-panel').getByRole('button', { name: '공유' }).click();
  await expect(page.getByLabel('보낼 내용')).toContainText(`지금 추천 · 오늘의 선택\n${name}`);
  await expect(page.getByLabel('내가 쓴 문장과 조건도 함께 보내기')).toHaveCount(0);
  await page.getByRole('button', { name: '보내기' }).click();
  const copied: string = await page.evaluate(() => (window as any).copied);
  expect(copied).toContain(name);
  expect(copied).not.toContain('비 오는 저녁');
  expect(copied).not.toContain('조건:');
});
