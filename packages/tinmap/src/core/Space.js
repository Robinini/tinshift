/**
 * @module tinmap/core/Space
 *
 * A Space is one view with its own coordinate system: a web map, an image,
 * an SVG schematic, a photo. Spaces know how to report the pointer position
 * and how to draw markers, shapes and features. Tinmap links spaces through
 * shared control points.
 *
 * Coordinates:
 * - "data" coordinates are what control point files and GeoJSON overlays use:
 *   [lon, lat] for geographic spaces, [x, y] pixels from the top-left corner
 *   (y down) for images, SVG user units for SVG.
 * - "internal" coordinates are what the space works with (e.g. the map view
 *   projection, or image pixels with y up for OpenLayers). TINs are built in
 *   internal coordinates, so they should be roughly metric/linear.
 *
 * Adapters subclass Space and implement draw() plus the coordinate hooks.
 */

/**
 * A GeoJSON-like geometry in internal coordinates, or a FeatureCollection.
 * @typedef {Object} Drawable
 * @property {string} type 'Point', 'LineString', 'Polygon', 'MultiLineString',
 *     'MultiPolygon', 'MultiPoint' or 'FeatureCollection'.
 * @property {*} [coordinates]
 * @property {Array<*>} [features]
 */

/**
 * @typedef {Object} DrawStyle
 * @property {string} [color='#e6194b'] Stroke / marker colour.
 * @property {string} [fill] Fill colour (polygons, markers).
 * @property {number} [radius=7] Marker radius (px).
 * @property {number} [width=2] Line width (px).
 * @property {Array<number>} [dash] Line dash pattern.
 * @property {string} [label] Text label (for Points). Features may carry
 *     `properties.name` instead.
 * @property {number} [zIndex=0]
 */

export class Space extends EventTarget {
  /**
   * @param {Object} options
   * @param {string} options.id Unique id, used as key in control point files.
   * @param {string} [options.name] Human readable name.
   */
  constructor(options) {
    super();
    if (!options || !options.id) throw new Error('Space needs an id');
    /** @type {string} */
    this.id = options.id;
    /** @type {string} */
    this.name = options.name ?? options.id;
    /**
     * Control points in internal coordinates.
     * @type {Map<string, Array<number>>}
     */
    this.controlPoints = new Map();
  }

  /**
   * Convert data coordinates (file / GeoJSON) to internal coordinates.
   * @param {Array<number>} c
   * @return {Array<number>}
   */
  fromData(c) {
    return c.slice();
  }

  /**
   * Convert internal coordinates to data coordinates.
   * @param {Array<number>} c
   * @return {Array<number>}
   */
  toData(c) {
    return c.slice();
  }

  /**
   * Geographic [lon, lat] to internal coordinates; null if this space is not
   * georeferenced.
   * @param {Array<number>} lonLat
   * @return {Array<number>|null}
   */
  fromLonLat(lonLat) {
    return null;
  }

  /**
   * Internal coordinates to [lon, lat]; null if not georeferenced.
   * @param {Array<number>} c
   * @return {Array<number>|null}
   */
  toLonLat(c) {
    return null;
  }

  /**
   * Ground metres per internal unit at a coordinate, or null if this space
   * has no metric scale (images, schematics).
   * @param {Array<number>} c
   * @return {number|null}
   */
  metersPerUnit(c) {
    return null;
  }

  /** @return {boolean} Whether the space is georeferenced. */
  get geographic() {
    return false;
  }

  /**
   * Replace the control points (given in data coordinates).
   * @param {Map<string, Array<number>>|Object<string, Array<number>>} points
   */
  setControlPoints(points) {
    const entries = points instanceof Map ? [...points] : Object.entries(points);
    this.controlPoints = new Map(entries.map(([k, c]) => [String(k), this.fromData(c)]));
    this.dispatchEvent(new Event('controlpoints'));
  }

  /**
   * Report a pointer position (internal coordinates) or null when the pointer
   * leaves. Adapters call this; Tinmap listens.
   * @param {Array<number>|null} coordinate
   * @param {string} [origin='pointer']
   */
  emitPointer(coordinate, origin = 'pointer') {
    this.dispatchEvent(new CustomEvent('pointer', { detail: { coordinate, origin } }));
  }

  /**
   * Draw (or with null, remove) something identified by key.
   * @param {string} key
   * @param {Drawable|null} drawable Geometry in internal coordinates.
   * @param {DrawStyle} [style]
   */
  draw(key, drawable, style) {}

  /**
   * Make sure a coordinate is visible (pan if needed). Optional.
   * @param {Array<number>} coordinate
   */
  reveal(coordinate) {}

  /** Release DOM listeners etc. */
  dispose() {}
}
