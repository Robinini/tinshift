/**
 * @module tinshift/affine
 *
 * Helpers for the local affine transformation of a TIN triangle: scale,
 * rotation and the image of a circle (an ellipse). Useful to draw e.g. a
 * "5 minutes walk" circle from a map onto a schematic.
 */

/**
 * Affine transform as [a, b, c, d, e, f]:
 *   X = a*x + b*y + c
 *   Y = d*x + e*y + f
 * @typedef {Array<number>} Affine
 */

/**
 * Affine transform mapping triangle (p1, p2, p3) onto (q1, q2, q3).
 * @param {Array<number>} p1
 * @param {Array<number>} p2
 * @param {Array<number>} p3
 * @param {Array<number>} q1
 * @param {Array<number>} q2
 * @param {Array<number>} q3
 * @return {Affine|null} null if the source triangle is degenerate.
 */
export function triangleAffine(p1, p2, p3, q1, q2, q3) {
  const s11 = p2[0] - p1[0];
  const s12 = p3[0] - p1[0];
  const s21 = p2[1] - p1[1];
  const s22 = p3[1] - p1[1];
  const det = s11 * s22 - s12 * s21;
  if (det === 0) return null;
  // Inverse of S
  const i11 = s22 / det;
  const i12 = -s12 / det;
  const i21 = -s21 / det;
  const i22 = s11 / det;
  const t11 = q2[0] - q1[0];
  const t12 = q3[0] - q1[0];
  const t21 = q2[1] - q1[1];
  const t22 = q3[1] - q1[1];
  // J = T * S^-1
  const a = t11 * i11 + t12 * i21;
  const b = t11 * i12 + t12 * i22;
  const d = t21 * i11 + t22 * i21;
  const e = t21 * i12 + t22 * i22;
  return [a, b, q1[0] - a * p1[0] - b * p1[1], d, e, q1[1] - d * p1[0] - e * p1[1]];
}

/**
 * Apply an affine transform to a point.
 * @param {Affine} m
 * @param {Array<number>} p [x, y]
 * @return {Array<number>} [X, Y]
 */
export function applyAffine(m, p) {
  return [m[0] * p[0] + m[1] * p[1] + m[2], m[3] * p[0] + m[4] * p[1] + m[5]];
}

/**
 * @typedef {Object} LocalScale
 * @property {number} major Largest scale factor (target units per source unit).
 * @property {number} minor Smallest scale factor.
 * @property {number} rotation Angle (radians, counter-clockwise from the
 *     target x axis) of the direction stretched by `major`.
 * @property {number} areaScale Area scale factor (|det J|).
 * @property {boolean} flipped Whether the mapping mirrors (det J < 0).
 * @property {number} scaleX Scale along the source x axis.
 * @property {number} scaleY Scale along the source y axis.
 */

/**
 * Decompose the linear part of an affine transform (its Jacobian) into
 * principal scales and orientation (2x2 singular value decomposition).
 * @param {Affine} m
 * @return {LocalScale}
 */
export function localScale(m) {
  const a = m[0];
  const b = m[1];
  const d = m[3];
  const e = m[4];
  // Closed-form 2x2 SVD.
  const E = (a + e) / 2;
  const F = (a - e) / 2;
  const G = (d + b) / 2;
  const H = (d - b) / 2;
  const Q = Math.hypot(E, H);
  const R = Math.hypot(F, G);
  const a1 = Math.atan2(G, F);
  const a2 = Math.atan2(H, E);
  return {
    major: Q + R,
    minor: Math.abs(Q - R),
    rotation: (a2 + a1) / 2,
    areaScale: Math.abs(a * e - b * d),
    flipped: a * e - b * d < 0,
    scaleX: Math.hypot(a, d),
    scaleY: Math.hypot(b, e),
  };
}

/**
 * Image of a circle (or an axis-aligned ellipse) of the source plane under
 * an affine transform, as a polygon ring in the target plane.
 *
 * @param {Affine} m
 * @param {Array<number>} center Source [x, y].
 * @param {number} rx Radius along source x.
 * @param {number} [ry=rx] Radius along source y (e.g. to correct for
 *     longitude degrees being shorter than latitude degrees).
 * @param {number} [segments=64]
 * @return {Array<Array<number>>} Closed ring of [X, Y].
 */
export function ellipseRing(m, center, rx, ry = rx, segments = 64) {
  const ring = [];
  for (let i = 0; i <= segments; ++i) {
    const t = (2 * Math.PI * (i % segments)) / segments;
    ring.push(applyAffine(m, [center[0] + rx * Math.cos(t), center[1] + ry * Math.sin(t)]));
  }
  return ring;
}
