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
  await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: '匯入並產生和弦草稿' }).click();
}

test.describe.configure({ mode: 'serial' });

test('a pasted link becomes a private chord chart', async ({ page, baseURL }) => {
  test.setTimeout(90_000);
  if (baseURL === undefined) throw new Error('baseURL missing');
  await openUploads(page);
  await paste(page, 'https://youtu.be/abcdefghij1?si=share');
  const status = page.getByTestId('import-status');
  await expect(status).toContainText('已匯入「合成測試歌曲」');
  await expect(
    page.getByTestId('upload-row').filter({ hasText: 'YouTube 匯入' }).first(),
  ).toContainText('合成測試歌曲');
  await status.getByRole('link', { name: '查看草稿' }).click();

  const worker = await runWorker(baseURL, 'baseline');
  expect(worker.code, worker.stderr).toBe(0);
  await expect(page.getByTestId('audio-banner')).toBeVisible();
  const chords = page.locator('.review-sheet [data-chord-id]');
  await expect(chords).toHaveCount(4);
  await expect(chords).toContainText(['C', 'G', 'Am', 'F']);

  await page.getByRole('button', { name: '發布這份草稿' }).click();
  await page.getByRole('link', { name: '開啟已發布的譜' }).click();
  await expect(page).toHaveURL(/\/charts\//);
  await expect(page.getByRole('heading', { name: '合成測試歌曲' }).first()).toBeVisible();

  // Published means "ready for the owner": nobody else can open it.
  const url = page.url();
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
