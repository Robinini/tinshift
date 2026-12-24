/**
 * @module tinshift/tinshift
 *
 * Triangulation based transformation, equivalent to PROJ `+proj=tinshift`
 * (https://proj.org/en/stable/operations/transformations/tinshift.html).
 *
 * Port of PROJ `TINShiftJSONEvaluator` (src/transformations/
 * tinshift_json_impl.hpp). Copyright (c) 2020 Even Rouault, MIT licence:
 * see LICENSE-PROJ in this package.
 *
 * Additions that don't change results:
 * - A "last triangle" cache: the triangle that contained the previous point
 *   is tested first, skipping the quadtree for coherent input (pointer
 *   moves, polylines, raster rows). Disable with `{cache: false}`.
 * - Per-triangle bounding boxes and edge lengths are precomputed for the
 *   fallback search.
 * - Batch transforms on flat coordinate arrays, as OpenLayers uses.
 */

import { QuadTree } from './quadtree.js';
import { triangleAffine } from './affine.js';
import { TinFile, FALLBACK_NONE, FALLBACK_NEAREST_SIDE, FALLBACK_NEAREST_CENTROID } from './tinfile.js';

/** Barycentric tolerance used by PROJ. */
const EPS = 1e-10;

/**
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @return {number}
 */
function squaredDistance(x1, y1, x2, y2) {
  const dx = x1 - x2;
  const dy = y1 - y2;
  return dx * dx + dy * dy;
}

/**
 * Squared distance of point x/y to line segment x1/y1 -- x2/y2.
 * @param {number} x
 * @param {number} y
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {number} dist12 Squared segment length.
 * @return {number}
 */
function distancePointSegment(x, y, x1, y1, x2, y2, dist12) {
  const t = ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / dist12;
  if (t <= 0.0) return squaredDistance(x, y, x1, y1);
  if (t >= 1.0) return squaredDistance(x, y, x2, y2);
  return squaredDistance(x, y, x1 + t * (x2 - x1), y1 + t * (y2 - y1));
}

/**
 * Index for one direction (source plane for forward, target plane for
 * inverse).
 */
class DirectionIndex {
  /**
   * @param {TinFile} file
   * @param {number} idxX Column holding x in this plane.
   * @param {number} idxY Column holding y in this plane.
   */
  constructor(file, idxX, idxY) {
    const v = file.vertices;
    const t = file.triangles;
    const cc = file.verticesColumnCount;
    const nt = t.length / 3;
    this.idxX = idxX;
    this.idxY = idxY;

    // Per-triangle bounding boxes.
    /** @type {Float64Array} */
    this.bbox = new Float64Array(nt * 4);
    const global = {
      minx: Number.MAX_VALUE,
      miny: Number.MAX_VALUE,
      maxx: -Number.MAX_VALUE,
      maxy: -Number.MAX_VALUE,
    };
    // PROJ uses the bounds of all vertices (not only the triangulated ones).
    for (let i = 0; i + cc - 1 < v.length; i += cc) {
      const x = v[i + idxX];
      const y = v[i + idxY];
      if (x < global.minx) global.minx = x;
      if (y < global.miny) global.miny = y;
      if (x > global.maxx) global.maxx = x;
      if (y > global.maxy) global.maxy = y;
    }
    /** @type {QuadTree} */
    this.quadtree = new QuadTree(global, nt);
    const r = { minx: 0, miny: 0, maxx: 0, maxy: 0 };
    for (let i = 0; i < nt; ++i) {
      const x1 = v[t[3 * i] * cc + idxX];
      const y1 = v[t[3 * i] * cc + idxY];
      const x2 = v[t[3 * i + 1] * cc + idxX];
      const y2 = v[t[3 * i + 1] * cc + idxY];
      const x3 = v[t[3 * i + 2] * cc + idxX];
      const y3 = v[t[3 * i + 2] * cc + idxY];
      r.minx = Math.min(x1, x2, x3);
      r.miny = Math.min(y1, y2, y3);
      r.maxx = Math.max(x1, x2, x3);
      r.maxy = Math.max(y1, y2, y3);
      this.bbox[4 * i] = r.minx;
      this.bbox[4 * i + 1] = r.miny;
      this.bbox[4 * i + 2] = r.maxx;
      this.bbox[4 * i + 3] = r.maxy;
      this.quadtree.insert(i, r);
    }
    /** @type {Array<number>} Reusable search result buffer. */
    this.candidates = [];
    /** Triangle that contained the last point, or -1. */
    this.lastTriangle = -1;
  }
}

/**
 * @typedef {Object} TinShiftOptions
 * @property {boolean} [cache=true] Test the triangle that contained the
 *     previous point before searching the index.
 * @property {'index'|'scan'} [fallbackSearch='index'] How to find the nearest
 *     triangle for points outside the TIN: 'index' searches the quadtree
 *     best-first; 'scan' is PROJ's linear scan. Both give the same triangle.
 */

/**
 * Triangulation based coordinate transformation, equivalent to PROJ
 * `+proj=tinshift`.
 *
 * ```js
 * const t = TinShift.fromJSON(await (await fetch('tin.json')).text());
 * t.forward([2, 49]);        // [2.1, 49.1]
 * t.inverse([2.1, 49.1]);    // [2, 49]
 * t.forward([0, 0]);         // null (outside the TIN, no fallback)
 * ```
 */
export class TinShift {
  /**
   * @param {TinFile} file Parsed file (see {@link TinShift.fromJSON}).
   * @param {TinShiftOptions} [options]
   */
  constructor(file, options = {}) {
    /** @type {TinFile} */
    this.file = file;
    /** @private */
    this.cache_ = options.cache !== false;
    /** @private */
    this.fallbackScan_ = options.fallbackSearch === 'scan';
    /**
     * Built lazily, like PROJ.
     * @private
     * @type {DirectionIndex|null}
     */
    this.forwardIndex_ = null;
    /**
     * @private
     * @type {DirectionIndex|null}
     */
    this.inverseIndex_ = null;
    /**
     * Lazily computed squared edge lengths (3 per triangle) per plane.
     * @private
     * @type {Map<DirectionIndex, Float64Array>}
     */
    this.edges_ = new Map();
    /**
     * Barycentric coordinates of the last found triangle.
     * @private
     */
    this.lambda_ = new Float64Array(3);
  }

  /**
   * Create a transformer from a TIN JSON document.
   * @param {string|Object} json JSON text or parsed object.
   * @param {TinShiftOptions} [options]
   * @return {TinShift}
   */
  static fromJSON(json, options) {
    return new TinShift(TinFile.parse(json), options);
  }

  /** @return {string} Input CRS from the file ('' if not set). */
  get inputCRS() {
    return this.file.inputCRS;
  }

  /** @return {string} Output CRS from the file ('' if not set). */
  get outputCRS() {
    return this.file.outputCRS;
  }

  /** @return {import('./tinfile.js').FallbackStrategy} */
  get fallbackStrategy() {
    return this.file.fallbackStrategy;
  }

  /**
   * Transform a coordinate from source to target.
   * @param {Array<number>} coordinate [x, y] or [x, y, z].
   * @return {Array<number>|null} Transformed coordinate (same length as the
   *     input), or null if the point can't be transformed.
   */
  forward(coordinate) {
    const out = coordinate.slice();
    return this.transformPoint_(out, 0, coordinate.length > 2, true) ? out : null;
  }

  /**
   * Transform a coordinate from target back to source.
   * @param {Array<number>} coordinate [x, y] or [x, y, z].
   * @return {Array<number>|null} Transformed coordinate, or null if the
   *     point can't be transformed.
   */
  inverse(coordinate) {
    const out = coordinate.slice();
    return this.transformPoint_(out, 0, coordinate.length > 2, false) ? out : null;
  }

  /**
   * Transform a flat coordinate array (x0, y0, [z0,] x1, y1, ...). This has
   * the same signature as an OpenLayers `TransformFunction`.
   *
   * Points that can't be transformed get `Infinity` for every component,
   * as PROJ's `proj_coord_error()` does.
   *
   * @param {ArrayLike<number>} input
   * @param {Array<number>|Float64Array} [output] Defaults to a new array.
   *     May be the same as input.
   * @param {number} [dimension=2] Values per coordinate (z is index 2).
   * @param {boolean} [inverse=false]
   * @return {Array<number>|Float64Array} output
   */
  transformFlat(input, output, dimension = 2, inverse = false) {
    const n = input.length;
    if (output === undefined) output = new Array(n);
    if (output !== input) {
      for (let i = 0; i < n; ++i) output[i] = input[i];
    }
    const hasZ = dimension > 2;
    for (let i = 0; i + dimension - 1 < n; i += dimension) {
      if (!this.transformPoint_(output, i, hasZ, !inverse)) {
        for (let k = 0; k < dimension; ++k) output[i + k] = Infinity;
      }
    }
    return output;
  }

  /**
   * Find the triangle containing (x, y) and its barycentric coordinates.
   * Useful for tools that show the mesh or the local distortion.
   *
   * @param {number} x
   * @param {number} y
   * @param {boolean} [forward=true] Search the source plane (true) or the
   *     target plane (false).
   * @return {{triangle: number, vertices: Array<number>, lambda: Array<number>}|null}
   *     Triangle index, its 3 vertex indices and barycentric coordinates, or
   *     null if not found.
   */
  locate(x, y, forward = true) {
    const tri = this.findTriangle_(x, y, forward);
    if (tri < 0) return null;
    const t = this.file.triangles;
    return {
      triangle: tri,
      vertices: [t[3 * tri], t[3 * tri + 1], t[3 * tri + 2]],
      lambda: Array.from(this.lambda_),
    };
  }

  /**
   * Local affine transformation at (x, y): the exact linear map used inside
   * the triangle that transforms this point (or the fallback triangle
   * outside the TIN). Use {@link localScale} / {@link ellipseRing} from
   * `tinshift/affine` to get scale factors or the image of a circle, e.g. a
   * "5 minutes walk" ellipse.
   *
   * Only for files with horizontal components.
   *
   * @param {number} x
   * @param {number} y
   * @param {boolean} [forward=true] Direction (inverse: target to source).
   * @return {import('./affine.js').Affine|null} [a, b, c, d, e, f] with
   *     X = a*x + b*y + c, Y = d*x + e*y + f; null if no triangle applies.
   */
  affine(x, y, forward = true) {
    const f = this.file;
    if (!f.transformHorizontalComponent) return null;
    const tri = this.findTriangle_(x, y, forward);
    if (tri < 0) return null;
    const v = f.vertices;
    const t = f.triangles;
    const cc = f.verticesColumnCount;
    const s = forward ? 0 : 2;
    const d = forward ? 2 : 0;
    const p = [0, 1, 2].map((k) => t[3 * tri + k] * cc);
    return triangleAffine(
      [v[p[0] + s], v[p[0] + s + 1]],
      [v[p[1] + s], v[p[1] + s + 1]],
      [v[p[2] + s], v[p[2] + s + 1]],
      [v[p[0] + d], v[p[0] + d + 1]],
      [v[p[1] + d], v[p[1] + d + 1]],
      [v[p[2] + d], v[p[2] + d + 1]],
    );
  }

  /**
   * @private
   * @param {boolean} forward
   * @return {DirectionIndex}
   */
  index_(forward) {
    const f = this.file;
    // Vertical-only inverse uses the source plane (no target x/y exist).
    if (forward || (!f.transformHorizontalComponent && f.transformVerticalComponent)) {
      if (!this.forwardIndex_) this.forwardIndex_ = new DirectionIndex(f, 0, 1);
      return this.forwardIndex_;
    }
    if (!this.inverseIndex_) {
      const h = f.transformHorizontalComponent;
      this.inverseIndex_ = new DirectionIndex(f, h ? 2 : 0, h ? 3 : 1);
    }
    return this.inverseIndex_;
  }

  /**
   * Barycentric test of triangle i. Sets this.lambda_ when inside.
   * @private
   * @param {number} i
   * @param {number} x
   * @param {number} y
   * @param {number} idxX
   * @param {number} idxY
   * @return {boolean}
   */
  inside_(i, x, y, idxX, idxY) {
    const v = this.file.vertices;
    const t = this.file.triangles;
    const cc = this.file.verticesColumnCount;
    const o1 = t[3 * i] * cc;
    const o2 = t[3 * i + 1] * cc;
    const o3 = t[3 * i + 2] * cc;
    const x1 = v[o1 + idxX];
    const y1 = v[o1 + idxY];
    const x2 = v[o2 + idxX];
    const y2 = v[o2 + idxY];
    const x3 = v[o3 + idxX];
    const y3 = v[o3 + idxY];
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
  }

  /**
   * @private
   * @param {DirectionIndex} index
   * @return {Float64Array} Squared edge lengths 12, 23, 13 per triangle.
   */
  edgesFor_(index) {
    let e = this.edges_.get(index);
    if (!e) {
      const v = this.file.vertices;
      const t = this.file.triangles;
      const cc = this.file.verticesColumnCount;
      const nt = t.length / 3;
      const { idxX, idxY } = index;
      e = new Float64Array(nt * 3);
      for (let i = 0; i < nt; ++i) {
        const x1 = v[t[3 * i] * cc + idxX];
        const y1 = v[t[3 * i] * cc + idxY];
        const x2 = v[t[3 * i + 1] * cc + idxX];
        const y2 = v[t[3 * i + 1] * cc + idxY];
        const x3 = v[t[3 * i + 2] * cc + idxX];
        const y3 = v[t[3 * i + 2] * cc + idxY];
        e[3 * i] = squaredDistance(x1, y1, x2, y2);
        e[3 * i + 1] = squaredDistance(x2, y2, x3, y3);
        e[3 * i + 2] = squaredDistance(x1, y1, x3, y3);
      }
      this.edges_.set(index, e);
    }
    return e;
  }

  /**
   * Fallback distance from (x, y) to triangle i: nearest side or centroid,
   * as in PROJ. Infinity for degenerate triangles.
   * @private
   * @param {DirectionIndex} index
   * @param {Float64Array} edges
   * @param {number} i
   * @param {number} x
   * @param {number} y
   * @return {number} Squared distance.
   */
  fallbackDist2_(index, edges, i, x, y) {
    const dist12 = edges[3 * i];
    const dist23 = edges[3 * i + 1];
    const dist13 = edges[3 * i + 2];
    if (dist12 < EPS || dist23 < EPS || dist13 < EPS) {
      // Don't use degenerate triangles.
      return Infinity;
    }
    const v = this.file.vertices;
    const t = this.file.triangles;
    const cc = this.file.verticesColumnCount;
    const { idxX, idxY } = index;
    const o1 = t[3 * i] * cc;
    const o2 = t[3 * i + 1] * cc;
    const o3 = t[3 * i + 2] * cc;
    const x1 = v[o1 + idxX];
    const y1 = v[o1 + idxY];
    const x2 = v[o2 + idxX];
    const y2 = v[o2 + idxY];
    const x3 = v[o3 + idxX];
    const y3 = v[o3 + idxY];
    if (this.file.fallbackStrategy === FALLBACK_NEAREST_SIDE) {
      // The vertex order (clockwise or not) is unknown, so check all three
      // sides.
      return Math.min(
        distancePointSegment(x, y, x1, y1, x2, y2, dist12),
        distancePointSegment(x, y, x2, y2, x3, y3, dist23),
        distancePointSegment(x, y, x1, y1, x3, y3, dist13),
      );
    }
    // FALLBACK_NEAREST_CENTROID
    const cx = (x1 + x2 + x3) / 3.0;
    const cy = (y1 + y2 + y3) / 3.0;
    return squaredDistance(x, y, cx, cy);
  }

  /**
   * Nearest triangle by linear scan with bounding box pruning: exactly
   * PROJ's loop. O(triangles) per query.
   * @private
   * @param {DirectionIndex} index
   * @param {number} x
   * @param {number} y
   * @return {number} Triangle index or -1.
   */
  nearestScan_(index, x, y) {
    const bbox = index.bbox;
    const edges = this.edgesFor_(index);
    const nt = this.file.triangles.length / 3;
    let closestDist = Infinity;
    let closestDist2 = Infinity;
    let closestI = -1;
    for (let i = 0; i < nt; ++i) {
      // Skip this triangle if the query point plus/minus the closest
      // distance found so far is outside the triangle's bounding box.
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
    }
    return closestI;
  }

  /**
   * Nearest triangle by best-first search over the quadtree. Same result as
   * nearestScan_() (smallest distance, ties resolved to the lowest index),
   * but only visits triangles near the point.
   * @private
   * @param {DirectionIndex} index
   * @param {number} x
   * @param {number} y
   * @return {number} Triangle index or -1.
   */
  nearestIndexed_(index, x, y) {
    const edges = this.edgesFor_(index);
    let best2 = Infinity;
    let bestI = -1;
    index.quadtree.visitByDistance(x, y, (i) => {
      const d2 = this.fallbackDist2_(index, edges, i, x, y);
      if (d2 < best2 || (d2 === best2 && d2 !== Infinity && i < bestI)) {
        best2 = d2;
        bestI = i;
      }
      return best2;
    });
    return bestI;
  }

  /**
   * Port of PROJ FindTriangle(). Returns the triangle index (and sets
   * this.lambda_), or -1.
   * @private
   * @param {number} x
   * @param {number} y
   * @param {boolean} forward
   * @return {number}
   */
  findTriangle_(x, y, forward) {
    const index = this.index_(forward);
    const { idxX, idxY } = index;

    if (this.cache_ && index.lastTriangle >= 0) {
      const i = index.lastTriangle;
      const b = index.bbox;
      if (b[4 * i] <= x && b[4 * i + 2] >= x && b[4 * i + 1] <= y && b[4 * i + 3] >= y && this.inside_(i, x, y, idxX, idxY)) {
        return i;
      }
    }

    const candidates = index.quadtree.search(x, y, index.candidates);
    for (let k = 0; k < candidates.length; ++k) {
      const i = candidates[k];
      if (this.inside_(i, x, y, idxX, idxY)) {
        index.lastTriangle = i;
        return i;
      }
    }

    const strategy = this.file.fallbackStrategy;
    if (strategy === FALLBACK_NONE) return -1;

    // Find triangle with the shortest squared distance (ties: lowest index).
    const closestI = this.fallbackScan_ ? this.nearestScan_(index, x, y) : this.nearestIndexed_(index, x, y);
    if (closestI < 0) {
      // Nothing found: empty triangle list or only degenerate triangles.
      return -1;
    }
    const v = this.file.vertices;
    const t = this.file.triangles;
    const cc = this.file.verticesColumnCount;
    const o1 = t[3 * closestI] * cc;
    const o2 = t[3 * closestI + 1] * cc;
    const o3 = t[3 * closestI + 2] * cc;
    const x1 = v[o1 + idxX];
    const y1 = v[o1 + idxY];
    const x2 = v[o2 + idxX];
    const y2 = v[o2 + idxY];
    const x3 = v[o3 + idxX];
    const y3 = v[o3 + idxY];
    const detT = (y2 - y3) * (x1 - x3) + (x3 - x2) * (y1 - y3);
    if (Math.abs(detT) < EPS) {
      // The nearest triangle is degenerate.
      return -1;
    }
    const l1 = ((y2 - y3) * (x - x3) + (x3 - x2) * (y - y3)) / detT;
    const l2 = ((y3 - y1) * (x - x3) + (x1 - x3) * (y - y3)) / detT;
    this.lambda_[0] = l1;
    this.lambda_[1] = l2;
    this.lambda_[2] = 1 - l1 - l2;
    return closestI;
  }

  /**
   * Transform the point at offset o of arr in place. Port of PROJ
   * TINShiftJSONEvaluator::forward() / inverse().
   * @private
   * @param {Array<number>|Float64Array} arr
   * @param {number} o
   * @param {boolean} hasZ
   * @param {boolean} forward
   * @return {boolean} false if the point could not be transformed (arr is
   *     left unchanged).
   */
  transformPoint_(arr, o, hasZ, forward) {
    const x = arr[o];
    const y = arr[o + 1];
    const tri = this.findTriangle_(x, y, forward);
    if (tri < 0) return false;
    const f = this.file;
    const v = f.vertices;
    const t = f.triangles;
    const cc = f.verticesColumnCount;
    const o1 = t[3 * tri] * cc;
    const o2 = t[3 * tri + 1] * cc;
    const o3 = t[3 * tri + 2] * cc;
    const l1 = this.lambda_[0];
    const l2 = this.lambda_[1];
    const l3 = this.lambda_[2];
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
    return true;
  }
}
