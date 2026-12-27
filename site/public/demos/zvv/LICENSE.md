# ZVV demo data

## zvv.jpg: copyrighted, all rights reserved

- **What:** the ZVV network map "S-Bahnen, Busse und Schiffe / S-Bahn trains, buses and boats"
  (all S-Bahn lines, buses and boats of the Zürcher Verkehrsverbund), printed
  "© Zürcher Verkehrsverbund, Gültig ab 13.12.2026 / V01".
- **Copyright:** © Zürcher Verkehrsverbund (ZVV), https://www.zvv.ch. All rights reserved.
- **Source:** https://www.zvv.ch/content/dam/fahrgastinfo/netzpläne/zvv-verbund.pdf, linked as
  "ZVV Verbund und hindernisfreies Reisen" on
  https://www.zvv.ch/de/fahrplan-und-informationen/liniennetzplaene.html
- **Retrieved:** 27 December 2026 (PDF last modified 13 November 2026). The A3 page rendered at
  216 dpi (3 pixels per PDF point, 2526×3572) as JPEG; otherwise unchanged.
- **Use here:** only as an example for this software, with a link to the original. It is not
  under an open licence and is not covered by this repository's licence. Do not reuse it.
  It will be removed or replaced at ZVV's request.

## Other files

- SWISSIMAGE aerial imagery (loaded from swisstopo's services, not stored here): © swisstopo,
  https://www.swisstopo.admin.ch/en/orthoimage-swissimage-10. swisstopo geodata is free to use
  with the source given.
- `stations.geojson`: rail stations and tram stops from OpenStreetMap (Overpass API,
  27 December 2026), © OpenStreetMap contributors, ODbL 1.0.
- `points.json`: made from the map's station symbols and `stations.geojson` by
  `site/scripts/zvv-points.mjs`. Positions from OpenStreetMap, so ODbL 1.0 applies to them.
