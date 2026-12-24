/**
 * @module tinmap/leaflet
 *
 * Leaflet spaces: a geographic map (internal coordinates: EPSG:3857 metres)
 * and an image in a CRS.Simple map (internal: pixels, y up; data: pixels
 * from the top-left, y down).
 *
 * Works with Leaflet 1.9 and 2.x (only classes are used, no factories).
 */

import * as L from 'leaflet';
import { Space } from '../core/Space.js';

/**
 * Base class: drawing and pointer handling for a Leaflet map.
 */
export class LeafletSpace extends Space {
  /**
   * @param {Object} options
   * @param {string} options.id
   * @param {string} [options.name]
   * @param {L.Map} options.map
   * @param {boolean} [options.pointer=true]
   */
  constructor(options) {
    super(options);
    /** @type {L.Map} */
    this.map = options.map;
    /** @private @type {Map<string, L.Layer>} */
    this.layers_ = new Map();
    /** @private @type {Array<function(): void>} */
    this.unlisten_ = [];
    if (options.pointer !== false) {
      const move = (/** @type {*} */ e) => this.emitPointer(this.fromLatLng(e.latlng));
      const out = () => this.emitPointer(null);
      this.map.on('mousemove', move);
      this.map.on('click', move);
      this.map.on('mouseout', out);
      this.unlisten_.push(() => this.map.off('mousemove', move).off('click', move).off('mouseout', out));
    }
  }

  /**
   * Leaflet LatLng to internal coordinates.
   * @param {L.LatLng} latlng
   * @return {Array<number>}
   */
  fromLatLng(latlng) {
    throw new Error('abstract');
  }

  /**
   * Internal coordinates to Leaflet LatLng.
   * @param {Array<number>} c
   * @return {L.LatLng}
   */
  toLatLng(c) {
    throw new Error('abstract');
  }

  /**
   * @param {string} key
   * @param {import('../core/Space.js').Drawable|null} drawable
   * @param {import('../core/Space.js').DrawStyle} [style]
   */
  draw(key, drawable, style = {}) {
    const old = this.layers_.get(key);
    if (old) {
      this.map.removeLayer(old);
      this.layers_.delete(key);
    }
    if (!drawable) return;
    const color = style.color ?? '#e6194b';
    const pathOptions = {
      color,
      weight: style.width ?? 2,
      dashArray: style.dash ? style.dash.join(' ') : undefined,
      fillColor: style.fill ?? color,
      fillOpacity: style.fill ? 1 : 0,
      interactive: false,
    };
    const layer = new L.GeoJSON(/** @type {*} */ (drawable), {
      coordsToLatLng: (/** @type {Array<number>} */ c) => this.toLatLng(c),
      style: () => pathOptions,
      pointToLayer: (/** @type {*} */ feature, /** @type {L.LatLng} */ latlng) => {
        const m = new L.CircleMarker(latlng, {
          ...pathOptions,
          radius: style.radius ?? 7,
          weight: style.width ?? 2.5,
          fillColor: style.fill ?? 'rgba(255,255,255,0.6)',
          fillOpacity: 1,
        });
        const label = style.label ?? (style.showNames !== false ? feature?.properties?.name : undefined);
        if (label) m.bindTooltip(label, { permanent: true, direction: 'top', className: 'tinmap-label' });
        return m;
      },
    });
    layer.addTo(this.map);
    this.layers_.set(key, layer);
  }

  /** @param {Array<number>} coordinate */
  reveal(coordinate) {
    const ll = this.toLatLng(coordinate);
    if (!this.map.getBounds().contains(ll)) this.map.panTo(ll);
  }

  dispose() {
    for (const u of this.unlisten_) u();
    for (const l of this.layers_.values()) this.map.removeLayer(l);
  }
}

export class LeafletMapSpace extends LeafletSpace {
  /**
   * @param {Object} options
   * @param {string} options.id
   * @param {string} [options.name]
   * @param {L.Map} [options.map] Existing map, or:
   * @param {HTMLElement|string} [options.target]
   * @param {Array<number>} [options.center=[0, 0]] [lon, lat]
   * @param {number} [options.zoom=2]
   * @param {boolean} [options.pointer=true]
   */
  constructor(options) {
    let map = options.map;
    if (!map) {
      const c = options.center ?? [0, 0];
      map = new L.Map(/** @type {*} */ (options.target), { center: [c[1], c[0]], zoom: options.zoom ?? 2 });
      new L.TileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      }).addTo(map);
    }
    super({ ...options, map });
  }

  get geographic() {
    return true;
  }

  /** @param {L.LatLng} latlng */
  fromLatLng(latlng) {
    const p = L.CRS.EPSG3857.project(latlng);
    return [p.x, p.y];
  }

  /** @param {Array<number>} c */
  toLatLng(c) {
    return L.CRS.EPSG3857.unproject(new L.Point(c[0], c[1]));
  }

  /** @param {Array<number>} c */
  fromData(c) {
    return this.fromLatLng(new L.LatLng(c[1], c[0]));
  }

  /** @param {Array<number>} c */
  toData(c) {
    const ll = this.toLatLng(c);
    return [ll.lng, ll.lat];
  }

  /** @param {Array<number>} c */
  fromLonLat(c) {
    return this.fromData(c);
  }

  /** @param {Array<number>} c */
  toLonLat(c) {
    return this.toData(c);
  }

  /** @param {Array<number>} c */
  metersPerUnit(c) {
    // Web Mercator metres are stretched by 1/cos(latitude).
    return Math.cos((this.toLatLng(c).lat * Math.PI) / 180);
  }
}

export class LeafletImageSpace extends LeafletSpace {
  /**
   * @param {Object} options
   * @param {string} options.id
   * @param {string} [options.name]
   * @param {string} options.url
   * @param {Array<number>} options.size [width, height]
   * @param {HTMLElement|string} options.target
   * @param {string} [options.attribution]
   * @param {boolean} [options.pointer=true]
   */
  constructor(options) {
    const [w, h] = options.size;
    const map = new L.Map(/** @type {*} */ (options.target), {
      crs: L.CRS.Simple,
      minZoom: -6,
      maxZoom: 6,
      zoomSnap: 0.25,
    });
    const bounds = new L.LatLngBounds([0, 0], [h, w]);
    new L.ImageOverlay(options.url, bounds, { attribution: options.attribution }).addTo(map);
    map.fitBounds(bounds);
    super({ ...options, map });
    /** @type {Array<number>} */
    this.size = options.size;
  }

  /** @param {L.LatLng} latlng */
  fromLatLng(latlng) {
    return [latlng.lng, latlng.lat];
  }

  /** @param {Array<number>} c */
  toLatLng(c) {
    return new L.LatLng(c[1], c[0]);
  }

  /** @param {Array<number>} c */
  fromData(c) {
    return [c[0], this.size[1] - c[1]];
  }

  /** @param {Array<number>} c */
  toData(c) {
    return [c[0], this.size[1] - c[1]];
  }
}
