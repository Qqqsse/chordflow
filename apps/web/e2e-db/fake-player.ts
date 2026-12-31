import type { Page } from '@playwright/test';

/*
 * Stand-in for YouTube's embedded player: every request to its host is answered
 * here, so tests never reach YouTube. It speaks the same postMessage protocol
 * and only moves when told to.
 */
const PLAYER = `<!doctype html><title>fake player</title><script>
  let time = 0, state = -1, listening = false;
  const post = (event, info) => parent.postMessage(JSON.stringify({ event, info, id: 1 }), '*');
  const report = () => post('infoDelivery', { currentTime: time, playerState: state, playbackRate: 1 });
  window.setPosition = (seconds) => { time = seconds; report(); };
  window.fail = (code) => post('onError', code);
  addEventListener('message', (message) => {
    const data = JSON.parse(message.data);
    if (data.event === 'listening' && !listening) { listening = true; post('onReady', null); report(); }
    if (data.func === 'seekTo') { time = data.args[0]; window.lastSeek = time; report(); }
    if (data.func === 'playVideo') window.playRequested = true;
  });
</script>`;

const HOST = 'https://www.youtube-nocookie.com';

export async function installFakePlayer(page: Page) {
  const requested: string[] = [];
  await page.route(`${HOST}/**`, (route) => {
    requested.push(route.request().url());
    return route.fulfill({ contentType: 'text/html', body: PLAYER });
  });
  const run = async <T>(call: string): Promise<T> => {
    const frame = page.frames().find((f) => f.url().startsWith(HOST));
    if (frame === undefined) throw new Error('the player is not open');
    return frame.evaluate<T>(call);
  };
  return {
    requested,
    setPosition: (seconds: number) => run(`setPosition(${String(seconds)})`),
    play: () => run('state = 1, report()'),
    fail: (code: number) => run(`fail(${String(code)})`),
    lastSeek: () => run<number | undefined>('window.lastSeek'),
    playRequested: () => run<boolean | undefined>('window.playRequested'),
  };
}
