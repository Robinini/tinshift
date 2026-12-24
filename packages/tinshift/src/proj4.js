/**
 * @module tinshift/proj4
 *
 * Makes TIN based "projections" available in proj4js, and so in everything
 * that uses proj4js: OpenLayers (`ol/proj/proj4` `register()`), Leaflet
 * (Proj4Leaflet), Turf, etc.
 *
 * A tinshift CRS is defined on top of a base CRS: coordinates are projected
 * to the base CRS first (it is the TIN's input CRS), then shifted by the TIN.
 *
 * ```js
 * import proj4 from 'proj4';
 * import { register, addTin } from 'tinshift/proj4';
 *
 * register(proj4);
 * addTin('tube', tinJson);          // or a TinShift instance
 * proj4.defs('TUBE', '+proj=tinshift +tin=tube +base=EPSG:3857');
 * proj4('EPSG:4326', 'TUBE', [-0.1246, 51.5085]); // schematic coordinates
 * ```
 *
 * Datum and prime meridian are taken from the base CRS. The TIN's output
 * coordinates are used as is (no unit conversion).
 */

import { TinShift } from './tinshift.js';

const R2D = 180 / Math.PI;
const D2R = Math.PI / 180;

/** @type {Map<string, TinShift>} */
const tins = new Map();

/**
 * Store a TIN under a key, for use as `+tin=<key>` in proj4 definitions
 * (like `proj4.nadgrid()` for grids).
 * @param {string} key
 * @param {TinShift|string|Object} tin TinShift instance or TIN JSON.
 * @return {TinShift}
 */
export function addTin(key, tin) {
  const t = tin instanceof TinShift ? tin : TinShift.fromJSON(tin);
  tins.set(key, t);
  return t;
}

/**
 * @param {string} key
 * @return {TinShift|undefined}
 */
export function getTin(key) {
  return tins.get(key);
}

/**
 * Register the `tinshift` projection with a proj4 instance.
 * @param {*} proj4 The proj4 function (default export of 'proj4').
 */
export function register(proj4) {
  if (proj4.Proj.projections.get('tinshift')) return;
  proj4.Proj.projections.add({
    names: ['tinshift', 'TINShift'],

    /** @this {*} */
    init() {
      if (!this.tin || !tins.has(this.tin)) {
        throw new Error(`tinshift: unknown +tin=${this.tin}. Call addTin('${this.tin}', ...) first.`);
      }
      this.tinshift = tins.get(this.tin);
      const baseDef = this.base || this.tinshift.inputCRS;
      if (!baseDef) {
        throw new Error('tinshift: +base=<crs> needed (the TIN has no input_crs)');
      }
      const base = proj4.Proj(baseDef);
      this.baseProj = base;
      // Geodetic properties come from the base CRS, so that proj4's datum
      // handling treats this CRS like the base.
      for (const k of ['datum', 'datumCode', 'datum_params', 'a', 'b', 'rf', 'es', 'e', 'ep2', 'sphere', 'ellps', 'from_greenwich']) {
        this[k] = base[k];
      }
    },

    /**
     * Geographic (radians) to TIN target coordinates.
     * @this {*}
     * @param {{x: number, y: number, z?: number}} p
     */
    forward(p) {
      const base = this.baseProj;
      let x;
      let y;
      if (base.projName === 'longlat') {
        x = p.x * R2D;
        y = p.y * R2D;
      } else {
        const q = base.forward({ x: p.x, y: p.y, z: p.z });
        if (!q) return null;
        x = base.to_meter ? q.x / base.to_meter : q.x;
        y = base.to_meter ? q.y / base.to_meter : q.y;
      }
      const r = this.tinshift.forward(p.z === undefined ? [x, y] : [x, y, p.z]);
      if (!r) return null;
      return r.length > 2 ? { x: r[0], y: r[1], z: r[2] } : { x: r[0], y: r[1] };
    },

    /**
     * TIN target coordinates to geographic (radians).
     * @this {*}
     * @param {{x: number, y: number, z?: number}} p
     */
    inverse(p) {
      const base = this.baseProj;
      const r = this.tinshift.inverse(p.z === undefined ? [p.x, p.y] : [p.x, p.y, p.z]);
      if (!r) return null;
      const z = r.length > 2 ? r[2] : p.z;
      if (base.projName === 'longlat') {
        return { x: r[0] * D2R, y: r[1] * D2R, z };
      }
      const m = base.to_meter || 1;
      return base.inverse({ x: r[0] * m, y: r[1] * m, z });
    },
  });
}
