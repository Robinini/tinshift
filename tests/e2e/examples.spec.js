// The OpenLayers-style example pages: they run, and show their own source.
import { test, expect } from '@playwright/test';
import { readFileSync, existsSync } from 'node:fs';
import { trackErrors, ready, near } from './helpers.js';

const examples = { london: 2, capitol: 5, 'alps-iss': 2, ski: 2, leaflet: 2, plain: 2, zvv: 2 };

for (const [id, n] of Object.entries(examples)) {
  test(`example ${id}: runs and shows its code`, async ({ page }) => {
    test.skip(id === 'zvv' && !existsSync('site/public/demos/zvv/points.json'), 'ZVV data not there yet');
    const errors = trackErrors(page);
    await page.goto(`examples/${id}.html`);
    await ready(page, n);
    const shown = await page.locator('code[data-name="main.js"]').textContent();
    expect(shown).toBe(readFileSync(`site/examples/${id}.js`, 'utf8').trim());
    const html = await page.locator('code[data-name="index.html"]').textContent();
    expect(html).toContain('<script type="module" src="main.js"></script>');
    const pkg = JSON.parse(await page.locator('code[data-name="package.json"]').textContent());
    expect(Object.keys(pkg.dependencies)).toContain('@robinini/tinmap');
    expect(errors).toEqual([]);
  });
}

test('alps-iss: OpenStreetMap warped onto the photo', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('examples/alps-iss.html');
  await ready(page);
  const layers = () => page.evaluate(() => window.tinmap.getSpace('iss').map.getLayers().getLength());
  const before = await layers();
  await page.getByLabel('OpenStreetMap on the photo').check();
  await page.waitForTimeout(1500);
  expect(await layers()).toBe(before + 1);
  await page.getByLabel('OpenStreetMap on the photo').uncheck();
  expect(await layers()).toBe(before);
  expect(errors).toEqual([]);
});

test('zvv: warps both ways, clipped to the stations', async ({ page }) => {
  test.skip(!existsSync('site/public/demos/zvv/points.json'), 'ZVV data not there yet');
  const errors = trackErrors(page);
  await page.goto('examples/zvv.html');
  await ready(page);
  await page.waitForTimeout(2000);
  // Swipe the "after" layers fully in and out.
  for (const v of ['0', '1']) for (const s of ['#swipe-zvv', '#swipe-map']) await page.locator(s).fill(v);
  const r = await page.evaluate(() => {
    const tm = window.tinmap;
    const zvv = tm.getSpace('zvv');
    const map = tm.getSpace('swissimage').map;
    return {
      zvvLayers: zvv.map.getLayers().getLength(),
      mapLayers: map.getLayers().getLength(),
      // Far outside the stations: no transform when clipped.
      outside: tm.transform('zvv', 'swissimage', [-1e5, -1e5], true),
    };
  });
  expect(r.zvvLayers).toBe(3); // picture, warped imagery, markers
  expect(r.mapLayers).toBe(3); // imagery, warped picture, markers
  expect(r.outside).toBeNull();
  expect(errors).toEqual([]);
});

test('london example: circle and station search', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('examples/london.html');
  await ready(page);
  await page.getByPlaceholder('Find a station…').fill('Bank');
  await page.getByPlaceholder('Find a station…').dispatchEvent('change');
  const r = await page.evaluate(() => {
    const tm = window.tinmap;
    const p = tm.positions.get('search');
    const bank = [...tm.points.values()].find((v) => v.name === 'Bank');
    const tube = tm.transform(p.spaceId, 'tube', p.coordinate);
    return { at: tm.getSpace('tube').toData(tube), want: bank.coords.get('tube') };
  });
  near(r.at, r.want, 1e-6);
  expect(errors).toEqual([]);
});

test('capitol example: a pinned marker shows in the pictures that cover it', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('examples/capitol.html');
  await ready(page, 5);
  const click = async (id, c) => {
    const xy = await page.evaluate(([id, c]) => { const s = window.tinmap.getSpace(id); return s.internalToClient(s.fromData(c)); }, [id, c]);
    await page.mouse.click(xy[0], xy[1]);
  };
  await click('photo1', [1671, 781]); // south pavilion window, 2021
  await click('photo2', [1113, 300]); // dome, 2016
  await page.mouse.move(1, 1);
  const shown = await page.evaluate(() =>
    Object.fromEntries([...document.querySelectorAll('.shots figure')].map((f) => [f.querySelector('img').id, [...f.querySelectorAll('svg.tinmap-overlay text')].map((t) => t.textContent).sort().join('')])),
  );
  // The south pavilion existed in 1860; the dome above the colonnade did not.
  expect(shown).toEqual({ photo2: 'AB', photo1: 'AB', closeup: 'B', walter: 'B', build1860: 'A' });
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(page.locator('.shots svg.tinmap-overlay text')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('every example links to the editor with its data', async ({ page }) => {
  page.on('dialog', (d) => d.dismiss());
  const want = { london: 'london', zvv: 'zvv', capitol: 'capitol', 'alps-iss': 'alps-iss', ski: 'ski', leaflet: 'london', plain: 'london' };
  for (const [id, demo] of Object.entries(want)) {
    await page.goto(`examples/${id}.html`);
    await expect(page.locator('.edit-link a')).toHaveAttribute('href', `../editor.html?d=${demo}`);
  }
  await page.goto('editor.html?d=zvv');
  await expect(page.locator('#project option')).toHaveCount(6);
  await expect(page.locator('#project')).toHaveValue('zvv');
});
