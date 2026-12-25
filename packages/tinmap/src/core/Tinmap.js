/**
 * @module tinmap/core/Tinmap
 *
 * Links any number of Spaces through shared control points. Every pair of
 * spaces with at least 3 common control points gets a TIN transformation
 * (PROJ tinshift compatible), usable in both directions. A position in one
 * space (pointer, geolocation, search result, ...) is shown in all others.
 */

import { TinShift, TinFile, localScale, ellipseRing } from 'tinshift';
import { buildTin, findFlippedTriangles } from 'tinshift/build';
import { circleRing, transformGeoJSON } from './geometry.js';

/**
 * Control points: point id -> {name?, <spaceId>: [x, y] (data coords), ...}.
 * Any array-valued property is a coordinate in the space with that id.
 * @typedef {Object<string, Object<string, *>>} ControlPoints
 */

/**
 * @typedef {Object} CircleOptions
 * @property {number} radius Radius in metres (ground distance).
 * @property {'exact'|'affine'} [mode='exact'] 'exact' transforms the circle
 *     point by point (shows the real, piecewise distortion); 'affine' uses the
 *     local affine map at the centre (a true ellipse, like the "5 minutes
 *     walk" circles on Tube maps).
 * @property {number} [segments=72]
 * @property {Array<string>} [origins=['pointer', 'search']] Which position
 *     origins get a circle.
 * @property {import('./Space.js').DrawStyle} [style] Changes to the circle
 *     style (default: the position's colour, dashed).
 */

/**
 * @typedef {Object} PointAtOptions
 * @property {boolean} [strict=false] Don't extrapolate outside the TINs
 *     (positions outside are not shown). Used for geolocation.
 * @property {number} [radius] Circle radius (m) for this position, e.g. the
 *     geolocation accuracy. Overrides the circle option.
 * @property {boolean} [reveal=false] Pan target spaces to show the position.
 */

/** Default styles per position origin. */
export const ORIGIN_STYLES = {
  pointer: { color: '#e6194b', fill: 'rgba(230,25,75,0.25)', radius: 8 },
  geolocation: { color: '#1e64dc', fill: 'rgba(30,100,220,0.3)', radius: 8 },
  search: { color: '#2a9d4b', fill: 'rgba(42,157,75,0.3)', radius: 9 },
  remote: { color: '#8e44ad', fill: 'rgba(142,68,173,0.3)', radius: 8 },
};

/**
 * @typedef {Object} Link
 * @property {string} a First space id (triangulation plane).
 * @property {string} b Second space id.
 * @property {Array<string>} ids Control point ids used, in vertex order.
 * @property {Object} tin TIN JSON (PROJ format, internal coordinates).
 * @property {TinShift} shift With the configured fallback strategy.
 * @property {TinShift} strict Without fallback.
 * @property {Array<number>} flipped Indices of flipped triangles.
 * @property {Object|null} tinB When the shared TIN folds, a second TIN
 *     triangulated on b's plane, used for b -> a (see `bidirectional`).
 * @property {TinShift|null} shiftB
 * @property {TinShift|null} strictB
 * @property {Array<number>} flippedB Flipped triangles of tinB.
 */

export class Tinmap extends EventTarget {
  /**
   * @param {Object} [options]
   * @param {Array<import('./Space.js').Space>} [options.spaces]
   * @param {ControlPoints} [options.controlPoints]
   * @param {'none'|'nearest_side'|'nearest_centroid'} [options.fallbackStrategy='nearest_side']
   *     How to extrapolate outside the area covered by control points.
   * @param {CircleOptions|null} [options.circle=null]
   * @param {Object<string, import('./Space.js').DrawStyle>} [options.styles]
   *     Styles per origin (merged with ORIGIN_STYLES).
   * @param {string|false} [options.channel=false] BroadcastChannel name to
   *     share positions with other windows/tabs.
   * @param {boolean} [options.markSource=false] Also draw the marker in the
   *     space the pointer is in.
   * @param {'auto'|'shared'|'separate'} [options.bidirectional='auto'] One
   *     TIN for both directions ('shared': exact inverses, like PROJ), or one
   *     triangulated on each side ('separate'), so both directions are
   *     unambiguous even when the mapping folds (schematic maps often do).
   *     'auto' uses separate TINs only when the shared one has folds.
   */
  constructor(options = {}) {
    super();
    /** @type {Array<import('./Space.js').Space>} */
    this.spaces = [];
    /** @type {Map<string, {name?: string, coords: Map<string, Array<number>>}>} */
    this.points = new Map();
    this.fallbackStrategy = options.fallbackStrategy ?? 'nearest_side';
    /** @type {CircleOptions|null} */
    this.circle = options.circle ?? null;
    this.styles = { ...ORIGIN_STYLES, ...(options.styles ?? {}) };
    this.markSource = options.markSource ?? false;
    this.bidirectional = options.bidirectional ?? 'auto';
    /** @private @type {Map<string, Link|null>} */
    this.links_ = new Map();
    /**
     * Current position per origin.
     * @type {Map<string, {spaceId: string, coordinate: Array<number>, options: PointAtOptions}>}
     */
    this.positions = new Map();
    /** @private @type {Map<string, Object>} */
    this.overlays_ = new Map();
    /** @private @type {Map<import('./Space.js').Space, function(Event): void>} */
    this.listeners_ = new Map();
    /** @private @type {Array<[string, string]>} */
    this.meshes_ = [];
    /** @private @type {BroadcastChannel|null} */
    this.channel_ = null;
    if (options.channel && typeof BroadcastChannel !== 'undefined') {
      this.channel_ = new BroadcastChannel(options.channel);
      this.channel_.onmessage = (e) => this.onRemote_(e.data);
    }
    if (options.controlPoints) this.setControlPoints(options.controlPoints);
    for (const s of options.spaces ?? []) this.addSpace(s);
  }

  // ---------------------------------------------------------------------
  // Spaces and control points

  /**
   * @param {string} id
   * @return {import('./Space.js').Space|undefined}
   */
  getSpace(id) {
    return this.spaces.find((s) => s.id === id);
  }

  /** @param {import('./Space.js').Space} space */
  addSpace(space) {
    if (this.getSpace(space.id)) throw new Error(`Duplicate space id ${space.id}`);
    this.spaces.push(space);
    const listener = (/** @type {*} */ e) => this.pointAt(space.id, e.detail.coordinate, e.detail.origin);
    space.addEventListener('pointer', listener);
    this.listeners_.set(space, listener);
    space.setControlPoints(this.pointsOf_(space.id));
    this.invalidate_();
  }

  /** @param {import('./Space.js').Space} space */
  removeSpace(space) {
    const i = this.spaces.indexOf(space);
    if (i < 0) return;
    this.spaces.splice(i, 1);
    space.removeEventListener('pointer', /** @type {*} */ (this.listeners_.get(space)));
    this.listeners_.delete(space);
    this.invalidate_();
  }

  /**
   * Replace all control points.
   * @param {ControlPoints} controlPoints
   */
  setControlPoints(controlPoints) {
    this.points.clear();
    for (const [pid, entry] of Object.entries(controlPoints)) {
      const coords = new Map();
      for (const [k, v] of Object.entries(entry)) {
        if (Array.isArray(v) && v.length >= 2 && v.every(Number.isFinite)) coords.set(k, v);
      }
      this.points.set(String(pid), { name: entry.name, coords });
    }
    for (const s of this.spaces) s.setControlPoints(this.pointsOf_(s.id));
    this.invalidate_();
  }

  /**
   * Set, move or (with null) remove one control point coordinate.
   * @param {string} pointId
   * @param {string} spaceId
   * @param {Array<number>|null} dataCoordinate
   * @param {string} [name]
   */
  setControlPoint(pointId, spaceId, dataCoordinate, name) {
    let p = this.points.get(pointId);
    if (!p) {
      p = { name, coords: new Map() };
      this.points.set(pointId, p);
    }
    if (name !== undefined) p.name = name;
    if (dataCoordinate) p.coords.set(spaceId, dataCoordinate);
    else p.coords.delete(spaceId);
    if (p.coords.size === 0 && !p.name) this.points.delete(pointId);
    const space = this.getSpace(spaceId);
    if (space) space.setControlPoints(this.pointsOf_(spaceId));
    this.invalidate_();
  }

  /**
   * Remove a control point from all spaces.
   * @param {string} pointId
   */
  removeControlPoint(pointId) {
    this.points.delete(pointId);
    for (const s of this.spaces) s.setControlPoints(this.pointsOf_(s.id));
    this.invalidate_();
  }

  /**
   * Control points in the file format (data coordinates).
   * @return {ControlPoints}
   */
  getControlPoints() {
    /** @type {ControlPoints} */
    const out = {};
    for (const [pid, p] of this.points) {
      /** @type {Object<string, *>} */
      const e = {};
      if (p.name) e.name = p.name;
      for (const [sid, c] of p.coords) e[sid] = c;
      out[pid] = e;
    }
    return out;
  }

  /**
   * @private
   * @param {string} spaceId
   * @return {Map<string, Array<number>>}
   */
  pointsOf_(spaceId) {
    const m = new Map();
    for (const [pid, p] of this.points) {
      const c = p.coords.get(spaceId);
      if (c) m.set(pid, c);
    }
    return m;
  }

  /** @private */
  invalidate_() {
    this.links_.clear();
    this.dispatchEvent(new Event('change'));
    this.refresh();
  }

  // ---------------------------------------------------------------------
  // Transformations

  /**
   * The TIN link between two spaces (built on demand), or null if they
   * share fewer than 3 control points.
   * @param {string} idA
   * @param {string} idB
   * @return {Link|null}
   */
  getLink(idA, idB) {
    const [a, b] = idA < idB ? [idA, idB] : [idB, idA];
    const key = a + '\u0000' + b;
    if (this.links_.has(key)) return /** @type {Link|null} */ (this.links_.get(key));
    const sa = this.getSpace(a);
    const sb = this.getSpace(b);
    /** @type {Link|null} */
    let link = null;
    if (sa && sb && a !== b) {
      const seenA = new Set();
      const seenB = new Set();
      /** @type {Array<{id: string, source: Array<number>, target: Array<number>}>} */
      const pts = [];
      for (const [pid, ca] of sa.controlPoints) {
        const cb = sb.controlPoints.get(pid);
        if (!cb) continue;
        // Duplicate positions would make degenerate triangles: keep the first.
        const ka = ca[0] + ',' + ca[1];
        const kb = cb[0] + ',' + cb[1];
        if (seenA.has(ka) || seenB.has(kb)) continue;
        seenA.add(ka);
        seenB.add(kb);
        pts.push({ id: pid, source: ca, target: cb });
      }
      if (pts.length >= 3) {
        const tin = buildTin(pts, { fallbackStrategy: this.fallbackStrategy, name: `${a} -> ${b}` });
        if (tin.triangles.length) {
          const [shift, strict] = this.shifts_(tin);
          const flipped = findFlippedTriangles(tin);
          link = { a, b, ids: pts.map((p) => p.id), tin, shift, strict, flipped, tinB: null, shiftB: null, strictB: null, flippedB: [] };
          if (this.bidirectional === 'separate' || (this.bidirectional === 'auto' && flipped.length)) {
            const tinB = buildTin(pts, { fallbackStrategy: this.fallbackStrategy, name: `${b} -> ${a}`, triangulateOn: 'target' });
            if (tinB.triangles.length) {
              [link.shiftB, link.strictB] = this.shifts_(tinB);
              link.tinB = tinB;
              link.flippedB = findFlippedTriangles(tinB);
            }
          }
        }
      }
    }
    this.links_.set(key, link);
    return link;
  }

  /**
   * @private
   * @param {Object} tin
   * @return {[TinShift, TinShift]} With fallback, and strict (no fallback).
   */
  shifts_(tin) {
    const file = TinFile.parse(tin);
    const strictFile = Object.assign(Object.create(TinFile.prototype), file, { fallbackStrategy: 'none' });
    return [new TinShift(file), new TinShift(strictFile)];
  }

  /**
   * Transform an internal coordinate from one space to another.
   * @param {string} fromId
   * @param {string} toId
   * @param {Array<number>} coordinate
   * @param {boolean} [strict=false] No extrapolation outside the TIN.
   * @return {Array<number>|null}
   */
  transform(fromId, toId, coordinate, strict = false) {
    if (fromId === toId) return coordinate.slice();
    const link = this.getLink(fromId, toId);
    if (!link) return null;
    if (fromId === link.a) return (strict ? link.strict : link.shift).forward(coordinate);
    const t = (strict ? link.strictB : link.shiftB) ?? (strict ? link.strict : link.shift);
    return t.inverse(coordinate);
  }

  /**
   * Local affine transform between two spaces at a coordinate.
   * @param {string} fromId
   * @param {string} toId
   * @param {Array<number>} coordinate
   * @return {Array<number>|null} [a, b, c, d, e, f] (see tinshift/affine).
   */
  affine(fromId, toId, coordinate) {
    if (fromId === toId) return [1, 0, 0, 0, 1, 0];
    const link = this.getLink(fromId, toId);
    if (!link) return null;
    if (fromId === link.a) return link.shift.affine(coordinate[0], coordinate[1], true);
    return (link.shiftB ?? link.shift).affine(coordinate[0], coordinate[1], false);
  }

  /**
   * Local scale between two spaces at a coordinate: how much the target
   * stretches the source, per direction.
   * @param {string} fromId
   * @param {string} toId
   * @param {Array<number>} coordinate
   * @return {import('tinshift').LocalScale|null}
   */
  localScale(fromId, toId, coordinate) {
    const m = this.affine(fromId, toId, coordinate);
    return m ? localScale(m) : null;
  }

  /**
   * Average linear scale from one space to another over the whole TIN
   * (square root of the area ratio). Divide a local scale by it to see where
   * a schematic is stretched or squeezed compared to the whole map.
   * @param {string} fromId
   * @param {string} toId
   * @return {number|null}
   */
  averageScale(fromId, toId) {
    const link = this.getLink(fromId, toId);
    if (!link) return null;
    const tin = fromId === link.b && link.tinB ? link.tinB : link.tin;
    const area = (/** @type {Array<number>} */ t, /** @type {number} */ col) => {
      const [p, q, r] = t.map((k) => tin.vertices[k]);
      return Math.abs((q[col] - p[col]) * (r[col + 1] - p[col + 1]) - (q[col + 1] - p[col + 1]) * (r[col] - p[col]));
    };
    let src = 0;
    let dst = 0;
    for (const t of tin.triangles) {
      src += area(t, 0);
      dst += area(t, 2);
    }
    const ratio = fromId === link.a ? dst / src : src / dst;
    return Math.sqrt(ratio);
  }

  /**
   * Transform GeoJSON from one space to another. Input in data coordinates
   * of the source space, output in internal coordinates of the target.
   * @param {string} fromId
   * @param {string} toId
   * @param {Object} geojson
   * @param {Object} [options]
   * @param {number} [options.densify] Max segment length in source internal
   *     units (default: about 1/200 of the source control point extent).
   * @param {boolean} [options.strict=false]
   * @return {Object} FeatureCollection
   */
  transformGeoJSON(fromId, toId, geojson, options = {}) {
    const from = /** @type {import('./Space.js').Space} */ (this.getSpace(fromId));
    const densifyLen = options.densify ?? this.defaultDensify_(from);
    const internal = transformGeoJSON(geojson, (c) => from.fromData(c));
    return transformGeoJSON(internal, (c) => this.transform(fromId, toId, c, options.strict), densifyLen);
  }

  /**
   * @private
   * @param {import('./Space.js').Space} space
   * @return {number}
   */
  defaultDensify_(space) {
    let minx = Infinity;
    let miny = Infinity;
    let maxx = -Infinity;
    let maxy = -Infinity;
    for (const [x, y] of space.controlPoints.values()) {
      minx = Math.min(minx, x);
      miny = Math.min(miny, y);
      maxx = Math.max(maxx, x);
      maxy = Math.max(maxy, y);
    }
    const size = Math.max(maxx - minx, maxy - miny);
    return Number.isFinite(size) && size > 0 ? size / 200 : 0;
  }

  // ---------------------------------------------------------------------
  // Positions

  /**
   * Show a position from one space in all spaces.
   * @param {string} spaceId Space the coordinate is in.
   * @param {Array<number>|null} coordinate Internal coordinate, or null to
   *     clear this origin.
   * @param {string} [origin='pointer'] e.g. 'pointer', 'geolocation', 'search'.
   * @param {PointAtOptions} [options]
   */
  pointAt(spaceId, coordinate, origin = 'pointer', options = {}) {
    if (coordinate) this.positions.set(origin, { spaceId, coordinate, options });
    else this.positions.delete(origin);
    this.render_(origin);
    if (this.channel_ && origin !== 'remote') {
      const space = this.getSpace(spaceId);
      this.channel_.postMessage({
        spaceId,
        origin,
        data: coordinate && space ? space.toData(coordinate) : null,
      });
    }
  }

  /**
   * Show a position given in data coordinates of a space.
   * @param {string} spaceId
   * @param {Array<number>|null} dataCoordinate
   * @param {string} [origin='search']
   * @param {PointAtOptions} [options]
   */
  pointAtData(spaceId, dataCoordinate, origin = 'search', options = {}) {
    const s = this.getSpace(spaceId);
    if (!s) return;
    this.pointAt(spaceId, dataCoordinate ? s.fromData(dataCoordinate) : null, origin, options);
  }

  /**
   * Show a geographic position [lon, lat] in all spaces (uses the first
   * georeferenced space).
   * @param {Array<number>|null} lonLat
   * @param {string} [origin='geolocation']
   * @param {PointAtOptions} [options]
   */
  pointAtLonLat(lonLat, origin = 'geolocation', options = {}) {
    const g = this.spaces.find((s) => s.geographic);
    if (!g) return;
    this.pointAt(g.id, lonLat ? g.fromLonLat(lonLat) : null, origin, options);
  }

  /**
   * @private
   * @param {*} msg
   */
  onRemote_(msg) {
    if (!msg || typeof msg.spaceId !== 'string') return;
    const s = this.getSpace(msg.spaceId);
    if (!s) return;
    this.pointAt(msg.spaceId, msg.data ? s.fromData(msg.data) : null, 'remote');
  }

  /** Redraw all positions, overlays and meshes (e.g. after control point changes). */
  refresh() {
    for (const origin of new Set([...this.positions.keys()])) this.render_(origin);
    for (const key of this.overlays_.keys()) this.renderOverlay_(key);
    this.renderMeshes_();
  }

  /**
   * @private
   * @param {string} origin
   */
  render_(origin) {
    const pos = this.positions.get(origin);
    const style = this.styles[origin] ?? this.styles.pointer;
    if (!pos) {
      for (const s of this.spaces) {
        s.draw(origin, null);
        s.draw(origin + ':circle', null);
      }
      this.dispatchEvent(new CustomEvent('position', { detail: { origin, source: null, coordinates: {}, scales: {} } }));
      return;
    }
    const { spaceId, coordinate, options } = pos;
    /** @type {Object<string, Array<number>|null>} */
    const coords = {};
    /** @type {Object<string, *>} */
    const scales = {};
    for (const s of this.spaces) {
      const c = this.transform(spaceId, s.id, coordinate, options.strict);
      coords[s.id] = c;
      if (s.id !== spaceId && c) scales[s.id] = this.localScale(spaceId, s.id, coordinate);
      const show = c && (s.id !== spaceId || this.markSource || origin !== 'pointer');
      s.draw(origin, show ? { type: 'Point', coordinates: c } : null, style);
      if (c && options.reveal && s.id !== spaceId) s.reveal(c);
    }
    this.renderCircle_(origin, coords, options, style);
    this.dispatchEvent(new CustomEvent('position', { detail: { origin, source: spaceId, coordinates: coords, scales } }));
  }

  /**
   * @private
   * @param {string} origin
   * @param {Object<string, Array<number>|null>} coords
   * @param {PointAtOptions} options
   * @param {import('./Space.js').DrawStyle} style
   */
  renderCircle_(origin, coords, options, style) {
    const circle = this.circle;
    const radius = options.radius ?? (circle && (circle.origins ?? ['pointer', 'search']).includes(origin) ? circle.radius : 0);
    // A metric space to define the circle in: the source if metric, else the
    // first metric space the position maps into.
    const metric = radius > 0 ? this.spaces.find((s) => coords[s.id] && s.metersPerUnit(/** @type {*} */ (coords[s.id]))) : null;
    if (!metric) {
      for (const s of this.spaces) s.draw(origin + ':circle', null);
      return;
    }
    const center = /** @type {Array<number>} */ (coords[metric.id]);
    const r = radius / /** @type {number} */ (metric.metersPerUnit(center));
    const segments = circle?.segments ?? 72;
    const ring = circleRing(center, r, segments);
    const mode = circle?.mode ?? 'exact';
    const circleStyle = { ...style, radius: 0, width: 2, fill: style.fill, dash: [6, 4], ...circle?.style };
    for (const s of this.spaces) {
      /** @type {Array<Array<number>>|null} */
      let out = null;
      if (s === metric) {
        out = ring;
      } else if (mode === 'affine') {
        const m = this.affine(metric.id, s.id, center);
        out = m ? ellipseRing(m, center, r, r, segments) : null;
      } else {
        const t = ring.map((c) => this.transform(metric.id, s.id, c, options.strict));
        out = t.every(Boolean) ? /** @type {Array<Array<number>>} */ (t) : null;
      }
      s.draw(origin + ':circle', out ? { type: 'Polygon', coordinates: [out] } : null, circleStyle);
    }
  }

  // ---------------------------------------------------------------------
  // Overlays and meshes

  /**
   * Show GeoJSON features from one space in other spaces (e.g. ski pistes
   * from OpenStreetMap drawn on an illustrated piste map).
   * @param {string} key
   * @param {Object} options
   * @param {string} options.from Space id the data belongs to.
   * @param {Object} options.geojson In data coordinates of that space.
   * @param {Array<string>} [options.to] Target space ids (default: all others).
   * @param {boolean} [options.inSource=false] Also draw it in the source space.
   * @param {import('./Space.js').DrawStyle} [options.style]
   * @param {Object<string, import('./Space.js').DrawStyle>} [options.styles]
   *     Per-space changes to the style, e.g. `{ski: {showNames: false}}`.
   * @param {number} [options.densify]
   * @param {boolean} [options.strict=true] Drop parts outside the TIN.
   */
  addOverlay(key, options) {
    this.overlays_.set(key, options);
    this.renderOverlay_(key);
  }

  /** @param {string} key */
  removeOverlay(key) {
    this.overlays_.delete(key);
    for (const s of this.spaces) s.draw('overlay:' + key, null);
  }

  /**
   * @private
   * @param {string} key
   */
  renderOverlay_(key) {
    const o = this.overlays_.get(key);
    if (!o) return;
    const from = this.getSpace(o.from);
    for (const s of this.spaces) {
      let fc = null;
      if (s.id === o.from) {
        if (o.inSource && from) fc = transformGeoJSON(o.geojson, (c) => from.fromData(c));
      } else if (!o.to || o.to.includes(s.id)) {
        fc = this.transformGeoJSON(o.from, s.id, o.geojson, { densify: o.densify, strict: o.strict ?? true });
      }
      s.draw('overlay:' + key, fc, { ...o.style, ...o.styles?.[s.id] });
    }
  }

  /**
   * Show the triangulation of the link between two spaces in both of them.
   * Flipped (folded) triangles are drawn in red.
   * @param {string} idA
   * @param {string} idB
   */
  showMesh(idA, idB) {
    if (!this.meshes_.some(([a, b]) => a === idA && b === idB)) this.meshes_.push([idA, idB]);
    this.renderMeshes_();
  }

  /** Hide all meshes. */
  hideMeshes() {
    for (const [a, b] of this.meshes_) {
      for (const id of [a, b]) {
        const s = this.getSpace(id);
        if (s) {
          s.draw(`mesh:${a}:${b}`, null);
          s.draw(`mesh:${a}:${b}:flipped`, null);
        }
      }
    }
    this.meshes_ = [];
  }

  /** @private */
  renderMeshes_() {
    for (const [idA, idB] of this.meshes_) {
      const link = this.getLink(idA, idB);
      for (const id of [idA, idB]) {
        const s = this.getSpace(id);
        if (!s) continue;
        if (!link) {
          s.draw(`mesh:${idA}:${idB}`, null);
          s.draw(`mesh:${idA}:${idB}:flipped`, null);
          continue;
        }
        const col = id === link.a ? 0 : 2;
        // Show the TIN used when the pointer is in this space.
        const tin = id === link.b && link.tinB ? link.tinB : link.tin;
        const flipped = new Set(tin === link.tinB ? link.flippedB : link.flipped);
        const ok = [];
        const bad = [];
        tin.triangles.forEach((/** @type {Array<number>} */ t, /** @type {number} */ i) => {
          const ring = [t[0], t[1], t[2], t[0]].map((k) => [tin.vertices[k][col], tin.vertices[k][col + 1]]);
          (flipped.has(i) ? bad : ok).push(ring);
        });
        s.draw(`mesh:${idA}:${idB}`, { type: 'MultiLineString', coordinates: ok }, { color: 'rgba(40,40,40,0.45)', width: 1, zIndex: -1 });
        s.draw(
          `mesh:${idA}:${idB}:flipped`,
          bad.length ? { type: 'MultiPolygon', coordinates: bad.map((r) => [r]) } : null,
          { color: '#d00', fill: 'rgba(220,0,0,0.25)', width: 2, zIndex: -1 },
        );
      }
    }
  }

  /** Stop listening to spaces and close the broadcast channel. */
  dispose() {
    for (const s of [...this.spaces]) this.removeSpace(s);
    if (this.channel_) this.channel_.close();
  }
}
