# tinshift

JavaScript port of [PROJ](https://proj.org)'s triangulation based transformation,
[`+proj=tinshift`](https://proj.org/en/stable/operations/transformations/tinshift.html),
and its [TIN JSON file format](https://proj.org/en/stable/specifications/tin_json.html).

- **Same results as PROJ**: a line-by-line port of PROJ's parser, triangle search,
  quadtree and fallback strategies. It is checked against PROJ's own test suite
  and against the `cct` tool on hundreds of random TINs.
- **Core has no dependencies**: plain ES modules, typed in JSDoc. Runs in browsers and Node.
- **Fast**: quadtree index (like PROJ), last-triangle cache for coherent input such as
  pointer moves, best-first nearest-triangle search for the fallbacks, and batch transforms
  of flat coordinate arrays.
- **Works in proj4js**: a `+proj=tinshift` projection, so it also works in OpenLayers,
  Leaflet (Proj4Leaflet) and anything else built on proj4js.
- **Extras**: build a TIN from control points, detect folded triangles, and get the
  local affine/scale (for example to draw a "5 minutes walk" circle as an ellipse on a schematic).

## Install

```
npm i tinshift
```

## Use

```js
import { TinShift } from 'tinshift';

const t = TinShift.fromJSON(tinJsonTextOrObject);

t.forward([2, 49]);          // [2.1, 49.1]
t.inverse([2.1, 49.1]);      // [2, 49]
t.forward([2, 49, 10]);      // z is shifted too if the file has a vertical component
t.forward([0, 0]);           // null: outside the TIN and no fallback_strategy

// Flat arrays, same signature as an OpenLayers TransformFunction.
// Failed points become Infinity, like PROJ.
t.transformFlat(flatXY, flatXY, 2);         // in place, forward
t.transformFlat(flatXYZ, undefined, 3, true); // new array, inverse
```

Options: `TinShift.fromJSON(json, {cache: true, fallbackSearch: 'index'})`. See
[Behaviour](#behaviour-compared-with-proj) below.

### Build a TIN from control points

```js
import { buildTin, findFlippedTriangles } from 'tinshift/build';

const tin = buildTin(
  [
    { id: 'bank',   source: [-9862.5, 6711542.1], target: [612, 388] },
    { id: 'angel',  source: [-11695.1, 6714383.2], target: [598, 301] },
    // ...
  ],
  { fallbackStrategy: 'nearest_side', inputCRS: 'EPSG:3857' },
);
findFlippedTriangles(tin); // [] if the mapping can be inverted everywhere
```

`buildTin` makes a Delaunay triangulation (using [delaunator](https://github.com/mapbox/delaunator))
and returns standard TIN JSON, which PROJ can read too.

### Local scale and ellipses

```js
import { localScale, ellipseRing } from 'tinshift/affine';

const m = t.affine(x, y);        // [a, b, c, d, e, f]: X = a*x + b*y + c, Y = d*x + e*y + f
localScale(m);                   // {major, minor, rotation, areaScale, flipped, scaleX, scaleY}
ellipseRing(m, [x, y], 400);     // ring of the 400 m circle around (x, y), in target coordinates
```

Inside a triangle the transformation is exactly this affine map. The scale is constant
within a triangle and changes from one triangle to the next.

### proj4js, OpenLayers, Leaflet

```js
import proj4 from 'proj4';
import { register, addTin } from 'tinshift/proj4';

register(proj4);
addTin('tube', tinJson);
proj4.defs('TUBE', '+proj=tinshift +tin=tube +base=EPSG:3857');

proj4('EPSG:4326', 'TUBE', [-0.1246, 51.5085]);

// OpenLayers
import { register as olRegister } from 'ol/proj/proj4';
olRegister(proj4);  // 'TUBE' can now be used as an ol/proj projection
```

`+base` is the TIN's input CRS (defaults to the file's `input_crs`). The datum is taken
from it.

### CLI

Works like `cct +proj=tinshift +file=...`:

```
echo "2 49" | npx tinshift [-I] [-d decimals] file.json
```

## Behaviour compared with PROJ

- Results match PROJ, including errors, fallback strategies (`none`, `nearest_side`,
  `nearest_centroid`), vertical shifts (`offset_z` or `source_z`/`target_z`) and
  validation messages.
- **Cache** (`cache: true`): the triangle that held the previous point is tested first.
  On a properly triangulated TIN this changes nothing. If the TIN has *overlapping*
  (folded) triangles, the transformation is ambiguous there, and PROJ uses whichever
  triangle its quadtree finds first. Use `{cache: false}` to reproduce that exactly.
- **Fallback search** (`fallbackSearch: 'index'`): finds the same triangle as PROJ's
  linear scan (including tie-breaking by lowest index) but much faster.
  `'scan'` uses PROJ's loop.
- Outside the TIN, fallbacks extrapolate each direction independently (as in PROJ),
  so `inverse(forward(p))` returns exactly `p` only inside the TIN.
- JSON can't tell `1` from `1.0`, so a triangle index written as `1.0` is accepted
  (PROJ rejects it).
- The TIN GeoPackage format (PROJ ≥ 9.9) isn't supported yet.

## Performance

Node 20, on one core. "new" is this package and "legacy" is tinshift 0.1 (OpenLayers VectorSource based).

| TIN | build index | random points | pointer path | outside (fallback) |
|---|---|---|---|---|
| 1k vertices | 13 ms (legacy 106) | 0.7 M/s (legacy 0.1) | 7.4 M/s (legacy 0.5) | 351 k/s (legacy 3.5 k/s) |
| 10k vertices | 60 ms (legacy 571) | 0.6 M/s (legacy <0.05) | 3.2 M/s (legacy 0.4) | 345 k/s (legacy 0.1 k/s) |
| 100k vertices | 550 ms | 0.3 M/s | 1.5 M/s | 178 k/s |

## Tests

```
npm test
```

- `test/proj-gie.test.js`, `test/proj-unit.test.js`: ports of PROJ's `tinshift.gie` and `test_tinshift.cpp`.
- `test/oracle-cct.test.js`: random TINs compared with PROJ's `cct` (skipped if `cct` is not
  installed). Use `TINSHIFT_SEED` and `TINSHIFT_ORACLE_ROUNDS` for longer runs.
- `test/core.test.js`, `test/affine.test.js`, `test/proj4.test.js`: index, cache, batch API,
  helpers, proj4js and OpenLayers integration.

## Licence

BSD-2-Clause (see `LICENSE`). Parts are ported from PROJ, and `test/data` comes from PROJ.
Both are © Even Rouault and PROJ contributors under the MIT licence (see `LICENSE-PROJ`).
