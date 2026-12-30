import { existsSync } from 'node:fs';
import { chromium } from 'playwright';

/** 使える Chromium の場所。無ければ null */
export async function findChromium() {
  // クラウドの作業環境には Chromium が先に入っているが、playwright の版が違うと、別の場所を探して「無い」と言う
  const preinstalled = process.env.PLAYWRIGHT_BROWSERS_PATH && `${process.env.PLAYWRIGHT_BROWSERS_PATH}/chromium`;
  return [chromium.executablePath(), preinstalled].find((path) => path && existsSync(path)) ?? null;
}

export async function launchChromium() {
  const executablePath = await findChromium();
  if (!executablePath) throw new Error('ブラウザが無い。node scripts/setup.mjs を流す');
  return chromium.launch({ executablePath });
}
