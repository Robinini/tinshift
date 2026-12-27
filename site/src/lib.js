// Shared helpers for the demo site: loading demo configs and creating spaces.
import { OlMapSpace, OlImageSpace } from '@robinini/tinmap/ol';

/**
 * Demo config (demos/<id>/config.json):
 * {
 *   title, description, attribution (HTML),
 *   status: "ready" | "needs-data", needs: "what data is missing",
 *   spaces: [
 *     {id, type: "map", title, center: [lon, lat], zoom},
 *     {id, type: "image", title, url, size: [w, h], attribution}
 *   ],
 *   points: "points.json",              // {"points": {id: {name, <spaceId>: [x, y]}}}
 *   fallbackStrategy: "nearest_side",
 *   circle: {radius: 400, mode: "affine", label: "5 min walk", on: true},  // on: false = off until ticked
 *   geolocation: true,
 *   warp: [{image: "tube", map: "osm", opacity: 0.5}],
 *   overlays: [{from: "osm", url: "pistes.geojson", to: ["ski"], inSource: true,
 *               style: {...}, styles: {ski: {showNames: false}},  // styles: per-space changes
 *               label: "OSM pistes", on: false}],    // label: show a switch; on: false = off at first
 *   layout: "gallery"                   // pictures only, fixed size, no map (DomSpace)
 * }
 */

/** @param {string} url @param {string} base */
export function resolveUrl(url, base) {
  return new URL(url, new URL(base, location.href)).href;
}

/** @param {string} url */
async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status} ${r.statusText}`);
  return r.json();
}

/**
 * @param {string} id
 * @return {Promise<{config: *, points: *, overlays: Array<*>, base: string}>}
 */
export async function loadDemo(id) {
  if (!/^[\w-]+$/.test(id)) throw new Error('Invalid demo id');
  const base = `demos/${id}/`;
  const config = await fetchJson(base + 'config.json');
  let points = {};
  if (config.points) {
    try {
      points = (await fetchJson(resolveUrl(config.points, base))).points ?? {};
    } catch (e) {
      console.warn(e);
    }
  }
  const overlays = [];
  for (const o of config.overlays ?? []) {
    try {
      overlays.push({ ...o, geojson: await fetchJson(resolveUrl(o.url, base)) });
    } catch (e) {
      console.warn(e);
    }
  }
  return { config, points, overlays, base };
}

/**
 * Create a panel element for a space.
 * @param {HTMLElement} container
 * @param {*} sc Space config.
 * @param {Object} [extra]
 * @param {string} [extra.popout] URL for a "open in new window" link.
 * @return {{panel: HTMLElement, view: HTMLElement, scale: HTMLElement}}
 */
export function createPanel(container, sc, extra = {}) {
  const panel = document.createElement('section');
  panel.className = 'panel';
  panel.dataset.space = sc.id;
  const h = document.createElement('h2');
  h.textContent = sc.title ?? sc.id;
  const scale = document.createElement('span');
  scale.className = 'scale';
  h.append(scale);
  if (extra.popout) {
    const a = document.createElement('a');
    a.href = extra.popout;
    a.target = `tinmap-${sc.id}`;
    a.title = 'Open in a new window (positions stay in sync)';
    a.textContent = '↗';
    h.append(a);
  }
  const view = document.createElement('div');
  view.className = 'view';
  panel.append(h, view);
  container.append(panel);
  return { panel, view, scale };
}

/**
 * Create an OpenLayers space from its config.
 * @param {*} sc
 * @param {HTMLElement} target
 * @param {string} base
 */
export async function createOlSpace(sc, target, base) {
  if (sc.type === 'map') {
    return new OlMapSpace({ id: sc.id, name: sc.title, target, center: sc.center, zoom: sc.zoom, projection: sc.projection });
  }
  if (sc.type === 'image') {
    return OlImageSpace.load({
      id: sc.id,
      name: sc.title,
      target,
      url: resolveUrl(sc.url, base),
      size: sc.size,
      attributions: sc.attribution,
    });
  }
  throw new Error(`Unknown space type ${sc.type}`);
}

// Set as DOM properties; everything else becomes an attribute.
const PROPS = new Set(['className', 'textContent', 'checked', 'value', 'selected', 'disabled', 'innerHTML']);

/**
 * Small DOM helper.
 * @param {string} tag
 * @param {Object<string, *>} [props]
 * @param {...(Node|string)} children
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (PROPS.has(k)) el[k] = v;
    else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children);
  return el;
}
