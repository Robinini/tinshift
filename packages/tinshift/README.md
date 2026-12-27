# tinshift

[![npm](https://img.shields.io/npm/v/tinshift)](https://www.npmjs.com/package/tinshift)

A JavaScript port of [PROJ](https://proj.org)'s triangulation based transformation,
[`+proj=tinshift`](https://proj.org/en/stable/operations/transformations/tinshift.html),
and of its [TIN JSON file format](https://proj.org/en/stable/specifications/tin_json.html).
Give it a TIN JSON file and it transforms coordinates exactly as PROJ does, in the browser
or in Node.

**How the port maps to PROJ, function by function, with code side by side:
[PROJ-PARALLELS.md](PROJ-PARALLELS.md).**

- **Same results as PROJ**: a line-by-line port of PROJ's parser, triangle search, quadtree
  and fallback strategies. It is checked against PROJ's own tests and against PROJ's `cct`
  tool on random TINs.
- **Core has no dependencies**: plain ES modules, typed in JSDoc. Runs in browsers and Node.
- **Fast**: quadtree index (like PROJ), a last-triangle cache for coherent input such as
  pointer moves, a best-first nearest-triangle search for the fallbacks, and batch
  transforms of flat coordinate arrays.
- **Works in proj4js**: a `+proj=tinshift` projection, so it also works in OpenLayers,
  Leaflet (Proj4Leaflet) and anything else built on proj4js.
- **Extras**: build a TIN from control points, detect folded triangles, and get the local
  affine map and scale (for example to draw a "5 minutes walk" circle as an ellipse on a
  schematic).

## Install

```
npm i tinshift
```

Versions follow [semver](https://semver.org); see the [changelog](../../CHANGELOG.md).
Version 1.0.0 is a complete rewrite: 0.1.x was an earlier, OpenLayers-based implementation
with a different API.

The package is ES modules only (`import`, not `require`). Node 18 or later. In the browser,
use a bundler such as Vite, or an import map.

## A complete example

One triangle that doubles x. Save as `example.mjs` and run `node example.mjs`.

```js
import { TinShift } from 'tinshift';

const tin = {
  file_type: 'triangulation_file',
  format_version: '1.0',
  transformed_components: ['horizontal'],
  vertices_columns: ['source_x', 'source_y', 'target_x', 'target_y'],
  triangles_columns: ['idx_vertex1', 'idx_vertex2', 'idx_vertex3'],
  vertices: [
    [0, 0, 0, 0],
    [100, 0, 200, 0],
    [0, 100, 0, 100],
  ],
  triangles: [[0, 1, 2]],
};

const t = TinShift.fromJSON(tin);
console.log(t.forward([25, 25]));   // [50, 25]
console.log(t.inverse([50, 25]));   // [25, 25]
console.log(t.forward([90, 90]));   // null: outside the TIN, and no fallback_strategy
```

## How to

### Load a TIN JSON file

`TinShift.fromJSON()` takes JSON text or an already parsed object. Invalid files throw a
`ParsingError` with the same message PROJ gives.

```js
import { TinShift, ParsingError } from 'tinshift';

// Browser
const t = TinShift.fromJSON(await (await fetch('tin.json')).text());

// Node
import { readFileSync } from 'node:fs';
const t2 = TinShift.fromJSON(readFileSync('tin.json', 'utf8'));

t.inputCRS;          // "input_crs" from the file, '' if not set
t.outputCRS;         // "output_crs"
t.fallbackStrategy;  // 'none', 'nearest_side' or 'nearest_centroid'
t.file;              // the parsed file (TinFile): name, description, vertices, triangles, ...
```

Options (second argument):

| Option | Default | |
|---|---|---|
| `cache` | `true` | Test the triangle that held the previous point first. |
| `fallbackSearch` | `'index'` | Points outside the TIN: `'index'` searches the quadtree; `'scan'` is PROJ's linear loop. Same result. |

See [Behaviour compared with PROJ](#behaviour-compared-with-proj) for when these matter.

### Transform points

```js
t.forward([x, y]);       // [X, Y], or null if the point can't be transformed
t.inverse([X, Y]);       // [x, y], or null
t.forward([x, y, z]);    // z is shifted too if the file has a vertical component
```

Coordinates are in the TIN's own units and axis order (easting/longitude first), as in
PROJ. There is no CRS handling here; use the [proj4js adapter](#use-with-proj4js) for that.

### Transform many points at once

`transformFlat()` works on flat arrays (`x0, y0, x1, y1, ...`), with the same signature as
an OpenLayers `TransformFunction`. Points that fail become `Infinity`, like PROJ's
`proj_coord_error()`.

```js
t.transformFlat(flatXY, flatXY, 2);            // forward, in place
t.transformFlat(flatXYZ, undefined, 3, true);  // inverse, into a new array
```

### Find the triangle at a point

```js
t.locate(x, y);          // {triangle, vertices: [i1, i2, i3], lambda: [l1, l2, l3]} or null
t.locate(X, Y, false);   // search the target plane (inverse direction)
```

### Build a TIN from control points

Control points are pairs of matching positions. `buildTin` makes a Delaunay triangulation
(with [delaunator](https://github.com/mapbox/delaunator)) and returns standard TIN JSON,
which PROJ can read too.

```js
import { TinShift } from 'tinshift';
import { buildTin, findFlippedTriangles } from 'tinshift/build';

const tin = buildTin(
  [
    { id: 'a', source: [0, 0],     target: [10, 10] },
    { id: 'b', source: [100, 0],   target: [210, 5] },
    { id: 'c', source: [0, 100],   target: [5, 120] },
    { id: 'd', source: [100, 100], target: [200, 200] },
  ],
  { fallbackStrategy: 'nearest_side', inputCRS: 'EPSG:3857' },
);
findFlippedTriangles(tin);           // [] if the mapping can be inverted everywhere
const t = TinShift.fromJSON(tin);
```

`buildTin` options: `fallbackStrategy` (default `'none'`), `inputCRS`, `outputCRS`, `name`,
`description`, and `triangulateOn: 'source' | 'target'` (default `'source'`). Points with the
same position in the triangulated plane throw an error. The result is horizontal only.

`findFlippedTriangles` returns the triangles that are mirrored between source and target
(and degenerate ones). Where triangles are flipped, they overlap in the target plane and the
inverse is ambiguous. This usually means a misplaced control point.

### Local scale and ellipses

```js
import { localScale, ellipseRing } from 'tinshift/affine';

const m = t.affine(x, y);        // [a, b, c, d, e, f]: X = a*x + b*y + c, Y = d*x + e*y + f
localScale(m);                   // {major, minor, rotation, areaScale, flipped, scaleX, scaleY}
ellipseRing(m, [x, y], 400);     // circle of radius 400 (source units) around (x, y), as a ring in target coordinates
```

Inside a triangle the transformation is exactly this affine map, so the scale is constant
within a triangle and changes from one triangle to the next. `t.affine(x, y, false)` gives
the inverse direction. These helpers are also exported from `tinshift`.

### Use with proj4js

`register()` adds a `tinshift` projection to proj4js. A tinshift CRS sits on top of a base
CRS: coordinates are first projected to the base CRS (the TIN's input CRS), then shifted by
the TIN. Datum and prime meridian come from the base CRS. The TIN's output coordinates are
used as they are.

```js
import proj4 from 'proj4';
import { register, addTin } from 'tinshift/proj4';

register(proj4);
addTin('tube', tinJson);    // TIN JSON (text or object) or a TinShift
proj4.defs('TUBE', '+proj=tinshift +tin=tube +base=EPSG:3857');

proj4('EPSG:4326', 'TUBE', [-0.1246, 51.5085]);   // lon/lat to schematic coordinates
proj4('TUBE', 'EPSG:4326', [612, 388]);           // and back
```

`+tin` is the key given to `addTin()` (like `proj4.nadgrid()` for grids). `+base` is the
TIN's input CRS; if it is left out, the file's `input_crs` is used. The base CRS must be
known to proj4 (`EPSG:4326` and `EPSG:3857` are built in; define others with `proj4.defs`).

### Use with OpenLayers

Through proj4js: define the CRS as above, then register proj4 with OpenLayers. Call
`olRegister` after `proj4.defs`.

```js
import { register as olRegister } from 'ol/proj/proj4.js';
import { transform } from 'ol/proj.js';

olRegister(proj4);
transform([-0.1246, 51.5085], 'EPSG:4326', 'TUBE');  // 'TUBE' now works as an ol/proj projection
```

Without proj4js, add the TIN as a coordinate transform between two OpenLayers projections:

```js
import Projection from 'ol/proj/Projection.js';
import { addProjection, addCoordinateTransforms, fromLonLat, toLonLat } from 'ol/proj.js';

// t: a TinShift whose source plane is EPSG:3857
const forward = (c) => t.forward(c) ?? [NaN, NaN];
const inverse = (c) => t.inverse(c) ?? [NaN, NaN];

const schematic = new Projection({ code: 'schematic', units: 'pixels', extent: [0, 0, 2500, 1320] });
addProjection(schematic);
addCoordinateTransforms('EPSG:3857', schematic, forward, inverse);
// OpenLayers does not chain custom transforms, so add lon/lat too:
addCoordinateTransforms('EPSG:4326', schematic, (c) => forward(fromLonLat(c)), (c) => toLonLat(inverse(c)));
```

OpenLayers can then reproject vector data and rasters (tiles, images) between these
projections. The [`tinmap`](../tinmap) package uses this to bend OpenStreetMap onto a Tube
map.

### Command line

Works like `cct +proj=tinshift +file=...`. Reads `x y [z]` lines from a file or stdin.

```
echo "2 49" | npx tinshift [-I] [-d decimals] file.json [input.txt]
```

`-I` is the inverse. Points that fail are printed as `# Record n TRANSFORMATION ERROR: ...`.

## Exports

| Import | What |
|---|---|
| `tinshift` | `TinShift`, `TinFile`, `ParsingError`, `QuadTree`, `FALLBACK_NONE`, `FALLBACK_NEAREST_SIDE`, `FALLBACK_NEAREST_CENTROID`, `triangleAffine`, `applyAffine`, `localScale`, `ellipseRing` |
| `tinshift/build` | `buildTin`, `findFlippedTriangles` (needs `delaunator`) |
| `tinshift/affine` | `triangleAffine`, `applyAffine`, `localScale`, `ellipseRing` |
| `tinshift/proj4` | `register`, `addTin`, `getTin` |

The main entry imports nothing outside the package. Only `tinshift/build` uses `delaunator`.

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
- PROJ refuses JSON files over 100 MB. There is no size limit here.
- The TIN GeoPackage format (PROJ 9.9 and later) isn't supported yet.

Details and code side by side: [PROJ-PARALLELS.md](PROJ-PARALLELS.md).

## Performance

Node 20, on one core. "new" is this package and "legacy" is tinshift 0.1 (OpenLayers
VectorSource based).

| TIN | build index | random points | pointer path | outside (fallback) |
|---|---|---|---|---|
| 1k vertices | 13 ms (legacy 106) | 0.7 M/s (legacy 0.1) | 7.4 M/s (legacy 0.5) | 351 k/s (legacy 3.5 k/s) |
| 10k vertices | 60 ms (legacy 571) | 0.6 M/s (legacy <0.05) | 3.2 M/s (legacy 0.4) | 345 k/s (legacy 0.1 k/s) |
| 100k vertices | 550 ms | 0.3 M/s | 1.5 M/s | 178 k/s |

## Tests

```
npm test
```

- `test/proj-gie.test.js`, `test/proj-unit.test.js`: ports of PROJ's `test/gie/tinshift.gie`
  and `test/unit/test_tinshift.cpp`, with PROJ's test files in `test/data`.
- `test/oracle-cct.test.js`: random TINs (all three fallback strategies, with and without a
  vertical component, and heavily folded ones) compared with PROJ's `cct`. Skipped if `cct`
  is not installed (`apt install proj-bin`). Set `TINSHIFT_ORACLE_ROUNDS` for more TINs and
  `TINSHIFT_SEED` for other ones.
- `test/core.test.js`, `test/affine.test.js`, `test/proj4.test.js`: index, cache, batch API,
  helpers, proj4js and OpenLayers integration.

## Licence

BSD-2-Clause (see `LICENSE`). Parts are ported from PROJ, and `test/data` comes from PROJ.
Both are © Even Rouault and PROJ contributors under the MIT licence (see `LICENSE-PROJ`).
