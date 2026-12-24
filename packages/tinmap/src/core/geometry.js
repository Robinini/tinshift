/**
 * @module tinmap/core/geometry
 *
 * Small geometry helpers: circles, densification and transforming GeoJSON
 * geometries point by point. A TIN transformation bends straight lines at
 * triangle edges, so lines are densified before transforming.
 */

/**
 * Closed ring approximating a circle.
 * @param {Array<number>} center
 * @param {number} radius
 * @param {number} [segments=64]
 * @return {Array<Array<number>>}
 */
export function circleRing(center, radius, segments = 64) {
  const ring = [];
  for (let i = 0; i <= segments; ++i) {
    const t = (2 * Math.PI * (i % segments)) / segments;
    ring.push([center[0] + radius * Math.cos(t), center[1] + radius * Math.sin(t)]);
  }
  return ring;
}

/**
 * Insert points so no segment is longer than maxLength.
 * @param {Array<Array<number>>} coords
 * @param {number} maxLength
 * @return {Array<Array<number>>}
 */
export function densify(coords, maxLength) {
  if (!(maxLength > 0) || coords.length < 2) return coords;
  const out = [coords[0]];
  for (let i = 1; i < coords.length; ++i) {
    const a = coords[i - 1];
    const b = coords[i];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / maxLength);
    for (let k = 1; k < n; ++k) {
      out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
    }
    out.push(b);
  }
  return out;
}

/**
 * Transform a line; points that fail split it into several parts.
 * @param {Array<Array<number>>} coords
 * @param {function(Array<number>): (Array<number>|null)} fn
 * @return {Array<Array<Array<number>>>} Parts with at least 2 points.
 */
function transformLine(coords, fn) {
  const parts = [];
  let part = [];
  for (const c of coords) {
    const t = fn(c);
    if (t) {
      part.push(t);
    } else {
      if (part.length > 1) parts.push(part);
      part = [];
    }
  }
  if (part.length > 1) parts.push(part);
  return parts;
}

/**
 * Transform a ring; null if any point fails (a partial polygon would be
 * misleading).
 * @param {Array<Array<number>>} ring
 * @param {function(Array<number>): (Array<number>|null)} fn
 * @return {Array<Array<number>>|null}
 */
function transformRing(ring, fn) {
  const out = [];
  for (const c of ring) {
    const t = fn(c);
    if (!t) return null;
    out.push(t);
  }
  return out;
}

/**
 * Transform a GeoJSON geometry with a point function. Lines and polygons are
 * densified first (in source units). Returns null if nothing survives.
 *
 * @param {Object} geometry GeoJSON geometry.
 * @param {function(Array<number>): (Array<number>|null)} fn
 * @param {number} [maxSegment=0] Densify to this segment length (0: off).
 * @return {Object|null}
 */
export function transformGeometry(geometry, fn, maxSegment = 0) {
  if (!geometry) return null;
  const d = (/** @type {Array<Array<number>>} */ c) => densify(c, maxSegment);
  switch (geometry.type) {
    case 'Point': {
      const c = fn(geometry.coordinates);
      return c ? { type: 'Point', coordinates: c } : null;
    }
    case 'MultiPoint': {
      const cs = geometry.coordinates.map(fn).filter(Boolean);
      return cs.length ? { type: 'MultiPoint', coordinates: cs } : null;
    }
    case 'LineString': {
      const parts = transformLine(d(geometry.coordinates), fn);
      if (!parts.length) return null;
      return parts.length === 1
        ? { type: 'LineString', coordinates: parts[0] }
        : { type: 'MultiLineString', coordinates: parts };
    }
    case 'MultiLineString': {
      const parts = geometry.coordinates.flatMap((/** @type {*} */ l) => transformLine(d(l), fn));
      return parts.length ? { type: 'MultiLineString', coordinates: parts } : null;
    }
    case 'Polygon': {
      const rings = geometry.coordinates.map((/** @type {*} */ r) => transformRing(d(r), fn));
      return rings[0] ? { type: 'Polygon', coordinates: rings.filter(Boolean) } : null;
    }
    case 'MultiPolygon': {
      const polys = geometry.coordinates
        .map((/** @type {*} */ p) => p.map((/** @type {*} */ r) => transformRing(d(r), fn)))
        .filter((/** @type {*} */ p) => p[0])
        .map((/** @type {*} */ p) => p.filter(Boolean));
      return polys.length ? { type: 'MultiPolygon', coordinates: polys } : null;
    }
    case 'GeometryCollection': {
      const gs = geometry.geometries.map((/** @type {*} */ g) => transformGeometry(g, fn, maxSegment)).filter(Boolean);
      return gs.length ? { type: 'GeometryCollection', geometries: gs } : null;
    }
    default:
      return null;
  }
}

/**
 * Transform a GeoJSON FeatureCollection (or Feature, or geometry).
 * Features whose geometry fails completely are dropped.
 * @param {Object} geojson
 * @param {function(Array<number>): (Array<number>|null)} fn
 * @param {number} [maxSegment=0]
 * @return {Object} FeatureCollection
 */
export function transformGeoJSON(geojson, fn, maxSegment = 0) {
  const features =
    geojson.type === 'FeatureCollection'
      ? geojson.features
      : geojson.type === 'Feature'
        ? [geojson]
        : [{ type: 'Feature', properties: {}, geometry: geojson }];
  const out = [];
  for (const f of features) {
    const g = transformGeometry(f.geometry, fn, maxSegment);
    if (g) out.push({ type: 'Feature', id: f.id, properties: f.properties ?? {}, geometry: g });
  }
  return { type: 'FeatureCollection', features: out };
}
