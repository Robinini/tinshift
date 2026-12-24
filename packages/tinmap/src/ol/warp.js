/**
 * @module tinmap/ol/warp
 *
 * Show a geographic layer (OpenStreetMap by default) warped into an image
 * space, e.g. the street map bent to fit the Tube map. Uses OpenLayers'
 * raster reprojection with the TIN as the projection transform.
 */

import TileLayer from 'ol/layer/Tile.js';
import OSM from 'ol/source/OSM.js';
import { addCoordinateTransforms, toLonLat, fromLonLat } from 'ol/proj.js';

/**
 * @param {import('../core/Tinmap.js').Tinmap} tinmap
 * @param {import('./OlImageSpace.js').OlImageSpace} imageSpace
 * @param {import('./OlMapSpace.js').OlMapSpace} mapSpace
 * @param {Object} [options]
 * @param {import('ol/source/Tile.js').default} [options.source] Default OSM.
 * @param {number} [options.opacity=0.5]
 * @return {{layer: TileLayer<*>, remove: function(): void}}
 */
export function addWarpedLayer(tinmap, imageSpace, mapSpace, options = {}) {
  const imgProj = imageSpace.projection;
  const mapProj = mapSpace.projection;
  const bad = [NaN, NaN];
  const toMap = (/** @type {Array<number>} */ c) => tinmap.transform(imageSpace.id, mapSpace.id, c) ?? bad;
  const toImg = (/** @type {Array<number>} */ c) => tinmap.transform(mapSpace.id, imageSpace.id, c) ?? bad;
  addCoordinateTransforms(imgProj, mapProj, toMap, toImg);
  if (mapProj.getCode() !== 'EPSG:4326') {
    addCoordinateTransforms(
      imgProj,
      'EPSG:4326',
      (c) => toLonLat(toMap(c), mapProj),
      (ll) => toImg(fromLonLat(ll, mapProj)),
    );
  }
  const source = options.source ?? new OSM();
  const layer = new TileLayer({ source, opacity: options.opacity ?? 0.5, zIndex: 1 });
  imageSpace.map.addLayer(layer);
  const onChange = () => source.refresh();
  tinmap.addEventListener('change', onChange);
  return {
    layer,
    remove() {
      tinmap.removeEventListener('change', onChange);
      imageSpace.map.removeLayer(layer);
    },
  };
}
