/**
 * @module tinshift
 *
 * JavaScript port of PROJ's triangulation based transformation
 * (`+proj=tinshift`) and its TIN JSON file format. No dependencies.
 */

export { TinShift } from './tinshift.js';
export {
  TinFile,
  ParsingError,
  FALLBACK_NONE,
  FALLBACK_NEAREST_SIDE,
  FALLBACK_NEAREST_CENTROID,
} from './tinfile.js';
export { QuadTree } from './quadtree.js';
export { triangleAffine, applyAffine, localScale, ellipseRing } from './affine.js';
