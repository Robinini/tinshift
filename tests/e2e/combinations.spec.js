// All 9 combinations of space types (map, raster, SVG) in a real browser:
// 2 maps (different projections), 2 PNGs, 2 SVGs -> 36 ordered pairs.
import { test, expect } from '@playwright/test';
import { trackErrors, ready, near } from './helpers.js';

test.use({ viewport: { width: 1800, height: 1300 } });

test('pointer in any space maps to every other space', async ({ page }) => {
  const errors = trackErrors(page);
  await page.goto('demo.html?d=selftest');
  await ready(page, 6);
  const ids = await page.evaluate(() => window.tinmap.spaces.map((s) => s.id));
  // Interior grid points (exact at control points; tolerance from pixel rounding).
  const names = ['G22', 'G34', 'G43'];
  let checked = 0;
  for (const from of ids) {
    for (const name of names) {
      const px = await page.evaluate(
        ([from, name]) => {
          const tm = window.tinmap;
          const p = [...tm.points.values()].find((v) => v.name === name);
          const s = tm.getSpace(from);
          s.map.getView().fit(s.map.getView().calculateExtent(s.map.getSize())); // no animation in progress
          const pixel = s.map.getPixelFromCoordinate(s.fromData(p.coords.get(from)));
          const r = s.map.getViewport().getBoundingClientRect();
          return [r.left + pixel[0], r.top + pixel[1]];
        },
        [from, name],
      );
      await page.mouse.move(px[0], px[1]);
      const res = await page.evaluate(
        ([from, name]) => {
          const tm = window.tinmap;
          const pos = tm.positions.get('pointer');
          const p = [...tm.points.values()].find((v) => v.name === name);
          return {
            source: pos?.spaceId,
            out: tm.spaces.map((s) => {
              const c = tm.transform(pos.spaceId, s.id, pos.coordinate);
              // Tolerance: one screen pixel in the source, carried to the target.
              const sc = tm.localScale(pos.spaceId, s.id, pos.coordinate);
              const srcRes = tm.getSpace(pos.spaceId).map.getView().getResolution();
              return { id: s.id, got: s.toData(c), want: p.coords.get(s.id), tol: (sc ? sc.major : 1) * srcRes * 1.5 };
            }),
          };
        },
        [from, name],
      );
      expect(res.source).toBe(from);
      for (const o of res.out) {
        // toData for maps is lon/lat: convert the internal tolerance roughly.
        const tol = o.id === 'osm' ? o.tol / 75000 : o.id === 'geo' ? o.tol : o.tol;
        near(o.got, o.want, Math.max(tol, 1e-9));
        checked++;
      }
    }
  }
  expect(checked).toBe(6 * 3 * 6);
  expect(errors).toEqual([]);
});
