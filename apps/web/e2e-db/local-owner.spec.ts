import { expect, test } from '@playwright/test';
import { E2E_OWNER_URL } from '../../../playwright.config';

/* Single-person installation without sign-in (ADR-005). */

test.use({ baseURL: E2E_OWNER_URL });

test('the owner pastes a link on the home page without signing in', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('link', { name: '我的音訊' })).toBeVisible();
  await expect(page.getByRole('link', { name: '登入' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '登出' })).toHaveCount(0);

  // The search box leads to the import form with the link filled in.
  await page.getByLabel('歌名、歌手或來源網址').fill('https://youtu.be/abcdefghij2?si=share');
  await page.getByRole('button', { name: '搜尋' }).click();
  await page.getByRole('link', { name: '匯入這支影片並產生和弦譜' }).click();
  const form = page.getByRole('form', { name: '從連結匯入' });
  await expect(form.getByLabel('YouTube 影片網址')).toHaveValue(
    'https://www.youtube.com/watch?v=abcdefghij2',
  );
  await form.getByRole('checkbox').check();
  await form.getByRole('button', { name: '匯入並產生和弦草稿' }).click();
  await page.getByTestId('import-status').getByRole('link', { name: '查看草稿' }).click();
  await expect(page).toHaveURL(/\/admin\/jobs\//);
});

test('only requests addressed to this computer are the owner', async ({ request }) => {
  const url = `${E2E_OWNER_URL}/api/v1/audio-uploads`;
  expect((await request.get(url)).status()).toBe(200);
  expect((await request.get(url, { headers: { host: 'evil.example' } })).status()).toBe(401);
  const write = { data: {}, headers: { origin: 'http://evil.example' } };
  expect((await request.post(`${E2E_OWNER_URL}/api/v1/audio-imports`, write)).status()).toBe(403);
});
