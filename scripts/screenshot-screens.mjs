/* global document, localStorage */ // used inside page callbacks, which run in the browser
// Screenshots every screen at phone size with demo data, for design reviews.
// Needs a local-only dev server (no Supabase), e.g.:
//   VITE_SUPABASE_URL= VITE_SUPABASE_PUBLISHABLE_KEY= npx vite --port 5174 --strictPort
// then: node scripts/screenshot-screens.mjs [http://localhost:5174] [out-dir]
// Uses an installed Microsoft Edge or Chrome (SCREENS_BROWSER=chrome to switch).
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://localhost:5174';
const out = process.argv[3] ?? 'screenshots';
const channel = process.env.SCREENS_BROWSER ?? 'msedge';
await mkdir(out, { recursive: true });

const browser = await chromium.launch({ channel, headless: true });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  colorScheme: 'dark',
  reducedMotion: 'reduce',
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));

const settle = () => page.waitForTimeout(900);
async function shot(name, { full = true } = {}) {
  await settle();
  await page.screenshot({ path: `${out}/${name}.png`, fullPage: full });
  console.log(`saved ${out}/${name}.png`);
}
async function go(path) {
  await page.goto(`${base}${path}`);
  await settle();
}

// Empty app first, then demo data.
await go('/');
await shot('00-welcome');
await page.getByRole('button', { name: 'Explore with demo data' }).click();
await settle();

const screens = [
  ['01-home', '/'],
  ['03-group-needs', '/group/grp-needs'],
  ['04-group-savings', '/group/grp-savings'],
  ['05-activity', '/transactions'],
  ['07-categories', '/categories'],
  ['08-subscriptions', '/subscriptions'],
  ['09-reports', '/reports'],
  ['10-accounts', '/accounts'],
  ['11-import', '/import'],
  ['12-settings', '/settings'],
  ['13-more', '/more'],
  ['14-ask', '/ask'],
];
for (const [name, path] of screens) {
  await go(path);
  await shot(name);
  if (name === '01-home') {
    // Each account in turn (the account chip opens a "Show account" sheet of radios), then All.
    const openSheet = async () => {
      await page.locator('button.home-chip').first().click();
      await settle();
      return page.getByRole('radiogroup', { name: 'Show account' });
    };
    let sheet = await openSheet();
    if (await sheet.count()) {
      await shot('02-home-account-sheet', { full: false });
      const n = await sheet.getByRole('radio').count();
      for (let i = 1; i < n; i++) {
        const radio = sheet.getByRole('radio').nth(i);
        const label = (await radio.textContent())?.trim() ?? `account-${i}`;
        await radio.click();
        await shot(
          `02-home-account-${i}-${label
            .replace(/[^a-z0-9]+/gi, '-')
            .toLowerCase()
            .slice(0, 40)}`,
        );
        sheet = await openSheet();
      }
      await sheet.getByRole('radio').first().click();
    } else {
      await page.keyboard.press('Escape');
    }
  }
  if (name === '05-activity') {
    // The Add sheet from the tab bar.
    const add = page.getByRole('button', { name: /^Add$/ }).last();
    if (await add.count()) {
      await add.click();
      await shot('06-add-sheet', { full: false });
      await page.keyboard.press('Escape');
    }
  }
}

// The add-transaction form opens as a sheet on any page (Home here), via ?new=1.
await go('/?new=1');
await shot('15-add-form-sheet', { full: false });

await page.evaluate(() => localStorage.clear());
await browser.close();
if (errors.length) {
  console.error('Page errors:\n' + errors.join('\n'));
  process.exitCode = 1;
}
