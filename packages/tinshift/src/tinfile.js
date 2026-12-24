/**
 * @module tinshift/tinfile
 *
 * Parser for the PROJ "TIN JSON" triangulation file format
 * (https://proj.org/en/stable/specifications/tin_json.html).
 *
 * Port of PROJ `TINShiftJSONFile::parse` (src/transformations/
 * tinshift_json_impl.hpp). Copyright (c) 2020 Even Rouault, MIT licence:
 * see LICENSE-PROJ in this package. Validation and error messages match PROJ.
 *
 * Known difference: JavaScript cannot tell `1` from `1.0` once JSON has been
 * parsed, so a triangle index written as `1.0` is accepted here while PROJ
 * rejects it.
 */

/** @typedef {'none'|'nearest_side'|'nearest_centroid'} FallbackStrategy */

export const FALLBACK_NONE = 'none';
export const FALLBACK_NEAREST_SIDE = 'nearest_side';
export const FALLBACK_NEAREST_CENTROID = 'nearest_centroid';

/** Maximum JSON nesting depth accepted (same as PROJ). */
const MAX_DEPTH = 128;

export class ParsingError extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'ParsingError';
  }
}

/**
 * @typedef {Object} Authority
 * @property {string} name
 * @property {string} url
 * @property {string} address
 * @property {string} email
 */

/**
 * @typedef {Object} Link
 * @property {string} href
 * @property {string} rel
 * @property {string} type
 * @property {string} title
 */

/**
 * @param {*} j
 * @param {string} key
 * @param {boolean} optional
 * @return {string}
 */
function getString(j, key, optional) {
  if (!(key in j)) {
    if (optional) return '';
    throw new ParsingError(`Missing "${key}" key`);
  }
  const v = j[key];
  if (typeof v !== 'string') {
    throw new ParsingError(`The value of "${key}" should be a string`);
  }
  return v;
}

/**
 * @param {*} j
 * @param {string} key
 * @return {Array<*>}
 */
function getArrayMember(j, key) {
  if (!(key in j)) {
    throw new ParsingError(`Missing "${key}" key`);
  }
  const v = j[key];
  if (!Array.isArray(v)) {
    throw new ParsingError(`The value of "${key}" should be a array`);
  }
  return v;
}

/**
 * @param {*} v
 * @param {number} depth
 */
function checkDepth(v, depth) {
  if (depth >= MAX_DEPTH) throw new ParsingError('Too deep nesting in JSON content');
  if (v !== null && typeof v === 'object') {
    for (const k in v) checkDepth(v[k], depth + 1);
  }
}

/**
 * @param {*} v
 * @return {boolean}
 */
function isNumber(v) {
  return typeof v === 'number';
}

/**
 * Parsed and validated contents of a TIN JSON file. Coordinates are packed
 * into typed arrays for speed:
 *
 * - `vertices`: `verticesColumnCount` values per vertex, in this order:
 *   source_x, source_y, [target_x, target_y], [offset_z].
 *   offset_z is target_z - source_z when the file gives source_z/target_z.
 * - `triangles`: 3 vertex indices per triangle.
 */
export class TinFile {
  constructor() {
    this.fileType = '';
    this.formatVersion = '';
    this.name = '';
    this.version = '';
    this.license = '';
    this.description = '';
    this.publicationDate = '';
    /** @type {FallbackStrategy} */
    this.fallbackStrategy = FALLBACK_NONE;
    /** @type {Authority} */
    this.authority = { name: '', url: '', address: '', email: '' };
    /** @type {Array<Link>} */
    this.links = [];
    this.inputCRS = '';
    this.outputCRS = '';
    this.transformHorizontalComponent = false;
    this.transformVerticalComponent = false;
    this.verticesColumnCount = 2;
    /** @type {Float64Array} */
    this.vertices = new Float64Array(0);
    /** @type {Uint32Array} */
    this.triangles = new Uint32Array(0);
  }

  /** @return {number} Number of vertices. */
  get vertexCount() {
    return this.vertices.length / this.verticesColumnCount;
  }

  /** @return {number} Number of triangles. */
  get triangleCount() {
    return this.triangles.length / 3;
  }

  /**
   * Parse a TIN JSON document.
   * @param {string|Object} input JSON text, or an already parsed object.
   * @return {TinFile}
   * @throws {ParsingError}
   */
  static parse(input) {
    let j;
    if (typeof input === 'string') {
      try {
        j = JSON.parse(input);
      } catch (e) {
        throw new ParsingError(/** @type {Error} */ (e).message);
      }
    } else {
      j = input;
    }
    checkDepth(j, 0);
    if (j === null || typeof j !== 'object' || Array.isArray(j)) {
      throw new ParsingError('Not an object');
    }

    const f = new TinFile();
    f.fileType = getString(j, 'file_type', false);
    f.formatVersion = getString(j, 'format_version', false);
    f.name = getString(j, 'name', true);
    f.version = getString(j, 'version', true);
    f.license = getString(j, 'license', true);
    f.description = getString(j, 'description', true);
    f.publicationDate = getString(j, 'publication_date', true);

    f.fallbackStrategy = FALLBACK_NONE;
    if ('fallback_strategy' in j) {
      if (f.formatVersion !== '1.1') {
        throw new ParsingError('fallback_strategy needs format_version 1.1');
      }
      const fs = getString(j, 'fallback_strategy', true);
      if (fs === FALLBACK_NEAREST_SIDE || fs === FALLBACK_NEAREST_CENTROID || fs === FALLBACK_NONE) {
        f.fallbackStrategy = fs;
      } else {
        throw new ParsingError('invalid fallback_strategy');
      }
    }

    if ('authority' in j) {
      const a = j.authority;
      if (a === null || typeof a !== 'object' || Array.isArray(a)) {
        throw new ParsingError('authority is not a object');
      }
      f.authority = {
        name: getString(a, 'name', true),
        url: getString(a, 'url', true),
        address: getString(a, 'address', true),
        email: getString(a, 'email', true),
      };
    }

    if ('links' in j) {
      if (!Array.isArray(j.links)) {
        throw new ParsingError('links is not an array');
      }
      for (const l of j.links) {
        if (l === null || typeof l !== 'object' || Array.isArray(l)) {
          throw new ParsingError('links[] item is not an object');
        }
        f.links.push({
          href: getString(l, 'href', true),
          rel: getString(l, 'rel', true),
          type: getString(l, 'type', true),
          title: getString(l, 'title', true),
        });
      }
    }
    f.inputCRS = getString(j, 'input_crs', true);
    f.outputCRS = getString(j, 'output_crs', true);

    for (const comp of getArrayMember(j, 'transformed_components')) {
      if (typeof comp !== 'string') {
        throw new ParsingError('transformed_components[] item is not a string');
      }
      if (comp === 'horizontal') f.transformHorizontalComponent = true;
      else if (comp === 'vertical') f.transformVerticalComponent = true;
      else throw new ParsingError(`transformed_components[] = ${comp} is not handled`);
    }

    // Vertex columns. Like PROJ, the last occurrence of a name wins and
    // unknown names are ignored.
    const vCols = getArrayMember(j, 'vertices_columns');
    const col = { source_x: -1, source_y: -1, source_z: -1, target_x: -1, target_y: -1, target_z: -1, offset_z: -1 };
    vCols.forEach((c, i) => {
      if (typeof c !== 'string') {
        throw new ParsingError('vertices_columns[] item is not a string');
      }
      if (c in col) col[/** @type {keyof col} */ (c)] = i;
    });
    if (col.source_x < 0) throw new ParsingError('source_x must be specified in vertices_columns[]');
    if (col.source_y < 0) throw new ParsingError('source_y must be specified in vertices_columns[]');
    if (f.transformHorizontalComponent) {
      if (col.target_x < 0) throw new ParsingError('target_x must be specified in vertices_columns[]');
      if (col.target_y < 0) throw new ParsingError('target_y must be specified in vertices_columns[]');
    }
    if (f.transformVerticalComponent && col.offset_z < 0) {
      if (col.source_z < 0) {
        throw new ParsingError('source_z or delta_z must be specified in vertices_columns[]');
      }
      if (col.target_z < 0) throw new ParsingError('target_z must be specified in vertices_columns[]');
    }

    const tCols = getArrayMember(j, 'triangles_columns');
    let idx1 = -1;
    let idx2 = -1;
    let idx3 = -1;
    tCols.forEach((c, i) => {
      if (typeof c !== 'string') {
        throw new ParsingError('triangles_columns[] item is not a string');
      }
      if (c === 'idx_vertex1') idx1 = i;
      else if (c === 'idx_vertex2') idx2 = i;
      else if (c === 'idx_vertex3') idx3 = i;
    });
    if (idx1 < 0) throw new ParsingError('idx_vertex1 must be specified in triangles_columns[]');
    if (idx2 < 0) throw new ParsingError('idx_vertex2 must be specified in triangles_columns[]');
    if (idx3 < 0) throw new ParsingError('idx_vertex3 must be specified in triangles_columns[]');

    const jVertices = getArrayMember(j, 'vertices');
    let cc = 2;
    if (f.transformHorizontalComponent) cc += 2;
    if (f.transformVerticalComponent) cc += 1;
    f.verticesColumnCount = cc;

    const nCols = vCols.length;
    const vertices = new Float64Array(cc * jVertices.length);
    let o = 0;
    const num = (/** @type {*} */ v) => {
      if (!isNumber(v)) throw new ParsingError('vertices[][] item is not a number');
      return v;
    };
    for (const v of jVertices) {
      if (!Array.isArray(v)) throw new ParsingError('vertices[] item is not an array');
      if (v.length !== nCols) {
        throw new ParsingError('vertices[] item has not expected number of elements');
      }
      vertices[o++] = num(v[col.source_x]);
      vertices[o++] = num(v[col.source_y]);
      if (f.transformHorizontalComponent) {
        vertices[o++] = num(v[col.target_x]);
        vertices[o++] = num(v[col.target_y]);
      }
      if (f.transformVerticalComponent) {
        if (col.offset_z >= 0) {
          vertices[o++] = num(v[col.offset_z]);
        } else {
          const sourceZ = num(v[col.source_z]);
          const targetZ = num(v[col.target_z]);
          vertices[o++] = targetZ - sourceZ;
        }
      }
    }
    f.vertices = vertices;

    const jTriangles = getArrayMember(j, 'triangles');
    const nTCols = tCols.length;
    const nVertices = jVertices.length;
    const triangles = new Uint32Array(3 * jTriangles.length);
    o = 0;
    const index = (/** @type {*} */ v) => {
      if (!Number.isInteger(v) || v < 0) {
        throw new ParsingError('triangles[][] item is not an integer');
      }
      if (v >= nVertices) throw new ParsingError('Invalid value for a vertex index');
      return v;
    };
    for (const t of jTriangles) {
      if (!Array.isArray(t)) throw new ParsingError('triangles[] item is not an array');
      if (t.length !== nTCols) {
        throw new ParsingError('triangles[] item has not expected number of elements');
      }
      triangles[o++] = index(t[idx1]);
      triangles[o++] = index(t[idx2]);
      triangles[o++] = index(t[idx3]);
    }
    f.triangles = triangles;

    return f;
  }
}
