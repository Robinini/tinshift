/**
 * @module tinmap/ol/OlSpace
 *
 * Base class for spaces shown in an OpenLayers map. Handles pointer events
 * and drawing; subclasses define the coordinate system.
 */

import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import GeoJSON from 'ol/format/GeoJSON.js';
import { Style, Fill, Stroke, Circle as CircleStyle, Text } from 'ol/style.js';
import { containsCoordinate } from 'ol/extent.js';
import { Space } from '../core/Space.js';

const geojson = new GeoJSON();

/**
 * @param {import('../core/Space.js').DrawStyle} s
 * @param {string|undefined} label
 * @param {string} type Geometry type.
 * @return {Style}
 */
export function olStyle(s, label, type) {
  const color = s.color ?? '#e6194b';
  const stroke = new Stroke({ color, width: s.width ?? 2, lineDash: s.dash });
  const fill = s.fill ? new Fill({ color: s.fill }) : undefined;
  const isPoint = type === 'Point' || type === 'MultiPoint';
  return new Style({
    stroke: isPoint ? undefined : stroke,
    fill: isPoint ? undefined : fill,
    image: isPoint
      ? new CircleStyle({
          radius: s.radius ?? 7,
          fill: fill ?? new Fill({ color: 'rgba(255,255,255,0.6)' }),
          stroke: new Stroke({ color, width: s.width ?? 2.5, lineDash: s.dash }),
        })
      : undefined,
    text: label
      ? new Text({
          text: label,
          offsetY: isPoint ? -((s.radius ?? 7) + 9) : 0,
          font: '600 12px system-ui, sans-serif',
          fill: new Fill({ color: '#111' }),
          stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 3 }),
          overflow: true,
        })
      : undefined,
    zIndex: s.zIndex ?? 0,
  });
}

/**
 * @typedef {Object} OlSpaceOptions
 * @property {string} id
 * @property {string} [name]
 * @property {import('ol/Map.js').default} map
 * @property {boolean} [pointer=true] Report pointer moves/clicks.
 */

export class OlSpace extends Space {
  /** @param {OlSpaceOptions} options */
  constructor(options) {
    super(options);
    /** @type {import('ol/Map.js').default} */
    this.map = options.map;
    /** @private */
    this.source_ = new VectorSource();
    /** @type {VectorLayer} */
    this.layer = new VectorLayer({
      source: this.source_,
      zIndex: 1000,
      updateWhileAnimating: true,
      updateWhileInteracting: true,
    });
    this.map.addLayer(this.layer);
    /** @private @type {Map<string, Array<import('ol/Feature.js').default>>} */
    this.features_ = new Map();
    /** @private @type {Array<function(): void>} */
    this.unlisten_ = [];

    if (options.pointer !== false) {
      const move = (/** @type {*} */ e) => {
        if (!e.dragging) this.emitPointer(e.coordinate);
      };
      const click = (/** @type {*} */ e) => this.emitPointer(e.coordinate);
      this.map.on('pointermove', move);
      this.map.on('click', click);
      // A finger "leaves" as soon as it lifts: keep the tapped position.
      const leave = (/** @type {PointerEvent} */ e) => {
        if (e.pointerType !== 'touch') this.emitPointer(null);
      };
      const vp = this.map.getViewport();
      vp.addEventListener('pointerleave', /** @type {*} */ (leave));
      this.unlisten_.push(
        () => this.map.un('pointermove', move),
        () => this.map.un('click', click),
        () => vp.removeEventListener('pointerleave', /** @type {*} */ (leave)),
      );
    }
  }

  /**
   * @param {string} key
   * @param {import('../core/Space.js').Drawable|null} drawable
   * @param {import('../core/Space.js').DrawStyle} [style]
   */
  draw(key, drawable, style = {}) {
    const old = this.features_.get(key);
    if (old) {
      for (const f of old) this.source_.removeFeature(f);
      this.features_.delete(key);
    }
    if (!drawable) return;
    const features = /** @type {Array<import('ol/Feature.js').default>} */ (geojson.readFeatures(drawable));
    for (const f of features) {
      const geom = f.getGeometry();
      if (!geom) continue;
      const label = style.label ?? (style.showNames !== false ? f.get('name') : undefined);
      f.set('tinmap:key', key);
      f.setStyle(olStyle(style, label, geom.getType()));
    }
    this.source_.addFeatures(features);
    this.features_.set(key, features);
  }

  /** @param {Array<number>} coordinate */
  reveal(coordinate) {
    const view = this.map.getView();
    const size = this.map.getSize();
    if (!size) return;
    const extent = view.calculateExtent(size);
    if (!containsCoordinate(extent, coordinate)) {
      view.animate({ center: coordinate, duration: 300 });
    }
  }

  dispose() {
    for (const u of this.unlisten_) u();
    this.map.removeLayer(this.layer);
  }
}
