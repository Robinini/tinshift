# tinshift and PROJ, side by side

This package is a port of PROJ's `+proj=tinshift`. This page shows, function by function,
where each part of the JavaScript comes from in PROJ, and what is different. It is meant for
PROJ, proj4js and OpenLayers maintainers who want to check the port without reading all of
it.

Reference: **PROJ 9.9.1** (tag [`9.9.1`](https://github.com/OSGeo/PROJ/tree/9.9.1), commit
`d1010a9`). All PROJ links below point to that tag, with line numbers.

The TIN JSON code is the same in older releases. In PROJ 9.7.1, `tinshift_impl.hpp` differs
from 9.9.1's `tinshift_json_impl.hpp` only in file, class and namespace names
(`TINShiftFile` became `TINShiftJSONFile`, `Evaluator` became `TINShiftJSONEvaluator`) and
in the JSON nesting limit (128 levels), which 9.9 added. `quadtree.hpp` is identical.

PROJ files used:

| Short name | File at 9.9.1 |
|---|---|
| `json_impl` | [`src/transformations/tinshift_json_impl.hpp`](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp) |
| `json.hpp` | [`src/transformations/tinshift_json.hpp`](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json.hpp) |
| `exceptions` | [`src/transformations/tinshift_json_exceptions.hpp`](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_exceptions.hpp) |
| `tinshift.cpp` | [`src/transformations/tinshift.cpp`](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift.cpp) |
| `quadtree` | [`src/quadtree.hpp`](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp) |

JavaScript files are in [`src/`](src). JS line numbers are for the current version of this
repository.

## Function table

**Port** means the same algorithm, in the same order, with the same constants. **Extra**
means it has no counterpart in PROJ.

### Transformation: `src/tinshift.js` ↔ `TINShiftJSONEvaluator`

| JavaScript | PROJ | Kind | Notes |
|---|---|---|---|
| [`EPS`](src/tinshift.js#L25) | `constexpr double EPS = 1e-10` in `FindTriangle`, [json_impl L473](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L473) | Port | Same value. |
| [`squaredDistance`](src/tinshift.js#L34-L38) | `squared_distance`, [json_impl L439-L443](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L439-L443) | Port | |
| [`distancePointSegment`](src/tinshift.js#L51-L56) | `distance_point_segment`, [json_impl L444-L459](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L444-L459) | Port | |
| [`DirectionIndex` constructor](src/tinshift.js#L68-L118) | `GetBounds` + `BuildQuadTree`, [json_impl L369-L429](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L369-L429) | Port | Root bounds from all vertices, as in PROJ. Also keeps each triangle's bounding box in a `Float64Array` (PROJ recomputes them in the fallback loop). |
| [`TinShift` constructor](src/tinshift.js#L146-L175) | `TINShiftJSONEvaluator` constructor and members, [json.hpp L233-L259](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json.hpp#L233-L259) | Port | Quadtrees are built lazily on first use, as `mQuadTreeForward` / `mQuadTreeInverse` are. Adds the `cache` and `fallbackSearch` options. |
| [`TinShift.fromJSON`](src/tinshift.js#L183-L185) | `TINShiftJSONFile::parse` + `std::make_unique<TINShiftJSONEvaluator>`, [tinshift.cpp L174-L181](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift.cpp#L174-L181) | Port | Takes text or a parsed object. File lookup and reading (`FileManager`, `pj_find_file`) are left to the caller. |
| [`index_`](src/tinshift.js#L317-L329) | quadtree choice at the start of `forward` / `inverse`, [json_impl L605-L606](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L605-L606), [L649-L659](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L649-L659) | Port | Same rule: a vertical-only file uses the source plane in both directions. Column choice as `idxX`/`idxY` in [L474-L475](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L474-L475). |
| [`findTriangle_`](src/tinshift.js#L517-L570) | `FindTriangle`, [json_impl L461-L599](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L461-L599) | Port | Same steps: quadtree candidates, barycentric test, then the fallback. Adds the last-triangle cache before the quadtree search (see [Extras](#extras)). |
| [`inside_`](src/tinshift.js#L341-L367) | barycentric test in the candidate loop, [json_impl L487-L502](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L487-L502) | Port | Same formula and tolerances. Split out so the cache can call it too. |
| [`edgesFor_`](src/tinshift.js#L374-L397) | `dist12`, `dist23`, `dist13` in the fallback loop, [json_impl L534-L536](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L534-L536) | Port | Computed once per plane and kept, instead of on every query. |
| [`fallbackDist2_`](src/tinshift.js#L410-L444) | body of the fallback loop, [json_impl L534-L573](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L534-L573) | Port | Returns one distance per triangle: the smallest of the three sides (`nearest_side`) or the centroid distance (`nearest_centroid`). Degenerate triangles return `Infinity` where PROJ does `continue`. Same triangle is chosen (see excerpt 2). |
| [`nearestScan_`](src/tinshift.js#L455-L481) | fallback loop, [json_impl L510-L574](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L510-L574) | Port | PROJ's linear scan with the same bounding box pruning. Used with `fallbackSearch: 'scan'`. |
| [`nearestIndexed_`](src/tinshift.js#L493-L506) | none (PROJ has `// TODO: extend quadtree to support nearest neighbor search`, [json_impl L509](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L509)) | Extra | Default fallback search. Same result as the scan; see [Extras](#extras). |
| end of [`findTriangle_`](src/tinshift.js#L550-L569) | [json_impl L575-L598](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L575-L598) | Port | "Nothing found" is `closestI < 0` instead of `std::isinf(closest_dist)`; same cases. Same degenerate check (`fabs(det_T) < EPS`) and barycentric coordinates outside the triangle. |
| [`transformPoint_`](src/tinshift.js#L583-L611) | `TINShiftJSONEvaluator::forward` / `inverse`, [json_impl L603-L643](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L603-L643), [L647-L695](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L647-L695) | Port | One function for both directions (target columns 2, 3 forward; source columns 0, 1 inverse; z column 4 or 2, added forward and subtracted inverse). Writes in place. z is only touched if the input has one. |
| [`forward`](src/tinshift.js#L208-L211) / [`inverse`](src/tinshift.js#L219-L222) | `tinshift_forward_4d` / `tinshift_reverse_4d`, [tinshift.cpp L68-L84](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift.cpp#L68-L84) | Port | Return `null` where PROJ returns `proj_coord_error()`. |
| [`transformFlat`](src/tinshift.js#L238-L251) | `tinshift_forward_4d` / `tinshift_reverse_4d` applied to an array | Extra (API) | Failed points get `Infinity` in every component, as `proj_coord_error()` gives `HUGE_VAL`. Same signature as an OpenLayers `TransformFunction`. |
| [`locate`](src/tinshift.js#L265-L274) | none | Extra | Exposes the triangle and barycentric coordinates `FindTriangle` computes. |
| [`affine`](src/tinshift.js#L291-L310) | none | Extra | The affine map of the triangle `FindTriangle` picks. Inside the triangle it gives the same result as the barycentric interpolation. |
| [`inputCRS`, `outputCRS`, `fallbackStrategy`](src/tinshift.js#L188-L200) | `TINShiftJSONFile::inputCRS()` etc., [json.hpp L103-L165](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json.hpp#L103-L165) | Port | Getters on the file. |

### File parsing: `src/tinfile.js` ↔ `TINShiftJSONFile`

| JavaScript | PROJ | Kind | Notes |
|---|---|---|---|
| [`FALLBACK_NONE`, `FALLBACK_NEAREST_SIDE`, `FALLBACK_NEAREST_CENTROID`](src/tinfile.js#L18-L20) | `enum FallbackStrategy`, [json.hpp L57-L61](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json.hpp#L57-L61) | Port | Strings (`'none'`, ...) instead of an enum. |
| [`ParsingError`](src/tinfile.js#L25-L31) | `ParsingException`, [exceptions L39-L46](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_exceptions.hpp#L39-L46) | Port | Same messages. |
| [`getString`](src/tinfile.js#L55-L65) | `getString`, `getReqString`, `getOptString`, [json_impl L40-L61](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L40-L61) | Port | |
| [`getArrayMember`](src/tinfile.js#L72-L81) | `getArrayMember`, [json_impl L65-L75](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L65-L75) | Port | Same message, including "should be a array". |
| [`checkDepth`](src/tinfile.js#L87-L92) | parser callback, [json_impl L84-L88](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L84-L88) | Port | Same limit (128) and message. Checked after `JSON.parse`, not during it. |
| [`TinFile`](src/tinfile.js#L111-L145) | `class TINShiftJSONFile`, [json.hpp L68-L228](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json.hpp#L68-L228) | Port | Same fields as properties (`mInputCRS` → `inputCRS`, ...). Same packed vertex layout (`source_x, source_y, [target_x, target_y], [offset_z]`) in a `Float64Array`; triangles as 3 indices per triangle in a `Uint32Array` instead of `VertexIndices` structs. |
| [`TinFile.parse`](src/tinfile.js#L153-L331) | `TINShiftJSONFile::parse`, [json_impl L79-L365](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L79-L365) | Port | Same checks in the same order, same messages. Accepts an already parsed object too. Differences: see excerpt 4 and [Known differences](#known-differences). |

### Spatial index: `src/quadtree.js` ↔ `QuadTree<unsigned>`

| JavaScript | PROJ | Kind | Notes |
|---|---|---|---|
| [`DEFAULT_SPLIT_RATIO`](src/quadtree.js#L21) | `DEFAULT_SPLIT_RATIO = 0.55`, [quadtree L51](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp#L51) | Port | Bucket capacity 8, as `nBucketCapacity` ([L99](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp#L99)). |
| [`isContainedBy`](src/quadtree.js#L36-L38), [`rectDiffers`](src/quadtree.js#L45-L47) | `RectObj::isContainedBy`, `RectObj::operator!=`, [quadtree L61-L81](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp#L61-L81) | Port | |
| [`Node`](src/quadtree.js#L49-L59) | `struct Node`, [quadtree L87-L96](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp#L87-L96) | Port | Stores feature ids only; bounds are kept in one shared `Float64Array`. |
| [`QuadTree` constructor](src/quadtree.js#L66-L85) | `QuadTree(const RectObj &globalBounds)`, [quadtree L105](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp#L105) | Port | Extra `capacity` argument to size the bounds array. |
| [`insert`](src/quadtree.js#L92-L105), [`insert_`](src/quadtree.js#L303-L345) | `insert` (public and private), [quadtree L108-L110](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp#L108-L110), [L150-L204](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp#L150-L204) | Port | Same splitting rule, so the tree has the same shape. |
| [`splitBounds_`](src/quadtree.js#L269-L284) | `splitBounds`, [quadtree L127-L148](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp#L127-L148) | Port | |
| [`search`](src/quadtree.js#L114-L142) | `search(double x, double y, ...)`, [quadtree L122-L124](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp#L122-L124), [L230-L248](https://github.com/OSGeo/PROJ/blob/9.9.1/src/quadtree.hpp#L230-L248) | Port | Iterative instead of recursive, on a flattened copy of the tree. Returns candidates in the same order as PROJ (node features first, then subnodes in order), which matters for overlapping triangles. Clears the output array first, as `FindTriangle` does with `triangleIndices.clear()`. |
| [`visitByDistance`](src/quadtree.js#L155-L217) | none | Extra | Best-first traversal for the nearest-triangle search. |
| [`flatten_`](src/quadtree.js#L224-L262) | none | Extra | Typed-array copy of the tree, for speed. |

### Other files

| JavaScript | PROJ | Kind | Notes |
|---|---|---|---|
| [`bin/tinshift.js`](bin/tinshift.js) | `cct +proj=tinshift +file=...` | Extra (tool) | Similar input and error lines. Prints `x y z`; `cct` prints `x y z t`. |
| [`src/affine.js`](src/affine.js): `triangleAffine`, `applyAffine`, `localScale`, `ellipseRing` | none | Extra | Affine map of one triangle and its scale and rotation. Not used by the transformation itself. |
| [`src/build.js`](src/build.js): `buildTin`, `findFlippedTriangles` | none | Extra | Writes TIN JSON (format 1.0, or 1.1 with a fallback strategy) that PROJ reads. Uses `delaunator`. |
| [`src/proj4.js`](src/proj4.js): `register`, `addTin`, `getTin` | `PJ_TRANSFORMATION(tinshift, 1)`, [tinshift.cpp L86-L184](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift.cpp#L86-L184), loosely | Extra | A proj4js projection, not a PROJ transformation: `+tin=<key>` names a TIN added with `addTin()` (like `proj4.nadgrid()`), `+base=<crs>` is the TIN's input CRS. See below. |
| not ported | `tinshift_gpkg.cpp`, `tinshift_gpkg.hpp` | | The TIN GeoPackage format (PROJ 9.9). |

## Four routines side by side

PROJ excerpts are from `tinshift_json_impl.hpp`, © 2020 Even Rouault, MIT licence (see
[`LICENSE-PROJ`](LICENSE-PROJ)). Excerpts are shortened only where marked `...`.

### 1. Finding the triangle that contains a point

PROJ, `FindTriangle`, [json_impl L468-L503](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L468-L503):

```cpp
triangleIndices.clear();
quadtree.search(x, y, triangleIndices);
...
for (unsigned i : triangleIndices)
{
    const auto &triangle = triangles[i];
    ...
    const double det_T = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
    lambda1 = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / det_T;
    lambda2 = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / det_T;
    if (lambda1 >= -EPS && lambda1 <= 1 + EPS && lambda2 >= -EPS &&
        lambda2 <= 1 + EPS) {
        lambda3 = 1 - lambda1 - lambda2;
        if (lambda3 >= 0) {
            return &triangle;
        }
    }
}
```

JavaScript, [`findTriangle_`](src/tinshift.js#L529-L536) and [`inside_`](src/tinshift.js#L355-L366):

```js
const candidates = index.quadtree.search(x, y, index.candidates);
for (let k = 0; k < candidates.length; ++k) {
  const i = candidates[k];
  if (this.inside_(i, x, y, idxX, idxY)) {
    index.lastTriangle = i;   // for the cache (extra)
    return i;
  }
}

// inside_(i, x, y, idxX, idxY):
const detT = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
const l1 = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / detT;
const l2 = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / detT;
if (l1 >= -EPS && l1 <= 1 + EPS && l2 >= -EPS && l2 <= 1 + EPS) {
  const l3 = 1 - l1 - l2;
  if (l3 >= 0) {
    this.lambda_[0] = l1;
    this.lambda_[1] = l2;
    this.lambda_[2] = l3;
    return true;
  }
}
return false;
```

Same formula, same tolerance, same candidate order, so the same triangle wins where
triangles overlap.

### 2. The `nearest_side` fallback

PROJ, [json_impl L525-L563](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L525-L563):

```cpp
if (x + closest_dist < std::min(x1, std::min(x2, x3)) ||
    x - closest_dist > std::max(x1, std::max(x2, x3)) ||
    y + closest_dist < std::min(y1, std::min(y2, y3)) ||
    y - closest_dist > std::max(y1, std::max(y2, y3))) {
    continue;
}
double dist12 = squared_distance(x1, y1, x2, y2);
double dist23 = squared_distance(x2, y2, x3, y3);
double dist13 = squared_distance(x1, y1, x3, y3);
if (dist12 < EPS || dist23 < EPS || dist13 < EPS) {
    // do not use degenerate triangles
    continue;
}
double dist2;
if (file.fallbackStrategy() == FALLBACK_NEAREST_SIDE) {
    dist2 = distance_point_segment(x, y, x1, y1, x2, y2, dist12);
    if (dist2 < closest_dist2) {
        closest_dist2 = dist2;
        closest_dist = sqrt(dist2);
        closest_i = i;
    }
    dist2 = distance_point_segment(x, y, x2, y2, x3, y3, dist23);
    ...   // same update
    dist2 = distance_point_segment(x, y, x1, y1, x3, y3, dist13);
    ...   // same update
```

JavaScript, [`nearestScan_`](src/tinshift.js#L462-L479) and [`fallbackDist2_`](src/tinshift.js#L414-L438):

```js
if (
  x + closestDist < bbox[4 * i] ||
  x - closestDist > bbox[4 * i + 2] ||
  y + closestDist < bbox[4 * i + 1] ||
  y - closestDist > bbox[4 * i + 3]
) {
  continue;
}
const dist2 = this.fallbackDist2_(index, edges, i, x, y);
if (dist2 < closestDist2) {
  closestDist2 = dist2;
  closestDist = Math.sqrt(dist2);
  closestI = i;
}

// fallbackDist2_(index, edges, i, x, y):
if (dist12 < EPS || dist23 < EPS || dist13 < EPS) {
  // Don't use degenerate triangles.
  return Infinity;
}
...
if (this.file.fallbackStrategy === FALLBACK_NEAREST_SIDE) {
  return Math.min(
    distancePointSegment(x, y, x1, y1, x2, y2, dist12),
    distancePointSegment(x, y, x2, y2, x3, y3, dist23),
    distancePointSegment(x, y, x1, y1, x3, y3, dist13),
  );
}
```

PROJ updates the running minimum after each side; the port takes the minimum of the three
sides and updates once. Both use a strict `<`, so both keep the lowest-index triangle among
equal distances, and pick the same triangle. The bounding boxes and squared edge lengths are
precomputed once instead of on every call.

### 3. Interpolation (forward)

PROJ, `TINShiftJSONEvaluator::forward`, [json_impl L621-L641](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L621-L641):

```cpp
if (mFile->transformHorizontalComponent()) {
    constexpr unsigned idxTargetColX = 2;
    constexpr unsigned idxTargetColY = 3;
    x_out = vertices[i1 * colCount + idxTargetColX] * lambda1 +
            vertices[i2 * colCount + idxTargetColX] * lambda2 +
            vertices[i3 * colCount + idxTargetColX] * lambda3;
    y_out = ...   // same with idxTargetColY
} else {
    x_out = x;
    y_out = y;
}
if (mFile->transformVerticalComponent()) {
    const int idxCol = mFile->transformHorizontalComponent() ? 4 : 2;
    z_out = z + (vertices[i1 * colCount + idxCol] * lambda1 +
                 vertices[i2 * colCount + idxCol] * lambda2 +
                 vertices[i3 * colCount + idxCol] * lambda3);
}
```

JavaScript, [`transformPoint_`](src/tinshift.js#L597-L609), forward and inverse in one:

```js
if (f.transformHorizontalComponent) {
  // Forward interpolates target columns (2, 3), inverse source (0, 1).
  const cx = forward ? 2 : 0;
  const cy = forward ? 3 : 1;
  arr[o] = v[o1 + cx] * l1 + v[o2 + cx] * l2 + v[o3 + cx] * l3;
  arr[o + 1] = v[o1 + cy] * l1 + v[o2 + cy] * l2 + v[o3 + cy] * l3;
}
if (f.transformVerticalComponent && hasZ) {
  const cz = f.transformHorizontalComponent ? 4 : 2;
  const dz = v[o1 + cz] * l1 + v[o2 + cz] * l2 + v[o3 + cz] * l3;
  arr[o + 2] = forward ? arr[o + 2] + dz : arr[o + 2] - dz;
}
```

`o1`, `o2`, `o3` are `i1 * colCount` etc. PROJ's `inverse()` ([L673-L693](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L673-L693))
is the same with columns 0 and 1 and `z - (...)`.

### 4. Validating triangle indices when parsing

PROJ, `TINShiftJSONFile::parse`, [json_impl L333-L339](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift_json_impl.hpp#L333-L339) (repeated for the 3 vertices):

```cpp
if (jTriangle[idxVertex1Col].type() != json::value_t::number_unsigned) {
    throw ParsingException("triangles[][] item is not an integer");
}
const unsigned vertex1 = jTriangle[idxVertex1Col].get<unsigned>();
if (vertex1 >= jVertices.size()) {
    throw ParsingException("Invalid value for a vertex index");
}
```

JavaScript, [`TinFile.parse`](src/tinfile.js#L312-L318):

```js
const index = (/** @type {*} */ v) => {
  if (!Number.isInteger(v) || v < 0) {
    throw new ParsingError('triangles[][] item is not an integer');
  }
  if (v >= nVertices) throw new ParsingError('Invalid value for a vertex index');
  return v;
};
```

Same messages, in the same order. The one difference: nlohmann::json keeps the type of a
number as written, so PROJ rejects `1.0`. `JSON.parse` gives `1` for both `1` and `1.0`, so
the port accepts it.

## Extras

These are not in PROJ. None of them changes the result on a valid TIN without overlapping
triangles.

- **Last-triangle cache** (`cache: true`, default). Before the quadtree search, the triangle
  that held the previous point is tested with the same barycentric test. If the point is
  inside, that triangle is used. A point lies in only one triangle of a proper
  triangulation, so the result is the same. Where triangles overlap (folded TINs), PROJ
  takes the first candidate in quadtree order, and the cache may pick a different one.
  `{cache: false}` reproduces PROJ exactly; the `cct` comparison tests run this way on
  folded TINs.
- **Indexed fallback search** (`fallbackSearch: 'index'`, default). PROJ scans all triangles
  for the nearest one (with bounding box pruning). The port visits quadtree nodes in order of
  distance (`QuadTree.visitByDistance`) and stops when no closer triangle can exist. It uses
  the same distance function (`fallbackDist2_`) and keeps the smallest distance, with ties
  going to the lowest triangle index, which is what PROJ's strict `<` scan gives. A small
  relative slack (1e-9) in the pruning means rounding noise never removes a candidate.
  `'scan'` runs PROJ's loop instead. `test/core.test.js` checks both give the same triangle
  on grids with many exact ties.
- **`transformFlat`**: the point transform applied to a flat array, for OpenLayers.
- **`locate`, `affine`, `src/affine.js`**: expose the triangle, barycentric coordinates and
  affine map. Read-only helpers.
- **`buildTin`, `findFlippedTriangles`**: write TIN JSON from control points and check it.
- **proj4js adapter** (`src/proj4.js`). PROJ applies `+proj=tinshift` to coordinates as they
  are, inside a pipeline. proj4js has no pipelines, so the adapter defines a projection: the
  geographic coordinates are first projected to `+base` (or the TIN's `input_crs`), then
  shifted by the TIN; the inverse does the reverse. Datum parameters are copied from the base
  CRS. The result equals `proj4(base, ...)` followed by `TinShift.forward`, which
  `test/proj4.test.js` checks.

## How parity is tested

All in [`test/`](test), run with `npm test`.

- [`test/proj-gie.test.js`](test/proj-gie.test.js): PROJ's
  [`test/gie/tinshift.gie`](https://github.com/OSGeo/PROJ/blob/9.9.1/test/gie/tinshift.gie),
  case by case, with its expected values and PROJ's test files (copied to `test/data`).
  Cases about PROJ's `+file=` argument handling have no JS equivalent; invalid files are
  tested as `ParsingError`s.
- [`test/proj-unit.test.js`](test/proj-unit.test.js): PROJ's
  [`test/unit/test_tinshift.cpp`](https://github.com/OSGeo/PROJ/blob/9.9.1/test/unit/test_tinshift.cpp):
  parsing, vertical-only files, fallback strategies, degenerate triangles, validation
  messages.
- [`test/oracle-cct.test.js`](test/oracle-cct.test.js): random TINs with a seeded generator,
  transformed both by this package and by PROJ's `cct` (run as a child process), in both
  directions, for all three fallback strategies, with and without a vertical component, and
  on heavily folded TINs (with `cache: false`). Query points include vertices, edge midpoints
  and points outside the TIN. Random query coordinates are multiples of 1/64, so `cct` reads
  exactly the same doubles (its number parser is not correctly rounded for 17-digit input,
  which could otherwise resolve fallback ties differently). Skipped if `cct` is not installed. `TINSHIFT_ORACLE_ROUNDS` and
  `TINSHIFT_SEED` give longer or different runs. It tests against whichever PROJ version
  provides `cct` (the TIN JSON code is the same from 9.7 to 9.9.1, see the top of this page).
- [`test/core.test.js`](test/core.test.js): the quadtree search against brute force, the
  cache against no cache, and the indexed fallback search against PROJ's scan.

## Known differences

- **Triangle indices written as `1.0`** are accepted (PROJ rejects them), because JSON
  parsing in JavaScript loses the difference. For the same reason, an index too large for
  an integer (for example `1e20`) gets "Invalid value for a vertex index" where PROJ says
  "triangles[][] item is not an integer". Both reject the file.
- **JSON nesting depth** is checked after `JSON.parse`, not during parsing. Same limit and
  message.
- **No 100 MB file size limit** ([tinshift.cpp L151-L155](https://github.com/OSGeo/PROJ/blob/9.9.1/src/transformations/tinshift.cpp#L151-L155)).
  The caller reads the file.
- **Overlapping triangles with the cache on** can pick a different triangle than PROJ (see
  [Extras](#extras)). Use `{cache: false}` to match PROJ.
- **Already parsed input**: `TinShift.fromJSON(object)` skips `JSON.parse`. Values that JSON
  can't hold (such as `NaN`) are not rejected in that case.
- **GeoPackage TINs** (PROJ 9.9) are not supported.
- **2D input**: z is not added. PROJ always carries a z (0 for 2D input); the result for x
  and y is the same.
