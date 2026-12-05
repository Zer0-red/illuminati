// Bakes the rooms' irradiance volumes (src/gi.js) in the running game, and
// writes them for public/assets/gi.json. Build the game first and serve the
// build, so that editing the sources does not reload the page mid-bake:
//   npx vite build --outDir /tmp/gidist && (cd /tmp/gidist && python3 -m http.server 4180) &
//   URL=http://localhost:4180/index.html node tools/gi/bake_gi.cjs public/assets/gi.json
// (spacing, cube size and passes may follow the output path)
const { chromium } = require('playwright');
const fs = require('fs');
const OUT = process.argv[2] || 'gi.json';
const spacing = +(process.argv[3] || 2.6), size = +(process.argv[4] || 16), passes = +(process.argv[5] || 2);

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('console', (m) => {
    const t = m.text();
    if (t.startsWith('gi ') || m.type() === 'error') console.log('console', m.type(), t.slice(0, 300));
  });
  await page.goto(process.env.URL + '?gi=0', { waitUntil: 'load' });
  await page.waitForTimeout(1500);
  await page.$eval('#btn-begin', (el) => el.click()); await page.waitForTimeout(300);
  await page.$eval('.card:nth-child(1)', (el) => el.click()); await page.waitForTimeout(300);
  await page.$eval('#stat-alloc .stat:nth-child(2) button', (el) => el.click()); await page.waitForTimeout(300);
  await page.$eval('#btn-create', (el) => el.click()); await page.waitForTimeout(300);
  await page.$eval('#btn-enter', (el) => el.click()); await page.waitForTimeout(300);
  await page.waitForFunction(() => window.__game && window.__game.mode === 'dialogue', null, { timeout: 600000 });
  await page.evaluate(() => { const g = window.__game; g.setFlag('admitted'); g.closeDialogue(); g.renderer.setAnimationLoop(null); });
  const t0 = Date.now();
  const data = await page.evaluate(async (o) => {
    const g = window.__game;
    return g.bakeGI({ ...o, log: (s) => console.log(s) });
  }, { spacing, size, passes });
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log('wrote', OUT, Object.keys(data.rooms).length, 'rooms', ((Date.now() - t0) / 1000).toFixed(0), 's');
  await browser.close();
})();
