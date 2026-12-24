// Tests for the JS specific parts: quadtree, cache, batch API, build helpers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TinShift, QuadTree } from '../src/index.js';
import { buildTin, findFlippedTriangles } from '../src/build.js';

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function grid(n, warp = 0.1) {
  const pts = [];
  for (let i = 0; i < n; ++i) {
    for (let j = 0; j < n; ++j) {
      pts.push({ id: `${i},${j}`, source: [i, j], target: [i + warp * Math.sin(j), j + warp * Math.cos(i)] });
    }
  }
  return pts;
}

test('quadtree search equals brute force', () => {
  const rand = rng(1);
  const rects = [];
  for (let i = 0; i < 2000; ++i) {
    const x = rand() * 100;
    const y = rand() * 100;
    rects.push({ minx: x, miny: y, maxx: x + rand() * (i % 10 === 0 ? 50 : 3), maxy: y + rand() * 3 });
  }
  const q = new QuadTree({ minx: 0, miny: 0, maxx: 150, maxy: 103 });
  rects.forEach((r, i) => q.insert(i, r));
  for (let k = 0; k < 2000; ++k) {
    const x = rand() * 110 - 5;
    const y = rand() * 110 - 5;
    const got = q.search(x, y).sort((a, b) => a - b);
    const exp = rects.flatMap((r, i) => (r.minx <= x && r.maxx >= x && r.miny <= y && r.maxy >= y ? [i] : []));
    assert.deepEqual(got, exp);
  }
});

test('cache does not change results', () => {
  const tin = buildTin(grid(30), { fallbackStrategy: 'nearest_side' });
  const a = TinShift.fromJSON(tin);
  const b = TinShift.fromJSON(tin, { cache: false });
  const rand = rng(2);
  // A wandering "pointer" path, which is what the cache is for.
  let x = 15;
  let y = 15;
  for (let i = 0; i < 20000; ++i) {
    x += (rand() - 0.5) * 0.5;
    y += (rand() - 0.5) * 0.5;
    const p = [x, y];
    const fa = a.forward(p);
    const fb = b.forward(p);
    assert.ok(Math.abs(fa[0] - fb[0]) < 1e-12 && Math.abs(fa[1] - fb[1]) < 1e-12, `forward ${p}`);
    const ia = a.inverse(p);
    const ib = b.inverse(p);
    assert.ok(Math.abs(ia[0] - ib[0]) < 1e-12 && Math.abs(ia[1] - ib[1]) < 1e-12, `inverse ${p}`);
  }
});

test('forward/inverse round trip inside the mesh', () => {
  const t = TinShift.fromJSON(buildTin(grid(20)));
  const rand = rng(3);
  for (let i = 0; i < 5000; ++i) {
    const p = [rand() * 19, rand() * 19];
    const r = t.inverse(t.forward(p));
    assert.ok(Math.abs(r[0] - p[0]) < 1e-9 && Math.abs(r[1] - p[1]) < 1e-9, `${p} -> ${r}`);
  }
});

test('exact at vertices', () => {
  const pts = grid(10);
  const t = TinShift.fromJSON(buildTin(pts));
  for (const p of pts) {
    const r = t.forward(p.source);
    assert.ok(Math.abs(r[0] - p.target[0]) < 1e-12 && Math.abs(r[1] - p.target[1]) < 1e-12);
  }
});

test('transformFlat matches point API, marks failures with Infinity', () => {
  const t = TinShift.fromJSON(buildTin(grid(5)));
  const input = [1.5, 1.5, 7, 2.2, 3.1, 8, -10, -10, 9];
  const out = t.transformFlat(input, undefined, 3);
  assert.deepEqual(out.slice(0, 3), t.forward([1.5, 1.5, 7]));
  assert.deepEqual(out.slice(3, 6), t.forward([2.2, 3.1, 8]));
  assert.deepEqual(out.slice(6), [Infinity, Infinity, Infinity]);
  // In place, 2D, inverse.
  const flat = Float64Array.from(out.slice(0, 6).filter((_, i) => i % 3 !== 2));
  t.transformFlat(flat, flat, 2, true);
  assert.ok(Math.abs(flat[0] - 1.5) < 1e-9 && Math.abs(flat[3] - 3.1) < 1e-9);
  assert.equal(input[0], 1.5, 'input untouched');
});

test('locate returns triangle and barycentric coordinates', () => {
  const t = TinShift.fromJSON(buildTin(grid(3)));
  const r = t.locate(0.25, 0.25);
  assert.equal(r.vertices.length, 3);
  assert.ok(Math.abs(r.lambda.reduce((a, b) => a + b) - 1) < 1e-12);
  assert.equal(t.locate(-5, -5), null);
});

test('buildTin output and options', () => {
  const tin = buildTin(grid(3), { fallbackStrategy: 'nearest_side', inputCRS: 'EPSG:4326', name: 'x' });
  assert.equal(tin.format_version, '1.1');
  assert.equal(tin.input_crs, 'EPSG:4326');
  assert.equal(tin.triangles.length, 8);
  assert.equal(buildTin(grid(2)).format_version, '1.0');
  assert.throws(() => buildTin([...grid(2), { id: 'dup', source: [0, 0], target: [5, 5] }]), /Duplicate source/);
  assert.deepEqual(buildTin(grid(1)).triangles, []);
});

test('findFlippedTriangles', () => {
  assert.deepEqual(findFlippedTriangles(buildTin(grid(5))), []);
  const pts = grid(3);
  pts[4].target = [5, 5]; // drag the middle point far outside
  assert.ok(findFlippedTriangles(buildTin(pts)).length > 0);
});

test('indexed fallback search picks the same triangle as PROJ linear scan', () => {
  const rand = rng(4);
  for (const strategy of ['nearest_side', 'nearest_centroid']) {
    for (let round = 0; round < 20; ++round) {
      // Integer grid (many exact ties) or random points, sometimes flipped.
      const pts = round % 2 ? grid(8 + round, round % 4 === 1 ? 3 : 0.2) : [];
      const used = new Set();
      while (pts.length < 300 && round % 2 === 0) {
        const x = Math.round(rand() * 100);
        const y = Math.round(rand() * 100);
        if (used.has(x + ',' + y)) continue;
        used.add(x + ',' + y);
        pts.push({ source: [x, y], target: [x + (round % 4 === 0 ? (rand() - 0.5) * 30 : 0), y] });
      }
      const tin = buildTin(pts, { fallbackStrategy: strategy });
      const a = TinShift.fromJSON(tin, { cache: false });
      const b = TinShift.fromJSON(tin, { cache: false, fallbackSearch: 'scan' });
      for (let k = 0; k < 500; ++k) {
        // Outside points, many on integer/half-integer positions (ties).
        const s = k % 2 ? 1 : 0.5;
        const p = [Math.round((rand() * 300 - 100) / s) * s, Math.round((rand() * 300 - 100) / s) * s];
        for (const fwd of [true, false]) {
          const la = a.locate(p[0], p[1], fwd);
          const lb = b.locate(p[0], p[1], fwd);
          assert.equal(la?.triangle, lb?.triangle, `${strategy} round ${round} ${fwd ? 'fwd' : 'inv'} ${p}`);
        }
      }
    }
  }
});
