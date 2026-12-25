// Compares tinshift with PROJ's own implementation (the `cct` tool) on
// randomly generated TINs and query points. Skipped if cct is not installed.
//
// Seed is fixed for reproducibility. Set TINSHIFT_SEED to try others,
// TINSHIFT_ORACLE_ROUNDS for more rounds, TINSHIFT_DEBUG=<file.json> to dump
// the TIN and point of a mismatch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TinShift } from '../src/index.js';
import { buildTin, findFlippedTriangles } from '../src/build.js';

const hasCct = spawnSync('cct', ['--version']).status !== null;
const ROUNDS = Number(process.env.TINSHIFT_ORACLE_ROUNDS ?? 6);
const SEED = Number(process.env.TINSHIFT_SEED ?? 12345);

/** Small seeded PRNG (mulberry32). */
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

/** Run cct on points, return array of [x,y,z] or null per point. */
function cct(tin, points, inverse) {
  const dir = mkdtempSync(join(tmpdir(), 'tinshift-'));
  try {
    const file = join(dir, 'tin.json');
    writeFileSync(file, JSON.stringify(tin));
    const input = points.map((p) => `${p[0]} ${p[1]} ${p[2] ?? 0} 0`).join('\n') + '\n';
    const args = ['-d', '12', ...(inverse ? ['-I'] : []), '+proj=tinshift', `+file=${file}`];
    const r = spawnSync('cct', args, { input, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    const out = [];
    for (const line of r.stdout.split('\n')) {
      if (line.startsWith(' ((') || line.trim() === '') continue;
      if (line.startsWith('#')) out.push(null);
      else out.push(line.trim().split(/\s+/).slice(0, 3).map(Number));
    }
    assert.equal(out.length, points.length);
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Random TIN over [0, 1000]^2 with a smooth-ish random distortion. */
function randomTin(rand, n, { fallback = 'none', vertical = false, distortion = 30 } = {}) {
  const ax = rand() * 0.004;
  const ay = rand() * 0.004;
  const points = [];
  const used = new Set();
  while (points.length < n) {
    // Integer vertices: cct's number parser is not correctly rounded, so
    // queries exactly on vertices/edges must use values it parses exactly.
    const x = Math.round(rand() * 1000);
    const y = Math.round(rand() * 1000);
    if (used.has(x + ',' + y)) continue;
    used.add(x + ',' + y);
    points.push({
      source: [x, y],
      target: [
        Math.round(x + distortion * Math.sin(x * ax) + (rand() - 0.5) * distortion * 0.1),
        Math.round(y + distortion * Math.cos(y * ay) + (rand() - 0.5) * distortion * 0.1),
      ],
    });
  }
  const tin = buildTin(points, { fallbackStrategy: fallback });
  if (vertical) {
    tin.transformed_components = ['horizontal', 'vertical'];
    tin.vertices_columns.push('offset_z');
    tin.vertices.forEach((v) => v.push(Math.round((rand() - 0.5) * 2e6) / 1e6));
  }
  return tin;
}

/** Query points: random (inside and outside the hull), vertices, edge midpoints. */
function queryPoints(rand, tin, n) {
  const pts = [];
  for (let i = 0; i < n; ++i) {
    // Multiples of 1/64: exact in binary and short in decimal, so cct (whose
    // parser is not correctly rounded for 17-digit input) reads exactly the
    // same double. Otherwise ties in the fallback search can resolve
    // differently.
    const q = (v) => Math.round(v * 64) / 64;
    pts.push([q(rand() * 1400 - 200), q(rand() * 1400 - 200), q(rand() * 100)]);
  }
  for (const v of tin.vertices.slice(0, 50)) pts.push([v[0], v[1], 5]);
  for (const t of tin.triangles.slice(0, 50)) {
    const a = tin.vertices[t[0]];
    const b = tin.vertices[t[1]];
    pts.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 5]);
  }
  return pts;
}

/** Same as queryPoints but for the target plane (inverse direction). */
function targetQueryPoints(rand, tin, n) {
  return queryPoints(rand, { ...tin, vertices: tin.vertices.map((v) => [v[2], v[3]]) }, n);
}

const strict = new WeakMap();
/** The same TIN without fallback (null outside the triangles). */
function strictOf(tin) {
  if (!strict.has(tin)) strict.set(tin, TinShift.fromJSON({ ...tin, fallback_strategy: 'none' }, { cache: false }));
  return strict.get(tin);
}

/** Does `src` map forward to `p` (i.e. is it a valid inverse of p)? */
function isPreimage(t, src, p) {
  const f = t.forward(src);
  return f !== null && Math.hypot(f[0] - p[0], f[1] - p[1]) < 1e-6;
}

/**
 * @param {boolean} [ambiguousOk=false] With folded triangles some answers
 *     are not unique, and which one PROJ returns depends on its search
 *     order and on floating-point rounding (it differs between machines):
 *     - inside overlapping triangles there are several valid inverses
 *       (accepted if both PROJ's and ours map back onto p);
 *     - outside all triangles (fallback), several sides can be equally
 *       near (accepted if p is outside the triangles).
 *     Points inside non-overlapping triangles must match exactly.
 */
function compare(t, tin, points, inverse, label, ambiguousOk = false) {
  const expected = cct(tin, points, inverse);
  let failures = 0;
  let maxErr = 0;
  let ambiguous = 0;
  let worst = null;
  points.forEach((p, i) => {
    const got = inverse ? t.inverse(p) : t.forward(p);
    const exp = expected[i];
    if (
      ambiguousOk && got && exp && Math.hypot(got[0] - exp[0], got[1] - exp[1]) > 1e-8 &&
      ((isPreimage(t, got, p) && isPreimage(t, exp, p)) || strictOf(tin).inverse(p) === null)
    ) {
      ambiguous++;
      return;
    }
    if (exp === null || got === null) {
      if (exp !== got) {
        failures++;
        if (failures < 5) console.error(label, 'mismatch at', p, 'proj', exp, 'js', got);
      }
      return;
    }
    for (let k = 0; k < 3; ++k) {
      // cct prints 12 decimals.
      const err = Math.abs(got[k] - exp[k]);
      if (err > 1e-8 && process.env.TINSHIFT_DEBUG) writeFileSync(process.env.TINSHIFT_DEBUG, JSON.stringify({tin, p})), console.error(label, "err", err, "at", p, "proj", exp, "js", got);
      if (err > maxErr) worst = { p, proj: exp, js: got, projMapsBack: isPreimage(t, exp, p), jsMapsBack: isPreimage(t, got, p) };
      maxErr = Math.max(maxErr, err);
    }
  });
  assert.equal(failures, 0, `${label}: ${failures} null/non-null mismatches`);
  assert.ok(ambiguous <= points.length * 0.05, `${label}: ${ambiguous} ambiguous points (more than 5 %)`);
  assert.ok(maxErr < 1e-8, `${label}: max error ${maxErr} ${JSON.stringify(worst)}`);
  return maxErr;
}

for (const fallback of ['none', 'nearest_side', 'nearest_centroid']) {
  test(`matches PROJ cct: fallback ${fallback}`, { skip: !hasCct && 'cct not installed' }, () => {
    const rand = rng(SEED + fallback.length);
    for (let round = 0; round < ROUNDS; ++round) {
      const n = 3 + Math.floor(rand() * (round < 2 ? 10 : 400));
      const tin = randomTin(rand, n, { fallback, vertical: round % 2 === 1 });
      // Flipped triangles make the inverse depend on search order; PROJ's
      // order is reproduced exactly only without the last-triangle cache.
      const flipped = findFlippedTriangles(tin).length > 0;
      const t = TinShift.fromJSON(tin, { cache: !flipped });
      const label = `${fallback} round ${round} (${n} vertices${flipped ? ', flipped' : ''})`;
      compare(t, tin, queryPoints(rand, tin, 400), false, label + ' forward');
      compare(t, tin, targetQueryPoints(rand, tin, 400), true, label + ' inverse');
    }
  });
}

test('matches PROJ cct: heavily distorted (flipped triangles), no cache', { skip: !hasCct && 'cct not installed' }, () => {
  const rand = rng(SEED + 99);
  for (let round = 0; round < ROUNDS; ++round) {
    const tin = randomTin(rand, 200, { distortion: 400, fallback: round % 2 ? 'nearest_side' : 'none' });
    assert.ok(findFlippedTriangles(tin).length > 0, 'expected flipped triangles');
    const t = TinShift.fromJSON(tin, { cache: false });
    compare(t, tin, targetQueryPoints(rand, tin, 400), true, `flipped round ${round} inverse`, true);
  }
});
