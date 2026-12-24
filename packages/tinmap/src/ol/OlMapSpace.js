/**
 * @module tinmap/ol/OlMapSpace
 *
 * A geographic OpenLayers map (OpenStreetMap by default). Control points and
 * overlays use [lon, lat]; internally the view projection (EPSG:3857 by
 * default) is used.
 */

import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import OSM from 'ol/source/OSM.js';
import { fromLonLat, toLonLat, getPointResolution } from 'ol/proj.js';
import { OlSpace } from './OlSpace.js';

/**
 * @typedef {Object} OlMapSpaceOptions
 * @property {string} id
 * @property {string} [name]
 * @property {import('ol/Map.js').default} [map] Existing map, or:
 * @property {HTMLElement|string} [target] Element to create a map in.
 * @property {Array<number>} [center=[0, 0]] [lon, lat]
 * @property {number} [zoom=2]
 * @property {string} [projection='EPSG:3857'] View projection (any projection
 *     known to OpenLayers, e.g. 'EPSG:4326' or one registered via proj4).
 * @property {Array<import('ol/layer/Base.js').default>} [layers] Default: OSM.
 * @property {boolean} [pointer=true]
 */

export class OlMapSpace extends OlSpace {
  /** @param {OlMapSpaceOptions} options */
  constructor(options) {
    const map =
      options.map ??
      new Map({
        target: options.target,
        layers: options.layers ?? [new TileLayer({ source: new OSM() })],
        view: new View({
          projection: options.projection ?? 'EPSG:3857',
          center: fromLonLat(options.center ?? [0, 0], options.projection ?? 'EPSG:3857'),
          zoom: options.zoom ?? 2,
        }),
      });
    super({ ...options, map });
  }

  /** @return {import('ol/proj/Projection.js').default} */
  get projection() {
    return this.map.getView().getProjection();
  }

  get geographic() {
    return true;
  }

  /** @param {Array<number>} c */
  fromData(c) {
    return fromLonLat(c, this.projection);
  }

  /** @param {Array<number>} c */
  toData(c) {
    return toLonLat(c, this.projection);
  }

  /** @param {Array<number>} c */
  fromLonLat(c) {
    return fromLonLat(c, this.projection);
  }

  /** @param {Array<number>} c */
  toLonLat(c) {
    return toLonLat(c, this.projection);
  }

  /** @param {Array<number>} c */
  metersPerUnit(c) {
    return getPointResolution(this.projection, 1, c, 'm');
  }
}
