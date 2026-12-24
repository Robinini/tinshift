// Port of PROJ test/gie/tinshift.gie
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TinShift, ParsingError } from '../src/index.js';

const load = (name) => TinShift.fromJSON(readFileSync(new URL(`./data/${name}`, import.meta.url), 'utf8'));

/** Assert coordinates equal within tolerance. */
function near(actual, expected, tol, msg) {
  assert.ok(actual, `${msg}: got null`);
  for (let i = 0; i < expected.length; ++i) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= tol, `${msg}: [${actual}] != [${expected}] (tol ${tol})`);
  }
}

/** gie "roundtrip 1": forward then inverse returns the input. */
function roundtrip(t, c, tol) {
  near(t.inverse(t.forward(c)), c, tol, `roundtrip ${c}`);
}

test('not a JSON file', () => {
  assert.throws(() => TinShift.fromJSON('[general]\nfoo=bar'), ParsingError);
});

test('file without explicit CRS', () => {
  const t = load('tinshift_crs_implicit.json');
  near(t.forward([2, 49]), [2.1, 49.1], 0.0005, 'forward');
  roundtrip(t, [2, 49], 0.0005);
  assert.equal(t.forward([0, 0]), null);
  assert.equal(t.inverse([0, 0]), null);
});

test('file with explicit CRS (KKJ to ETRS-TM35FIN)', () => {
  const t = load('tinshift_simplified_kkj_etrs.json');
  assert.equal(t.inputCRS, 'EPSG:2393');
  assert.equal(t.outputCRS, 'EPSG:3067');
  near(t.forward([3210000, 6700000]), [209948.3217, 6697187.0009], 0.0001, 'forward');
  roundtrip(t, [3210000, 6700000], 0.0001);
});

test('vertical only (N60 to N2000)', () => {
  const t = load('tinshift_simplified_n60_n2000.json');
  near(t.forward([3210000, 6700000, 10]), [3210000, 6700000, 10.2886], 0.0001, 'forward');
  roundtrip(t, [3210000, 6700000, 10], 0.0001);
});

test('fallback strategy nearest_side', () => {
  const t = load('tinshift_fallback_nearest_side.json');
  near(t.forward([2, 3]), [4, 6], 0.0005, 'forward');
  roundtrip(t, [2, 3], 0.0005);
});

test('fallback strategy nearest_centroid', () => {
  const t = load('tinshift_fallback_nearest_centroid.json');
  near(t.forward([3, 0]), [3, 0], 0.0005, 'forward');
  roundtrip(t, [3, 0], 0.0005);
});
