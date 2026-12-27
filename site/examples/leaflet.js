import { Tinmap } from '@robinini/tinmap';
import { LeafletMapSpace, LeafletImageSpace } from '@robinini/tinmap/leaflet';

const tube = new LeafletImageSpace({ id: 'tube', name: 'Tube map', target: 'tube', url: '../demos/london/tube.svg', size: [2500, 1320] });
const osm = new LeafletMapSpace({ id: 'osm', name: 'OpenStreetMap', target: 'osm', center: [-0.118, 51.512], zoom: 12 });

const { points } = await (await fetch('../demos/london/points.json')).json();

window.tinmap = new Tinmap({
  spaces: [tube, osm],
  controlPoints: points,
  circle: { radius: 400, mode: 'affine' }, // 5 minutes walk, as an ellipse
});
