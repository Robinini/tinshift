import { test, expect } from '@playwright/test';
import { trackErrors, ready, olPixel, pointerIn, pointData, near } from './helpers.js';

test.describe('London demo (OpenLayers)', () => {
  test('map -> tube and tube -> map at stations', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('demo.html?d=london');
    await ready(page);
    for (const name of ['Oxford Circus', 'Bank', 'Earl\'s Court', 'Stratford']) {
      const known = await page.evaluate((n) => [...window.tinmap.points.values()].some((v) => v.name === n), name);
      if (!known) continue;
      // Pointer on the street map at the station -> station on the Tube map.
      const m = await olPixel(page, 'osm', name);
      await page.mouse.move(m.x, m.y);
      near(await pointerIn(page, 'tube'), await pointData(page, 'tube', name), 3); // SVG units (~1 px rounding)
      // Pointer on the Tube map at the station -> station on the street map.
      const t = await olPixel(page, 'tube', name);
      await page.mouse.move(t.x, t.y);
      near(await pointerIn(page, 'osm'), await pointData(page, 'osm', name), 0.002); // degrees
    }
    expect(errors).toEqual([]);
  });

  test('marker, 5 minutes walk ellipse and scale readout', async ({ page }) => {
    await page.goto('demo.html?d=london');
    await ready(page);
    const m = await olPixel(page, 'osm', 'Oxford Circus');
    await page.mouse.move(m.x, m.y);
    const drawn = await page.evaluate(() => {
      const tube = window.tinmap.getSpace('tube');
      const keys = tube.layer.getSource().getFeatures().map((f) => f.get('tinmap:key'));
      return keys;
    });
    expect(drawn).toContain('pointer');
    expect(drawn).toContain('pointer:circle');
    await expect(page.locator('.panel[data-space=tube] .scale')).toContainText(/enlarged|reduced/);
    // Turn the circle off.
    await page.getByLabel('5 min walk').uncheck();
    const after = await page.evaluate(() => window.tinmap.getSpace('tube').layer.getSource().getFeatures().map((f) => f.get('tinmap:key')));
    expect(after).not.toContain('pointer:circle');
  });

  test('search, triangles and warped map', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('demo.html?d=london');
    await ready(page);
    await page.getByLabel('Find a place').fill('Bank');
    await page.getByLabel('Find a place').dispatchEvent('change');
    near(await pointerIn(page, 'osm', 'search'), await pointData(page, 'osm', 'Bank'), 1e-6);
    await page.getByLabel('Triangles').check();
    await page.getByLabel(/warped onto/).check();
    await page.waitForTimeout(2000);
    const keys = await page.evaluate(() => window.tinmap.getSpace('tube').layer.getSource().getFeatures().map((f) => f.get('tinmap:key')));
    expect(keys.some((k) => k.startsWith('mesh:'))).toBe(true);
    const layers = await page.evaluate(() => window.tinmap.getSpace('tube').map.getLayers().getLength());
    expect(layers).toBe(3); // image, warped OSM, drawings
    expect(errors).toEqual([]);
  });

  test('a second window follows the pointer (BroadcastChannel)', async ({ context }) => {
    const main = await context.newPage();
    const popout = await context.newPage();
    await main.goto('demo.html?d=london');
    await popout.goto('demo.html?d=london&only=tube');
    await ready(main);
    await ready(popout);
    await expect(popout.locator('.panel:not(.hidden)')).toHaveCount(1);
    const m = await olPixel(main, 'osm', 'Bank');
    await main.mouse.move(m.x, m.y);
    await popout.waitForFunction(() => window.tinmap.positions.has('remote'));
    near(await pointerIn(popout, 'tube', 'remote'), await pointData(popout, 'tube', 'Bank'), 3);
  });

  test('geolocation in London is shown; elsewhere it is not', async ({ browser }) => {
    for (const [where, coords, inside] of [
      ['Trafalgar Square', { latitude: 51.508, longitude: -0.128, accuracy: 30 }, true],
      ['Zurich', { latitude: 47.37, longitude: 8.54, accuracy: 30 }, false],
    ]) {
      const ctx = await browser.newContext({ geolocation: coords, permissions: ['geolocation'] });
      const page = await ctx.newPage();
      await page.goto('demo.html?d=london');
      await ready(page);
      await page.getByRole('button', { name: /My location/ }).click();
      if (inside) {
        await page.waitForFunction(() => window.tinmap.positions.has('geolocation'));
        await expect(page.locator('.toolbar .status')).toContainText('Your location');
        // On the schematic, the nearest station to Trafalgar Square is one of those around it.
        const tube = await pointerIn(page, 'tube', 'geolocation');
        const nearest = await page.evaluate((t) => {
          let best = null;
          for (const p of window.tinmap.points.values()) {
            const c = p.coords.get('tube');
            const d = c && Math.hypot(c[0] - t[0], c[1] - t[1]);
            if (c && (!best || d < best.d)) best = { d, name: p.name };
          }
          return best.name;
        }, tube);
        expect(['Charing Cross', 'Embankment', 'Leicester Square', 'Piccadilly Circus'], where).toContain(nearest);
      } else {
        await expect(page.locator('.toolbar .status')).toContainText('outside');
      }
      await ctx.close();
    }
  });
});
