import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Tinmap, Space, watchGeolocation, transformGeometry, densify } from '../src/index.js';

/** Space that records draw() calls; optional metric scale and y-flip data. */
class FakeSpace extends Space {
  constructor(id, { metric = null, flipY = null } = {}) {
    super({ id });
    this.metric = metric;
    this.flipY = flipY;
    this.drawn = new Map();
  }
  fromData(c) {
    return this.flipY ? [c[0], this.flipY - c[1]] : c.slice();
  }
  toData(c) {
    return this.fromData(c);
  }
  metersPerUnit() {
    return this.metric;
  }
  get geographic() {
    return this.metric !== null;
  }
  fromLonLat(ll) {
    return this.geographic ? [ll[0] * 1000, ll[1] * 1000] : null;
  }
  draw(key, d, style) {
    if (d) this.drawn.set(key, { d, style });
    else this.drawn.delete(key);
  }
}

const close = (a, b, tol = 1e-9) => {
  assert.ok(a && b, `${a} vs ${b}`);
  assert.ok(Math.abs(a[0] - b[0]) <= tol && Math.abs(a[1] - b[1]) <= tol, `[${a}] != [${b}]`);
};

// Three spaces related by known affine maps (so any TIN reproduces them exactly):
//   map:   metric, x/y
//   tube:  2x scale, shifted, y flipped (image data coords)
//   photo: rotated 90 degrees, only some points visible
const fTube = ([x, y]) => [2 * x + 10, 500 - (3 * y + 20)];
const fPhoto = ([x, y]) => [-y + 300, x + 5];
const grid = [];
for (let i = 0; i <= 10; ++i) for (let j = 0; j <= 10; ++j) grid.push([i * 10, j * 10]);
const controlPoints = {};
grid.forEach((p, k) => {
  controlPoints['p' + k] = { name: `P${k}`, map: p, tube: fTube(p) };
  if (k % 3 !== 0) controlPoints['p' + k].photo = fPhoto(p);
});

function setup(options = {}) {
  const map = new FakeSpace('map', { metric: 1 });
  const tube = new FakeSpace('tube', { flipY: 500 });
  const photo = new FakeSpace('photo');
  const tm = new Tinmap({ spaces: [map, tube, photo], controlPoints, ...options });
  return { tm, map, tube, photo };
}

test('all ordered pairs transform consistently (any to any)', () => {
  const { tm } = setup();
  const ids = ['map', 'tube', 'photo'];
  const internal = {
    map: (p) => p,
    tube: (p) => {
      const d = fTube(p);
      return [d[0], 500 - d[1]];
    },
    photo: fPhoto,
  };
  for (let k = 0; k < 200; ++k) {
    const p = [5 + Math.random() * 90, 5 + Math.random() * 90];
    for (const a of ids) {
      for (const b of ids) {
        close(tm.transform(a, b, internal[a](p)), internal[b](p), 1e-7);
      }
    }
  }
});

test('one pointer drives markers in all other spaces', () => {
  const { tm, map, tube, photo } = setup();
  const events = [];
  tm.addEventListener('position', (e) => events.push(e.detail));
  tube.emitPointer([2 * 50 + 10, 3 * 40 + 20]); // internal tube coords for map [50, 40]
  close(map.drawn.get('pointer').d.coordinates, [50, 40], 1e-9);
  close(photo.drawn.get('pointer').d.coordinates, fPhoto([50, 40]), 1e-9);
  assert.equal(tube.drawn.has('pointer'), false, 'no marker under the cursor itself');
  assert.equal(events.at(-1).source, 'tube');
  // Local scale from tube to map: x shrinks by 2, y by 3.
  const s = events.at(-1).scales.map;
  assert.ok(Math.abs(s.scaleX - 0.5) < 1e-9 && Math.abs(s.scaleY - 1 / 3) < 1e-9);
  tube.emitPointer(null);
  assert.equal(map.drawn.has('pointer'), false);
});

test('links only use control points the two spaces share', () => {
  const { tm } = setup();
  assert.equal(tm.getLink('map', 'tube').ids.length, 121);
  assert.equal(tm.getLink('photo', 'map').ids.length, 80);
  assert.equal(tm.getLink('tube', 'tube'), null);
});

test('strict mode does not extrapolate', () => {
  const { tm } = setup();
  assert.ok(tm.transform('map', 'tube', [150, 50]), 'fallback extrapolates');
  assert.equal(tm.transform('map', 'tube', [150, 50], true), null);
});

test('circle: exact and affine modes give the transformed circle', () => {
  for (const mode of ['exact', 'affine']) {
    const { tube, map } = setup({ circle: { radius: 5, mode, segments: 8 } });
    map.emitPointer([50, 50]);
    const ring = tube.drawn.get('pointer:circle').d.coordinates[0];
    assert.equal(ring.length, 9);
    // Tube is 2x in x, 3x in y: first ring point (angle 0) is 10 units right.
    const c = tube.drawn.get('pointer').d.coordinates;
    close([ring[0][0] - c[0], ring[0][1] - c[1]], [10, 0], 1e-7);
    close([ring[2][0] - c[0], ring[2][1] - c[1]], [0, 15], 1e-7);
    assert.ok(map.drawn.get('pointer:circle'), 'circle also in the source space');
  }
});

test('circle uses a metric space even when the pointer is in an image', () => {
  const { tube, photo } = setup({ circle: { radius: 5 } });
  tube.emitPointer([110, 140]);
  assert.ok(photo.drawn.get('pointer:circle'));
  assert.ok(tube.drawn.get('pointer:circle'));
});

test('editing control points rebuilds links', () => {
  const { tm } = setup();
  const before = tm.transform('map', 'photo', [50, 50]);
  tm.setControlPoint('p60', 'photo', [0, 0]); // p60 = [50, 50]
  const after = tm.transform('map', 'photo', [50, 50]);
  close(after, [0, 0]);
  assert.notDeepEqual(before, after);
  assert.ok(tm.getLink('map', 'photo').flipped.length > 0, 'dragging a point far makes folds');
  tm.removeControlPoint('p60');
  assert.equal(tm.getControlPoints().p60, undefined);
});

test('getControlPoints round trips the file format', () => {
  const { tm } = setup();
  assert.deepEqual(tm.getControlPoints(), controlPoints);
});

test('overlays: densified, transformed, strict by default', () => {
  const { tm, tube, photo } = setup();
  tm.addOverlay('roads', {
    from: 'map',
    geojson: {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { name: 'A road' }, geometry: { type: 'LineString', coordinates: [[0, 0], [100, 100]] } },
        { type: 'Feature', properties: { name: 'Far away' }, geometry: { type: 'Point', coordinates: [500, 500] } },
      ],
    },
    to: ['tube'],
  });
  const fc = tube.drawn.get('overlay:roads').d;
  assert.equal(fc.features.length, 1, 'point outside TIN dropped');
  assert.ok(fc.features[0].geometry.coordinates.length > 100, 'densified');
  assert.equal(photo.drawn.has('overlay:roads'), false, 'not requested for photo');
  tm.removeOverlay('roads');
  assert.equal(tube.drawn.has('overlay:roads'), false);
});

test('mesh display marks flipped triangles', () => {
  const { tm, map } = setup();
  tm.setControlPoint('p60', 'tube', [0, 0]);
  tm.showMesh('map', 'tube');
  assert.equal(map.drawn.get('mesh:map:tube').d.type, 'MultiLineString');
  assert.ok(map.drawn.get('mesh:map:tube:flipped'));
  tm.hideMeshes();
  assert.equal(map.drawn.has('mesh:map:tube'), false);
});

test('geolocation: shown only inside the TIN, with accuracy circle', () => {
  const { tm, tube } = setup();
  let watcher;
  const geo = {
    watchPosition(ok) {
      watcher = ok;
      return 1;
    },
    clearWatch() {},
  };
  const seen = [];
  const h = watchGeolocation(tm, { geolocation: geo, onPosition: (p, inside) => seen.push(inside) });
  watcher({ coords: { longitude: 0.05, latitude: 0.05, accuracy: 3 } }); // map [50, 50]
  assert.ok(tube.drawn.get('geolocation'));
  assert.ok(tube.drawn.get('geolocation:circle'));
  watcher({ coords: { longitude: 5, latitude: 5, accuracy: 3 } }); // far outside
  assert.equal(tube.drawn.has('geolocation'), false);
  assert.deepEqual(seen, [true, false]);
  h.stop();
});

test('positions are shared between windows via BroadcastChannel', async () => {
  const a = setup({ channel: 'tinmap-test' });
  const b = setup({ channel: 'tinmap-test' });
  a.tube.emitPointer([110, 140]);
  await new Promise((r) => setTimeout(r, 50));
  close(b.map.drawn.get('remote').d.coordinates, [50, 40], 1e-9);
  a.tm.dispose();
  b.tm.dispose();
});

test('geometry helpers', () => {
  assert.equal(densify([[0, 0], [10, 0]], 1).length, 11);
  const g = transformGeometry({ type: 'LineString', coordinates: [[0, 0], [1, 0], [2, 0], [3, 0]] }, (c) => (c[0] === 1 ? null : c));
  assert.equal(g.type, 'LineString', 'single remaining part');
  const g2 = transformGeometry({ type: 'LineString', coordinates: [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0]] }, (c) => (c[0] === 2 ? null : c));
  assert.equal(g2.type, 'MultiLineString');
  assert.equal(transformGeometry({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }, (c) => (c[0] ? null : c)), null);
});

test('folded mappings get a TIN per direction (bidirectional auto)', () => {
  // A "schematic" that swaps two neighbouring points: the shared TIN folds.
  const cp = {};
  grid.forEach((p, k) => (cp['p' + k] = { map: p, tube: [p[0], p[1]] }));
  cp.p60.tube = [58, 50];
  cp.p71.tube = [52, 50]; // p71 = [60, 50] moved left of p60
  for (const [mode, separate] of [['auto', true], ['shared', false], ['separate', true]]) {
    const map = new FakeSpace('map', { metric: 1 });
    const tube = new FakeSpace('tube');
    const tm = new Tinmap({ spaces: [map, tube], controlPoints: cp, bidirectional: mode });
    const link = tm.getLink('map', 'tube');
    assert.ok(link.flipped.length > 0);
    assert.equal(!!link.tinB, separate, mode);
    if (separate) assert.equal(link.flippedB.length, link.flipped.length, 'same folds seen from the other side');
    // Exact at control points in both directions with separate TINs. With a
    // shared folded TIN the reverse direction is ambiguous (PROJ behaviour).
    close(tm.transform('map', 'tube', [60, 50]), [52, 50]);
    if (separate) close(tm.transform('tube', 'map', [52, 50]), [60, 50]);
  }
  // Unfolded mappings keep one TIN.
  assert.equal(setup().tm.getLink('map', 'tube').tinB, null);
});

test('averageScale', () => {
  const { tm } = setup();
  assert.ok(Math.abs(tm.averageScale('map', 'tube') - Math.sqrt(6)) < 1e-9);
  assert.ok(Math.abs(tm.averageScale('tube', 'map') - 1 / Math.sqrt(6)) < 1e-9);
});
