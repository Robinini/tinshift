import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import OSM from 'ol/source/OSM.js';
import { fromLonLat } from 'ol/proj.js';
import { Tinmap, watchGeolocation } from '@robinini/tinmap';
import { OlMapSpace, OlImageSpace } from '@robinini/tinmap/ol';

// A normal OpenLayers map...
const map = new Map({
  target: 'osm',
  layers: [new TileLayer({ source: new OSM() })],
  view: new View({ center: fromLonLat([-0.118, 51.512]), zoom: 12 }),
});
const osm = new OlMapSpace({ id: 'osm', name: 'OpenStreetMap', map });

// ...and the Tube map as an image in its own zoomable map (pixel coordinates).
const tube = await OlImageSpace.load({ id: 'tube', name: 'Tube map', target: 'tube', url: '../demos/london/tube.svg' });

// Control points: {id: {name, tube: [x, y], osm: [lon, lat]}}
const { points } = await (await fetch('../demos/london/points.json')).json();

const circleStyle = { color: '#555', fill: 'rgba(110,110,110,0.35)', dash: [6, 4], width: 2 };
const tinmap = new Tinmap({
  spaces: [tube, osm],
  controlPoints: points,
  fallbackStrategy: 'nearest_side', // extrapolate outside the stations
  circle: { radius: 400, mode: 'exact', style: circleStyle },
});

// Circle controls.
const circle = document.getElementById('circle');
const radius = document.getElementById('radius');
const mode = document.getElementById('mode');
function updateCircle() {
  tinmap.circle = circle.checked ? { radius: Number(radius.value), mode: mode.value, style: circleStyle } : null;
  document.getElementById('radius-text').textContent = `${radius.value} m`;
  tinmap.refresh();
}
for (const el of [circle, radius, mode]) el.addEventListener('input', updateCircle);

// The triangles (TIN) between the control points; folded ones are red.
document.getElementById('triangles').addEventListener('change', (e) => {
  tinmap.hideMeshes();
  if (e.target.checked) tinmap.showMesh('tube', 'osm');
});

// Find a station by name.
const find = document.getElementById('find');
const byName = Object.fromEntries(Object.values(points).map((p) => [p.name, p]));
document.getElementById('stations').append(
  ...Object.keys(byName).sort().map((name) => new Option(name)),
);
find.addEventListener('change', () => {
  const p = byName[find.value];
  if (p) tinmap.pointAtData('osm', p.osm, 'search', { reveal: true });
});

// GPS position, shown on both maps.
const status = document.getElementById('status');
let geolocation = null;
document.getElementById('locate').addEventListener('click', () => {
  if (geolocation) {
    geolocation.stop();
    geolocation = null;
    status.textContent = '';
    return;
  }
  status.textContent = 'Locating…';
  geolocation = watchGeolocation(tinmap, {
    onPosition: (pos, inside) =>
      (status.textContent = inside ? `±${Math.round(pos.coords.accuracy)} m` : 'You are outside London.'),
    onError: (err) => (status.textContent = err.message),
  });
});

// How much the Tube map enlarges this place, compared with its average scale.
const scale = document.getElementById('tube-scale');
const average = tinmap.averageScale('osm', 'tube');
tinmap.addEventListener('position', (e) => {
  const c = e.detail.coordinates.osm;
  const local = c && tinmap.localScale('osm', 'tube', c);
  if (!local) return (scale.textContent = '');
  const rel = Math.sqrt(local.areaScale) / average;
  scale.textContent = rel > 1.1 ? `×${rel.toFixed(1)} enlarged here` : rel < 0.9 ? `×${(1 / rel).toFixed(1)} reduced here` : '';
});

window.tinmap = tinmap; // for the browser console
