import { Tinmap } from '@robinini/tinmap';
import { DomSpace } from '@robinini/tinmap/dom';

// Each <img> is a space; its coordinates are the picture's natural pixels.
const images = [...document.querySelectorAll('.shots img')];
await Promise.all(images.map((img) => img.decode()));
const spaces = images.map((img) => new DomSpace({ id: img.id, name: img.nextElementSibling.textContent, element: img }));

// A control point only lists the pictures it is visible in.
const { points } = await (await fetch('../demos/capitol/points.json')).json();

const tinmap = new Tinmap({
  spaces,
  controlPoints: points,
  // Outside the triangles of a picture, show nothing there (no extrapolation).
  fallbackStrategy: 'none',
  // Also draw the marker in the picture under the pointer.
  markSource: true,
});

// Markers: click a picture to pin a lettered marker. It is an overlay from
// that picture, drawn in every other picture whose triangles cover it.
const markers = [];
const list = document.getElementById('markers');
const style = { color: '#d9534f', fill: 'rgba(255,255,255,0.85)', radius: 9, width: 3, zIndex: 10 };

function render() {
  for (const m of markers) {
    tinmap.addOverlay(`marker-${m.label}`, {
      from: m.space,
      geojson: { type: 'Feature', properties: { name: m.label }, geometry: { type: 'Point', coordinates: m.coordinate } },
      inSource: true,
      style,
    });
  }
  list.textContent = markers.length
    ? markers.map((m) => `${m.label} (${tinmap.getSpace(m.space).name})`).join(', ')
    : 'none yet – click a picture';
}

for (const space of spaces) {
  space.element.addEventListener('click', (e) => {
    const label = String.fromCharCode(65 + (markers.length % 26)); // A, B, C, …
    const coordinate = space.toData(space.clientToInternal(e.clientX, e.clientY));
    markers.push({ label, space: space.id, coordinate });
    render();
  });
}

document.getElementById('clear').addEventListener('click', () => {
  for (const m of markers) tinmap.removeOverlay(`marker-${m.label}`);
  markers.length = 0;
  render();
});

window.tinmap = tinmap;
