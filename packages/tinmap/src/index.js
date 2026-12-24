/**
 * @module tinmap
 *
 * Core (no map library needed). Adapters: 'tinmap/ol', 'tinmap/leaflet',
 * 'tinmap/dom'.
 */
export { Tinmap, ORIGIN_STYLES } from './core/Tinmap.js';
export { Space } from './core/Space.js';
export { watchGeolocation } from './core/geolocation.js';
export { circleRing, densify, transformGeometry, transformGeoJSON } from './core/geometry.js';
