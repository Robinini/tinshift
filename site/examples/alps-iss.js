import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import OSM from 'ol/source/OSM.js';
import { fromLonLat } from 'ol/proj.js';
import { Tinmap, watchGeolocation } from '@robinini/tinmap';
import { OlMapSpace, OlImageSpace, addWarpedLayer } from '@robinini/tinmap/ol';

const map = new Map({
  target: 'osm',
  layers: [new TileLayer({ source: new OSM() })],
  view: new View({ center: fromLonLat([9.5, 46.3]), zoom: 7 }),
});
const osm = new OlMapSpace({ id: 'osm', name: 'OpenStreetMap', map });
const iss = await OlImageSpace.load({ id: 'iss', name: 'ISS photo', target: 'iss', url: '../demos/alps-iss/iss.jpg' });

const { points } = await (await fetch('../demos/alps-iss/points.json')).json();
const tinmap = new Tinmap({ spaces: [iss, osm], controlPoints: points });

// OpenStreetMap tiles reprojected onto the photo through the triangles.
let warped = null;
document.getElementById('warp').addEventListener('change', (e) => {
  if (e.target.checked) warped = addWarpedLayer(tinmap, iss, osm, { opacity: 0.4 });
  else warped.remove();
});

document.getElementById('triangles').addEventListener('change', (e) => {
  tinmap.hideMeshes();
  if (e.target.checked) tinmap.showMesh('iss', 'osm');
});

const status = document.getElementById('status');
document.getElementById('locate').addEventListener('click', () => {
  status.textContent = 'Locating…';
  watchGeolocation(tinmap, {
    onPosition: (pos, inside) => (status.textContent = inside ? 'Your location is marked on the photo.' : 'You are outside the photo.'),
    onError: (err) => (status.textContent = err.message),
  });
});

window.tinmap = tinmap;
