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

test('editor: + New point sits in the side panel and leaves the views alone', async ({ page }) => {
  const errors = trackErrors(page);
  page.on('dialog', (d) => d.dismiss());
  await page.goto('editor.html?d=london');
  await ready(page);
  await expect(page.locator('.toolbar').getByRole('button', { name: '+ New point' })).toHaveCount(0);
  await expect(page.locator('.side .point-buttons').getByRole('button', { name: '+ New point' })).toBeVisible();

  // Zoom far into each view; starting and placing a new point must not move them.
  await page.evaluate(() => {
    for (const s of window.tinmap.spaces) {
      const v = s.map.getView();
      v.setCenter(s.controlPoints.values().next().value);
      v.setResolution(v.getResolution() / 50);
    }
  });
  const view = () => page.evaluate(() => window.tinmap.spaces.map((s) => [...s.map.getView().getCenter(), s.map.getView().getResolution()]));
  const before = await view();
  const n = await page.evaluate(() => window.tinmap.points.size);
  await page.locator('.panel[data-space=osm] .view').hover();
  await page.keyboard.press('n');
  await page.waitForTimeout(500);
  expect(await view()).toEqual(before);

  const tube = await page.locator('.panel[data-space=tube] .view').boundingBox();
  // (Away from the zoom buttons at the top left.)
  await page.mouse.click(tube.x + tube.width - 60, tube.y + 60);
  await page.waitForTimeout(500);
  expect(await view()).toEqual(before);
  expect(await page.evaluate(() => window.tinmap.points.size)).toBe(n + 1);

  await page.locator('.side .point-buttons').getByRole('button', { name: '+ New point' }).click();
  await page.waitForTimeout(500);
  expect(await view()).toEqual(before);
  expect(errors).toEqual([]);
});

test('editor: drag and drop config.json, pictures, points.json and GeoJSON', async ({ page }) => {
  const errors = trackErrors(page);
  const dialogs = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    d.accept();
  });
  await page.goto('editor.html');
  await page.waitForFunction(() => window.tinmap);

  /** Drop files made in the page: [name, type, content] with content 'png' for a small picture. */
  const drop = (files) =>
    page.evaluate(async (files) => {
      const dt = new DataTransfer();
      for (const [name, type, content] of files) {
        let body = content;
        if (content === 'png') {
          const c = new OffscreenCanvas(400, 300);
          c.getContext('2d').fillRect(0, 0, 200, 150);
          body = await c.convertToBlob({ type: 'image/png' });
        }
        dt.items.add(new File([body], name, { type }));
      }
      document.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true }));
      const shown = !document.querySelector('.drop-overlay').hidden;
      document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
      return shown;
    }, files);

  const config = {
    title: 'Dropped',
    spaces: [
      { id: 'osm', type: 'map', title: 'Map', center: [8.54, 47.37], zoom: 12 },
      { id: 'photo', type: 'image', title: 'Photo', url: 'photo1.png' },
    ],
  };
  const points = { points: { a: { name: 'A', osm: [8.54, 47.37], photo: [10, 10] }, b: { osm: [8.55, 47.38], photo: [300, 200] } } };
  expect(
    await drop([
      ['config.json', 'application/json', JSON.stringify(config)],
      ['photo1.png', 'image/png', 'png'],
      ['points.json', 'application/json', JSON.stringify(points)],
    ]),
  ).toBe(true);
  await page.waitForFunction(() => window.tinmap.spaces.length === 2);
  await expect(page.locator('.drop-overlay')).toBeHidden();
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.tinmap.getSpace('photo').size)).toEqual([400, 300]);
  await expect(page.locator('.panel .scale.warn')).toHaveCount(0);
  expect(await page.evaluate(() => window.tinmap.getControlPoints())).toEqual(points.points);

  // A new picture: id from the file name, made unique and safe.
  await drop([['My pic!.png', 'image/png', 'png']]);
  await page.waitForFunction(() => window.tinmap.spaces.length === 3);
  expect(await page.evaluate(() => window.tinmap.spaces.map((s) => s.id))).toEqual(['osm', 'photo', 'My-pic']);
  expect(await page.evaluate(() => Object.keys(window.tinmap.getControlPoints()))).toEqual(['a', 'b']);

  // GeoJSON points go into the map space; undo takes them out again.
  const fc = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { id: 'c', name: 'C' }, geometry: { type: 'Point', coordinates: [8.53, 47.36] } }] };
  await drop([['stations.geojson', '', JSON.stringify(fc)]]);
  await page.waitForTimeout(300);
  expect((await page.evaluate(() => window.tinmap.getControlPoints())).c).toEqual({ name: 'C', osm: [8.53, 47.36] });
  await page.keyboard.press('Control+z');
  expect(await page.evaluate(() => Object.keys(window.tinmap.getControlPoints()))).toEqual(['a', 'b']);

  // Replacing the points asks first and can be undone.
  await drop([['points.json', 'application/json', JSON.stringify({ points: { z: { osm: [8.5, 47.3] } } })]]);
  await page.waitForTimeout(300);
  expect(Object.keys(await page.evaluate(() => window.tinmap.getControlPoints()))).toEqual(['z']);
  await page.keyboard.press('Control+z');
  expect(Object.keys(await page.evaluate(() => window.tinmap.getControlPoints()))).toEqual(['a', 'b']);
  expect(dialogs.filter((m) => /^Load config|^Replace the control points/.test(m))).toHaveLength(3);

  // Unknown files are reported.
  await drop([['notes.txt', 'text/plain', 'hello']]);
  await page.waitForTimeout(300);
  expect(dialogs.at(-1)).toMatch(/Not loaded:\nnotes\.txt/);
  expect(errors).toEqual([]);
});

test('hints: empty project, and a picture to drop again after reopening', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await page.goto('editor.html');
  await expect(page.locator('.panels .placeholder.empty')).toContainText('Drop pictures here');
  await expect(page.locator('.panels .placeholder.empty')).toContainText('download points.json and config.json');
  await page.evaluate(() =>
    localStorage.setItem(
      'tinmap-editor:new',
      JSON.stringify({ config: { title: 'x', spaces: [{ id: 'mypic', type: 'image', title: 'mypic', url: 'holiday.jpg', size: [800, 600] }, { id: 'osm', type: 'map', title: 'osm', center: [8.5, 47.4], zoom: 12 }] }, points: {} }),
    ),
  );
  await page.reload();
  await expect(page.locator('[data-space="mypic"] .placeholder')).toContainText('Drop holiday.jpg here');
  await expect(page.locator('.toolbar .saved')).toContainText('Download to keep');
});
