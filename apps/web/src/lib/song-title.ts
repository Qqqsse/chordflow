/*
 * Video titles carry labels that are not part of the song's name. Only clear
 * cases are removed; anything uncertain stays for the owner to edit.
 */
const NOISE =
  /\s*[[(【（《「]?\s*(?:official\s*)?(?:(?:music|lyrics?|audio|live)\s*video|official\s*(?:mv|m\/v|audio|video)|高畫質|官方(?:完整版)?\s*(?:mv|hd)?|(?:hd|4k)\s*(?:mv)?|\bm\/?v\b)\s*[\])】）》」]?/giu;

export function songTitle(videoTitle: string): string {
  // "Song | album or drama it belongs to": what follows the bar is context.
  const [head = videoTitle] = videoTitle.split(/\s+[|｜]\s+|[｜]/u);
  const cleaned = head.replace(NOISE, ' ').replace(/\s+/gu, ' ').trim();
  return cleaned === '' ? videoTitle : cleaned;
}
