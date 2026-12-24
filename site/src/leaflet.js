import 'leaflet/dist/leaflet.css';
import './style.css';
import { Tinmap } from 'tinmap';
import { LeafletMapSpace, LeafletImageSpace } from 'tinmap/leaflet';
import { loadDemo, resolveUrl } from './lib.js';

const { config, points, base } = await loadDemo('london');
const tubeConf = config.spaces.find((s) => s.id === 'tube');
const osmConf = config.spaces.find((s) => s.id === 'osm');

const tube = new LeafletImageSpace({ id: 'tube', name: tubeConf.title, target: 'tube', url: resolveUrl(tubeConf.url, base), size: tubeConf.size });
const osm = new LeafletMapSpace({ id: 'osm', name: osmConf.title, target: 'osm', center: osmConf.center, zoom: osmConf.zoom });

window.tinmap = new Tinmap({
  spaces: [tube, osm],
  controlPoints: points,
  circle: { radius: 400, mode: 'affine' },
});
