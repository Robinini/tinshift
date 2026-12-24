import { test } from 'node:test';
import assert from 'node:assert/strict';
import proj4 from 'proj4';
import { register, addTin } from '../src/proj4.js';
import { TinShift } from '../src/index.js';
import { buildTin } from '../src/build.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} != ${b}`);

// A fake "schematic" of central London: Web Mercator metres to pixels with
// a non-linear squash.
const stations = [
  ['Paddington', -0.1756, 51.5154], ['Kings Cross', -0.1240, 51.5308], ['Liverpool St', -0.0823, 51.5178],
  ['Victoria', -0.1448, 51.4965], ['Waterloo', -0.1134, 51.5031], ['London Bridge', -0.0865, 51.5052],
  ['Oxford Circus', -0.1419, 51.5152], ['Bank', -0.0886, 51.5133], ['Earls Court', -0.1947, 51.4914],
  ['Aldgate', -0.0756, 51.5143], ['Euston', -0.1337, 51.5282], ['Embankment', -0.1223, 51.5074],
];
const merc = proj4('EPSG:4326', 'EPSG:3857');
const points = stations.map(([id, lon, lat]) => {
  const [x, y] = merc.forward([lon, lat]);
  // pixel space: y down, stretched centre
  return { id, source: [x, y], target: [Math.cbrt(x + 14000) * 40, -Math.cbrt(y - 6710000) * 40] };
});
const tinJson = buildTin(points, { fallbackStrategy: 'nearest_side', inputCRS: 'EPSG:3857' });

register(proj4);
const tin = addTin('tube', tinJson);
proj4.defs('TUBE', '+proj=tinshift +tin=tube +base=EPSG:3857');
proj4.defs('TUBE_IMPLICIT', '+proj=tinshift +tin=tube'); // base from input_crs

test('proj4 EPSG:4326 -> tinshift CRS equals manual pipeline', () => {
  // Points pulled 30% towards the centre are inside the TIN. (Outside, the
  // fallback extrapolates independently per direction, as in PROJ, so
  // round trips there are not exact.)
  const c = [-0.125, 51.51];
  for (const [, lon0, lat0] of stations) {
    const lon = lon0 * 0.7 + c[0] * 0.3;
    const lat = lat0 * 0.7 + c[1] * 0.3;
    for (const code of ['TUBE', 'TUBE_IMPLICIT']) {
      const got = proj4('EPSG:4326', code, [lon, lat]);
      const exp = tin.forward(merc.forward([lon, lat]));
      close(got[0], exp[0], 1e-6, code);
      close(got[1], exp[1], 1e-6, code);
      const back = proj4(code, 'EPSG:4326', got);
      close(back[0], lon, 1e-9, 'inverse lon');
      close(back[1], lat, 1e-9, 'inverse lat');
    }
  }
});

test('proj4 between tinshift CRS and another projected CRS', () => {
  // EPSG:3857 <-> TUBE must equal the bare TIN.
  const p = merc.forward([-0.12, 51.51]);
  const got = proj4('EPSG:3857', 'TUBE', p);
  const exp = tin.forward(p);
  close(got[0], exp[0], 1e-6, 'x');
  close(got[1], exp[1], 1e-6, 'y');
});

test('base CRS in degrees', () => {
  addTin(
    'deg',
    buildTin(
      stations.map(([id, lon, lat]) => ({ id, source: [lon, lat], target: [lon * 1000, lat * 2000] })),
      { fallbackStrategy: 'nearest_side' },
    ),
  );
  proj4.defs('DEG', '+proj=tinshift +tin=deg +base=EPSG:4326');
  const got = proj4('EPSG:4326', 'DEG', [-0.12, 51.51]);
  close(got[0], -120, 1e-6, 'x');
  close(got[1], 103020, 1e-6, 'y');
  const back = proj4('DEG', 'EPSG:3857', got);
  const exp = merc.forward([-0.12, 51.51]);
  close(back[0], exp[0], 1e-6, 'x');
});

test('unknown tin key throws a helpful error', () => {
  assert.throws(() => proj4('EPSG:4326', '+proj=tinshift +tin=nope', [0, 0]), /addTin\('nope'/);
});

test('works through OpenLayers ol/proj/proj4 register()', async () => {
  const { register: olRegister } = await import('ol/proj/proj4.js');
  const olProj = await import('ol/proj.js');
  olRegister(proj4);
  const c = olProj.transform([-0.12, 51.51], 'EPSG:4326', 'TUBE');
  const exp = tin.forward(merc.forward([-0.12, 51.51]));
  close(c[0], exp[0], 1e-6, 'ol x');
  close(c[1], exp[1], 1e-6, 'ol y');
  // OL's default view projection.
  const d = olProj.transform(merc.forward([-0.12, 51.51]), 'EPSG:3857', 'TUBE');
  close(d[0], exp[0], 1e-6, 'ol 3857 x');
  assert.ok(TinShift);
});
