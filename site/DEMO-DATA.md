# Adding data to the demos

Each demo is a folder in `site/public/demos/<id>/` containing:

- `config.json`: the spaces (maps and images) and options (see `src/lib.js` for all fields)
- `points.json`: control points, `{"points": {"<id>": {"name": "...", "<spaceId>": [x, y], ...}}}`
- the image files named in `config.json`

A demo whose `status` is `"needs-data"` shows a "coming soon" note until `points.json`
exists. When the data is in, set `"status": "ready"` in its `config.json` and in `demos/index.json`.

## Workflow

1. Put the images in the demo folder, using the file names from `config.json`
   (e.g. `photo1.jpg`). Or use other names and change `config.json` to match.
2. Run `npm run dev` and open `editor.html?d=<id>`.
3. For each control point: press **+ New point** (or the key `n`), type a name, then click the
   place in each picture where it is visible. Drag points to correct them, and use Ctrl+Z to undo.
   Once three or more points are set, hovering shows where the current triangles put a
   position. Use this to check your work.
4. Switch on **Triangles**. Red triangles fold over. That's expected on schematics, but on
   photos and maps it usually means a misplaced point.
5. Export **points.json** (and **config.json** if you added spaces or moved the maps) into the
   demo folder. Your work is also autosaved in the browser.

Tips:
- Spread points over the whole picture, including near the edges. Outside the area covered by
  points, positions are extrapolated (`"fallbackStrategy": "nearest_side"`) or not shown (`"none"`).
- Use more points where the distortion changes quickly: perspective in photos, the dense centre
  of schematics, the mountains of panoramic maps.
- Photos of a 3D object from different angles can only be linked approximately (each triangle
  is flat). Use many points on the parts people will point at, and set
  `"fallbackStrategy": "none"`.
- The **Import points** section reads GeoJSON points (e.g. peaks or restaurants exported from
  [overpass-turbo](https://overpass-turbo.eu)) into a map space, or SVG elements with ids into an
  image space.

## Per demo

### capitol: US Capitol, pictures only
- `"layout": "gallery"`: the pictures are plain `<img>` elements side by side at a fixed size
  (no zoom, no map), linked with `DomSpace`. `"fallbackStrategy": "none"`, so a spot is marked
  only in the pictures whose control points surround it.
- Seven pictures of the west side (credits in `demos/capitol/LICENSE.md` and on the page): four
  photos from 2012 to 2021, a close-up of the dome (2016), Thomas U. Walter's 1859 elevation
  drawing of the dome, and the dome being built in 1860.
- `points.json`: 28 points placed by eye. 23 are on the dome, from the statue down to the foot of
  the colonnade, at the centre and at the left and right edges of each level. As the dome is
  round, edge and centre points are where the outline appears from each viewpoint, not one fixed
  stone. The 1860 photo has only the colonnade, plus five roof points shared with the 2016
  photo, so the upper dome and the close-up stay empty there. Walter's drawing shows the east
  portico under the dome; it has no points, so nothing is shown there.

### alps-iss: the Alps from the ISS
- `iss.jpg`: "ISS-57 Swiss Alps mountain range, Europe" (NASA, public domain), scaled to
  2400×1600. See `demos/alps-iss/LICENSE.md`.
- The photo is oblique: Corsica at the top left, the hazy Po valley, the arc of the Alps down to
  Austria at the bottom, Lake Geneva and Lake Constance on the right of the arc.
- `points.json` (87 points): 8 placed by hand in the editor, checked against a camera model, plus
  points computed from that model. The model is a pinhole camera on a spherical Earth (ISS
  position, altitude, view direction, roll, focal length) fitted to the hand-placed points and four
  points read off lake ends and capes (Yverdon, Bregenz, Cap Corse, Seeshaupt). It puts the ISS at
  about 407 km over Bratislava, looking west-south-west, with 6 px RMS error. Lake and coast
  outlines (Natural Earth) projected with it lie within about 5 px of the photo. The remaining
  points are towns (positions from OSM Nominatim) projected with the model, leaving out the ISS
  hardware. Towns near the horizon are less certain. `fallbackStrategy` is `nearest_side`, so the
  pointer also works beyond the outermost points.

### ski: Grüsch-Danusa piste map
- `pistenplan.jpg`: the piste map of [Grüsch-Danusa](https://www.gruesch-danusa.ch) (2000×2000,
  from Grüsch up to Hö Säss). It is copyrighted and not under an open licence. See
  `demos/ski/LICENSE.md`.
- 30–60 points: Talstation Grüsch, Mittelstation Cavadura, Bergstation Schwänzelegg, Hö Säss,
  Alp Rona, Danusa, Adamsch Gada, Herbstgada, Vacca, Teufried, Pendla, Oberhofstübli, the ends of each lift, and piste junctions.
- `osm-features.geojson`: pistes, lifts, restaurants and places from OpenStreetMap
  (`scripts/osm-ski.mjs`). They are drawn onto the painting, and the `name` property becomes the label.

### london
- `tube.svg`: the full network schematic from Wikimedia Commons by Sameboat (CC BY-SA 4.0).
  See `demos/london/LICENSE.md`.
- `stations.geojson`: all rail, Underground, DLR and tram stations in the area from OpenStreetMap.
  The Overpass query is in the header of `scripts/london-points.mjs`; convert its result with
  `node scripts/london-points.mjs --stations overpass.json public/demos/london/stations.geojson`.
- `points.json` is generated:
  `node scripts/london-points.mjs public/demos/london/tube.svg public/demos/london/stations.geojson public/demos/london/points.json`.
  Every station symbol on the map (Underground, Overground, DLR, Elizabeth line, trams) is linked
  by its name. Where names repeat, the nearest OSM station of the right type is used. A station
  drawn as several nearby symbols becomes one point. Tramlink stops are named by their
  tooltip (`<title>`) because they have no ids. The tram line is drawn as a straight row, so
  the street map → Tube direction has folded triangles around Croydon; the stops themselves
  map exactly. Left out: stations in the "Outside fare
  zones" box, because the box is a list, not a geographic position, and the planned stations
  (Castle Green, Surrey Canal, Old Oak Common).

### selftest
Generated by `scripts/selftest.mjs` for the automated tests (all combinations of maps,
raster images and SVGs). It is not listed in the gallery.
