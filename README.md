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
  OpenStreetMap warped onto the Tube map, GPS position
- **US Capitol photos**, **Alps from the ISS**, **illustrated ski map**: ready to go, but waiting
  for their images and control points. See [site/DEMO-DATA.md](site/DEMO-DATA.md)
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

BSD-2-Clause. `packages/tinshift` includes code ported from PROJ (MIT), see its README. Demo
data comes with its own licences (see DEMO-DATA.md).
