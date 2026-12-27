import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import XYZ from 'ol/source/XYZ.js';
import { fromLonLat } from 'ol/proj.js';
import { getRenderPixel } from 'ol/render.js';
import { Tinmap } from '@robinini/tinmap';
import { OlMapSpace, OlImageSpace, addWarpedLayer, addWarpedImage } from '@robinini/tinmap/ol';

// swisstopo SWISSIMAGE aerial imagery, Web Mercator tiles from the WMTS.
const swissimage = () =>
  new XYZ({
    url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg',
    attributions: '© <a href="https://www.swisstopo.admin.ch/en/orthoimage-swissimage-10">swisstopo</a>',
    maxZoom: 19,
  });

const map = new Map({
  target: 'swissimage',
  layers: [new TileLayer({ source: swissimage() })],
  view: new View({ center: fromLonLat([8.54, 47.38]), zoom: 10 }),
});
const aerial = new OlMapSpace({ id: 'swissimage', name: 'SWISSIMAGE', map });
const zvv = await OlImageSpace.load({
  id: 'zvv',
  name: 'ZVV network map',
  target: 'zvv',
  url: '../demos/zvv/zvv.jpg',
  attributions: '© Zürcher Verkehrsverbund (ZVV), all rights reserved',
});

// Control points: the stations, {id: {name, zvv: [x, y], swissimage: [lon, lat]}}
const { points } = await (await fetch('../demos/zvv/points.json')).json();
const tinmap = new Tinmap({ spaces: [zvv, aerial], controlPoints: points });

/**
 * Draw a layer only to the right of a swipe slider (like the OpenLayers
 * "Layer Swipe" example).
 */
function swipe(layer, slider) {
  layer.on('prerender', (event) => {
    const ctx = event.context;
    const width = ctx.canvas.width;
    const x = width * Number(slider.value);
    const [tl, tr, br, bl] = [[x, 0], [width, 0], [width, ctx.canvas.height], [x, ctx.canvas.height]].map((p) =>
      getRenderPixel(event, p),
    );
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(...tl);
    ctx.lineTo(...tr);
    ctx.lineTo(...br);
    ctx.lineTo(...bl);
    ctx.closePath();
    ctx.clip();
  });
  layer.on('postrender', (event) => event.context.restore());
}
const swipeZvv = document.getElementById('swipe-zvv');
const swipeMap = document.getElementById('swipe-map');
swipeZvv.addEventListener('input', () => zvv.map.render());
swipeMap.addEventListener('input', () => aerial.map.render());

const clip = document.getElementById('clip');
const opacity = document.getElementById('opacity');
let warped = [];
function update() {
  for (const w of warped) w.remove();
  const options = { opacity: Number(opacity.value), clip: clip.checked };
  warped = [
    // After: the aerial imagery bent to fit the network map (map tiles -> picture).
    addWarpedLayer(tinmap, zvv, aerial, { ...options, source: swissimage() }),
    // After: the network map bent to fit the real places (picture -> map).
    addWarpedImage(tinmap, zvv, aerial, options),
  ];
  swipe(warped[0].layer, swipeZvv);
  swipe(warped[1].layer, swipeMap);
}
clip.addEventListener('change', update);
opacity.addEventListener('input', () => warped.forEach((w) => w.layer.setOpacity(Number(opacity.value))));
update();

document.getElementById('triangles').addEventListener('change', (e) => {
  tinmap.hideMeshes();
  if (e.target.checked) tinmap.showMesh('zvv', 'swissimage');
});

window.tinmap = tinmap;
