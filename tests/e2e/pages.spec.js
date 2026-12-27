import { test, expect } from '@playwright/test';
import { trackErrors, ready, pointData, near } from './helpers.js';

test('gallery lists the demos', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('./');
  await expect(page.locator('.card')).toHaveCount(8);
  expect(errors).toEqual([]);
});

test('capitol gallery: pictures in place, a spot shows only where it is covered', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('demo.html?d=capitol');
  await ready(page, 5);
  await expect(page.locator('.shot img')).toHaveCount(5);
  await expect(page.locator('.ol-viewport')).toHaveCount(0); // no map, no zoom
  /** Hover the pointer over a control point in one picture; return which pictures show a marker. */
  const hover = async (spaceId, names) => {
    // Centroid of the named control points (inside the area they cover).
    const [x, y] = await page.evaluate(
      ([spaceId, names]) => {
        const tm = window.tinmap;
        const cs = names.map((n) => [...tm.points.values()].find((v) => v.name === n).coords.get(spaceId));
        const c = [0, 1].map((k) => cs.reduce((a, q) => a + q[k], 0) / cs.length);
        const s = tm.getSpace(spaceId);
        return s.internalToClient(s.fromData(c));
      },
      [spaceId, names],
    );
    await page.mouse.move(x, y);
    return page.evaluate(() =>
      [...document.querySelectorAll('.shot')].filter((f) => f.querySelector('svg.tinmap-overlay circle')).map((f) => f.dataset.space),
    );
  };
  // The dome above the colonnade is in every picture except the 1860 building site.
  const dome = ['Attic cornice (centre)', 'Foot of the ribbed dome (left)', 'Foot of the ribbed dome (right)'];
  expect((await hover('photo2', dome)).sort()).toEqual(['closeup', 'photo1', 'walter']);
  // The roof towards the House wing is only in the 2016 and 1860 pictures.
  const wing = ['Centre building roof, south corner', 'House wing, south end of the roof', 'Foot of the colonnade (right)'];
  expect(await hover('photo2', wing)).toEqual(['build1860']);
  // The statue's position in Walter's drawing is where it is marked.
  const p = await page.evaluate(() => {
    const tm = window.tinmap;
    const v = [...tm.points.values()].find((q) => q.name === 'Statue of Freedom, top');
    const c = tm.transform('photo2', 'walter', tm.getSpace('photo2').fromData(v.coords.get('photo2')));
    return [tm.getSpace('walter').toData(c), v.coords.get('walter')];
  });
  near(p[0], p[1], 1e-6);
  await page.mouse.move(1, 1);
  await expect(page.locator('svg.tinmap-overlay circle')).toHaveCount(0);
  expect(errors).toEqual([]);
});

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
  await page.goto('examples/leaflet.html');
  await ready(page);
  await checkStation(page, 'Oxford Circus', 'osm', 0.002);
  await checkStation(page, 'Bank', 'osm', 0.002);
  expect(errors).toEqual([]);
});

test('plain DOM version (img + inline svg)', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('examples/plain.html');
  await ready(page);
  await checkStation(page, 'Oxford Circus', 'geo', 1);
  await checkStation(page, 'Bank', 'geo', 1);
  const overlayCircles = await page.locator('#geo ~ svg.tinmap-overlay circle, figure svg.tinmap-overlay circle').count();
  expect(overlayCircles).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('ski demo: piste map and map linked, OSM lifts drawn on the painting', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('examples/ski.html');
  await ready(page);
  // The OSM overlay is off at first; switch it on.
  await page.getByLabel('OpenStreetMap lifts and pistes').check();
  const keys = await page.evaluate(() => window.tinmap.getSpace('ski').layer.getSource().getFeatures().map((f) => f.get('tinmap:key')));
  expect(keys.some((k) => k && k.startsWith('overlay:'))).toBe(true);
  // The bottom of the Vacca lift on the painting is the bottom of the Vacca lift on the map.
  const p = await page.evaluate(() => {
    const tm = window.tinmap;
    const v = [...tm.points.values()].find((q) => q.name === 'Vacca');
    const c = tm.transform('ski', 'osm', tm.getSpace('ski').fromData(v.coords.get('ski')));
    return [tm.getSpace('osm').toData(c), v.coords.get('osm')];
  });
  near(p[0], p[1], 1e-6);
  expect(errors).toEqual([]);
});

test('alps-iss demo: photo and map linked, extrapolates beyond the outer points', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('examples/alps-iss.html');
  await ready(page);
  const r = await page.evaluate(() => {
    const tm = window.tinmap;
    const iss = tm.getSpace('iss');
    const v = [...tm.points.values()].find((q) => q.name === 'Konstanz');
    const c = tm.transform('iss', 'osm', iss.fromData(v.coords.get('iss')));
    // A corner of the photo outside all control points (fallback nearest_side).
    const edge = tm.transform('iss', 'osm', iss.fromData([2390, 1590]));
    return { got: tm.getSpace('osm').toData(c), want: v.coords.get('osm'), edge: edge && tm.getSpace('osm').toData(edge) };
  });
  near(r.got, r.want, 1e-6);
  expect(r.edge).not.toBeNull();
  expect(errors).toEqual([]);
});
