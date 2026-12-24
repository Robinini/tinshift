/**
 * @module tinshift/build
 *
 * Helpers to create TIN JSON documents from control point pairs, and to check
 * whether a TIN can be inverted.
 * Kept out of the main entry so that the core has no dependencies.
 */

import Delaunator from 'delaunator';

/**
 * A control point: a position in the source space and the matching position
 * in the target space. `id` is optional and only used in reports.
 * @typedef {Object} ControlPoint
 * @property {Array<number>} source [x, y]
 * @property {Array<number>} target [x, y]
 * @property {string|number} [id]
 */

/**
 * @typedef {Object} BuildOptions
 * @property {import('./tinfile.js').FallbackStrategy} [fallbackStrategy='none']
 * @property {string} [inputCRS]
 * @property {string} [outputCRS]
 * @property {string} [name]
 * @property {string} [description]
 * @property {'source'|'target'} [triangulateOn='source'] Plane on which to
 *     run the Delaunay triangulation.
 */

/**
 * Build a PROJ TIN JSON object (horizontal only) from control points, using
 * a Delaunay triangulation of the source (or target) positions.
 *
 * Duplicate positions in the chosen plane would give degenerate triangles,
 * so they cause an error.
 *
 * @param {Array<ControlPoint>} points
 * @param {BuildOptions} [options]
 * @return {Object} TIN JSON object, ready for `TinShift.fromJSON()` or
 *     `JSON.stringify()` (and usable by PROJ itself).
 */
export function buildTin(points, options = {}) {
  const plane = options.triangulateOn === 'target' ? 'target' : 'source';
  const seen = new Map();
  for (const p of points) {
    const key = p[plane][0] + ',' + p[plane][1];
    if (seen.has(key)) {
      throw new Error(`Duplicate ${plane} position ${key} (points ${seen.get(key)} and ${p.id ?? '?'})`);
    }
    seen.set(key, p.id ?? '?');
  }

  const coords = new Float64Array(points.length * 2);
  points.forEach((p, i) => {
    coords[2 * i] = p[plane][0];
    coords[2 * i + 1] = p[plane][1];
  });
  const triangles = [];
  if (points.length >= 3) {
    const d = new Delaunator(coords);
    for (let i = 0; i < d.triangles.length; i += 3) {
      triangles.push([d.triangles[i], d.triangles[i + 1], d.triangles[i + 2]]);
    }
  }

  const fallback = options.fallbackStrategy ?? 'none';
  /** @type {Object<string, *>} */
  const tin = {
    file_type: 'triangulation_file',
    format_version: fallback === 'none' ? '1.0' : '1.1',
  };
  if (options.name) tin.name = options.name;
  if (options.description) tin.description = options.description;
  if (options.inputCRS) tin.input_crs = options.inputCRS;
  if (options.outputCRS) tin.output_crs = options.outputCRS;
  if (fallback !== 'none') tin.fallback_strategy = fallback;
  tin.transformed_components = ['horizontal'];
  tin.vertices_columns = ['source_x', 'source_y', 'target_x', 'target_y'];
  tin.triangles_columns = ['idx_vertex1', 'idx_vertex2', 'idx_vertex3'];
  tin.vertices = points.map((p) => [p.source[0], p.source[1], p.target[0], p.target[1]]);
  tin.triangles = triangles;
  return tin;
}

/**
 * Signed double area of a triangle.
 * @param {number} x1
 * @param {number} y1
 * @param {number} x2
 * @param {number} y2
 * @param {number} x3
 * @param {number} y3
 * @return {number}
 */
function orient(x1, y1, x2, y2, x3, y3) {
  return (x2 - x1) * (y3 - y1) - (y2 - y1) * (x3 - x1);
}

/**
 * Find triangles that are flipped (mirrored) between source and target.
 * Flipped triangles overlap their neighbours in the target plane, so the
 * inverse transformation is ambiguous there. This usually means control
 * points are misplaced or the spaces are too different for one mesh.
 *
 * @param {Object} tin TIN JSON object with horizontal components.
 * @return {Array<number>} Indices of flipped triangles (and degenerate ones,
 *     where either side has zero area).
 */
export function findFlippedTriangles(tin) {
  const cols = tin.vertices_columns;
  const sx = cols.indexOf('source_x');
  const sy = cols.indexOf('source_y');
  const tx = cols.indexOf('target_x');
  const ty = cols.indexOf('target_y');
  const tc = tin.triangles_columns;
  const i1 = tc.indexOf('idx_vertex1');
  const i2 = tc.indexOf('idx_vertex2');
  const i3 = tc.indexOf('idx_vertex3');
  const bad = [];
  tin.triangles.forEach((/** @type {Array<number>} */ t, /** @type {number} */ i) => {
    const a = tin.vertices[t[i1]];
    const b = tin.vertices[t[i2]];
    const c = tin.vertices[t[i3]];
    const s = orient(a[sx], a[sy], b[sx], b[sy], c[sx], c[sy]);
    const d = orient(a[tx], a[ty], b[tx], b[ty], c[tx], c[ty]);
    if (s === 0 || d === 0 || Math.sign(s) !== Math.sign(d)) bad.push(i);
  });
  return bad;
}
