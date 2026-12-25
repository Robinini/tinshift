import { test, expect } from '@playwright/test';
import { trackErrors, ready } from './helpers.js';

test('editor: create, drag, name, undo and export a point', async ({ page }) => {
  const errors = trackErrors(page);
  page.on('dialog', (d) => d.dismiss());
  await page.goto('editor.html?d=london');
  await ready(page);
  const n0 = await page.evaluate(() => window.tinmap.points.size);
  await page.getByRole('button', { name: '+ New point' }).click();
  const tube = await page.locator('.panel[data-space=tube] .view').boundingBox();
  const osm = await page.locator('.panel[data-space=osm] .view').boundingBox();
  // Empty spots (no existing points near): tube margin, osm corner.
  await page.mouse.click(tube.x + 60, tube.y + 40);
  await page.waitForTimeout(400);
  await page.mouse.click(osm.x + osm.width - 60, osm.y + 40);
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.tinmap.points.size)).toBe(n0 + 1);
  const id = await page.evaluate(() => [...window.tinmap.points.keys()].at(-1));
  const cp = () => page.evaluate((id) => window.tinmap.getControlPoints()[id], id);
  expect(Object.keys(await cp())).toEqual(expect.arrayContaining(['tube', 'osm']));

  // Drag it on the tube map.
  const before = (await cp()).tube;
  await page.mouse.move(tube.x + 60, tube.y + 40);
  await page.mouse.down();
  await page.mouse.move(tube.x + 100, tube.y + 70, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  expect((await cp()).tube).not.toEqual(before);

  // Name it, undo the drag.
  await page.getByLabel('Point name').fill('My spot');
  await page.getByLabel('Point name').press('Enter');
  expect((await cp()).name).toBe('My spot');
  await page.keyboard.press('Control+z');
  expect((await cp()).tube).toEqual(before);

  // Export.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'points.json' }).click()]);
  const text = await (await download.createReadStream()).toArray();
  const json = JSON.parse(Buffer.concat(text).toString());
  expect(Object.keys(json.points).length).toBe(n0 + 1);

  // TIN export is valid PROJ TIN JSON.
  const [tinDl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'TIN' }).click()]);
  const tin = JSON.parse(Buffer.concat(await (await tinDl.createReadStream()).toArray()).toString());
  expect(tin.file_type).toBe('triangulation_file');
  expect(tin.output_crs ?? tin.input_crs).toBe('EPSG:3857');
  expect(errors).toEqual([]);
});

test('editor opens the picture demo (5 pictures, no map) without warnings', async ({ page }) => {
  const errors = trackErrors(page);
  page.on('dialog', (d) => d.dismiss());
  await page.goto('editor.html?d=capitol');
  await ready(page, 5);
  await expect(page.locator('.panel .scale.warn')).toHaveCount(0);
  expect(errors).toEqual([]);
});
