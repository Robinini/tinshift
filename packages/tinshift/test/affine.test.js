import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TinShift, applyAffine, localScale, ellipseRing, triangleAffine } from '../src/index.js';
import { buildTin } from '../src/build.js';

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test('affine reproduces the transformation inside each triangle', () => {
  const pts = [];
  for (let i = 0; i < 6; ++i) for (let j = 0; j < 6; ++j) pts.push({ source: [i, j], target: [i * 2 + Math.sin(j), j * 0.5 + Math.cos(i)] });
  const t = TinShift.fromJSON(buildTin(pts));
  for (let k = 0; k < 500; ++k) {
    const p = [Math.random() * 5, Math.random() * 5];
    const m = t.affine(p[0], p[1]);
    const a = applyAffine(m, p);
    const f = t.forward(p);
    close(a[0], f[0]);
    close(a[1], f[1]);
    // Inverse affine maps back.
    const mi = t.affine(f[0], f[1], false);
    const b = applyAffine(mi, f);
    close(b[0], p[0], 1e-7);
    close(b[1], p[1], 1e-7);
  }
  assert.equal(t.affine(-10, -10), null);
});

test('localScale of known matrices', () => {
  // Scale x by 3, y by 0.5
  let s = localScale([3, 0, 0, 0, 0.5, 0]);
  close(s.major, 3);
  close(s.minor, 0.5);
  close(s.rotation, 0);
  close(s.areaScale, 1.5);
  close(s.scaleX, 3);
  close(s.scaleY, 0.5);
  // Same, rotated 30 degrees
  const r = Math.PI / 6;
  const c = Math.cos(r);
  const sn = Math.sin(r);
  // R * diag(3, 0.5)
  s = localScale([3 * c, -0.5 * sn, 0, 3 * sn, 0.5 * c, 0]);
  close(s.major, 3);
  close(s.minor, 0.5);
  close(s.rotation, r);
  assert.equal(s.flipped, false);
  assert.equal(localScale([1, 0, 0, 0, -1, 0]).flipped, true);
});

test('ellipseRing: circle under a pure scale gives axis-aligned ellipse', () => {
  const m = triangleAffine([0, 0], [1, 0], [0, 1], [10, 10], [12, 10], [10, 11]);
  const ring = ellipseRing(m, [0, 0], 1, 1, 4);
  assert.equal(ring.length, 5);
  assert.deepEqual(ring[0], ring[4]);
  close(ring[0][0], 12);
  close(ring[1][1], 11);
});
