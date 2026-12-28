/**
 * @module tinmap/dom
 *
 * A space for plain web pages, no map library needed: an inline <svg>, an
 * <img>, or any element.
 *
 * Coordinates (data = internal):
 * - <svg>: SVG user units (viewBox), independent of the displayed size.
 * - <img>: natural image pixels from the top-left corner, or the `size`
 *   option (needed for SVG images, whose natural size is unreliable).
 * - other elements: CSS pixels from the element's top-left corner.
 *
 * Markers are drawn in an overlay <svg> placed over the element. The
 * element's parent should be positioned (e.g. `position: relative`); if it
 * is not, it is made so.
 */

import { Space } from '../core/Space.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * @param {string} name
 * @param {Object<string, string|number>} attrs
 * @return {SVGElement}
 */
function svgEl(name, attrs) {
  const el = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined) el.setAttribute(k, String(v));
  }
  return el;
}

export class DomSpace extends Space {
  /**
   * @param {Object} options
   * @param {string} options.id
   * @param {string} [options.name]
   * @param {Element|string} options.element Element or CSS selector.
   * @param {Array<number>} [options.size] Coordinate size [width, height]
   *     of the element's content (e.g. an SVG's viewBox size in an <img>).
   * @param {boolean} [options.pointer=true]
   */
  constructor(options) {
    super(options);
    /** @type {Array<number>|undefined} */
    this.size = options.size;
    const el = typeof options.element === 'string' ? document.querySelector(options.element) : options.element;
    if (!el) throw new Error(`DomSpace: element ${options.element} not found`);
    /** @type {Element} */
    this.element = el;
    const parent = /** @type {HTMLElement} */ (el.parentElement);
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    /** @type {SVGSVGElement} */
    this.overlay = /** @type {SVGSVGElement} */ (svgEl('svg', { class: 'tinmap-overlay' }));
    Object.assign(this.overlay.style, { position: 'absolute', pointerEvents: 'none', overflow: 'visible' });
    parent.appendChild(this.overlay);
    /** @private @type {Map<string, {drawable: *, style: *}>} */
    this.drawn_ = new Map();
    /** @private @type {Array<function(): void>} */
    this.unlisten_ = [];

    const render = () => this.render_();
    const ro = new ResizeObserver(render);
    ro.observe(el);
    window.addEventListener('scroll', render, true);
    if (el instanceof HTMLImageElement && !el.complete) el.addEventListener('load', render, { once: true });
    this.unlisten_.push(() => ro.disconnect(), () => window.removeEventListener('scroll', render, true));

    if (options.pointer !== false) {
      const move = (/** @type {PointerEvent} */ e) => this.emitPointer(this.clientToInternal(e.clientX, e.clientY));
      // A finger "leaves" as soon as it lifts: keep the tapped position.
      const leave = (/** @type {PointerEvent} */ e) => {
        if (e.pointerType !== 'touch') this.emitPointer(null);
      };
      el.addEventListener('pointermove', /** @type {*} */ (move));
      el.addEventListener('pointerdown', /** @type {*} */ (move));
      el.addEventListener('pointerleave', /** @type {*} */ (leave));
      this.unlisten_.push(() => {
        el.removeEventListener('pointermove', /** @type {*} */ (move));
        el.removeEventListener('pointerdown', /** @type {*} */ (move));
        el.removeEventListener('pointerleave', /** @type {*} */ (leave));
      });
    }
  }

  /**
   * Client (viewport) pixel position to internal coordinates.
   * @param {number} x
   * @param {number} y
   * @return {Array<number>}
   */
  clientToInternal(x, y) {
    const el = this.element;
    if (el instanceof SVGSVGElement) {
      const m = el.getScreenCTM();
      if (m) {
        const p = new DOMPoint(x, y).matrixTransform(m.inverse());
        return [p.x, p.y];
      }
    }
    const r = el.getBoundingClientRect();
    const [w, h] = this.contentSize_();
    return [((x - r.left) * w) / r.width, ((y - r.top) * h) / r.height];
  }

  /**
   * Internal coordinates to client (viewport) pixels.
   * @param {Array<number>} c
   * @return {Array<number>}
   */
  internalToClient(c) {
    const el = this.element;
    if (el instanceof SVGSVGElement) {
      const m = el.getScreenCTM();
      if (m) {
        const p = new DOMPoint(c[0], c[1]).matrixTransform(m);
        return [p.x, p.y];
      }
    }
    const r = el.getBoundingClientRect();
    const [w, h] = this.contentSize_();
    return [r.left + (c[0] * r.width) / w, r.top + (c[1] * r.height) / h];
  }

  /**
   * Coordinate size of the element content (CSS size for plain elements).
   * @private
   * @return {Array<number>}
   */
  contentSize_() {
    if (this.size) return this.size;
    const el = this.element;
    if (el instanceof HTMLImageElement && el.naturalWidth) return [el.naturalWidth, el.naturalHeight];
    const r = el.getBoundingClientRect();
    return [r.width, r.height];
  }

  /**
   * Control points from elements with ids inside this element (e.g. station
   * circles in an SVG schematic): id -> centre in data coordinates.
   * @param {string} [selector='[id]']
   * @return {Object<string, Array<number>>}
   */
  pointsFromIds(selector = '[id]') {
    /** @type {Object<string, Array<number>>} */
    const out = {};
    for (const e of this.element.querySelectorAll(selector)) {
      const r = e.getBoundingClientRect();
      out[e.id] = this.clientToInternal(r.left + r.width / 2, r.top + r.height / 2);
    }
    return out;
  }

  /**
   * @param {string} key
   * @param {import('../core/Space.js').Drawable|null} drawable
   * @param {import('../core/Space.js').DrawStyle} [style]
   */
  draw(key, drawable, style = {}) {
    if (drawable) this.drawn_.set(key, { drawable, style });
    else this.drawn_.delete(key);
    this.render_();
  }

  /** @private */
  render_() {
    const el = this.element;
    const parent = /** @type {HTMLElement} */ (el.parentElement);
    const er = el.getBoundingClientRect();
    const pr = parent.getBoundingClientRect();
    const ox = er.left - pr.left + parent.scrollLeft - parent.clientLeft;
    const oy = er.top - pr.top + parent.scrollTop - parent.clientTop;
    Object.assign(this.overlay.style, { left: `${ox}px`, top: `${oy}px`, width: `${er.width}px`, height: `${er.height}px` });
    this.overlay.replaceChildren();
    const toLocal = (/** @type {Array<number>} */ c) => {
      const p = this.internalToClient(c);
      return [p[0] - er.left, p[1] - er.top];
    };
    const path = (/** @type {Array<Array<number>>} */ coords, close = false) =>
      coords.map((c, i) => `${i ? 'L' : 'M'}${toLocal(c).map((v) => v.toFixed(1)).join(',')}`).join('') + (close ? 'Z' : '');

    const items = [...this.drawn_.values()].sort((a, b) => (a.style.zIndex ?? 0) - (b.style.zIndex ?? 0));
    for (const { drawable, style } of items) {
      const color = style.color ?? '#e6194b';
      const features =
        drawable.type === 'FeatureCollection' ? drawable.features : [{ geometry: drawable, properties: {} }];
      for (const f of features) {
        const g = f.geometry;
        if (!g) continue;
        const common = {
          stroke: color,
          'stroke-width': style.width ?? 2,
          'stroke-dasharray': style.dash ? style.dash.join(' ') : undefined,
          fill: 'none',
        };
        const points = g.type === 'Point' ? [g.coordinates] : g.type === 'MultiPoint' ? g.coordinates : [];
        for (const c of points) {
          const [x, y] = toLocal(c);
          this.overlay.appendChild(
            svgEl('circle', { ...common, cx: x, cy: y, r: style.radius ?? 7, fill: style.fill ?? 'rgba(255,255,255,0.6)', 'stroke-width': style.width ?? 2.5 }),
          );
          const label = style.label ?? (style.showNames !== false ? f.properties?.name : undefined);
          if (label) {
            const t = svgEl('text', { x, y: y - (style.radius ?? 7) - 5, 'text-anchor': 'middle', class: 'tinmap-label' });
            t.textContent = label;
            this.overlay.appendChild(t);
          }
        }
        const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
        for (const l of lines) this.overlay.appendChild(svgEl('path', { ...common, d: path(l) }));
        const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        for (const p of polys) {
          this.overlay.appendChild(
            svgEl('path', { ...common, d: p.map((/** @type {*} */ r) => path(r, true)).join(''), fill: style.fill ?? 'none', 'fill-rule': 'evenodd' }),
          );
        }
      }
    }
  }

  dispose() {
    for (const u of this.unlisten_) u();
    this.overlay.remove();
  }
}
