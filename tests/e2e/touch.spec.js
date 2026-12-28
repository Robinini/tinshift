// Touch: a tap shows the position in the other spaces and it stays there
// (a lifted finger fires pointerleave, which must not clear it).
import { test, expect, devices } from '@playwright/test';
import { ready, trackErrors } from './helpers.js';

const { defaultBrowserType, ...phone } = devices['Pixel 7'];
test.use(phone);

/** Tap the middle of a space and return the space id of the pointer position. */
async function tapSpace(page, id) {
  const box = await page.evaluate((id) => {
    const s = window.tinmap.getSpace(id);
    const el = s.map?.getViewport?.() ?? s.map?.getContainer?.() ?? s.element;
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width * 0.45, y: r.top + r.height * 0.45 };
  }, id);
  await page.touchscreen.tap(box.x, box.y);
  await page.waitForTimeout(400);
  return page.evaluate(() => window.tinmap.positions.get('pointer')?.spaceId ?? null);
}

for (const [url, ids] of [
  ['demo.html?d=london', ['tube', 'osm']], // OpenLayers image and map
  ['examples/plain.html', ['tube', 'geo']], // plain DOM
  ['examples/leaflet.html', ['tube', 'osm']], // Leaflet
]) {
  test(`tap shows the position: ${url}`, async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto(url);
    await ready(page, ids.length);
    for (const id of ids) expect(await tapSpace(page, id)).toBe(id);
    expect(errors).toEqual([]);
  });
}
