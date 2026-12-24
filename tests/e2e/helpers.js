import { expect } from '@playwright/test';

/** Collect page errors (console errors except missing demo images). */
export function trackErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/404|decoded/.test(m.text())) errors.push(m.text());
  });
  return errors;
}

/** Wait until window.tinmap has n spaces and maps have rendered. */
export async function ready(page, n = 2) {
  await page.waitForFunction((n) => window.tinmap?.spaces.length === n, n);
  await page.waitForTimeout(1500);
}

/** Client pixel of a control point in an OpenLayers space. */
export async function olPixel(page, spaceId, pointName) {
  return page.evaluate(
    ([spaceId, pointName]) => {
      const tm = window.tinmap;
      const [id, p] = [...tm.points.entries()].find(([, v]) => v.name === pointName);
      const s = tm.getSpace(spaceId);
      const px = s.map.getPixelFromCoordinate(s.fromData(p.coords.get(spaceId)));
      const r = s.map.getViewport().getBoundingClientRect();
      return { id, x: r.left + px[0], y: r.top + px[1] };
    },
    [spaceId, pointName],
  );
}

/** Where the current pointer maps to in another space (data coordinates). */
export async function pointerIn(page, spaceId, origin = 'pointer') {
  return page.evaluate(
    ([spaceId, origin]) => {
      const tm = window.tinmap;
      const p = tm.positions.get(origin);
      if (!p) return null;
      const c = tm.transform(p.spaceId, spaceId, p.coordinate);
      return c && tm.getSpace(spaceId).toData(c);
    },
    [spaceId, origin],
  );
}

/** Data coordinate of a named control point. */
export async function pointData(page, spaceId, pointName) {
  return page.evaluate(
    ([spaceId, pointName]) => [...window.tinmap.points.values()].find((v) => v.name === pointName).coords.get(spaceId),
    [spaceId, pointName],
  );
}

export function near(a, b, tol) {
  expect(a, `${a} vs ${b}`).toBeTruthy();
  expect(Math.abs(a[0] - b[0]), `x: ${a} vs ${b}`).toBeLessThanOrEqual(tol);
  expect(Math.abs(a[1] - b[1]), `y: ${a} vs ${b}`).toBeLessThanOrEqual(tol);
}
