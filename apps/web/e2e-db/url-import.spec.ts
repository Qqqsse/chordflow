import { expect, test, type Page } from '@playwright/test';
import { E2E_ADMIN } from '../../../playwright.config';
import { runWorker } from './run-worker';

/* Personal mode (ADR-004): paste a link → import → real worker → private chart. */

async function openUploads(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(E2E_ADMIN.email);
  await page.getByLabel('密碼').fill(E2E_ADMIN.password);
  await page.getByRole('button', { name: '登入' }).click();
  await expect(page.getByTestId('account-name')).toBeVisible();
  await page.goto('/uploads');
}

async function paste(page: Page, url: string) {
  const form = page.getByRole('form', { name: '從連結匯入' });
  await form.getByLabel('YouTube 影片網址').fill(url);
  await form.getByRole('button', { name: '產生和弦譜' }).click();
}

test.describe.configure({ mode: 'serial' });

test('a pasted link becomes a private chord chart', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  if (baseURL === undefined) throw new Error('baseURL missing');
  await openUploads(page);
  await paste(page, 'https://youtu.be/abcdefghij1?si=share');
  await expect(page.getByTestId('import-status')).toContainText('分析');

  const worker = await runWorker(baseURL, 'baseline');
  expect(worker.code, worker.stderr).toBe(0);

  // The finished chart opens by itself: no draft, review or publish step.
  await expect(page).toHaveURL(/\/charts\//);
  await expect(page.getByRole('heading', { name: '合成測試歌曲' }).first()).toBeVisible();
  const summary = page.getByTestId('chart-summary');
  await expect(summary).toContainText('原調C');
  await expect(summary).toContainText('Capo不夾');
  const sheet = page.getByTestId('chord-sheet');
  await expect(sheet.locator('.sheet-bar').first()).toBeVisible();
  const names = await sheet.locator('.chord-label').allTextContents();
  expect(names.filter((name, n) => name !== names[n - 1])).toEqual(['C', 'G', 'Am', 'F']);

  await expect(page.getByRole('link', { name: '編輯這份譜' })).toBeVisible();

  const url = page.url();
  await page.goto('/');
  await expect(page.getByRole('link', { name: /合成測試歌曲/ }).first()).toBeVisible();

  // Finished means "ready for the owner": nobody else can open it.
  await page.context().clearCookies();
  expect((await page.request.get(url)).status()).toBe(404);
});

test('links that cannot be imported are explained', async ({ page }) => {
  await openUploads(page);
  await paste(page, 'https://www.youtube.com/playlist?list=PL1234567890');
  await expect(page.getByTestId('import-status')).toContainText('單一 YouTube 影片');
  await paste(page, 'https://www.youtube.com/watch?v=unavailable');
  await expect(page.getByTestId('import-status')).toContainText('無法匯入');
});
