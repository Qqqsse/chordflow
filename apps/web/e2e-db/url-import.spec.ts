import { expect, test, type Locator, type Page } from '@playwright/test';
import { E2E_ADMIN } from '../../../playwright.config';
import { installFakePlayer } from './fake-player';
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

/** The words alone: in the page, chord names stand between the pieces of a line. */
const words = (scope: Locator) => async () =>
  (await scope.locator('.lyric').allTextContents()).join('').replaceAll('\u00a0', '');

test.describe.configure({ mode: 'serial' });

let chartUrl = '';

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
  // The lyrics were looked up on the way and stand under their chords.
  await expect.poll(words(sheet)).toContain('晨光走過小路');
  await expect(sheet.locator('.anchor').first()).toBeVisible();
  const names = await sheet.locator('.chord-label').allTextContents();
  expect(names.filter((name, n) => name !== names[n - 1])).toEqual(['C', 'G', 'Am', 'F']);

  await expect(page.getByRole('link', { name: '編輯這份譜' })).toBeVisible();

  const url = page.url();
  chartUrl = url;
  await page.goto('/');
  await expect(page.getByRole('link', { name: /合成測試歌曲/ }).first()).toBeVisible();

  // Finished means "ready for the owner": nobody else can open it.
  await page.context().clearCookies();
  expect((await page.request.get(url)).status()).toBe(404);
});

test('the video plays beside the chart and marks the chord that sounds', async ({ page }) => {
  const violations: string[] = [];
  page.on('console', (message) => {
    if (/Content Security Policy|Refused to/i.test(message.text())) violations.push(message.text());
  });
  const player = await installFakePlayer(page);
  await openUploads(page);
  await page.goto(chartUrl);
  const start = page.getByRole('button', { name: /播放影片/ });
  await expect(start).toBeVisible();
  // Nothing is requested from YouTube until the reader asks for the video.
  expect(player.requested).toEqual([]);
  await start.click();
  await expect(page.getByTitle('YouTube 播放器')).toBeVisible();
  await expect.poll(() => player.requested.length).toBe(1);
  expect(new URL(player.requested[0] ?? '').pathname).toBe('/embed/abcdefghij1');

  // The synthesized song is C–G–Am–F, evenly divided.
  const sheet = page.getByTestId('chord-sheet');
  const sounding = sheet.locator('[aria-current="true"] .chord-label');
  await expect(sounding).toHaveText('C');
  const bars = sheet.locator('[data-chord-id]');
  const last = bars.last();
  await last.click();
  await expect(sounding).toHaveText('F');
  await expect.poll(player.playRequested).toBe(true);
  expect(await player.lastSeek()).toBeGreaterThan(0);
  await player.setPosition(0.1);
  await expect(sounding).toHaveText('C');
  await player.setPosition(100_000);
  await expect(sounding).toHaveCount(0);

  await player.fail(150);
  await expect(page.getByRole('alert').filter({ hasText: '不允許' })).toBeVisible();
  await page.getByRole('button', { name: '關閉影片' }).click();
  await expect(page.getByTitle('YouTube 播放器')).toHaveCount(0);
  await expect(sheet).toBeVisible();
  expect(violations).toEqual([]);
});

test('lyrics can be moved, replaced, marked by ear and removed', async ({ page }) => {
  const player = await installFakePlayer(page);
  await openUploads(page);
  await page.goto(chartUrl);
  const panel = page.getByTestId('lyrics-panel');
  const sheet = page.getByTestId('chord-sheet');
  await expect(panel).toContainText('LRCLIB（合成測試歌曲 － 測試歌手）');
  const chords = await sheet.locator('.chord-label').allTextContents();
  // Bar lines stay visible above lyrics.
  await expect(sheet.locator('.bar-start').first()).toBeVisible();

  // The line that is sung is marked, and moving the lyrics moves the mark before saving.
  await page.getByRole('button', { name: /播放影片/ }).click();
  await expect.poll(() => player.requested.length).toBe(1);
  await player.setPosition(3.5);
  const sung = sheet.locator('[data-sung="true"]');
  await expect.poll(words(sung)).toContain('晨光走過小路');
  await panel.getByRole('button', { name: '歌詞延後 0.5 秒' }).click();
  await expect(page.getByTestId('lyrics-shift')).toContainText('延後 0.5 秒');
  await player.setPosition(3.5);
  await expect(sung).toHaveCount(0);
  await panel.getByRole('button', { name: '儲存調整' }).click();
  await expect(page.getByTestId('lyrics-shift')).toHaveCount(0);
  await player.setPosition(3.5);
  await expect(sung).toHaveCount(0);
  await page.getByRole('button', { name: '關閉影片' }).click();

  // Nothing found: the chart keeps what it has.
  await panel.getByRole('button', { name: '換一份歌詞' }).click();
  const search = panel.getByRole('form', { name: '用歌名找歌詞' });
  await search.getByLabel('歌名').fill('不存在的歌');
  await search.getByRole('button', { name: '找歌詞' }).click();
  await expect(page.getByTestId('lyrics-status')).toContainText('找不到相符的歌詞');
  await expect.poll(words(sheet)).toContain('晨光走過小路');

  // Lyrics without times: the reader marks each line while listening.
  await search.getByLabel('歌名').fill('沒有時間的歌');
  await search.getByRole('button', { name: '找歌詞' }).click();
  const tapper = page.getByTestId('lyrics-tapper');
  await tapper.getByRole('button', { name: /播放影片/ }).click();
  await expect.poll(() => player.requested.length).toBe(2);
  const mark = tapper.getByRole('button', { name: /這一句開始唱時按下/ });
  // Nothing can be marked before the song plays.
  await expect(mark).toBeDisabled();
  await player.play();
  await player.setPosition(3.1);
  await expect(mark).toBeEnabled();
  await mark.click();
  await expect(mark).toContainText('輕輕唱完第二句');
  await player.setPosition(9.1);
  await mark.click();
  await tapper.getByRole('button', { name: '儲存歌詞' }).click();
  await expect.poll(words(sheet)).toContain('慢慢數著第一句');
  expect(await words(sheet)()).not.toContain('晨光');
  await expect(panel).toContainText('自己貼上');

  // LRC text is read directly.
  await panel.getByRole('button', { name: '自己貼上' }).click();
  const paste = panel.getByRole('form', { name: '貼上歌詞' });
  await paste.getByLabel(/歌詞/).fill('[00:03.00]貼上的句子');
  await paste.getByRole('button', { name: '套用歌詞' }).click();
  await expect.poll(words(sheet)).toContain('貼上的句子');

  await panel.getByRole('button', { name: '移除歌詞' }).click();
  await expect(panel).toContainText('還沒有歌詞');
  await expect(sheet.locator('.sheet-bar').first()).toBeVisible();
  // Through all of this no chord was lost, repeated or reordered.
  expect(await sheet.locator('.chord-label').allTextContents()).toEqual(chords);
});

test('links that cannot be imported are explained', async ({ page }) => {
  await openUploads(page);
  await paste(page, 'https://www.youtube.com/playlist?list=PL1234567890');
  await expect(page.getByTestId('import-status')).toContainText('單一 YouTube 影片');
  await paste(page, 'https://www.youtube.com/watch?v=unavailable');
  await expect(page.getByTestId('import-status')).toContainText('無法匯入');
});

test('a private song is unknown to everyone else', async ({ page }) => {
  await openUploads(page);
  const title = '合成測試歌曲';
  const find = async () => {
    const response = await page.request.get(`/api/v1/search?q=${encodeURIComponent(title)}`);
    return (await response.json()) as {
      data: { items: { work: { id: string }; recordings: { id: string }[] }[] };
    };
  };
  const [hit] = (await find()).data.items;
  if (hit === undefined) throw new Error('the owner cannot find the song');
  const paths = [
    `/api/v1/works/${hit.work.id}`,
    ...hit.recordings.map((r) => `/api/v1/recordings/${r.id}`),
  ];
  expect(paths).toHaveLength(2);
  for (const path of paths) expect((await page.request.get(path)).status()).toBe(200);

  await page.context().clearCookies();
  expect((await find()).data.items).toEqual([]);
  for (const path of paths) {
    const response = await page.request.get(path);
    expect(response.status()).toBe(404);
    expect(await response.text()).not.toContain(title);
  }
});
