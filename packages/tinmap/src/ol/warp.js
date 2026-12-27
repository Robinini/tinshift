/**
 * @module tinmap/ol/warp
 *
 * Raster warping with OpenLayers' raster reprojection, using the TIN as the
 * projection transform between an image space and a map space:
 *
 * - addWarpedLayer: a geographic layer (OpenStreetMap, aerial imagery, …)
 *   bent to fit the picture, e.g. the street map on the Tube map.
 * - addWarpedImage: the picture bent to fit the map, e.g. the Tube map
 *   drawn over the streets.
 *
 * OpenLayers reprojects rasters by cutting them into triangles and drawing
 * each with an affine transform. Inside a TIN triangle the transformation is
 * affine too, so the result is exact up to `reprojectionErrorThreshold`.
 */

import TileLayer from 'ol/layer/Tile.js';
import ImageLayer from 'ol/layer/Image.js';
import OSM from 'ol/source/OSM.js';
import Static from 'ol/source/ImageStatic.js';
import { addCoordinateTransforms, toLonLat, fromLonLat } from 'ol/proj.js';

/**
 * @typedef {Object} WarpHandle
 * @property {import('ol/layer/Layer.js').default} layer
 * @property {function(): void} remove
 */

const BAD = [NaN, NaN];

/**
 * Register the TIN as the transform between the image projection and the map
 * projection (and EPSG:4326, which OpenLayers uses for some checks).
 * @param {import('../core/Tinmap.js').Tinmap} tinmap
 * @param {import('./OlImageSpace.js').OlImageSpace} imageSpace
 * @param {import('./OlMapSpace.js').OlMapSpace} mapSpace
 * @param {boolean} clip Only inside the control points (no extrapolation).
 */
export function registerWarpTransforms(tinmap, imageSpace, mapSpace, clip) {
  const imgProj = imageSpace.projection;
  const mapProj = mapSpace.projection;
  const toMap = (/** @type {Array<number>} */ c) => tinmap.transform(imageSpace.id, mapSpace.id, c, clip) ?? BAD;
  const toImg = (/** @type {Array<number>} */ c) => tinmap.transform(mapSpace.id, imageSpace.id, c, clip) ?? BAD;
  addCoordinateTransforms(imgProj, mapProj, toMap, toImg);
  if (mapProj.getCode() !== 'EPSG:4326') {
    addCoordinateTransforms(
      imgProj,
      'EPSG:4326',
      (c) => toLonLat(toMap(c), mapProj),
      (ll) => toImg(fromLonLat(ll, mapProj)),
    );
  }
}

/**
 * Show a geographic tile layer warped into an image space.
 * @param {import('../core/Tinmap.js').Tinmap} tinmap
 * @param {import('./OlImageSpace.js').OlImageSpace} imageSpace
 * @param {import('./OlMapSpace.js').OlMapSpace} mapSpace
 * @param {Object} [options]
 * @param {import('ol/source/Tile.js').default} [options.source] Default OSM.
 *     Any tile source in a projection OpenLayers knows (e.g. SWISSIMAGE WMTS).
 * @param {number} [options.opacity=0.5]
 * @param {boolean} [options.clip=false] Only draw the area surrounded by
 *     control points. Otherwise the outer triangles are extended outwards
 *     (`fallbackStrategy`), which can be badly stretched.
 * @param {number} [options.zIndex=1]
 * @return {WarpHandle}
 */
export function addWarpedLayer(tinmap, imageSpace, mapSpace, options = {}) {
  registerWarpTransforms(tinmap, imageSpace, mapSpace, !!options.clip);
  const source = options.source ?? new OSM();
  const layer = new TileLayer({ source, opacity: options.opacity ?? 0.5, zIndex: options.zIndex ?? 1 });
  imageSpace.map.addLayer(layer);
  return keepUpToDate(tinmap, imageSpace.map, layer, () => source.refresh());
}

/**
 * Show the picture of an image space warped onto a map space.
 * @param {import('../core/Tinmap.js').Tinmap} tinmap
 * @param {import('./OlImageSpace.js').OlImageSpace} imageSpace
 * @param {import('./OlMapSpace.js').OlMapSpace} mapSpace
 * @param {Object} [options]
 * @param {number} [options.opacity=0.7]
 * @param {boolean} [options.clip=true] Only draw the part surrounded by
 *     control points.
 * @param {string} [options.url] Default: the image space's picture.
 * @param {number} [options.zIndex=1]
 * @return {WarpHandle}
 */
export function addWarpedImage(tinmap, imageSpace, mapSpace, options = {}) {
  registerWarpTransforms(tinmap, imageSpace, mapSpace, options.clip !== false);
  const layer = new ImageLayer({ opacity: options.opacity ?? 0.7, zIndex: options.zIndex ?? 1 });
  const makeSource = () =>
    new Static({
      url: options.url ?? imageSpace.url,
      projection: imageSpace.projection,
      imageExtent: [0, 0, imageSpace.size[0], imageSpace.size[1]],
      imageLoadFunction: options.url ? undefined : imageSpace.imageLoadFunction,
    });
  layer.setSource(makeSource());
  mapSpace.map.addLayer(layer);
  // A static image is reprojected once; make a new source when the points change.
  return keepUpToDate(tinmap, mapSpace.map, layer, () => layer.setSource(makeSource()));
}

/**
 * @param {import('../core/Tinmap.js').Tinmap} tinmap
 * @param {import('ol/Map.js').default} map
 * @param {import('ol/layer/Layer.js').default} layer
 * @param {function(): void} onChange
 * @return {WarpHandle}
 */
function keepUpToDate(tinmap, map, layer, onChange) {
  tinmap.addEventListener('change', onChange);
  return {
    layer,
    remove() {
      tinmap.removeEventListener('change', onChange);
      map.removeLayer(layer);
    },
  };
}
