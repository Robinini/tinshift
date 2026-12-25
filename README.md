# tinshift

A JavaScript port of PROJ's [`+proj=tinshift`](https://proj.org/en/stable/operations/transformations/tinshift.html),
and **tinmap**, built on it. Demos: https://robinini.github.io/tinshift/

tinmap links positions between maps, schematics, illustrations and photos. Point at a station on the
Tube map and see it on the street map. Point at a lift on a painted piste map and see it on the
real terrain. Point at a window in one photo of a building and see it in photos taken from
other angles.

## Packages

| Package | What |
|---|---|
| [`packages/tinshift`](packages/tinshift) | The engine: a JS port of PROJ's `+proj=tinshift` (TIN transformation) with no dependencies. Checked against PROJ itself. Includes a proj4js adapter |
| [`packages/tinmap`](packages/tinmap) | Linking views: core with no map library, plus OpenLayers, Leaflet and plain DOM adapters. Geolocation, scale ellipses, overlays |
| [`site`](site) | Demo site (GitHub Pages) and the control point editor |

## Demos

`npm run dev`, then open http://localhost:5173/:

- **London Underground ↔ OpenStreetMap**: both directions, 5 minutes walk ellipse,
  OpenStreetMap warped onto the Tube map, GPS position (OpenLayers)
- **US Capitol**: seven pictures side by side, no map library; a spot is marked only in the
  pictures that show it
- **The Alps from the ISS** ↔ OpenStreetMap (OpenLayers)
- **Grüsch-Danusa piste map** ↔ OpenStreetMap, with lifts and pistes drawn onto the painting
  (OpenLayers)
- Leaflet version, plain HTML version, and the **control point editor**

Publishing: the `Demo site` workflow builds and deploys to GitHub Pages on pushes to `main`. It
needs Settings → Pages → Source: GitHub Actions. Each demo folder lists the licences of its data.

## Development

```
npm install
npm test            # unit tests (tinshift is compared with PROJ's cct if installed: apt install proj-bin)
npm run test:e2e    # browser tests of the demo site (Playwright)
npm run dev         # demo site with live reload
npm run build       # site/dist
```

## Licence

BSD-2-Clause. `packages/tinshift` includes code ported from PROJ (MIT), see its README.

## Demo pictures and data: sources and copyright

The pictures and data in `site/public/demos/` are **not** covered by the licence above. Each
demo folder has a `LICENSE.md` with full details.

| Demo | Source | Retrieved | Licence |
|---|---|---|---|
| Ski | Piste map ("Pistenplan") of Grüsch-Danusa, https://www.gruesch-danusa.ch/public/assets/Gruesch-Danusa-Pistenplan-49-3000x3000-80.jpg | 25 Dec 2026 | **© Grüsch-Danusa, all rights reserved.** Not openly licensed. Shown only as an example, with a link to [gruesch-danusa.ch](https://www.gruesch-danusa.ch); it will be removed or replaced on request. |
| London | Tube map "London Underground Overground DLR Crossrail map.svg", Sameboat and Wikimedians, Wikimedia Commons | 25 Dec 2026 | CC BY-SA 4.0 |
| Capitol | Seven pictures from Wikimedia Commons: Ron Cogswell (2016), Tyler Merbler (2021), Ralf Roletschek (2012); Thomas U. Walter's dome elevation (1859) and the dome under construction (1860), Architect of the Capitol | 25 Dec 2026 | CC BY 2.0, CC BY-SA 3.0, public domain |
| Alps | "ISS-57 Swiss Alps mountain range, Europe", NASA, ISS Expedition 57, Wikimedia Commons | 25 Dec 2026 | Public domain |
| Maps and overlays | OpenStreetMap data (stations, pistes, lifts, places), via the Overpass API | 25 Dec 2026 | © OpenStreetMap contributors, ODbL 1.0 |
