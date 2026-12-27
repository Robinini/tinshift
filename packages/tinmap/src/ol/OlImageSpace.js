/**
 * @module tinmap/ol/OlImageSpace
 *
 * An image (photo, scan, SVG schematic) in a zoomable OpenLayers view.
 * Data coordinates are image pixels from the top-left corner (y down), as in
 * image editors; for SVG, use viewBox units and set `size` to the viewBox
 * size.
 */

import Map from 'ol/Map.js';
import View from 'ol/View.js';
import ImageLayer from 'ol/layer/Image.js';
import Static from 'ol/source/ImageStatic.js';
import Projection from 'ol/proj/Projection.js';
import { getCenter } from 'ol/extent.js';
import { OlSpace } from './OlSpace.js';

/**
 * @typedef {Object} OlImageSpaceOptions
 * @property {string} id
 * @property {string} [name]
 * @property {string} url Image URL (jpg, png, svg, ...).
 * @property {Array<number>} size [width, height] in pixels (or viewBox units).
 * @property {HTMLElement|string} [target]
 * @property {import('ol/Map.js').default} [map] Existing map (its view must
 *     use the projection from OlImageSpace.createProjection()).
 * @property {string|Array<string>} [attributions]
 * @property {boolean} [pointer=true]
 * @property {number} [maxZoom=8]
 * @property {number} [svgScale=3] SVGs are drawn at this multiple of their
 *     viewBox size (higher: sharper when zoomed in, more memory).
 */

export class OlImageSpace extends OlSpace {
  /**
   * Projection for an image space.
   * @param {string} id
   * @param {Array<number>} size
   * @return {Projection}
   */
  static createProjection(id, size) {
    return new Projection({ code: `tinmap-image:${id}`, units: 'pixels', extent: [0, 0, size[0], size[1]] });
  }

  /**
   * Create an image space, reading the image size from the file if `size`
   * is not given.
   * @param {Omit<OlImageSpaceOptions, 'size'> & {size?: Array<number>}} options
   * @return {Promise<OlImageSpace>}
   */
  static async load(options) {
    const size = options.size ?? (await imageSize(options.url));
    return new OlImageSpace({ ...options, size });
  }

  /** @param {OlImageSpaceOptions} options */
  constructor(options) {
    const size = options.size;
    const extent = [0, 0, size[0], size[1]];
    const projection = OlImageSpace.createProjection(options.id, size);
    const svgScale = options.svgScale ?? 3;
    // SVGs without width/height get a default intrinsic size (e.g. 300x150)
    // in <img>, which breaks the extent; give them an explicit size from the
    // viewBox.
    const imageLoadFunction = isSvg(options.url)
      ? (/** @type {*} */ image, /** @type {string} */ src) => loadSvgSized(/** @type {HTMLImageElement} */ (image.getImage()), src, svgScale)
      : undefined;
    const imageLayer = new ImageLayer({
      source: new Static({
        url: options.url,
        projection,
        imageExtent: extent,
        attributions: options.attributions,
        imageLoadFunction,
      }),
    });
    const map =
      options.map ??
      new Map({
        target: options.target,
        layers: [imageLayer],
        view: new View({
          projection,
          center: getCenter(extent),
          zoom: 1,
          maxZoom: options.maxZoom ?? 8,
          extent: [-size[0] * 0.5, -size[1] * 0.5, size[0] * 1.5, size[1] * 1.5],
          constrainOnlyCenter: true,
        }),
      });
    super({ ...options, map });
    /** @type {Array<number>} */
    this.size = size;
    /** @type {Projection} */
    this.projection = projection;
    /** @type {ImageLayer<Static>} */
    this.imageLayer = imageLayer;
    /** @type {string} */
    this.url = options.url;
    /** Used to load the picture (e.g. for warping it onto a map). @type {function(*, string): void|undefined} */
    this.imageLoadFunction = imageLoadFunction;
    /** @private @type {function(): void|undefined} */
    this.autoFit_ = undefined;
    this.fit();
  }

  /**
   * Fit the whole image into the view. Until the user zooms or pans, the
   * image is fitted again whenever the map is resized (layouts often settle
   * after the map is created).
   */
  fit() {
    const extent = [0, 0, this.size[0], this.size[1]];
    const doFit = () => {
      const size = this.map.getSize();
      if (size && size[0] > 0 && size[1] > 0) this.map.getView().fit(extent, { size });
    };
    doFit();
    if (this.autoFit_) return;
    let userMoved = false;
    const vp = this.map.getViewport();
    const stop = () => (userMoved = true);
    vp.addEventListener('wheel', stop, { passive: true });
    vp.addEventListener('pointerdown', stop);
    this.autoFit_ = () => {
      if (!userMoved) doFit();
    };
    this.map.on('change:size', this.autoFit_);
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

/**
 * @param {string} url
 * @return {boolean}
 */
function isSvg(url) {
  return /\.svg(\?|#|$)/i.test(url) || url.startsWith('data:image/svg');
}

/**
 * Size of an SVG from its viewBox (or width/height).
 * @param {string} text
 * @return {Array<number>|null}
 */
function svgViewSize(text) {
  const root = text.match(/<svg\b[^>]*>/i)?.[0] ?? '';
  const vb = root.match(/viewBox\s*=\s*["']\s*([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([-\d.eE]+)[\s,]+([-\d.eE]+)/);
  if (vb) return [Number(vb[3]), Number(vb[4])];
  const w = root.match(/\swidth\s*=\s*["']([\d.]+)(px)?["']/);
  const h = root.match(/\sheight\s*=\s*["']([\d.]+)(px)?["']/);
  return w && h ? [Number(w[1]), Number(h[1])] : null;
}

/**
 * Load an SVG into an image element with an explicit pixel size.
 * @param {HTMLImageElement} img
 * @param {string} src
 * @param {number} scale
 */
async function loadSvgSized(img, src, scale) {
  try {
    let text = await (await fetch(src)).text();
    const size = svgViewSize(text);
    if (size) {
      const [w, h] = size.map((v) => Math.round(v * scale));
      text = text.replace(/<svg\b([^>]*)>/i, (m, attrs) => {
        const cleaned = attrs.replace(/\s(width|height)\s*=\s*["'][^"']*["']/gi, '');
        return `<svg${cleaned} width="${w}" height="${h}">`;
      });
    }
    img.src = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  } catch {
    img.src = src;
  }
}

/**
 * Natural size of an image (for SVG: the viewBox size).
 * @param {string} url
 * @return {Promise<Array<number>>}
 */
export async function imageSize(url) {
  if (isSvg(url)) {
    const size = svgViewSize(await (await fetch(url)).text());
    if (size) return size;
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve([img.naturalWidth, img.naturalHeight]);
    img.onerror = () => reject(new Error(`Cannot load image ${url}`));
    img.src = url;
  });
}
