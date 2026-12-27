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
2. Run `npm run dev` and open `editor.html?d=<id>`. You can also drag files from your file
   manager onto the editor: pictures are added as image spaces (a picture whose file name
   matches an image space's file name or id replaces that picture), `points.json` replaces the
   control points (Ctrl+Z undoes it), `config.json` replaces the spaces but keeps the points, and a
   GeoJSON file with points is imported into the map space. Several files can be dropped at once,
   e.g. `config.json`, the pictures and `points.json` of a demo folder.
3. For each control point: press **+ New point** in the side panel (or the key `n`), type a name,
   then click the place in each picture where it is visible. Zoom and pan each picture as you
   need; the editor doesn't move the views. Drag points to correct them, and use Ctrl+Z to undo.
   Once three or more points are set, hovering shows where the current triangles put a
   position. Use this to check your work.
4. Switch on **Triangles**. Red triangles are folded (mirrored between the two pictures). That's
   expected on schematics and on photos of a 3D scene from different angles. On maps and flat
   pictures it usually means a misplaced point. The editor then uses a separate triangulation for
   each direction. See [Red (folded) triangles](../packages/tinmap/README.md#red-folded-triangles).
5. Download **points.json** and **config.json** (toolbar, "Download") and keep them with the
   pictures, e.g. in the demo folder. This is the only lasting copy of your work.
   - The editor also saves points and settings in the browser (local storage) as you work, and
     offers to continue when you reopen it in the same browser. That's lost in private windows,
     after clearing browser data, and on another browser or computer.
   - Pictures loaded from your computer are not saved in the browser. After reopening, their
     panels say which file to drop again; the points are still there.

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
- Five pictures of the west side (credits in `demos/capitol/LICENSE.md` and on the page): two
  photos (2016, 2021), a close-up of the dome (2016), Thomas U. Walter's 1859 elevation
  drawing of the dome, and the dome being built in 1860.
- `points.json`: 46 points placed by eye. 23 are on the dome, from the statue down to the foot of
  the colonnade, at the centre and at the left and right edges of each level. As the dome is
  round, edge and centre points are where the outline appears from each viewpoint, not one fixed
  stone. The 1860 photo has only the colonnade, plus five roof points shared with the 2016
  photo, so the upper dome and the close-up stay empty there. Walter's drawing shows the east
  portico under the dome; it has no points, so nothing is shown there.
- Below the dome, 17 points are shared by the 2016 and 2021 photos: the capitals of the west
  portico's columns (matched by their pair–pair–single–single–pair–pair rhythm), the attic
  balustrade above them, and the south pavilion (windows, pediment, pilaster capitals, cornice,
  balustrade, a column foot). They are accurate to a few pixels in 2016, less in the blurrier 2021
  photo.
  They were read off zoomed crops. Automatic feature matching (SIFT, edge correlation) did not
  work across the light, crowds and flags. In 2021 the terrace and stairs are covered by the
  inauguration stands and the crowd, and the left half of the façade by a flag and scaffolding.
  The three small folds there are real parallax: the portico front, the dome's base and the
  connecting block sit at different depths.
- Idea of the demo: one place from different angles and in different states, like the photo
  exhibits in a court case. Click to pin lettered markers; each shows in every picture that
  covers it. More points on the west front (terrace, stairs, wings) are welcome, especially from
  more photos of the same scene.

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

### zvv: ZVV S-Bahn map ↔ SWISSIMAGE
- `zvv.jpg`: the ZVV network map "S-Bahnen, Busse und Schiffe" (© Zürcher Verkehrsverbund,
  "Gültig ab 13.12.2026 / V01"), from
  [zvv-verbund.pdf](https://www.zvv.ch/content/dam/fahrgastinfo/netzpl%C3%A4ne/zvv-verbund.pdf).
  It is copyrighted and not under an open licence. See `demos/zvv/LICENSE.md`. The A3 page
  is rendered at 216 dpi, exactly 3 pixels per PDF point (2526×3572):
  `pdftoppm -r 216 -singlefile -jpeg -jpegopt quality=80,progressive=y zvv-verbund.pdf public/demos/zvv/zvv`.
- The map space is swisstopo's SWISSIMAGE aerial imagery, and `warp` bends it onto the
  schematic.
- `stations.geojson`: rail stations and tram stops from OpenStreetMap. The Overpass query is in
  the header of `scripts/zvv-points.mjs`; convert its result with
  `node scripts/zvv-points.mjs --stations overpass.json public/demos/zvv/stations.geojson`.
- `points.json` (283 points) is generated from the PDF itself:
  `node scripts/zvv-points.mjs zvv-verbund.pdf public/demos/zvv/stations.geojson public/demos/zvv/points.json`.
  The script reads the station symbols (white circles and bars with a black ring, red circles)
  and the black station names from the PDF's drawing commands, pairs each name with the
  nearest symbol, and finds the station in OSM by name. Every S-Bahn station on the map is
  included, also those outside the ZVV area (Aarau, Wil, Weinfelden, Glarus line, Waldshut).
  A point is the centre of the symbol. Where a station has symbols on two parallel lines
  (Kemptthal, Wallisellen, Zürich HB's four parts), the one next to the name is used.
  Left out: bus and boat stops (blue), the legend, and "Muri AG", which only names where the
  S42 leaves the map. The Glarus line is drawn as a straight row at the bottom right, so the
  triangles there fold over; the stations themselves map exactly.
