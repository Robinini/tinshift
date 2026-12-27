import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import OSM from 'ol/source/OSM.js';
import { fromLonLat } from 'ol/proj.js';
import { Tinmap } from '@robinini/tinmap';
import { OlMapSpace, OlImageSpace } from '@robinini/tinmap/ol';

const map = new Map({
  target: 'osm',
  layers: [new TileLayer({ source: new OSM() })],
  view: new View({ center: fromLonLat([9.6461, 46.9689]), zoom: 12.7 }),
});
const osm = new OlMapSpace({ id: 'osm', name: 'OpenStreetMap', map });
const ski = await OlImageSpace.load({
  id: 'ski',
  name: 'Piste map',
  target: 'ski',
  url: '../demos/ski/pistenplan.jpg',
  attributions: '© Grüsch-Danusa, all rights reserved',
});

const { points } = await (await fetch('../demos/ski/points.json')).json();
const tinmap = new Tinmap({ spaces: [ski, osm], controlPoints: points });

// GeoJSON in lon/lat (from OpenStreetMap), drawn on the real map and,
// transformed through the triangles, on the painting.
const features = await (await fetch('../demos/ski/osm-features.geojson')).json();
document.getElementById('overlay').addEventListener('change', (e) => {
  if (!e.target.checked) return tinmap.removeOverlay('osm-features');
  tinmap.addOverlay('osm-features', {
    from: 'osm',
    geojson: features,
    inSource: true,
    style: { color: '#0b5', radius: 5, width: 2 },
    styles: { ski: { showNames: false } }, // no labels on the painting
  });
});

document.getElementById('triangles').addEventListener('change', (e) => {
  tinmap.hideMeshes();
  if (e.target.checked) tinmap.showMesh('ski', 'osm');
});

window.tinmap = tinmap;
