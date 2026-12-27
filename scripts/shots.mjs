// node scripts/shots.mjs [--fallback]  — кадры в shots/, с --fallback ещё и public/fallback*.webp. Нужен установленный Chrome.
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import sharp from 'sharp';
import { mkdirSync } from 'node:fs';
mkdirSync('shots', { recursive: true });
const server = await createServer({ server: { port: 5199 }, logLevel: 'error' }); await server.listen();
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist'] });
const only = process.env.T?.split(',').map(Number);
const jobs = [0.6, 1.4, 3, 4.4, 5.6, 7.6, 9.6, 10.6, 15].filter(t => !only || only.includes(t)).map(t => ({ t, w: 1440, h: 810 }));
if (!only || process.env.M) jobs.push({ t: 15, w: 390, h: 844, mobile: true });
if (!only || process.env.YAW) for (const yaw of [60, 130, 215]) jobs.push({ t: 15, yaw, w: 1440, h: 810 }); // вращение
const hide = 'body > :not(canvas){visibility:hidden!important}';
let failed = false;
const shoot = async j => {
  const page = await browser.newPage({ viewport: { width: j.w, height: j.h }, deviceScaleFactor: j.mobile ? 2 : 1 });
  page.on('console', m => { if (['error', 'warning'].includes(m.type())) { failed = true; console.log(`[${j.t}] ${m.type()}: ${m.text().slice(0, 600)}`); } });
  page.on('pageerror', e => { failed = true; console.log(`[${j.t}] ${e}`); });
  await page.goto(`http://localhost:5199/?t=${j.t}${j.yaw ? '&yaw=' + j.yaw : ''}`);
  await page.waitForSelector('html[data-ready]', { state: 'attached', timeout: 45000 });
  if (await page.evaluate(() => document.querySelector('#scene').hidden)) { failed = true; console.log(`[${j.t}] показан запасной кадр`); }
  await page.waitForTimeout(200);
  const name = `shots/${j.mobile ? 'mobile-' : ''}${j.t}s${j.yaw ? '-yaw' + j.yaw : ''}.png`;
  await page.screenshot({ path: name });
  if (process.argv.includes('--fallback') && j.t === 15 && !j.yaw) {
    await page.addStyleTag({ content: hide });
    await sharp(await page.screenshot()).webp({ quality: 82 }).toFile(`public/fallback${j.mobile ? '-mobile' : ''}.webp`);
  }
  await page.close();
};
for (let i = 0; i < jobs.length; i += 3) await Promise.all(jobs.slice(i, i + 3).map(shoot));
await browser.close(); await server.close();
process.exit(failed ? 1 : 0);
