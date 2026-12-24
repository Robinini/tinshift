import { test, expect } from '@playwright/test';
import { trackErrors, ready, pointData, near } from './helpers.js';

test('gallery lists the demos', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('./');
  await expect(page.locator('.card')).toHaveCount(7);
  expect(errors).toEqual([]);
});

for (const id of ['capitol', 'alps-iss', 'ski']) {
  test(`${id}: explains the missing data until it is added`, async ({ page }) => {
    await page.goto(`demo.html?d=${id}`);
    await expect(page.locator('.notice')).toContainText('control points');
    await expect(page.locator('.notice a')).toHaveAttribute('href', `editor.html?d=${id}`);
  });
}

/** Move the pointer to a station on the tube space and check the other space. */
async function checkStation(page, name, otherId, tol) {
  const target = await page.evaluate((name) => {
    const tm = window.tinmap;
    const p = [...tm.points.values()].find((v) => v.name === name);
    const tube = tm.getSpace('tube');
    const c = tube.fromData(p.coords.get('tube'));
    if (tube.map) {
      const pt = tube.map.latLngToContainerPoint(tube.toLatLng(c));
      const r = tube.map.getContainer().getBoundingClientRect();
      return [r.left + pt.x, r.top + pt.y];
    }
    return tube.internalToClient(c);
  }, name);
  await page.mouse.move(target[0], target[1]);
  const got = await page.evaluate((otherId) => {
    const tm = window.tinmap;
    const p = tm.positions.get('pointer');
    return tm.getSpace(otherId).toData(tm.transform(p.spaceId, otherId, p.coordinate));
  }, otherId);
  near(got, await pointData(page, otherId, name), tol);
}

test('Leaflet version links both ways', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('leaflet.html');
  await ready(page);
  await checkStation(page, 'Oxford Circus', 'osm', 0.002);
  await checkStation(page, 'Bank', 'osm', 0.002);
  expect(errors).toEqual([]);
});

test('plain DOM version (img + inline svg)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('plain.html');
  await ready(page);
  await checkStation(page, 'Oxford Circus', 'geo', 1);
  await checkStation(page, 'Bank', 'geo', 1);
  const overlayCircles = await page.locator('#geo ~ svg.tinmap-overlay circle, figure svg.tinmap-overlay circle').count();
  expect(overlayCircles).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
